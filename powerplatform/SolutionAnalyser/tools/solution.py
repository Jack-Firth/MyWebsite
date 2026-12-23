"""Writes the Solution Analyser solution (unmanaged) from the Dataverse Diagram model and the web resources.

The table XML follows what Dataverse itself exports for a user-owned custom table (templates/ holds the
system columns, table properties and system relationships of such an export, with the names swapped for
placeholders). Forms and public views come from Dataverse Diagram's own export, so the diagram and the
solution match. System views (quick find, lookup, advanced find, associated, inactive) are written here.
"""
import hashlib, html, json, os, re, subprocess, uuid, zipfile
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
TPL = {k: open(os.path.join(HERE, 'templates', f'{k}.xml'), encoding='utf-8').read() for k in
       ('entity_attributes', 'entity_props', 'entity_ribbon', 'relationships_system')}
PUBLISHER = {'unique': 'SolutionAnalyser', 'name': 'Solution Analyser', 'prefix': 'sa', 'optprefix': '41730'}
SOLUTION = {'unique': 'SolutionAnalyser', 'name': 'Solution Analyser',
            'desc': 'Solution Inventory, version 2: solutions, environments, apps, flows, access and deployments, filled in by scanning each environment, '
                    'with App Atlas, Dataverse Diagram, Process Canvas, Project Planner and Requirements beside it.'}
APP = {'unique': 'sa_SolutionAnalyser', 'name': 'Solution Analyser'}
X = lambda s: html.escape(str(s if s is not None else ''), quote=True)

def gid(*parts):
    return str(uuid.UUID(hashlib.md5(('solutionanalyser|' + '|'.join(map(str, parts))).encode()).hexdigest()))

def read_model(dd_path, out_json):
    subprocess.run(['node', os.path.join(HERE, 'dd_model.js'), dd_path, out_json], check=True)
    m = json.load(open(out_json, encoding='utf-8'))
    bad = [i for i in m['issues'] if i['sev'] == 'error'] + [{'msg': e} for e in m['pageErrors']]
    if bad: raise SystemExit('The diagram code has problems: ' + '; '.join(i['msg'] for i in bad[:5]))
    return m

# ---------------------------------------------------------------- columns
COMMON = """
              <ValidForUpdateApi>1</ValidForUpdateApi>
              <ValidForReadApi>1</ValidForReadApi>
              <ValidForCreateApi>1</ValidForCreateApi>
              <IsCustomField>1</IsCustomField>
              <IsAuditEnabled>1</IsAuditEnabled>
              <IsSecured>0</IsSecured>
              <IntroducedVersion>1.0.0.0</IntroducedVersion>
              <IsCustomizable>1</IsCustomizable>
              <IsRenameable>1</IsRenameable>
              <CanModifySearchSettings>1</CanModifySearchSettings>
              <CanModifyRequirementLevelSettings>1</CanModifyRequirementLevelSettings>
              <CanModifyAdditionalSettings>1</CanModifyAdditionalSettings>
              <SourceType>0</SourceType>
              <IsGlobalFilterEnabled>0</IsGlobalFilterEnabled>
              <IsSortableEnabled>0</IsSortableEnabled>
              <CanModifyGlobalFilterSettings>1</CanModifyGlobalFilterSettings>
              <CanModifyIsSortableSettings>1</CanModifyIsSortableSettings>
              <IsDataSourceSecret>0</IsDataSourceSecret>
              <AutoNumberFormat></AutoNumberFormat>"""

# An indexed text column can't be over 1700 bytes. Quick find columns get an index, and an import that breaks this fails.
MAX_TEXT = 850

def column_xml(c):
    t = c['type']; name = c['key']; primary = c.get('primary')
    req = 'required' if c.get('required') else 'none'
    mask = 'PrimaryName|ValidForAdvancedFind|ValidForForm|ValidForGrid|RequiredForForm' if primary else 'ValidForAdvancedFind|ValidForForm|ValidForGrid'
    searchable = '1' if primary or t in ('text', 'url') else '0'
    ime = '' if t == 'lookup' else '\n              <ImeMode>auto</ImeMode>'
    if t in ('text', 'url'):
        n = int(c['arg'] or (100 if t == 'text' else MAX_TEXT))
        if n > MAX_TEXT: raise SystemExit(f"{name} is {n} long. Quick find puts an index on text columns, and those stop at {MAX_TEXT}; use multiline for longer text.")
        typ, extra = 'nvarchar', f"\n              <Format>{'url' if t == 'url' else 'text'}</Format>\n              <MaxLength>{n}</MaxLength>\n              <Length>{n * 2}</Length>"
    elif t == 'multiline':
        n = int(c['arg'] or 2000)
        typ, extra = 'ntext', f"\n              <Format>text</Format>\n              <MaxLength>{n}</MaxLength>"
    elif t == 'int':
        typ, extra = 'int', "\n              <Format>none</Format>\n              <MinValue>-2147483648</MinValue>\n              <MaxValue>2147483647</MaxValue>"
    elif t in ('datetime', 'dateonly'):
        typ, extra = 'datetime', ("\n              <Format>datetime</Format>\n              <CanChangeDateTimeBehavior>1</CanChangeDateTimeBehavior>\n              <Behavior>1</Behavior>"
                                  if t == 'datetime' else "\n              <Format>date</Format>\n              <CanChangeDateTimeBehavior>1</CanChangeDateTimeBehavior>\n              <Behavior>3</Behavior>")
    elif t == 'choice':
        typ, extra = 'picklist', f"\n              <AppDefaultValue>-1</AppDefaultValue>\n              <OptionSetName>{X(c['arg'].lower())}</OptionSetName>"
    elif t == 'lookup':
        typ, extra = 'lookup', "\n              <LookupStyle>single</LookupStyle>\n              <LookupTypes />"
    else:
        raise SystemExit(f"{name}: the solution build doesn't write {t} columns yet")
    return f"""            <attribute PhysicalName="{X(name)}">
              <Type>{typ}</Type>
              <Name>{X(name)}</Name>
              <LogicalName>{X(name)}</LogicalName>
              <RequiredLevel>{req}</RequiredLevel>
              <DisplayMask>{mask}</DisplayMask>{ime}{COMMON}
              <IsSearchable>{searchable}</IsSearchable>
              <IsFilterable>0</IsFilterable>
              <IsRetrievable>{searchable}</IsRetrievable>
              <IsLocalizable>0</IsLocalizable>{extra}
              <displaynames>
                <displayname description="{X(c['display'])}" languagecode="1033" />
              </displaynames>
              <Descriptions>
                <Description description="{X(c.get('note') or '')}" languagecode="1033" />
              </Descriptions>
            </attribute>
"""

def plural(t):
    p = (t.get('settings') or {}).get('plural')
    return p if isinstance(p, str) and p else t['display'] + 's'

def entity_set(t): return t['key'] + 's'

def fill(tpl, t):
    return (tpl.replace('{SET}', entity_set(t)).replace('{S}', t['key']).replace('{L}', t['key']).replace('{D}', t['display']))

# ---------------------------------------------------------------- views
def view(id_, name, t, qt, cols, order, filt, default=True, quickfind=None, grid_name='resultset', row_name='result', can_delete=0, desc=None):
    pn = next(c['key'] for c in t['cols'] if c.get('primary'))
    cells = ''.join(f'<cell name="{X(c)}" width="{w}" />' for c, w in cols)
    attrs = ''.join(f'<attribute name="{X(c)}" />' for c, _ in cols)
    f = ''
    if filt is not None: f = f'<filter type="and"><condition attribute="statecode" operator="eq" value="{filt}" /></filter>'
    if quickfind: f += '<filter type="or" isquickfindfields="1">' + ''.join(f'<condition attribute="{X(c)}" operator="like" value="{{0}}" />' for c in quickfind) + '</filter>'
    ds = f'<Descriptions><Description description="{X(desc)}" languagecode="1033" /></Descriptions>' if desc else ''
    return (f'<savedquery><IsCustomizable>1</IsCustomizable><CanBeDeleted>{can_delete}</CanBeDeleted><isquickfindquery>{1 if qt == 4 else 0}</isquickfindquery><isprivate>0</isprivate>'
            f'<isdefault>{1 if default else 0}</isdefault><savedqueryid>{{{id_}}}</savedqueryid><layoutxml><grid name="{grid_name}" jump="{pn}" select="1" icon="1" preview="1">'
            f'<row name="{row_name}" id="{t["key"]}id">{cells}</row></grid></layoutxml><querytype>{qt}</querytype><fetchxml><fetch version="1.0" mapping="logical">'
            f'<entity name="{t["key"]}"><attribute name="{t["key"]}id" />{attrs}<order attribute="{X(order)}" descending="false" />{f}</entity></fetch></fetchxml>'
            f'<IntroducedVersion>1.0.0.0</IntroducedVersion><LocalizedNames><LocalizedName description="{X(name)}" languagecode="1033" /></LocalizedNames>{ds}</savedquery>')

def system_views(t):
    pn = next(c['key'] for c in t['cols'] if c.get('primary'))
    base = [(pn, 300), ('createdon', 125)]
    texts = [c['key'] for c in t['cols'] if c['type'] == 'text' or c['key'] == 'sa_url'][:4]
    k = t['key']; D = t['display']; P = plural(t)
    return [view(gid(k, 'view', 'inactive'), f'Inactive {P}', t, 0, base, pn, 1, default=False),
            view(gid(k, 'view', 'quickfind'), f'Quick Find Active {P}', t, 4, base, pn, 0, quickfind=texts),
            view(gid(k, 'view', 'advancedfind'), f'{P} Advanced Find View', t, 1, base, pn, None),
            view(gid(k, 'view', 'associated'), f'{D} Associated View', t, 2, base, pn, 0, grid_name=entity_set(t), row_name=k),
            view(gid(k, 'view', 'lookup'), f'{D} Lookup View', t, 64, [(pn, 300)], pn, 0)]

# The Solution Inventory's filtered component views: Active Apps, Flows, Reports and Reusable Components
O = 417300000
COMPONENT_VIEWS = [('Active Apps', 'sa_product', O), ('Active Flows', 'sa_product', O + 1), ('Active Reports', 'sa_product', O + 2), ('Active Reusable Components', 'sa_componenttype', O + 19)]
# "Relevant ..." views follow the choices made on the Inventory page. Nothing chosen yet counts as relevant.
# table: (own column, look at the solution's choice, look at the environment's choice)
RELEVANT = {'sa_solution': ('sa_relevance', 0, 0), 'sa_environment': ('sa_solutionscope', 0, 0), 'sa_installation': ('sa_relevance', 1, 1), 'sa_component': (None, 1, 0), 'sa_deployment': (None, 1, 1), 'sa_componentchange': (None, 1, 1), 'sa_securityrole': (None, 1, 1)}
def relevant_view(t):
    if t['key'] not in RELEVANT: return []
    own, sol, env = RELEVANT[t['key']]; off = {'sa_relevance': O + 1, 'sa_solutionscope': O + 2}
    either = lambda col, alias='': '<filter type="or">' + ''.join(f'<condition {alias}attribute="{col}" operator="{op}" />' for op in ('null', f'ne" value="{off[col]}')) + '</filter>'
    link = lambda table, a: f'<link-entity name="{table}" from="{table}id" to="{table}id" link-type="outer" alias="{a}" />'
    cond = either(own) if own else ''; links = ''
    if sol: cond += either('sa_relevance', 'entityname="rs" '); links += link('sa_solution', 'rs')
    if env: cond += either('sa_solutionscope', 'entityname="re" '); links += link('sa_environment', 're')
    pn = next(c['key'] for c in t['cols'] if c.get('primary')); keys = {c['key'] for c in t['cols']}
    more = {'sa_solution': ['sa_latestversion', 'sa_devenvironmentid', 'sa_deployenvironmentid', 'sa_stakeholder', 'sa_purpose'], 'sa_environment': ['sa_type', 'sa_solutionscope', 'sa_purpose', 'sa_owner', 'sa_lastscannedon'], 'sa_component': ['sa_componenttype', 'sa_solutionid', 'sa_state', 'sa_componentowner', 'sa_link'],
            'sa_installation': ['sa_solutionid', 'sa_environmentid', 'sa_version', 'sa_packagetype'], 'sa_deployment': ['sa_status', 'sa_completedon', 'sa_method', 'sa_deployedbyname'], 'sa_componentchange': ['sa_changetype', 'sa_solutionid', 'sa_environmentid', 'sa_changedon'], 'sa_securityrole': ['sa_solutionid', 'sa_environmentid', 'sa_securitygroupid']}[t['key']]
    assert set(more) <= keys, (t['key'], set(more) - keys)
    v = view(gid(t['key'], 'view', 'relevant'), f'Relevant {plural(t)}', t, 0, [(pn, 260)] + [(c, 150) for c in more], pn, 0, default=False, can_delete=1)
    return [v.replace('value="0" /></filter></entity>', f'value="0" />{cond}</filter>{links}</entity>', 1)]

def extra_views(t):
    if t['key'] != 'sa_component': return []
    cols = [('sa_name', 260), ('sa_componenttype', 130), ('sa_description', 220), ('sa_solutionid', 180), ('sa_state', 80), ('sa_componentowner', 140), ('sa_link', 140), ('sa_linkprod', 140), ('modifiedon', 125)]
    out = []
    for name, col, val in COMPONENT_VIEWS:
        v = view(gid(t['key'], 'view', name), name, t, 0, cols, 'sa_name', 0, default=False, can_delete=1)
        out.append(v.replace('value="0" /></filter>', f'value="0" /><condition attribute="{col}" operator="eq" value="{val}" /></filter>', 1))
    return out

# ---------------------------------------------------------------- relationships, choices
def lookup_rel(r, req_tables):
    one = 'SystemUser' if r['one'] == 'systemuser' else r['one']
    return f"""<EntityRelationship Name="{X(r['schema'])}">
      <EntityRelationshipType>OneToMany</EntityRelationshipType>
      <IsCustomizable>1</IsCustomizable>
      <IntroducedVersion>1.0.0.0</IntroducedVersion>
      <IsHierarchical>0</IsHierarchical>
      <ReferencingEntityName>{X(r['many'])}</ReferencingEntityName>
      <ReferencedEntityName>{X(one)}</ReferencedEntityName>
      <CascadeAssign>NoCascade</CascadeAssign>
      <CascadeDelete>RemoveLink</CascadeDelete>
      <CascadeArchive>RemoveLink</CascadeArchive>
      <CascadeReparent>NoCascade</CascadeReparent>
      <CascadeShare>NoCascade</CascadeShare>
      <CascadeUnshare>NoCascade</CascadeUnshare>
      <CascadeRollupView>NoCascade</CascadeRollupView>
      <IsValidForAdvancedFind>1</IsValidForAdvancedFind>
      <ReferencingAttributeName>{X(r['mcol'])}</ReferencingAttributeName>
      <RelationshipDescription>
        <Descriptions>
          <Description description="" languagecode="1033" />
        </Descriptions>
      </RelationshipDescription>
      <EntityRelationshipRoles>
        <EntityRelationshipRole>
          <NavPaneDisplayOption>UseCollectionName</NavPaneDisplayOption>
          <NavPaneArea>Details</NavPaneArea>
          <NavPaneOrder>10000</NavPaneOrder>
          <NavigationPropertyName>{X(r['mcol'])}</NavigationPropertyName>
          <RelationshipRoleType>1</RelationshipRoleType>
        </EntityRelationshipRole>
        <EntityRelationshipRole>
          <NavigationPropertyName>{X(r['schema'])}</NavigationPropertyName>
          <RelationshipRoleType>0</RelationshipRoleType>
        </EntityRelationshipRole>
      </EntityRelationshipRoles>
    </EntityRelationship>"""

COLORS = {'blue': '#0f6cbd', 'teal': '#038387', 'orange': '#ca5010', 'red': '#c50f1f', 'green': '#107c10', 'grey': '#616161', 'purple': '#8764b8'}
def optionset(c):
    opts = ''.join(f"""
        <option value="{o['value']}" ExternalValue="" IsHidden="0"{f' Color="{COLORS.get(o["color"], o["color"])}"' if o.get('color') else ''}>
          <labels>
            <label description="{X(o['label'])}" languagecode="1033" />
          </labels>
          <Descriptions>
            <Description description="" languagecode="1033" />
          </Descriptions>
        </option>""" for o in c['opts'])
    return f"""<optionset Name="{X(c['key'])}" localizedName="{X(c['display'])}">
      <OptionSetType>picklist</OptionSetType>
      <IsGlobal>1</IsGlobal>
      <IntroducedVersion>1.0.0.0</IntroducedVersion>
      <IsCustomizable>1</IsCustomizable>
      <ExternalTypeName></ExternalTypeName>
      <displaynames>
        <displayname description="{X(c['display'])}" languagecode="1033" />
      </displaynames>
      <Descriptions>
        <Description description="" languagecode="1033" />
      </Descriptions>
      <options>{opts}
      </options>
    </optionset>"""

# ---------------------------------------------------------------- web resources
WR_TYPE = {'.html': 1, '.htm': 1, '.css': 2, '.js': 3, '.xml': 4, '.png': 5, '.jpg': 6, '.gif': 7, '.svg': 11, '.ico': 10}
def web_resources(web, root):
    out = []
    for dirpath, _, files in os.walk(web):
        for fn in sorted(files):
            p = os.path.join(dirpath, fn); rel = os.path.relpath(p, web).replace(os.sep, '/')
            ext = os.path.splitext(fn)[1].lower()
            if ext not in WR_TYPE: continue
            name = f'{root}/{rel}'; id_ = gid('wr', name)
            fname = re.sub(r'[^A-Za-z0-9_]', '', name.replace('/', '').replace('.', '')) + id_.upper()
            out.append({'name': name, 'id': id_, 'type': WR_TYPE[ext], 'path': p, 'file': fname, 'display': rel})
    return out

ICONS = {'Inventory': 'iv',  # the apps' own logos (Forge/suite.js LOGO), as site map icons
    'Forge': 'hub', 'AppAtlas': 'aa', 'DataverseDiagram': 'dd', 'ProcessCanvas': 'pc', 'ProjectPlanner': 'pp', 'Requirements': 'rq'}
def app_icons(web, root):
    s = open(os.path.join(web, 'Forge', 'suite.js'), encoding='utf-8').read()
    m = re.search(r'const LOGO=\{(.*?)\n\};', s, re.S) or re.search(r'LOGO=\{(.*?)\};', s, re.S)
    icons = {}
    if m:
        for k, v in re.findall(r"\b(\w+):'(<[^']*)'", m.group(1)): icons[k] = v
    out = {}
    for folder, k in ICONS.items():
        if k not in icons: continue
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">{icons[k]}</svg>'
        d = os.path.join(web, 'icons'); os.makedirs(d, exist_ok=True); open(os.path.join(d, folder + '.svg'), 'w').write(svg)
        out[folder] = f'{root}/icons/{folder}.svg'
    return out

# ---------------------------------------------------------------- roles
PRIVS = ['Create', 'Read', 'Write', 'Delete', 'Append', 'AppendTo', 'Assign', 'Share']
# the inventory is shared: everyone reads it and adds to it, and whoever opens it works the waiting scans in
INVENTORY = {'sa_environment', 'sa_solution', 'sa_installation', 'sa_component', 'sa_solutionversion', 'sa_deployment', 'sa_componentchange', 'sa_releasenote',
             'sa_securitygroup', 'sa_securityrole', 'sa_serviceaccount', 'sa_sharedmailbox', 'sa_document', 'sa_lesson', 'sa_usefullink', 'sa_scan'}
def roles(tables):
    user, admin = [], []
    for t in tables:
        k = t['key']
        for p in PRIVS:
            admin.append((f'prv{p}{k}', 'Global'))
            if k in INVENTORY: lvl = 'Global' if p in ('Create', 'Read', 'Write', 'Append', 'AppendTo') or k == 'sa_scan' else 'Basic'
            else: lvl = 'Basic' if p != 'AppendTo' else 'Global'
            user.append((f'prv{p}{k}', lvl))
    def role(name, privs):
        id_ = gid('role', name)
        return id_, (f'<Role id="{{{id_}}}" name="{X(name)}"><IsCustomizable>1</IsCustomizable><IsAutoAssigned>0</IsAutoAssigned><RolePrivileges>'
                     + ''.join(f'<RolePrivilege name="{X(n)}" level="{l}" />' for n, l in sorted(privs)) + '</RolePrivileges></Role>')
    return [role('Solution Analyser User', user), role('Solution Analyser Admin', admin)]

# ---------------------------------------------------------------- the build
def build(model, web, outdir, version, wr_root, titles):
    tables = model['tables']; tkeys = {t['key'] for t in tables}
    # forms and public views from Dataverse Diagram
    fvx = ET.fromstring(model['fvXml'])
    fv = {}
    for e in fvx.find('Entities'):
        k = e.find('Name').text.lower()
        fv[k] = {'forms': ET.tostring(e.find('FormXml'), encoding='unicode') if e.find('FormXml') is not None else '',
                 'views': [ET.tostring(q, encoding='unicode') for q in (e.find('SavedQueries/savedqueries') or [])]}
    ents, roots = [], []
    for t in tables:
        k = t['key']; desc = t.get('note') or ''
        cols = ''.join(column_xml(c) for c in t['cols'])
        props = fill(TPL['entity_props'], t).replace('<IsQuickCreateEnabled>0</IsQuickCreateEnabled>', '<IsQuickCreateEnabled>1</IsQuickCreateEnabled>')
        fx = fv.get(k, {'forms': '', 'views': []})
        views = fx['views'] + relevant_view(t) + extra_views(t) + system_views(t)
        ents.append(f"""    <Entity>
      <Name LocalizedName="{X(t['display'])}" OriginalName="{X(t['display'])}">{k}</Name>
      <EntityInfo>
        <entity Name="{k}">
          <LocalizedNames>
            <LocalizedName description="{X(t['display'])}" languagecode="1033" />
          </LocalizedNames>
          <LocalizedCollectionNames>
            <LocalizedCollectionName description="{X(plural(t))}" languagecode="1033" />
          </LocalizedCollectionNames>
          <Descriptions>
            <Description description="{X(desc)}" languagecode="1033" />
          </Descriptions>
          <attributes>
{fill(TPL['entity_attributes'], t)}{cols}          </attributes>
{props}
        </entity>
      </EntityInfo>
      {fx['forms']}
      <SavedQueries><savedqueries>{''.join(views)}</savedqueries></SavedQueries>
      {fill(TPL['entity_ribbon'], t).strip()}
    </Entity>""")
        roots.append(f'<RootComponent type="1" schemaName="{k}" behavior="0" />')
    rels = [fill(TPL['relationships_system'], t) for t in tables]
    rels += [lookup_rel(r, tkeys) for r in model['rels'] if r['kind'] == 'N:1']
    choices = model['choices']
    roots += [f'<RootComponent type="9" schemaName="{X(c["key"])}" behavior="0" />' for c in choices]
    role_ids = roles(tables)
    roots += [f'<RootComponent type="20" id="{{{i}}}" behavior="0" />' for i, _ in role_ids]
    icons = app_icons(web, wr_root)
    wrs = web_resources(web, wr_root)
    roots += [f'<RootComponent type="61" schemaName="{X(w["name"])}" behavior="0" />' for w in wrs]
    roots += [f'<RootComponent type="62" schemaName="{APP["unique"]}" behavior="0" />', f'<RootComponent type="80" schemaName="{APP["unique"]}" behavior="0" />']
    wr_xml = ''.join(f"""
    <WebResource>
      <WebResourceId>{{{w['id']}}}</WebResourceId>
      <Name>{X(w['name'])}</Name>
      <DisplayName>{X(w['display'])}</DisplayName>
      <WebResourceType>{w['type']}</WebResourceType>
      <IntroducedVersion>1.0.0.0</IntroducedVersion>
      <IsEnabledForMobileClient>0</IsEnabledForMobileClient>
      <IsAvailableForMobileOffline>0</IsAvailableForMobileOffline>
      <IsCustomizable>1</IsCustomizable>
      <CanBeDeleted>1</CanBeDeleted>
      <IsHidden>0</IsHidden>
      <FileName>/WebResources/{w['file']}</FileName>
    </WebResource>""" for w in wrs)
    # site map: the tools first, then the tables
    def sub_wr(folder):
        n = f'{wr_root}/{folder}/index.html'; ic = icons.get(folder)
        i = f' VectorIcon="$webresource:{ic}" Icon="$webresource:{ic}"' if ic else ''
        return (f'<SubArea Id="sa_tool_{folder.lower()}" Url="$webresource:{n}"{i} Client="All,Outlook,OutlookLaptopClient,OutlookWorkstationClient,Web" AvailableOffline="true" PassParams="false" Sku="All,OnPremise,Live,SPLA">'
                f'<Titles><Title LCID="1033" Title="{X(titles[folder])}" /></Titles></SubArea>')
    def sub_t(k, title=None):
        tag = f'<SubArea Id="sa_table_{k}" Entity="{k}" Client="All,Outlook,OutlookLaptopClient,OutlookWorkstationClient,Web" AvailableOffline="true" PassParams="false" Sku="All,OnPremise,Live,SPLA"'
        return tag + (f'><Titles><Title LCID="1033" Title="{X(title)}" /></Titles></SubArea>' if title else ' />')
    groups = [('inventory', 'Inventory', [sub_wr('Inventory')] + [sub_t(k) for k in ['sa_environment', 'sa_solution']] + [sub_t('sa_component', 'Apps | Flows | Reports'), sub_t('sa_installation')]),
              ('access', 'Access', [sub_t(k) for k in ['sa_securitygroup', 'sa_securityrole', 'sa_serviceaccount', 'sa_sharedmailbox']]),
              ('deploy', 'Deployments', [sub_t(k) for k in ['sa_deployment', 'sa_componentchange', 'sa_solutionversion', 'sa_releasenote']]),
              ('knowledge', 'Knowledge', [sub_t(k) for k in ['sa_document', 'sa_lesson', 'sa_usefullink']]),
              ('tools', 'Tools', [sub_wr(f) for f in ['Forge', 'AppAtlas', 'DataverseDiagram', 'ProcessCanvas', 'ProjectPlanner', 'Requirements']]),
              ('work', 'Saved work', [sub_t(k) for k in ['sa_project', 'sa_solutionimport', 'sa_diagram', 'sa_processboard', 'sa_plan', 'sa_requirementset', 'sa_appreview']]),
              ('settings', 'Settings', [sub_t(k) for k in ['sa_usersetting', 'sa_storeditem', 'sa_scan']])]
    sitemap = ('<SiteMap IntroducedVersion="7.0.0.0"><Area Id="sa_area" ShowGroups="true" IntroducedVersion="7.0.0.0"><Titles><Title LCID="1033" Title="Solution Analyser" /></Titles>'
               + ''.join(f'<Group Id="sa_group_{gid_}" IntroducedVersion="7.0.0.0" IsProfile="false" ToolTipResourseId="SitemapDesigner.Unknown"><Titles><Title LCID="1033" Title="{X(gt)}" /></Titles>{"".join(subs)}</Group>' for gid_, gt, subs in groups)
               + '</Area></SiteMap>')
    app_xml = f"""<AppModuleSiteMaps>
    <AppModuleSiteMap>
      <SiteMapUniqueName>{APP['unique']}</SiteMapUniqueName>
      <EnableCollapsibleGroups>False</EnableCollapsibleGroups>
      <ShowHome>True</ShowHome>
      <ShowPinned>True</ShowPinned>
      <ShowRecents>True</ShowRecents>
      {sitemap}
      <LocalizedNames>
        <LocalizedName description="{APP['name']}" languagecode="1033" />
      </LocalizedNames>
    </AppModuleSiteMap>
  </AppModuleSiteMaps>
  <AppModules>
    <AppModule>
      <UniqueName>{APP['unique']}</UniqueName>
      <IntroducedVersion>1.0.0.0</IntroducedVersion>
      <WebResourceId>953b9fac-1e5e-e611-80d6-00155ded156f</WebResourceId>
      <OptimizedFor></OptimizedFor>
      <statecode>0</statecode>
      <statuscode>1</statuscode>
      <FormFactor>1</FormFactor>
      <ClientType>4</ClientType>
      <NavigationType>0</NavigationType>
      <AppModuleComponents>
{''.join(f'        <AppModuleComponent type="1" schemaName="{t["key"]}" />{chr(10)}' for t in tables)}        <AppModuleComponent type="62" schemaName="{APP['unique']}" />
      </AppModuleComponents>
      <AppModuleRoleMaps>
{''.join(f'        <Role id="{{{i}}}" />{chr(10)}' for i, _ in role_ids)}      </AppModuleRoleMaps>
      <LocalizedNames>
        <LocalizedName description="{APP['name']}" languagecode="1033" />
      </LocalizedNames>
      <Descriptions>
        <Description description="{X(SOLUTION['desc'])}" languagecode="1033" />
      </Descriptions>
    </AppModule>
  </AppModules>"""
    cust = f"""<ImportExportXml xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" OrganizationVersion="9.2.0.0" OrganizationSchemaType="Standard" CRMServerServiceabilityVersion="9.2.0.0">
  <Entities>
{chr(10).join(ents)}
  </Entities>
  <Roles>{''.join(x for _, x in role_ids)}</Roles>
  <Workflows />
  <FieldSecurityProfiles />
  <Templates />
  <EntityMaps />
  <EntityRelationships>
    {(chr(10) + '    ').join(rels)}
  </EntityRelationships>
  <OrganizationSettings />
  <optionsets>
    {(chr(10) + '    ').join(optionset(c) for c in choices)}
  </optionsets>
  <WebResources>{wr_xml}
  </WebResources>
  <CustomControls />
  {app_xml}
  <EntityDataProviders />
  <Languages>
    <Language>1033</Language>
  </Languages>
</ImportExportXml>
"""
    addr = lambda n: f'<Address><AddressNumber>{n}</AddressNumber><AddressTypeCode>1</AddressTypeCode><City xsi:nil="true"></City><County xsi:nil="true"></County><Country xsi:nil="true"></Country><Fax xsi:nil="true"></Fax><FreightTermsCode xsi:nil="true"></FreightTermsCode><ImportSequenceNumber xsi:nil="true"></ImportSequenceNumber><Latitude xsi:nil="true"></Latitude><Line1 xsi:nil="true"></Line1><Line2 xsi:nil="true"></Line2><Line3 xsi:nil="true"></Line3><Longitude xsi:nil="true"></Longitude><Name xsi:nil="true"></Name><PostalCode xsi:nil="true"></PostalCode><PostOfficeBox xsi:nil="true"></PostOfficeBox><PrimaryContactName xsi:nil="true"></PrimaryContactName><ShippingMethodCode>1</ShippingMethodCode><StateOrProvince xsi:nil="true"></StateOrProvince><Telephone1 xsi:nil="true"></Telephone1><Telephone2 xsi:nil="true"></Telephone2><Telephone3 xsi:nil="true"></Telephone3><TimeZoneRuleVersionNumber xsi:nil="true"></TimeZoneRuleVersionNumber><UPSZone xsi:nil="true"></UPSZone><UTCOffset xsi:nil="true"></UTCOffset><UTCConversionTimeZoneCode xsi:nil="true"></UTCConversionTimeZoneCode></Address>'
    sol = f"""<ImportExportXml version="9.2.0.0" SolutionPackageVersion="9.2" languagecode="1033" generatedBy="CrmLive" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" OrganizationVersion="9.2.0.0" OrganizationSchemaType="Standard">
  <SolutionManifest>
    <UniqueName>{SOLUTION['unique']}</UniqueName>
    <LocalizedNames>
      <LocalizedName description="{SOLUTION['name']}" languagecode="1033" />
    </LocalizedNames>
    <Descriptions>
      <Description description="{X(SOLUTION['desc'])}" languagecode="1033" />
    </Descriptions>
    <Version>{version}</Version>
    <Managed>0</Managed>
    <Publisher>
      <UniqueName>{PUBLISHER['unique']}</UniqueName>
      <LocalizedNames>
        <LocalizedName description="{PUBLISHER['name']}" languagecode="1033" />
      </LocalizedNames>
      <Descriptions />
      <EMailAddress xsi:nil="true"></EMailAddress>
      <SupportingWebsiteUrl xsi:nil="true"></SupportingWebsiteUrl>
      <CustomizationPrefix>{PUBLISHER['prefix']}</CustomizationPrefix>
      <CustomizationOptionValuePrefix>{PUBLISHER['optprefix']}</CustomizationOptionValuePrefix>
      <Addresses>{addr(1)}{addr(2)}</Addresses>
    </Publisher>
    <RootComponents>
      {(chr(10) + '      ').join(roots)}
    </RootComponents>
    <MissingDependencies>
      <MissingDependency>
        <Required type="61" schemaName="msdyn_/Images/AppModule_Default_Icon.png" displayName="msdyn_/Images/AppModule_Default_Icon.png" solution="AppModuleWebResources (2.5)">
          <package appName="AppModule Web Resources Package" version="2.5">AppModuleWebResources (2.5)</package>
        </Required>
        <Dependent type="80" schemaName="{APP['unique']}" displayName="{APP['name']}" />
      </MissingDependency>
    </MissingDependencies>
  </SolutionManifest>
</ImportExportXml>
"""
    ct = ('<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/octet-stream" />'
          + ''.join(f'<Override PartName="/WebResources/{w["file"]}" ContentType="application/octet-stream" />' for w in wrs) + '</Types>')
    # check every XML part parses before packing
    for nm, s in (('customizations.xml', cust), ('solution.xml', sol), ('[Content_Types].xml', ct)):
        ET.fromstring(s.encode('utf-8'))
    os.makedirs(os.path.join(outdir, 'WebResources'), exist_ok=True)
    files = {'[Content_Types].xml': ct.encode('utf-8'), 'solution.xml': ('\ufeff<?xml version="1.0" encoding="utf-8"?>' + sol).encode('utf-8'),
             'customizations.xml': ('\ufeff<?xml version="1.0" encoding="utf-8"?>' + cust).encode('utf-8')}
    for w in wrs: files['WebResources/' + w['file']] = open(w['path'], 'rb').read()
    for nm, b in files.items():
        p = os.path.join(outdir, nm); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(b)
    zp = os.path.join(os.path.dirname(outdir), f"{SOLUTION['unique']}_{version.replace('.', '_')}.zip")
    with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED) as z:
        for nm in ['[Content_Types].xml', 'solution.xml', 'customizations.xml'] + [n for n in files if n.startswith('WebResources/')]:
            z.writestr(nm, files[nm])
    return zp
