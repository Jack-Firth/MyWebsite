"""A small stand-in for the Dataverse Web API, for testing src/sa-store.js without an environment.

    python3 mock_dataverse.py <webresources dir> [port]

Serves the built web resources at /WebResources/sa_/SolutionAnalyser/... (as Dataverse does) and answers the
Web API calls the data layer makes: WhoAmI, GET with $select/$filter/$orderby (the filters sa-store.js uses),
POST, PATCH, DELETE, and @odata.bind on lookups. GET /__dump returns every row, for test checks.
"""
import json, os, re, sys, threading, uuid
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs, unquote

WEB = os.path.abspath(sys.argv[1]); PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8765
USER = '11111111-2222-3333-4444-555555555555'
DB = {}; LOCK = threading.Lock()
PK = lambda s: ('annotationid' if s == 'annotations' else s[:-1] + 'id')
TYPES = {'.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml'}

def match(row, flt):
    if not flt: return True
    for part in re.split(r'\s+and\s+', flt):
        m = re.match(r"^(\w+) eq '((?:[^']|'')*)'$", part) or re.match(r'^(\w+) eq ([0-9a-f-]{36})$', part)
        if m:
            if str(row.get(m.group(1))) != m.group(2).replace("''", "'"): return False
            continue
        m = re.match(r"^startswith\((\w+),'((?:[^']|'')*)'\)$", part)
        if m:
            if not str(row.get(m.group(1)) or '').startswith(m.group(2).replace("''", "'")): return False
            continue
        raise ValueError('filter not understood: ' + part)
    return True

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
        if not m: return self.send(404, {'error': p})
        s, id_ = m.group(1), m.group(2)
        if s == 'WhoAmI': return self.send(200, {'UserId': USER})
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        with LOCK:
            rows = list(DB.get(s, {}).values())
        if id_:
            r = DB.get(s, {}).get(id_); return self.send(200, r) if r else self.send(404, {'error': 'not found'})
        try: rows = [r for r in rows if match(r, q.get('$filter'))]
        except ValueError as e: return self.send(400, {'error': {'message': str(e)}})
        if q.get('$orderby'):
            f, *d = q['$orderby'].split(); rows.sort(key=lambda r: str(r.get(f) or ''), reverse=bool(d and d[0] == 'desc'))
        if q.get('$select'):
            cols = q['$select'].split(',') + [PK(s)]; rows = [{k: r.get(k) for k in cols} for r in rows]
        self.send(200, {'value': rows})
    def write(self, s, row, data):
        for k, v in data.items():
            if k.endswith('@odata.bind'):
                nav = k[:-len('@odata.bind')]; g = re.search(r'\(([0-9a-f-]{36})\)', v).group(1)
                row['_objectid_value' if nav.startswith('objectid_') else f'_{nav}_value'] = g
            else: row[k] = v
    def do_POST(self):
        u, p, m = self.route()
        if not m: return self.send(404, {})
        s = m.group(1); data = self.body(); id_ = str(uuid.uuid4())
        row = {PK(s): id_, '_ownerid_value': USER}
        self.write(s, row, data)
        with LOCK: DB.setdefault(s, {})[id_] = row
        self.send(204, None, {'OData-EntityId': f'http://localhost:{PORT}/api/data/v9.2/{s}({id_})'})
    def do_PATCH(self):
        u, p, m = self.route(); s, id_ = m.group(1), m.group(2); data = self.body()
        with LOCK:
            row = DB.get(s, {}).get(id_)
            if not row: return self.send(404, {'error': 'not found'})
            self.write(s, row, data)
        self.send(204)
    def do_DELETE(self):
        u, p, m = self.route(); s, id_ = m.group(1), m.group(2)
        with LOCK: DB.get(s, {}).pop(id_, None)
        self.send(204)

if __name__ == '__main__':
    print(f'Mock Dataverse on http://localhost:{PORT}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
