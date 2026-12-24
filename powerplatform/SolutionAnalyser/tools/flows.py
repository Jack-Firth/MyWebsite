"""Writes "Solution Analyser Flows": the cloud flows that scan every environment, as a second small solution.

They are kept apart from the main solution because they need a Dataverse connection when imported, and so that a problem
with a flow can never stop the tables and apps from importing. Import the main solution first.

  Scan every night      every day at 02:00: asks for a scan of each relevant environment that has a URL
  Scan an environment   when a scan is asked for (sa_environment.sa_scanrequestedon is set): reads that environment
                        with "List rows from selected environment" and leaves the results in sa_scan, then asks
                        for the relevant unmanaged solutions the apps don't have yet
  Fetch a solution      when a zip is asked for (a sa_scan row of kind zipask, from the scan or from a page): exports that
                        one solution from its environment and leaves the zip in sa_scan. Kept apart from the scan so that
                        someone waiting for it gets it in a minute or two

The flow only collects. Working the results into the inventory (what changed, release notes, links) is done by the
Inventory page (src/Inventory/core.js), so those rules live in one tested place. Each kind of data is read in its own
scope: if one can't be read, the rest still arrive and the inventory says what is missing.
"""
import json, os, zipfile
import xml.etree.ElementTree as ET
from solution import gid, X, PUBLISHER

UNIQUE, NAME = 'SolutionAnalyserFlows', 'Solution Analyser Flows'
CONNREF = 'sa_sharedcommondataserviceforapps_scan'
API = '/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps'
OK = ['Succeeded']
ANY = ['Succeeded', 'Failed', 'Skipped', 'TimedOut']

def op(operation, params, after=None, page=None):
    a = {'type': 'OpenApiConnection', 'inputs': {'parameters': params, 'host': {'apiId': API, 'connectionName': 'shared_commondataserviceforapps', 'operationId': operation},
         'authentication': "@parameters('$authentication')"}, 'runAfter': after or {}}
    if page: a['runtimeConfiguration'] = {'paginationPolicy': {'minimumItemCount': page}}
    return a

URL = "@{outputs('Environment_URL')}"
def add_scan(kind, data, count, scope='', after=None):
    return op('CreateRecord', {'entityName': 'sa_scans', 'item/sa_name': f"{kind} from @{{triggerOutputs()?['body/sa_name']}}", 'item/sa_run': "@outputs('Run')", 'item/sa_kind': kind, 'item/sa_scope': scope,
              'item/sa_count': count, 'item/sa_status': 417300000, 'item/sa_scannedon': "@outputs('Scanned_on')", 'item/sa_data': data,
              'item/sa_environmentid@odata.bind': "/sa_environments(@{triggerOutputs()?['body/sa_environmentid']})"}, after)

def lst(table, select, flt=None, expand=None, page=5000, after=None):
    p = {'organization': URL, 'entityName': table, '$select': select}
    if flt: p['$filter'] = flt
    if expand: p['$expand'] = expand
    return op('ListRecordsWithOrganization', p, after, page)

def kind_scope(kind, title, table, select, shape, flt=None, expand=None, keep=None, chunk=500, optional=False):
    """List rows, keep only short field names, and save them in parts that fit one column. Returns the scope and its failure note."""
    L, S, W, E = f'List_{kind}', f'Shape_{kind}', f'Keep_{kind}', f'Save_{kind}'
    acts = {L: lst(table, select, flt, expand)}; src, prev = f"@outputs('{L}')?['body/value']", L
    if keep:
        acts[W] = {'type': 'Query', 'inputs': {'from': src, 'where': keep}, 'runAfter': {L: OK}}; src, prev = f"@body('{W}')", W
    acts[S] = {'type': 'Select', 'inputs': {'from': src, 'select': shape}, 'runAfter': {prev: OK}}
    acts[E] = {'type': 'Foreach', 'foreach': f"@chunk(body('{S}'), {chunk})", 'actions': {f'Add_{kind}': add_scan(kind, f"@{{string(items('{E}'))}}", f"@length(items('{E}'))")}, 'runAfter': {S: OK}}
    return acts

def scan_flow():
    it = lambda f: f"@item()?['{f}']"
    fv = lambda f: f"@item()?['{f}@OData.Community.Display.V1.FormattedValue']"
    actions = {
        'Environment_URL': {'type': 'Compose', 'inputs': "@concat('https://', uriHost(triggerOutputs()?['body/sa_url']))", 'runAfter': {}},
        'Run': {'type': 'Compose', 'inputs': '@guid()', 'runAfter': {'Environment_URL': OK}},
        'Scanned_on': {'type': 'Compose', 'inputs': '@utcNow()', 'runAfter': {'Run': OK}}}
    prev = {'Scanned_on': OK}
    def scope(kind, title, acts, optional=False):
        nonlocal prev
        n = f'Read_{kind}'; actions[n] = {'type': 'Scope', 'actions': acts, 'runAfter': prev}
        if optional: prev = {n: ANY}; return
        f = f'Note_{kind}_not_read'; actions[f] = add_scan('error', '[]', 0, kind, {n: ['Failed', 'TimedOut']}); prev = {f: ANY}
    sols = kind_scope('solutions', 'Solutions', 'solutions', 'solutionid,uniquename,friendlyname,version,ismanaged,installedon,modifiedon,description',
        {'id': it('solutionid'), 'u': it('uniquename'), 'n': it('friendlyname'), 'v': it('version'), 'm': it('ismanaged'), 'i': it('installedon'), 'c': it('modifiedon'), 'd': it('description'),
         'p': "@item()?['publisherid']?['friendlyname']", 'pu': "@item()?['publisherid']?['uniquename']"}, 'isvisible eq true', 'publisherid($select=uniquename,friendlyname)')
    scope('solutions', 'Solutions', sols)
    # components, one of our own solutions at a time (core.js isOurs() makes the final decision; this only saves calls)
    lo = lambda f: f"toLower(coalesce(item()?['{f}'], ''))"
    keep = "@and(" + ', '.join([f"not(startsWith({lo('pu')}, '{p}'))" for p in ('microsoft', 'dynamics', 'msdyn', 'mscrm', 'mspp', 'adx')] + [f"not(startsWith({lo('p')}, 'microsoft'))", f"not(startsWith({lo('u')}, 'msdyn'))", f"not(equals({lo('u')}, 'default'))", f"not(equals({lo('n')}, 'common data services default solution'))",
        # chosen on the Inventory page: solutions that aren't relevant in this environment
        f"not(contains(coalesce(triggerOutputs()?['body/sa_skipsolutions'], ''), concat('|', {lo('u')}, '|')))"]) + ")"
    sid = "items('Each_solution')?['id']"
    each = {'List_components': lst('msdyn_solutioncomponentsummaries', 'msdyn_objectid,msdyn_componenttype,msdyn_componenttypename,msdyn_name,msdyn_displayname,msdyn_componentlogicalname,msdyn_workflowcategory,msdyn_subtype,msdyn_description,msdyn_owner,msdyn_statusname', f"(msdyn_solutionid eq @{{{sid}}})"),
        'Shape_components': {'type': 'Select', 'inputs': {'from': "@outputs('List_components')?['body/value']", 'select': {'o': it('msdyn_objectid'), 't': it('msdyn_componenttype'), 'tn': it('msdyn_componenttypename'), 'n': it('msdyn_name'), 'dn': it('msdyn_displayname'), 'l': it('msdyn_componentlogicalname'),
            'cat': it('msdyn_workflowcategory'), 'sub': it('msdyn_subtype'), 'd': it('msdyn_description'), 'own': it('msdyn_owner'), 'st': it('msdyn_statusname')}}, 'runAfter': {'List_components': OK}},
        'Save_components': {'type': 'Foreach', 'foreach': "@chunk(body('Shape_components'), 500)", 'actions': {'Add_components': add_scan('components', "@{string(items('Save_components'))}", "@length(items('Save_components'))", f"@{sid}")}, 'runAfter': {'Shape_components': OK}},
        'Note_solution_not_read': add_scan('error', '[]', 0, f"components:@{{toLower({sid})}}", {'Save_components': ['Failed', 'Skipped', 'TimedOut']})}
    scope('components', 'Components', {'Our_solutions': {'type': 'Query', 'inputs': {'from': "@body('Shape_solutions')", 'where': keep}, 'runAfter': {}},
        'Each_solution': {'type': 'Foreach', 'foreach': "@body('Our_solutions')", 'actions': each, 'runAfter': {'Our_solutions': OK}, 'runtimeConfiguration': {'concurrency': {'repetitions': 5}}}}, optional=True)
    scope('history', 'Solution history', kind_scope('history', '', 'msdyn_solutionhistories', 'msdyn_solutionhistoryid,msdyn_name,msdyn_solutionversion,msdyn_operation,msdyn_suboperation,msdyn_status,msdyn_result,msdyn_starttime,msdyn_endtime,msdyn_ispatch,msdyn_exceptionmessage',
        {'id': it('msdyn_solutionhistoryid'), 'n': it('msdyn_name'), 'v': it('msdyn_solutionversion'), 'op': it('msdyn_operation'), 'sub': it('msdyn_suboperation'), 'st': it('msdyn_status'), 'ok': it('msdyn_result'), 's': it('msdyn_starttime'), 'e': it('msdyn_endtime'), 'patch': it('msdyn_ispatch'), 'err': "@take(coalesce(item()?['msdyn_exceptionmessage'], ''), 1500)"},
        keep="@or(equals(item()?['msdyn_operation'], 0), equals(item()?['msdyn_operation'], 1))"))
    scope('flows', 'Cloud flows', kind_scope('flows', '', 'workflows', 'workflowid,name,statecode,clientdata,description,modifiedon,_ownerid_value',
        {'id': it('workflowid'), 'n': it('name'), 'on': "@equals(item()?['statecode'], 1)", 'own': fv('_ownerid_value'), 'd': it('description'), 'def': it('clientdata'), 'mod': it('modifiedon')}, 'category eq 5 and type eq 1', chunk=5))
    scope('teams', 'Security groups', kind_scope('teams', '', 'teams', 'teamid,name,description,teamtype,azureactivedirectoryobjectid', {'id': it('teamid'), 'n': it('name'), 'd': it('description'), 't': it('teamtype'), 'g': it('azureactivedirectoryobjectid')}, 'teamtype eq 2 or teamtype eq 3'))
    scope('roles', 'Security roles', kind_scope('roles', '', 'roles', 'roleid,name', {'id': it('roleid'), 'n': it('name'), 'g': it('teamroles_association')}, '_parentroleid_value eq null', 'teamroles_association($select=teamid)', chunk=200))
    scope('users', 'Service accounts', kind_scope('users', '', 'systemusers', 'systemuserid,fullname,internalemailaddress,applicationid,azureactivedirectoryobjectid', {'id': it('systemuserid'), 'n': it('fullname'), 'e': it('internalemailaddress'), 'a': it('applicationid'), 'o': it('azureactivedirectoryobjectid')}, 'applicationid ne null and isdisabled eq false'))
    # only a Pipelines host has these tables, so it is fine for the two to fail
    scope('envs', 'Pipeline environments', kind_scope('envs', '', 'deploymentenvironments', 'deploymentenvironmentid,name,environmentid,environmenttype', {'id': it('deploymentenvironmentid'), 'eid': it('environmentid'), 'n': it('name'), 't': it('environmenttype')}), optional=True)
    scope('runs', 'Pipeline runs', kind_scope('runs', '', 'deploymentstageruns', 'deploymentstagerunid,artifactname,artifactversion,operation,stagerunstatus,starttime,endtime,errormessage,_targetdeploymentenvironment_value,_createdby_value',
        {'id': it('deploymentstagerunid'), 'sol': it('artifactname'), 'v': it('artifactversion'), 'op': it('operation'), 'st': it('stagerunstatus'), 's': it('starttime'), 'e': it('endtime'), 'err': "@take(coalesce(item()?['errormessage'], ''), 1500)", 'env': it('_targetdeploymentenvironment_value'), 'by': fv('_createdby_value')}), optional=True)
    # the inventory only picks up a scan that has finished
    actions['Scan_finished'] = add_scan('done', '[]', 0, '', prev)
    # after that, the zip of each relevant unmanaged solution whose version the apps don't have yet (shared/sa-pull.js takes them in).
    # The "Fetch a solution" flow does the fetching. Nothing is asked for until someone has chosen what is relevant.
    key = "toLower(concat(item()?['u'], '|', item()?['v']))"
    ask = add_scan('zipask', '[]', 0, "@{items('Each_zip')?['u']}|@{items('Each_zip')?['v']}"); ask['inputs']['parameters']['item/sa_run'] = '@guid()'
    text = lambda src, sel, after: {'type': 'Select', 'inputs': {'from': f"@outputs('{src}')?['body/value']", 'select': sel}, 'runAfter': {after: OK}}
    actions['Ask_for_zips'] = {'type': 'Scope', 'runAfter': {'Scan_finished': OK}, 'actions': {
        'List_chosen': op('ListRecords', {'entityName': 'sa_solutions', '$select': 'sa_solutionid', '$filter': 'statecode eq 0 and sa_relevance ne null', '$top': 1}),
        'List_kept': op('ListRecords', {'entityName': 'sa_solutionimports', '$select': 'sa_itemkey,sa_version'}, {'List_chosen': OK}, 5000),
        'Kept': text('List_kept', "@toLower(concat(item()?['sa_itemkey'], '|', item()?['sa_version']))", 'List_kept'),
        # an old question nobody answered (the fetching flow was off) is asked again
        'List_waiting': op('ListRecords', {'entityName': 'sa_scans', '$select': 'sa_scope', '$filter': "statecode eq 0 and (sa_kind eq 'zipdone' or (sa_kind eq 'zipask' and sa_scannedon ge @{addHours(utcNow(), -12)}))"}, {'Kept': OK}, 5000),
        'Waiting': text('List_waiting', "@toLower(item()?['sa_scope'])", 'List_waiting'),
        'Zips_to_get': {'type': 'Query', 'inputs': {'from': "@body('Our_solutions')", 'where': f"@and(equals(item()?['m'], false), greater(length(outputs('List_chosen')?['body/value']), 0), not(contains(body('Kept'), {key})), not(contains(body('Waiting'), {key})))"}, 'runAfter': {'Waiting': OK}},
        'Each_zip': {'type': 'Foreach', 'foreach': "@body('Zips_to_get')", 'actions': {'Ask_for_zip': ask}, 'runAfter': {'Zips_to_get': OK}}}}
    trigger = {'When_a_scan_is_asked_for': {'type': 'OpenApiConnectionWebhook', 'inputs': {'parameters': {'subscriptionRequest/message': 4, 'subscriptionRequest/entityname': 'sa_environment', 'subscriptionRequest/scope': 4,
        'subscriptionRequest/filteringattributes': 'sa_scanrequestedon', 'subscriptionRequest/filterexpression': 'sa_scanrequestedon ne null and sa_url ne null'},
        'host': {'apiId': API, 'connectionName': 'shared_commondataserviceforapps', 'operationId': 'SubscribeWebhookTrigger'}, 'authentication': "@parameters('$authentication')"}}}
    return trigger, actions

def fetch_flow():
    t = lambda f: f"triggerOutputs()?['body/{f}']"
    def add(kind, data, count, after=None):
        a = add_scan(kind, data, count, f"@{{{t('sa_scope')}}}", after); p = a['inputs']['parameters']
        p['item/sa_name'] = f"{kind} for @{{{t('sa_scope')}}}"[:400]; p['item/sa_run'] = f"@{t('sa_run')}"; p['item/sa_scannedon'] = '@utcNow()'
        p['item/sa_environmentid@odata.bind'] = f"/sa_environments(@{{{t('_sa_environmentid_value')}}})"; return a
    job = "first(outputs('Check_export')?['body/value'])"
    fetch = {'Get_environment': op('GetItem', {'entityName': 'sa_environments', 'recordId': f"@{t('_sa_environmentid_value')}", '$select': 'sa_url'}),
        'Environment_URL': {'type': 'Compose', 'inputs': "@concat('https://', uriHost(outputs('Get_environment')?['body/sa_url']))", 'runAfter': {'Get_environment': OK}},
        # exports run in the background: a large one outlasts a single action
        'Start_export': op('PerformUnboundActionWithOrganization', {'organization': URL, 'actionName': 'ExportSolutionAsync', 'item/SolutionName': f"@first(split({t('sa_scope')}, '|'))", 'item/Managed': False}, {'Environment_URL': OK}),
        'Wait_for_export': {'type': 'Until', 'expression': f"@equals({job}?['statecode'], 3)", 'limit': {'count': 180, 'timeout': 'PT30M'}, 'runAfter': {'Start_export': OK}, 'actions': {
            'Pause': {'type': 'Wait', 'inputs': {'interval': {'count': 10, 'unit': 'Second'}}, 'runAfter': {}},
            'Check_export': op('ListRecordsWithOrganization', {'organization': URL, 'entityName': 'asyncoperations', '$select': 'statecode,statuscode,message', '$filter': "asyncoperationid eq @{outputs('Start_export')?['body/AsyncOperationId']}"}, {'Pause': OK})}},
        'Get_zip': op('PerformUnboundActionWithOrganization', {'organization': URL, 'actionName': 'DownloadSolutionExportData', 'item/ExportJobId': "@outputs('Start_export')?['body/ExportJobId']"}, {'Wait_for_export': OK}),
        # base64 cut at a multiple of four, to fit the column
        'Zip_parts': {'type': 'Compose', 'inputs': "@chunk(outputs('Get_zip')?['body/ExportSolutionFile'], 1000000)", 'runAfter': {'Get_zip': OK}},
        'Save_zip': {'type': 'Foreach', 'foreach': "@range(0, length(outputs('Zip_parts')))", 'actions': {'Add_zip': add('zip', "@{outputs('Zip_parts')[items('Save_zip')]}", "@items('Save_zip')")}, 'runAfter': {'Zip_parts': OK}},
        'Zip_saved': add('zipdone', '[]', "@length(outputs('Zip_parts'))", {'Save_zip': OK})}
    bad = ['Failed', 'TimedOut']
    actions = {'Say_it_has_started': op('UpdateOnlyRecord', {'entityName': 'sa_scans', 'recordId': f"@{t('sa_scanid')}", 'item/sa_status': 417300001}),
        'Fetch': {'type': 'Scope', 'actions': fetch, 'runAfter': {'Say_it_has_started': ANY}},
        # the step that failed, with what Dataverse said, so the page can show it
        'What_failed': {'type': 'Query', 'inputs': {'from': "@result('Fetch')", 'where': "@or(equals(item()?['status'], 'Failed'), equals(item()?['status'], 'TimedOut'))"}, 'runAfter': {'Fetch': bad}},
        'Note_failure': add('zipfail', "@take(string(body('What_failed')), 4000)", 0, {'What_failed': OK}),
        'Question_answered': op('DeleteRecord', {'entityName': 'sa_scans', 'recordId': f"@{t('sa_scanid')}"}, {'Note_failure': ANY})}
    trigger = {'When_a_zip_is_asked_for': {'type': 'OpenApiConnectionWebhook', 'inputs': {'parameters': {'subscriptionRequest/message': 1, 'subscriptionRequest/entityname': 'sa_scan', 'subscriptionRequest/scope': 4,
        'subscriptionRequest/filterexpression': "sa_kind eq 'zipask'"}, 'host': {'apiId': API, 'connectionName': 'shared_commondataserviceforapps', 'operationId': 'SubscribeWebhookTrigger'}, 'authentication': "@parameters('$authentication')"}}}
    return trigger, actions

def nightly_flow():
    trigger = {'Every_night': {'type': 'Recurrence', 'recurrence': {'frequency': 'Day', 'interval': 1, 'timeZone': 'GMT Standard Time', 'startTime': '2026-01-01T02:00:00', 'schedule': {'hours': ['2'], 'minutes': [0]}}}}
    actions = {'List_environments': op('ListRecords', {'entityName': 'sa_environments', '$select': 'sa_environmentid', '$filter': 'statecode eq 0 and sa_url ne null and (sa_solutionscope eq null or sa_solutionscope ne 417300002)'}),
        'Each_environment': {'type': 'Foreach', 'foreach': "@outputs('List_environments')?['body/value']", 'runAfter': {'List_environments': OK},
            'actions': {'Ask_for_a_scan': op('UpdateOnlyRecord', {'entityName': 'sa_environments', 'recordId': "@items('Each_environment')?['sa_environmentid']", 'item/sa_scanrequestedon': '@utcNow()'})}}}
    return trigger, actions

FLOWS = [('Solution Analyser - Scan every night', 'ScanEveryNight', nightly_flow), ('Solution Analyser - Scan an environment', 'ScanAnEnvironment', scan_flow), ('Solution Analyser - Fetch a solution', 'FetchASolution', fetch_flow)]

def check(actions, seen=None):
    """Every runAfter names a sibling, and every action name is used once in the flow (Power Automate insists on both)."""
    seen = set() if seen is None else seen
    for n, a in actions.items():
        if n in seen: raise SystemExit(f'flow action name used twice: {n}')
        seen.add(n)
        for r in a.get('runAfter', {}):
            if r not in actions: raise SystemExit(f'{n} runs after {r}, which is not beside it')
        if 'actions' in a: check(a['actions'], seen)
    return seen

def build(out, version):
    files, wf, roots = {}, [], []
    for title, short, make in FLOWS:
        id_ = gid('flow', short); trigger, actions = make(); names = check(actions)
        body = {'properties': {'connectionReferences': {'shared_commondataserviceforapps': {'impersonation': {}, 'runtimeSource': 'embedded', 'connection': {'connectionReferenceLogicalName': CONNREF}, 'api': {'name': 'shared_commondataserviceforapps'}}},
            'definition': {'$schema': 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#', 'contentVersion': '1.0.0.0',
                'parameters': {'$authentication': {'defaultValue': {}, 'type': 'SecureObject'}, '$connections': {'defaultValue': {}, 'type': 'Object'}}, 'triggers': trigger, 'actions': actions, 'outputs': {}}, 'templateName': None}, 'schemaVersion': '1.0.0.0'}
        fn = f'Workflows/{short}-{id_.upper()}.json'; files[fn] = json.dumps(body, indent=2, ensure_ascii=False)
        roots.append(f'<RootComponent type="29" id="{{{id_}}}" behavior="0" />')
        wf.append(f'''<Workflow WorkflowId="{{{id_}}}" Name="{X(title)}">
      <JsonFileName>/{fn}</JsonFileName>
      <Type>1</Type>
      <Subprocess>0</Subprocess>
      <Category>5</Category>
      <Mode>0</Mode>
      <Scope>4</Scope>
      <OnDemand>0</OnDemand>
      <TriggerOnCreate>0</TriggerOnCreate>
      <TriggerOnDelete>0</TriggerOnDelete>
      <AsyncAutodelete>0</AsyncAutodelete>
      <SyncWorkflowLogOnFailure>0</SyncWorkflowLogOnFailure>
      <StateCode>0</StateCode>
      <StatusCode>1</StatusCode>
      <RunAs>1</RunAs>
      <IsTransacted>1</IsTransacted>
      <IntroducedVersion>2.0.0.0</IntroducedVersion>
      <IsCustomizable>1</IsCustomizable>
      <BusinessProcessType>0</BusinessProcessType>
      <IsCustomProcessingStepAllowedForOtherPublishers>1</IsCustomProcessingStepAllowedForOtherPublishers>
      <ModernFlowType>0</ModernFlowType>
      <PrimaryEntity>none</PrimaryEntity>
      <LocalizedNames>
        <LocalizedName languagecode="1033" description="{X(title)}" />
      </LocalizedNames>
    </Workflow>''')
    cust = f'''<ImportExportXml xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" OrganizationVersion="9.2.0.0" OrganizationSchemaType="Standard" CRMServerServiceabilityVersion="9.2.0.0">
  <Entities />
  <Roles />
  <Workflows>
    {(chr(10) + "    ").join(wf)}
  </Workflows>
  <FieldSecurityProfiles />
  <Templates />
  <EntityMaps />
  <EntityRelationships />
  <OrganizationSettings />
  <optionsets />
  <CustomControls />
  <EntityDataProviders />
  <connectionreferences>
    <connectionreference connectionreferencelogicalname="{CONNREF}">
      <connectionreferencedisplayname>Solution Analyser scan (Dataverse)</connectionreferencedisplayname>
      <connectorid>{API}</connectorid>
      <iscustomizable>1</iscustomizable>
      <promptingbehavior>0</promptingbehavior>
      <statecode>0</statecode>
      <statuscode>1</statuscode>
    </connectionreference>
  </connectionreferences>
  <Languages>
    <Language>1033</Language>
  </Languages>
</ImportExportXml>
'''
    main = open(os.path.join(out, 'solution', 'solution.xml'), encoding='utf-8-sig').read() if os.path.exists(os.path.join(out, 'solution', 'solution.xml')) else None
    if main is None: raise SystemExit('Build the main solution first')
    import re
    sol = re.sub(r'<RootComponents>.*?</RootComponents>', '<RootComponents>\n      ' + '\n      '.join(roots) + '\n    </RootComponents>', main, flags=re.S)
    sol = re.sub(r'<MissingDependencies>.*?</MissingDependencies>', '<MissingDependencies />', sol, flags=re.S)
    sol = sol.replace('<UniqueName>SolutionAnalyser</UniqueName>', f'<UniqueName>{UNIQUE}</UniqueName>', 1)
    sol = re.sub(r'(<SolutionManifest>.*?<LocalizedName description=")[^"]*', lambda m: m.group(1) + NAME, sol, count=1, flags=re.S)
    sol = re.sub(r'(<Descriptions>\s*<Description description=")[^"]*', lambda m: m.group(1) + 'Scans every environment for the Solution Analyser inventory. Import after Solution Analyser.', sol, count=1, flags=re.S)
    ct = '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/octet-stream" /><Default Extension="json" ContentType="application/octet-stream" /></Types>'
    ET.fromstring(cust.encode()); ET.fromstring(re.sub(r'^\ufeff?<\?xml[^>]*\?>', '', sol).encode())
    zp = os.path.join(out, f"{UNIQUE}_{version.replace('.', '_')}.zip")
    with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', ct); z.writestr('solution.xml', '\ufeff' + sol.lstrip('\ufeff')); z.writestr('customizations.xml', '\ufeff<?xml version="1.0" encoding="utf-8"?>' + cust)
        for n, b in files.items(): z.writestr(n, b)
    return zp
