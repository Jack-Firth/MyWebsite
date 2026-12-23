// End-to-end check of the Inventory page against tools/mock_dataverse.py, which refuses any column, lookup or text length
// the generated solution doesn't have.
//   node tools/e2e_inventory.js <built solution folder or webresources dir> <solution zip> [screenshot dir]
const { spawn } = require('child_process'), path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert');
const { chromium } = require('playwright');
const [web, zip, shots] = process.argv.slice(2), PORT = 8766, ROOT = `http://127.0.0.1:${PORT}`, URL_ = ROOT + '/WebResources/sa_/SolutionAnalyser/Inventory/index.html';
const w = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/Inventory/sample.js'), 'utf8'), w); const S = w.window.InventorySample, C = require('../src/Inventory/core.js');
const sleep = ms => new Promise(r => setTimeout(r, ms)), FV = '@OData.Community.Display.V1.FormattedValue';
/* a scan's short rows, turned back into the system tables they were read from */
function tables(run) {
  const p = run.parts, o = p.org[0];
  return { __org: { EnvironmentId: o.eid, FriendlyName: 'Hydro Dev', Geo: o.geo, OrganizationVersion: o.ver, OrganizationType: 0 },
    solutions: p.solutions.map(s => ({ solutionid: s.id, uniquename: s.u, friendlyname: s.n, version: s.v, ismanaged: s.m, installedon: s.i, modifiedon: s.c, description: s.d, isvisible: true, publisherid: { friendlyname: s.p, uniquename: s.pu } })),
    msdyn_solutioncomponentsummaries: p.components.map((c, i) => ({ msdyn_solutioncomponentsummaryid: C.guid('c', String(i)), msdyn_solutionid: c.s, msdyn_objectid: c.o, msdyn_componenttype: c.t, msdyn_displayname: c.dn, msdyn_componentlogicalname: c.l, msdyn_workflowcategory: c.cat, msdyn_subtype: c.sub, msdyn_description: c.d })),
    msdyn_solutionhistories: p.history.map(h => ({ msdyn_solutionhistoryid: h.id, msdyn_name: h.n, msdyn_solutionversion: h.v, msdyn_operation: h.op, msdyn_suboperation: h.sub, msdyn_status: h.st, msdyn_result: h.ok, msdyn_starttime: h.s, msdyn_endtime: h.e, msdyn_exceptionmessage: h.err })),
    workflows: p.flows.map(f => ({ workflowid: f.id, name: f.n, statecode: f.on ? 1 : 0, category: 5, type: 1, clientdata: f.def, ['_ownerid_value' + FV]: f.own })),
    teams: p.teams.map(t => ({ teamid: t.id, name: t.n, teamtype: t.t, azureactivedirectoryobjectid: t.g })), roles: p.roles.map(r => ({ roleid: r.id, name: r.n, teamroles_association: r.g.map(teamid => ({ teamid })) })),
    systemusers: p.users.map(u => ({ systemuserid: u.id, fullname: u.n, applicationid: u.a, azureactivedirectoryobjectid: u.o, isdisabled: false })),
    deploymentenvironments: p.envs.map(e => ({ deploymentenvironmentid: e.id, name: e.n, environmentid: e.eid, environmenttype: e.t })),
    deploymentstageruns: p.runs.map(r => ({ deploymentstagerunid: r.id, artifactname: r.sol, artifactversion: r.v, operation: r.op, stagerunstatus: r.st, starttime: r.s, endtime: r.e, _targetdeploymentenvironment_value: r.env, ['_createdby_value' + FV]: r.by })) };
}
/* the same rows as the cloud flow leaves them */
function flowRows(run, env) { const out = [], id = C.guid('run', env + run.when), add = (k, d, sc) => out.push({ sa_scanid: C.guid('scan', id + out.length), statecode: 0, sa_run: id, sa_kind: k, sa_scope: sc, sa_data: JSON.stringify(d), _sa_environmentid_value: env, sa_scannedon: run.when }); for (const [k, d] of Object.entries(run.parts)) { if (k !== 'components') add(k, d); else for (const s of new Set(d.map(c => c.s))) add(k, d.filter(c => c.s === s).map(({ s: _, ...c }) => c), s); } add('done', []); return { sa_scans: out }; }
(async () => {
  const srv = spawn('python3', [path.join(__dirname, 'mock_dataverse.py'), path.resolve(web), String(PORT), path.resolve(zip)], { stdio: 'inherit' }); await sleep(1200);
  const seed = b => fetch(ROOT + '/__seed', { method: 'POST', body: JSON.stringify(b) }), dump = async () => (await fetch(ROOT + '/__dump')).json();
  const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), errs = [], writes = []; page.setDefaultTimeout(6000);
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push('console: ' + m.text()); }); page.on('request', r => { if (/PATCH|POST|DELETE/.test(r.method())) writes.push(r.method() + ' ' + r.url().split('/v9.2/')[1] + ' ' + Object.keys(r.postDataJSON() || {}).join()); });
  const idle = async () => { await sleep(400); await page.waitForFunction(() => !document.querySelector('#scan').disabled, null, { timeout: 30000 }); await sleep(500); };
  const n = (db, s) => Object.values(db[s] || {}).filter(r => !r.statecode).length, step = m => console.log('ok  ', m), open = async () => { await page.goto(URL_); await sleep(900); await idle(); };
  let code = 0;
  try {
    const nights = S.NIGHTS.map(f => f()); await seed(tables(nights[0][0])); await open();
    assert.match(await page.innerText('#sheet'), /inventory is empty/); step('empty inventory says what to do');
    await page.click('#sheet [data-act=scan]'); await idle(); let db = await dump();
    assert.equal(n(db, 'sa_solutions'), 3); assert.equal(n(db, 'sa_installations'), 3); assert.equal(n(db, 'sa_securityroles'), 3); assert(n(db, 'sa_components') >= 9); assert.equal(n(db, 'sa_environments'), 4); step('first scan fills Dataverse: ' + Object.keys(db).filter(k => k.startsWith('sa_')).map(k => k + ' ' + n(db, k)).join(', '));
    writes.length = 0; await page.click('#scan'); await idle(); const again = writes.filter(x => !/^PATCH sa_(environments|installations)\(\S+ \w*(seen|scanned|scanrequested)\w*$/.test(x)); assert.deepEqual(again, []); step('a second scan with nothing new writes only scan dates (' + writes.length + ' writes)');
    await page.click('[data-menu=m-add]'); await page.click('#m-add [data-add=sa_environment]'); await page.fill('#nn', 'Hydro Live'); await page.fill('#nu', 'https://hydro.crm11.dynamics.com/main.aspx?x=1'); await page.click('.dlg .pri'); await idle(); db = await dump();
    const live = Object.values(db.sa_environments).find(e => e.sa_name === 'Hydro Live'); assert.equal(live.sa_url, 'https://hydro.crm11.dynamics.com'); assert(live.sa_scanrequestedon); step('an environment added by URL asks the flow to scan it');
    await page.selectOption('#f-sa_type', { label: 'Production' }); await idle();
    for (const night of nights) { await seed(flowRows(night[2], live.sa_environmentid)); await open(); db = await dump(); assert.equal(n(db, 'sa_scans'), 0); }
    assert.equal(Object.values(db.sa_installations).filter(i => i._sa_environmentid_value === live.sa_environmentid && !i.statecode).length, 2); assert.equal(n(db, 'sa_environments'), 4); assert(Object.values(db.sa_deployments).some(d => /failed/.test(d.sa_result || ''))); step('what the flow left is worked in and cleared away');
    const prod = tables(nights[1][0]); await seed(prod); await page.click('#scan'); await idle(); db = await dump(); assert(n(db, 'sa_componentchanges') > 0); const ch = n(db, 'sa_componentchanges'); step(`the next version here: ${ch} component changes`);
    const v1 = S.v1().rows, sets = {}; for (const [k, set] of Object.entries(C.V1_SETS)) { sets[set] = (v1[k] || []).map(r => ({ ...r, [set.slice(0, -1) + 'id']: r[k + 'id'], statecode: 0 })); } await seed(sets);
    await page.click('[data-menu=m-imp]'); await page.click('#m-imp [data-act=v1]'); await idle(); await page.click('.dlg .pri'); await sleep(500); await idle(); db = await dump(); assert.equal(n(db, 'sa_lessons'), 1); assert.equal(n(db, 'sa_solutions'), 4); assert.equal(n(db, 'sa_documents'), 1); step('version 1 records come in');
    await page.click('[data-v=sa_solution]'); await page.click('#sheet tr[data-open]:has-text("Outage Request")'); await page.fill('#f-sa_stakeholder', 'Priya Shah'); await page.press('#f-sa_stakeholder', 'Tab'); await sleep(500); db = await dump(); const s = Object.values(db.sa_solutions).find(x => x.sa_uniquename === 'OutageRequest'); assert.equal(s.sa_stakeholder, 'Priya Shah'); step('edits save');
    await page.click('[data-v=sa_component]'); await page.click('#sheet tr[data-open]:has-text("OR 030 Export outage plan")'); await page.selectOption('#f-sa_environmentid', { label: 'Hydro Live' }); await sleep(400); await page.selectOption('#f-sa_environmentid', ''); await sleep(400); db = await dump(); assert.equal(Object.values(db.sa_components).find(c => c.sa_name === 'OR 030 Export outage plan')._sa_environmentid_value, null); step('a lookup can be set and cleared');
    await page.click('#scan'); await idle(); await open(); await page.click('[data-v=sa_solution]'); assert.match(await page.innerText('#sheet'), /Priya Shah/); step('the edit is still there after another scan and a reload');
    await page.setViewportSize({ width: 1440, height: 420 }); await page.click('[data-v=home]'); await page.click('#sheet tr[data-open]');
    for (const [sel, x] of [['#nav', 100], ['#cv', 700], ['#det', 1250]]) { await page.mouse.move(x, 300); await page.mouse.wheel(0, 9000); await sleep(200); const m = await page.evaluate(q => { const e = document.querySelector(q); return { left: e.scrollHeight - e.clientHeight - e.scrollTop, over: e.getBoundingClientRect().bottom - innerHeight, moved: e.scrollTop }; }, sel); assert(m.moved > 0 && m.left <= 1 && m.over <= 1, sel + ' does not scroll to its end ' + JSON.stringify(m)); }
    await page.setViewportSize({ width: 1440, height: 900 }); step('the lists, the page and the details each scroll to their end');
    if (shots) await page.screenshot({ path: path.join(shots, 'inventory-dataverse.png') });
    const zipRow = { sa_solutionimportid: C.guid('zip', '1'), sa_uniquename: 'OutageRequest', sa_version: '1.1.0.1' }; await seed({ sa_solutionimports: [zipRow] }); await page.click('#scan'); await idle(); db = await dump(); assert(Object.values(db.sa_solutionversions).some(v => v._sa_solutionimportid_value === zipRow.sa_solutionimportid)); step('a zip kept in the hub is linked to its version');
    assert.deepEqual(errs, []); console.log('PASSED');
  } catch (e) { code = 1; console.log('FAILED', e.message, errs, await page.innerText('#busy').catch(() => '')); if (shots) await page.screenshot({ path: path.join(shots, 'inventory-failed.png') }); }
  await browser.close(); srv.kill(); process.exit(code);
})();
