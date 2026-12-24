"""A small stand-in for the Dataverse Web API, for testing src/sa-store.js without an environment.

    python3 mock_dataverse.py <webresources dir> [port] [solution zip]

Serves the built web resources at /WebResources/sa_/SolutionAnalyser/... (as Dataverse does) and answers the
Web API calls the data layer makes: WhoAmI, GET with $select/$filter/$orderby (the filters sa-store.js uses),
POST, PATCH, DELETE, and @odata.bind on lookups. ExportSolutionAsync and DownloadSolutionExportData answer with the zips seeded as __zips ({name: base64}).
GET /__dump returns every row, for test checks;
POST /__seed adds rows as they are ({"solutions": [...]}), to stand in for the system tables a scan reads.
With the solution zip, a table, column, lookup or text length the solution doesn't have is refused, as Dataverse would.
"""
import json, os, re, sys, threading, uuid, zipfile
import xml.etree.ElementTree as ET
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs, unquote

WEB = os.path.abspath(sys.argv[1]); PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8765
USER = '11111111-2222-3333-4444-555555555555'
DB = {}; LOCK = threading.Lock()
OTHER = {'annotations': 'annotationid'}
SCHEMA = {}  # entity set -> {'pk', 'cols': {column: max length or None}, 'lookups': {column: entity set}}
PK = lambda s: SCHEMA[s]['pk'] if s in SCHEMA else OTHER.get(s, (s[:-3] + 'y' if s.endswith('ies') else s[:-1]) + 'id')
SYSTEM = {'statecode', 'statuscode', 'createdon', 'modifiedon', 'createdby', 'modifiedby', 'ownerid', 'owninguser', 'owningteam', 'owningbusinessunit', 'overriddencreatedon'}

def read_schema(zip_path):
    root = ET.fromstring(zipfile.ZipFile(zip_path).read('customizations.xml')); sets = {}
    for e in root.iterfind('./Entities/Entity/EntityInfo/entity'):
        name = e.get('Name').lower(); es = e.findtext('EntitySetName').lower(); sets[name] = es
        cols = {a.findtext('LogicalName') or a.get('PhysicalName').lower(): a for a in e.iter('attribute')}
        SCHEMA[es] = {'pk': name + 'id', 'cols': {k: (int(a.findtext('MaxLength') or a.findtext('Length') or 0) if a.findtext('Type') in ('nvarchar', 'ntext') else None) for k, a in cols.items()}, 'lookups': {k: '' for k, a in cols.items() if a.findtext('Type') == 'lookup'}}
    for r in root.iter('EntityRelationship'):
        if r.findtext('EntityRelationshipType') != 'OneToMany': continue
        one, many, col = (r.findtext(x).lower() for x in ('ReferencedEntityName', 'ReferencingEntityName', 'ReferencingAttributeName'))
        if sets.get(many) and col in SCHEMA[sets[many]]['lookups']: SCHEMA[sets[many]]['lookups'][col] = sets.get(one, one)

def bad_column(s, name):
    if s not in SCHEMA: return None
    t = SCHEMA[s]; m = re.match(r'^_(\w+)_value$', name)
    ok = (m.group(1) in t['lookups'] or m.group(1) in SYSTEM) if m else (name in t['cols'] and name not in t['lookups']) or name in SYSTEM or name == t['pk']
    return None if ok else f"Could not find a property named '{name}' on type '{s}'."

def split(flt, word):  # splits on and/or outside quotes and brackets
    out, depth, quote, start, i = [], 0, False, 0, 0
    while i < len(flt):
        c = flt[i]
        if c == "'": quote = not quote
        elif not quote and c in '()': depth += 1 if c == '(' else -1
        elif not quote and depth == 0 and flt.startswith(f' {word} ', i): out.append(flt[start:i]); start = i = i + len(word) + 2; continue
        i += 1
    return out + [flt[start:]]
TYPES = {'.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml'}

def match(row, flt):
    if not flt: return True
    flt = flt.strip()
    for word, how in (('or', any), ('and', all)):
        parts = split(flt, word)
        if len(parts) > 1: return how(match(row, x) for x in parts)
    if flt[0] == '(' and flt[-1] == ')': return match(row, flt[1:-1])
    m = re.match(r"^startswith\((\w+),'((?:[^']|'')*)'\)$", flt)
    if m: return str(row.get(m.group(1)) or '').startswith(m.group(2).replace("''", "'"))
    m = re.match(r"^(\w+) (eq|ne) (?:'((?:[^']|'')*)'|(null|true|false|-?\d+|[0-9a-fA-F-]{36}))$", flt)
    if not m: raise ValueError('filter not understood: ' + flt)
    have, text, word = row.get(m.group(1)), m.group(3), m.group(4)
    if text is not None: same = str(have) == text.replace("''", "'")
    elif word == 'null': same = have is None
    elif word in ('true', 'false'): same = bool(have) == (word == 'true')
    else: same = str(have if have is not None else (0 if m.group(1) == 'statecode' else None)).lower() == word.lower()
    return same if m.group(2) == 'eq' else not same

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body=None, headers=None, ctype='application/json'):
        b = b'' if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode())
        self.send_response(code)
        for k, v in (headers or {}).items(): self.send_header(k, v)
        if body is not None: self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def route(self):
        u = urlparse(self.path); p = unquote(u.path)
        m = re.match(r'^/api/data/v9\.2/(\w+)(?:\(([0-9a-f-]{36})\))?$', p)
        return u, p, m
    def body(self):
        n = int(self.headers.get('Content-Length') or 0); return json.loads(self.rfile.read(n) or b'{}') if n else {}
    def do_GET(self):
        u, p, m = self.route()
        if p == '/__dump': return self.send(200, DB)
        if p.lower().startswith('/webresources/'):
            f = os.path.join(WEB, p.split('/', 4)[4] if p.count('/') >= 4 else '')
            f = os.path.normpath(f)
            if f.startswith(WEB) and os.path.isfile(f): return self.send(200, open(f, 'rb').read(), ctype=TYPES.get(os.path.splitext(f)[1], 'application/octet-stream'))
            return self.send(404, {'error': 'no such web resource'})
        if '/RetrieveCurrentOrganization(' in p: return self.send(200, {'Detail': DB.get('__org', {})})
        if not m: return self.send(404, {'error': p})
        s, id_ = m.group(1), m.group(2)
        if s == 'WhoAmI': return self.send(200, {'UserId': USER})
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if SCHEMA and s not in SCHEMA and s not in DB and s != 'annotations': return self.send(404, {'error': {'message': f"Resource not found for the segment '{s}'."}})
        for c in [*(q.get('$select') or '').split(','), *re.findall(r'(\w+) (?:eq|ne) ', re.sub(r"'[^']*'", '', q.get('$filter') or ''))]:
            if c and bad_column(s, c): return self.send(400, {'error': {'message': bad_column(s, c)}})
        with LOCK:
            rows = list(DB.get(s, {}).values())
        if id_:
            r = DB.get(s, {}).get(id_); return self.send(200, r) if r else self.send(404, {'error': 'not found'})
        try: rows = [r for r in rows if match(r, q.get('$filter'))]
        except ValueError as e: return self.send(400, {'error': {'message': str(e)}})
        if q.get('$orderby'):
            f, *d = q['$orderby'].split(); rows.sort(key=lambda r: str(r.get(f) or ''), reverse=bool(d and d[0] == 'desc'))
        if q.get('$select'):
            cols = q['$select'].split(',') + [PK(s)] + re.findall(r'(\w+)\(', q.get('$expand') or '')
            rows = [{k: v for k, v in ((k, r.get(k)) for k in [*cols, *(x for x in r if '@' in x)])} for r in rows]
        self.send(200, {'value': rows})
    def check(self, s, data):
        for k, v in data.items():
            if s not in SCHEMA: return None
            if k.endswith('@odata.bind'):
                nav, want = k[:-len('@odata.bind')], SCHEMA[s]['lookups'].get(k[:-len('@odata.bind')])
                if want is None: return f"An undeclared property '{nav}' was found on '{s}'."
                if v is None: continue
                g = re.match(r'^/?(\w+)\(([0-9a-f-]{36})\)$', v)
                if not g or (want and g.group(1) != want): return f"{nav} on {s} can't point at {v}"
                if g.group(1) in SCHEMA and g.group(2) not in DB.get(g.group(1), {}): return f"{nav} on {s}: {v} does not exist"
            else:
                if bad_column(s, k): return bad_column(s, k)
                n = SCHEMA[s]['cols'].get(k)
                if n and isinstance(v, str) and len(v) > n: return f"{k} on {s} is {len(v)} long, the limit is {n}"
        return None
    def write(self, s, row, data):
        for k, v in data.items():
            if k.endswith('@odata.bind'):
                nav = k[:-len('@odata.bind')]; g = re.search(r'\(([0-9a-f-]{36})\)', v).group(1) if v else None
                row['_objectid_value' if nav.startswith('objectid_') else f'_{nav}_value'] = g
                if nav.startswith('objectid_'): row['objecttypecode'] = nav[len('objectid_'):]
            else: row[k] = v
    def do_POST(self):
        u, p, m = self.route()
        if p == '/__seed':
            for s, rows in self.body().items():
                if s in ('__org', '__zips'): DB[s] = rows; continue
                for r in rows: DB.setdefault(s, {})[r[PK(s)]] = r
                DB.setdefault(s, {})
            return self.send(204)
        if not m: return self.send(404, {})
        s = m.group(1); data = self.body(); id_ = str(uuid.uuid4())
        if s == 'ExportSolutionAsync':  # as Dataverse: only an unmanaged solution can be exported, and it takes a moment
            sol = next((x for x in DB.get('solutions', {}).values() if x['uniquename'] == data['SolutionName']), None); ok = sol and not sol['ismanaged'] and data['SolutionName'] in DB.get('__zips', {})
            DB.setdefault('asyncoperations', {})[id_] = {'asyncoperationid': id_, 'statecode': 3, 'statuscode': 30 if ok else 31, 'message': None if ok else 'Cannot export ' + data['SolutionName']}; DB.setdefault('__jobs', {})[id_] = data['SolutionName']
            DB['__exports'] = DB.get('__exports', []) + [data['SolutionName']]; return self.send(200, {'AsyncOperationId': id_, 'ExportJobId': id_})
        if s == 'DownloadSolutionExportData': return self.send(200, {'ExportSolutionFile': DB['__zips'][DB['__jobs'][data['ExportJobId']]]})
        if self.check(s, data): return self.send(400, {'error': {'message': self.check(s, data)}})
        row = {PK(s): id_, '_ownerid_value': USER}
        self.write(s, row, data)
        with LOCK: DB.setdefault(s, {})[id_] = row
        self.send(204, None, {'OData-EntityId': f'http://localhost:{PORT}/api/data/v9.2/{s}({id_})'})
    def do_PATCH(self):
        u, p, m = self.route(); s, id_ = m.group(1), m.group(2); data = self.body()
        with LOCK:
            err = self.check(s, data)
            if not err:  # PATCH with an ID that isn't there adds the row, as Dataverse does
                row = DB.setdefault(s, {}).setdefault(id_, {PK(s): id_, 'statecode': 0, '_ownerid_value': USER}); self.write(s, row, data)
        if err: return self.send(400, {'error': {'message': err}})
        self.send(204)
    def do_DELETE(self):
        u, p, m = self.route(); s, id_ = m.group(1), m.group(2)
        with LOCK: DB.get(s, {}).pop(id_, None)
        self.send(204)

if __name__ == '__main__':
    if len(sys.argv) > 3: read_schema(sys.argv[3])
    print(f'Mock Dataverse on http://localhost:{PORT}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
