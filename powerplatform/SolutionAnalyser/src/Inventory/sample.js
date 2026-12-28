/* A made-up tenant for the test copy. It is fed through the same scan code as a real environment: each "night" below is
   what a scan of each environment would have read. Nothing here is real. */
(function () {
  'use strict';
  const g = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, E = { dev: g(1), test: g(2), prod: g(3), fdev: g(4), shared: g(5) };
  const day = (n, h) => { const d = new Date(); d.setHours(h || 2, 0, 0, 0); d.setDate(d.getDate() - n); return d.toISOString(); };
  const PUB = { p: 'Hydro Digital', pu: 'hydrodigital' };
  const flow = (trigger, conns, extra, note) => JSON.stringify({ properties: { connectionReferences: Object.fromEntries(conns.map(c => [c, { api: { name: c } }])), definition: { triggers: { T: { type: trigger } }, actions: { Note: { inputs: note || 'v1' }, ...(extra || {}) } } } });
  const mail = { Send: { inputs: { parameters: { 'emailMessage/MailboxAddress': 'outage.requests@example.com' } } } }, site = { Get: { inputs: { parameters: { dataset: 'https://example.sharepoint.com/sites/OutagePlanning' } } } };
  const F = v => [
    { id: g(101), n: 'OR 010 Notify planner of new request', own: 'svc-power-automate', def: flow('OpenApiConnectionWebhook', ['shared_commondataserviceforapps', 'shared_office365'], mail, v >= 2 ? 'v2' : 'v1') },
    { id: g(102), n: 'OR 020 Chase overdue approvals', own: 'svc-power-automate', def: flow('Recurrence', ['shared_commondataserviceforapps', 'shared_teams']) },
    { id: g(103), n: 'OR 030 Export outage plan', own: 'Priya Shah', def: flow('Request', ['shared_commondataserviceforapps', 'shared_sharepointonline'], site) },
    ...(v >= 2 ? [{ id: g(104), n: 'OR 040 Sync isolation dates', own: 'svc-power-automate', def: flow('OpenApiConnectionWebhook', ['shared_commondataserviceforapps']) }] : []),
    { id: g(201), n: 'Lab 010 Import sample results', own: 'svc-power-automate', def: flow('Recurrence', ['shared_commondataserviceforapps', 'shared_sharepointonline'], { Get: { inputs: { parameters: { dataset: 'https://example.sharepoint.com/sites/WaterLab' } } } }) }];
  const c = (o, t, n, more) => ({ o: g(o), t, dn: n, ...(more || {}) });
  const outage = v => [c(11, 80, 'Outage Request', { d: 'Raise, plan and approve outage requests' }), c(12, 300, 'Site Outage Checklist', { d: 'Tablet checklist for the day of the outage' }), c(13, 300, 'Clash finder', { sub: 2 }), c(101, 29, 'OR 010 Notify planner of new request', { cat: 5 }), c(102, 29, 'OR 020 Chase overdue approvals', { cat: 5 }), c(103, 29, 'OR 030 Export outage plan', { cat: 5 }), c(14, 1, 'Outage Request'), c(15, 1, 'Outage Window'), c(16, 1, 'Approval'), c(17, 20, 'Outage Planner'), c(18, 20, 'Outage Approver'), c(19, 380, 'Outage mailbox address'), c(20, 10112, 'Dataverse connection', { l: 'connectionreference' }),
    ...(v >= 2 ? [c(104, 29, 'OR 040 Sync isolation dates', { cat: 5 }), c(21, 1, 'Isolation')] : [])];
  const lab = v => [c(31, 300, 'Water Lab Results', { d: 'Enter and check lab results' }), c(201, 29, 'Lab 010 Import sample results', { cat: 5 }), c(32, 1, 'Sample'), c(33, 20, 'Lab Technician'), ...(v >= 2 ? [c(34, 10029, 'Lab trends', { l: 'powerbireport' })] : [])];
  const tools = [c(41, 300, 'Header and navigation', { sub: 1 }), c(42, 61, 'hd_/icons/logo.svg')];
  const S = { out: { u: 'OutageRequest', n: 'Outage Request', d: 'Request, plan and approve outages at hydro stations' }, lab: { u: 'WaterLabResults', n: 'Water Lab Results' }, tool: { u: 'HydroSharedComponents', n: 'Hydro Shared Components' } };
  const sol = (k, env, v, man, when) => ({ id: g({ out: 500, lab: 510, tool: 520 }[k] + env), ...S[k], ...PUB, v, m: man, i: when, c: when });
  const roles = [{ id: g(17), n: 'Outage Planner', g: [g(61)] }, { id: g(18), n: 'Outage Approver', g: [g(62)] }, { id: g(33), n: 'Lab Technician', g: [g(63)] }], teams = [{ id: g(61), n: 'SG-Outage-Planners', t: 2, g: g(71) }, { id: g(62), n: 'SG-Outage-Approvers', t: 2, g: g(72) }, { id: g(63), n: 'Water Lab team', t: 3, g: g(73) }], users = [{ id: g(81), n: 'Azure DevOps deployment', a: g(82), o: g(83) }];
  const hist = (id, n, v, when, sub, ok, err) => ({ id: g(id), n, v, op: 0, sub, st: 1, ok: ok !== false, s: when, e: when, err });
  function run(env, when, sols, more) { // sols: [key, version, managed, installed, component stage]
    const parts = { org: [{ eid: g(900 + +env.slice(-1)), geo: 'EMEA', ver: '9.2.26121.180', type: '0', url: { [E.dev]: 'https://hydro-dev.crm11.dynamics.com', [E.test]: 'https://hydro-test.crm11.dynamics.com', [E.prod]: 'https://hydro.crm11.dynamics.com' }[env] }], solutions: [], components: [], roles, teams, users, flows: F(sols[0][4]).map(f => ({ ...f, on: !(env === E.prod && f.id === g(103)) })), history: [], ...(more || {}) };
    for (const [k, v, m, w, st] of sols) { const s = sol(k, +env.slice(-1), v, m, w); parts.solutions.push(s); for (const x of { out: outage, lab, tool: () => tools }[k](st)) parts.components.push({ ...x, s: s.id }); }
    return { env, when, parts, failed: [] };
  }
  const H1 = { test: [hist(601, 'OutageRequest', '1.0.0.3', day(40, 10), 1), hist(602, 'WaterLabResults', '1.1.0.0', day(33, 11), 1), hist(603, 'OutageRequest', '1.0.0.4', day(12, 9), 2)], prod: [hist(611, 'OutageRequest', '1.0.0.3', day(30, 14), 1), hist(612, 'WaterLabResults', '1.1.0.0', day(26, 15), 1)] };
  const H2 = { test: [...H1.test, hist(604, 'OutageRequest', '1.1.0.0', day(2, 10), 2)], prod: [...H1.prod, hist(613, 'WaterLabResults', '1.2.0.0', day(1, 16), 2, false, 'The import of solution WaterLabResults failed. A connection reference has no connection.')] };
  const PIPE = { envs: [{ id: g(91), eid: g(901), n: 'Hydro Dev', t: 200000000 }, { id: g(92), eid: g(902), n: 'Hydro Test', t: 200000001 }, { id: g(93), eid: g(903), n: 'Hydro Production', t: 200000001 }, { id: g(94), eid: g(904), n: 'Finance Dev', t: 200000000 }], runs: [{ id: g(95), sol: 'OutageRequest', v: '1.1.0.0', op: 200000202, st: 200000002, s: day(2, 10), e: day(2, 10), env: g(92), by: 'Priya Shah' }] };
  const dev = (d, a, b) => run(E.dev, day(d), [['out', a, false, day(120), a === '1.0.0.4' ? 1 : 2], ['lab', b, false, day(90), b === '1.1.0.0' ? 1 : 2], ['tool', '1.0.0.0', false, day(150), 1]], PIPE);
  const NIGHTS = [
    () => [dev(5, '1.0.0.4', '1.1.0.0'), run(E.test, day(5), [['out', '1.0.0.4', true, day(12, 9), 1], ['lab', '1.1.0.0', true, day(33, 11), 1]], { history: H1.test }), run(E.prod, day(5), [['out', '1.0.0.3', true, day(30, 14), 1], ['lab', '1.1.0.0', true, day(26, 15), 1]], { history: H1.prod })],
    () => [dev(0, '1.1.0.1', '1.2.0.0'), run(E.test, day(0), [['out', '1.1.0.0', true, day(2, 10), 2], ['lab', '1.1.0.0', true, day(33, 11), 1]], { history: H2.test }), run(E.prod, day(0), [['out', '1.0.0.3', true, day(30, 14), 1], ['lab', '1.1.0.0', true, day(26, 15), 1]], { history: H2.prod })]];
  function start(C, reg, own) {
    const add = (id, n, t, url) => reg.sa_environment.set(id, { id, sa_name: n, sa_url: url, sa_type: t }); add(E.dev, 'Hydro Dev', C.DEV, 'https://hydro-dev.crm11.dynamics.com'); add(E.test, 'Hydro Test', C.TEST, 'https://hydro-test.crm11.dynamics.com'); add(E.prod, 'Hydro Production', C.PROD, 'https://hydro.crm11.dynamics.com');
    for (const n of NIGHTS) for (const r of n()) C.processRun(reg, r);
    if (!own) others(C, reg);
    for (const s of reg.sa_solution.values()) if (s.sa_uniquename === 'OutageRequest') s.sa_stakeholder = 'Priya Shah, Hydro Planning';
  }
  /* an environment shared with other teams: most of what is in it is theirs */
  const THEIRS = [['LeaveRequests', 'Leave Requests', 'HR Systems', '2.4.0.1'], ['OnboardingHub', 'Onboarding Hub', 'HR Systems', '1.8.0.0'], ['ExpenseApprovals', 'Expense Approvals', 'Group Finance', '3.0.2.0'], ['SupplierPortal', 'Supplier Portal', 'Group Finance', '1.0.0.9']];
  function shared(when) {
    const solutions = [...THEIRS.map(([u, n, p, v], i) => ({ id: g(540 + i), u, n, p, pu: p.replace(/ /g, '').toLowerCase(), v, m: true, i: day(200), c: day(20 + i) })), { id: g(550), ...S.lab, ...PUB, v: '1.0.0.0', m: true, i: day(300), c: day(300) }];
    const components = THEIRS.flatMap(([, n], i) => [{ ...c(801 + i * 10, 300, n), s: g(540 + i) }, { ...c(802 + i * 10, 1, n.split(' ')[0]), s: g(540 + i) }, { ...c(803 + i * 10, 20, n + ' User'), s: g(540 + i) }]).concat([{ ...c(31, 300, 'Water Lab Results'), s: g(550) }]);
    return { env: E.shared, when, failed: [], parts: { org: [{ eid: g(905), geo: 'EMEA', ver: '9.2.26121.180', type: '0', url: 'https://group-shared.crm11.dynamics.com' }], solutions, components, history: [], flows: [], users: [], teams: [{ id: g(65), n: 'HR Systems team', t: 3, g: g(75) }], roles: THEIRS.map(([, n], i) => ({ id: g(803 + i * 10), n: n + ' User', g: [] })) } };
  }
  function others(C, reg) { reg.sa_environment.set(E.shared, { id: E.shared, sa_name: 'Group Shared', sa_url: 'https://group-shared.crm11.dynamics.com', sa_type: C.PROD }); C.processRun(reg, shared(day(0))); }
  /* what "Scan" finds in the test copy: the first time, version 1.1.0.0 of Outage Request has reached Production */
  function tonight(C, reg) {
    const now = new Date().toISOString(), up = { ...hist(620, 'OutageRequest', '1.1.0.0', new Date(Date.now() - 6e5).toISOString(), 2) }; const runs = [dev(0, '1.1.0.1', '1.2.0.0'), run(E.test, now, [['out', '1.1.0.0', true, day(2, 10), 2], ['lab', '1.1.0.0', true, day(33, 11), 1]], { history: H2.test }), run(E.prod, now, [['out', '1.1.0.0', true, up.s, 2], ['lab', '1.1.0.0', true, day(26, 15), 1]], { history: [...H2.prod, up] })];
    runs[0].when = now; if (reg.sa_environment.has(E.shared)) runs.push(shared(now)); const relevant = C.scope(reg); const t = { deployments: 0, changes: 0, notes: 0 }; for (const r of runs) { if (!relevant.env(r.env)) continue; const x = C.processRun(reg, r); for (const k in t) t[k] += x.stats[k]; } return t;
  }
  const P = 999990000;
  /* a few version 1 records, some about things the scan already found */
  function v1() {
    const rows = { isi_environment: [{ isi_environmentid: g(701), isi_name: 'Hydro Production', isi_environmenttype: P + 2, isi_environmentpurpose: 'Live hydro apps', isi_environmentowner: 'Marta Lind', isi_environmentsecuritygroup: 'SG-Hydro-Prod-Users' }],
      isi_solution: [{ isi_solutionid: g(711), isi_name: 'Water Lab Results', isi_solutionpurpose: 'Record and report drinking water lab results', isi_keystakeholder: 'Tom Reed', _isi_relateddeploymentenvironment_value: g(701) }, { isi_solutionid: g(712), isi_name: 'Contractor Timesheets', isi_solutionpurpose: 'Being replaced in the spring', isi_keystakeholder: 'Marta Lind' }],
      isi_lessonslearned: [{ isi_lessonslearnedid: g(721), isi_title: 'Set connection references before importing', isi_description: 'The first production import failed because a connection reference was empty.', isi_bestpractice: 'Fill in deployment settings for every target environment.', _isi_relatedsolution_value: g(711) }],
      isi_relateddocuments: [{ isi_relateddocumentsid: g(731), isi_name: 'Water lab support guide', isi_link: 'https://example.sharepoint.com/sites/WaterLab/Support.docx', _isi_relatedsolution_value: g(711) }],
      isi_sharedmailboxes: [{ isi_sharedmailboxesid: g(741), isi_name: 'Outage requests', isi_email: 'outage.requests@example.com', isi_mailboxowner: 'Priya Shah' }] };
    return { rows, count: Object.values(rows).reduce((n, r) => n + r.length, 0) };
  }
  /* the zip an export of one of the example solutions would give, small but real enough for every app to open */
  async function zip(p) {
    const Suite = window.Suite, root = document.querySelector('script[src*="sa-pull.js"]').src.replace(/shared\/sa-pull\.js.*$/, ''), sx = (prefix, pub) => `<?xml version="1.0" encoding="utf-8"?><ImportExportXml version="9.2" languagecode="1033"><SolutionManifest><UniqueName>${p.u}</UniqueName><LocalizedNames><LocalizedName description="${p.n}" languagecode="1033" /></LocalizedNames><Version>${p.v}</Version><Managed>0</Managed><Publisher><UniqueName>${pub}</UniqueName><CustomizationPrefix>${prefix}</CustomizationPrefix></Publisher></SolutionManifest></ImportExportXml>`;
    if (p.u === 'OutageRequest') { /* the hub's own sample solution, under this name and version */
      if (!window.ForgeSample) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = root + 'Forge/sample.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
      const z = await Suite.readZip(await window.ForgeSample.zip(Suite)), files = []; for (const n of z.names) files.push([n, n === 'solution.xml' ? sx('rdp', 'hydrodigital') : await z.text(n)]); return (await Suite.zip(files)).arrayBuffer();
    }
    const T = p.u === 'WaterLabResults' ? [['hd_sample', 'Sample', [['hd_name', 'Reference', 'nvarchar'], ['hd_takenon', 'Taken on', 'datetime'], ['hd_siteid', 'Site', 'lookup']]], ['hd_result', 'Result', [['hd_name', 'Test', 'nvarchar'], ['hd_value', 'Value', 'decimal'], ['hd_sampleid', 'Sample', 'lookup']]], ['hd_site', 'Site', [['hd_name', 'Name', 'nvarchar']]]] : [], loc = d => `<LocalizedNames><LocalizedName description="${d}" languagecode="1033" /></LocalizedNames>`, id = g(201), dv = (operationId, parameters, runAfter) => ({ type: 'OpenApiConnection', inputs: { host: { connectionName: 'shared_commondataserviceforapps', operationId, apiId: '/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps' }, parameters }, runAfter });
    const cust = `<?xml version="1.0" encoding="utf-8"?><ImportExportXml><Entities>${T.map(([n, d, cs]) => `<Entity><Name LocalizedName="${d}">${n}</Name><EntityInfo><entity Name="${n}">${loc(d)}<EntitySetName>${n}s</EntitySetName><attributes>${cs.map(([k, l, t]) => `<attribute PhysicalName="${k}"><Type>${t}</Type><LogicalName>${k}</LogicalName><displaynames><displayname description="${l}" languagecode="1033" /></displaynames></attribute>`).join('')}</attributes></entity></EntityInfo></Entity>`).join('')}</Entities><Workflows>${T.length ? `<Workflow WorkflowId="{${id}}" Name="Lab 010 Import sample results"><JsonFileName>/Workflows/Lab010-${id}.json</JsonFileName><Type>1</Type><Category>5</Category><StateCode>1</StateCode></Workflow>` : ''}</Workflows><EntityRelationships>${T.length ? [['hd_result', 'hd_sample', 'hd_sampleid'], ['hd_sample', 'hd_site', 'hd_siteid']].map(([m, o, k]) => `<EntityRelationship Name="${o}_${m}"><EntityRelationshipType>OneToMany</EntityRelationshipType><ReferencingEntityName>${m}</ReferencingEntityName><ReferencedEntityName>${o}</ReferencedEntityName><ReferencingAttributeName>${k}</ReferencingAttributeName></EntityRelationship>`).join('') : ''}</EntityRelationships><Languages><Language>1033</Language></Languages></ImportExportXml>`;
    const def = { properties: { connectionReferences: { shared_commondataserviceforapps: { api: { name: 'shared_commondataserviceforapps' } } }, definition: { triggers: { Every_morning: { type: 'Recurrence', recurrence: { frequency: 'Day', interval: 1 } } }, actions: { List_samples: dv('ListRecords', { entityName: 'hd_samples', $select: 'hd_name,hd_takenon' }, {}), Add_a_result: dv('CreateRecord', { entityName: 'hd_results', 'item/hd_name': 'pH', 'item/hd_value': 7 }, { List_samples: ['Succeeded'] }) } } } };
    return (await Suite.zip([['solution.xml', sx('hd', 'hydrodigital')], ['customizations.xml', cust], ...(T.length ? [[`Workflows/Lab010-${id}.json`, JSON.stringify(def)]] : [])])).arrayBuffer();
  }
  window.InventorySample = { zip, start, others, shared, tonight, v1, NIGHTS, E };
})();
