/* Where the Inventory page's rows live, and how it reads the environment it runs in.
   In Dataverse: the sa_ tables through the Web API. In the test copy: this browser, starting from a made-up tenant. */
(function () {
  'use strict';
  const C = window.InventoryCore, inDV = !!(window.SAStore && window.SAStore.mode === 'dataverse');
  const API = (window.SA_API_BASE || location.origin) + '/api/data/v9.2/';
  /* rows are written parents first, so a lookup never points at a row that isn't there yet */
  const ORDER = ['sa_environment', 'sa_solution', 'sa_installation', 'sa_component', 'sa_solutionversion', 'sa_deployment', 'sa_componentchange', 'sa_releasenote', 'sa_securitygroup', 'sa_securityrole', 'sa_serviceaccount', 'sa_sharedmailbox', 'sa_document', 'sa_lesson', 'sa_usefullink'];
  const MAX = { sa_name: 400, sa_link: 850, sa_linkprod: 850, sa_url: 200, sa_bestpractice: 20000, sa_connectors: 850, sa_result: 100000, sa_details: 100000, sa_body: 1048576, sa_components: 1048576, sa_componentowner: 300, sa_publisher: 200, sa_uniquename: 200, sa_version: 50, sa_componentname: 400, sa_deployedbyname: 200, sa_stakeholder: 200, sa_email: 400, sa_mailboxowner: 400, sa_adminsecuritygroup: 850, sa_skipsolutions: 100000 };
  const cut = (k, v) => (typeof v === 'string' ? v.slice(0, MAX[k] || 4000) : v);
  const H = { Accept: 'application/json', 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0' };
  async function req(method, path, body, extra) {
    for (let n = 0; ; n++) {
      const r = await fetch(path.startsWith('http') ? path : API + path, { method, headers: { ...H, ...(extra || {}) }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
      if (r.status === 429 && n < 5) { await new Promise(f => setTimeout(f, 1000 * (+r.headers.get('Retry-After') || 2 ** n))); continue; }
      if (!r.ok) { let m = await r.text(); try { m = JSON.parse(m).error.message; } catch (e) {} const x = new Error(String(m).slice(0, 300)); x.status = r.status; throw x; }
      return r.status === 204 ? null : r.json();
    }
  }
  async function all(path) { const out = []; let u = path; while (u) { const j = await req('GET', u, null, { Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue",odata.maxpagesize=1000' }); out.push(...(j.value || [])); u = j['@odata.nextLink']; } return out; }
  async function pool(list, n, fn) { const q = list.slice(); let err = null; await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length && !err) { try { await fn(q.shift()); } catch (e) { err = err || e; } } })); if (err) throw err; }
  const fmt = (r, k) => r[k + '@OData.Community.Display.V1.FormattedValue'] || '';

  /* ---------- Dataverse ---------- */
  const DV = {
    mode: 'dataverse',
    async load(progress) {
      const reg = C.newReg(); let n = 0;
      await pool(Object.values(C.TABLES), 5, async t => {
        const lk = Object.keys(t.lk);
        for (const r of await all(`${t.set}?$select=${[t.key + 'id', 'statecode', ...t.cols, ...lk.map(k => `_${k}_value`)].join(',')}`)) {
          const x = { id: r[t.key + 'id'], statecode: r.statecode || 0 }; for (const k of t.cols) if (r[k] != null) x[k] = r[k]; for (const k of lk) if (r[`_${k}_value`]) x[k] = r[`_${k}_value`]; reg[t.key].set(x.id, x);
        }
        if (progress) progress(++n, Object.keys(C.TABLES).length);
      });
      return reg;
    },
    async save(ops, progress) {
      let done = 0;
      for (const t of ORDER) {
        const T = C.TABLES[t];
        await pool(ops.filter(o => o.t === t), 8, async o => {
          const b = {}, state = {};
          for (const [k, v] of Object.entries(o.fields)) {
            if (k === 'statecode' || k === 'statuscode') { state[k] = v; continue; }
            if (T.lk[k]) { if (v) b[k + '@odata.bind'] = `/${T.lk[k]}s(${v})`; else if (!o.isNew) b[k + '@odata.bind'] = null; } else if (v != null || !o.isNew) b[k] = cut(k, v ?? null);
          }
          /* PATCH with our own row ID adds the row if it isn't there, so the same scan twice makes no doubles */
          const path = `${T.set}(${o.id})`; if (Object.keys(b).length) await req('PATCH', path, b); if (Object.keys(state).length && !(o.isNew && state.statecode === 0)) await req('PATCH', path, state);
          if (progress) progress(++done, ops.length);
        });
      }
    },
    async imported() { const j = await req('GET', "solutions?$select=version&$filter=uniquename eq 'SolutionAnalyser'"); return (j.value[0] || {}).version; },
    async waiting() { // scan results left by the cloud flow
      const head = await all(`sa_scans?$select=sa_scanid,sa_run,sa_kind&$filter=sa_kind eq 'done' and statecode eq 0`); const runs = [];
      for (const h of head) { const rs = await all(`sa_scans?$select=sa_scanid,sa_run,sa_kind,sa_scope,sa_scannedon,sa_data,_sa_environmentid_value&$filter=sa_run eq '${h.sa_run.replace(/'/g, "''")}'`);
        runs.push(...C.assemble(rs.map(r => ({ id: r.sa_scanid, ...r, sa_environmentid: r._sa_environmentid_value })))); }
      return runs.sort((a, b) => Date.parse(a.when) - Date.parse(b.when));
    },
    async drop(run) { /* the "done" row goes last, so a half-removed run is picked up again */ const del = id => req('DELETE', `sa_scans(${id})`).catch(e => { if (e.status !== 404) throw e; }); await pool(run.rows.filter(id => id !== run.last), 8, del); await del(run.last); },
    async v1() { const out = {}; let any = 0; for (const [k, set] of Object.entries(C.V1_SETS)) { try { out[k] = await all(set); any += out[k].length; } catch (e) { if (e.status !== 404 && !/not found for the segment/i.test(e.message)) throw e; } } return Object.keys(out).length ? { rows: out, count: any } : null; },
    async zipRows() { return all('sa_solutionimports?$select=sa_solutionimportid,sa_uniquename,sa_version'); },
    async linkZips(reg) { for (const z of await DV.zipRows()) { const id = C.guid('sa_solutionversion', z.sa_uniquename + '|' + z.sa_version), v = reg.sa_solutionversion.get(id); if (v && !v.sa_solutionimportid) { await req('PATCH', `sa_solutionversions(${id})`, { 'sa_solutionimportid@odata.bind': `/sa_solutionimports(${z.sa_solutionimportid})` }); v.sa_solutionimportid = z.sa_solutionimportid; } } },
    /* reads the environment this page is in, in the same shape the cloud flow leaves */
    async scanHere(say, wanted) {
      const parts = {}, failed = []; const step = async (kind, label, fn) => { say(label); try { parts[kind] = await fn(); } catch (e) { console.warn('Inventory scan:', kind, e); failed.push(kind); } };
      await step('org', 'Reading the environment', async () => { const d = (await req('GET', "RetrieveCurrentOrganization(AccessType=Microsoft.Dynamics.CRM.EndpointAccessType'Default')")).Detail; return [{ eid: d.EnvironmentId, n: d.FriendlyName, geo: d.Geo, ver: d.OrganizationVersion, type: String(d.OrganizationType), url: location.origin }]; });
      await step('solutions', 'Reading solutions', async () => (await all('solutions?$select=solutionid,uniquename,friendlyname,version,ismanaged,installedon,modifiedon,description&$expand=publisherid($select=uniquename,friendlyname)&$filter=isvisible eq true')).map(s => ({ id: s.solutionid, u: s.uniquename, n: s.friendlyname, v: s.version, m: s.ismanaged, i: s.installedon, c: s.modifiedon, d: s.description, p: (s.publisherid || {}).friendlyname, pu: (s.publisherid || {}).uniquename })));
      if (failed.includes('solutions')) throw new Error('Couldn’t read the solutions here. You need the System Administrator or System Customizer role to scan.');
      const mine = parts.solutions.filter(C.isOurs).filter(wanted(parts)); parts.components = []; let n = 0;
      await pool(mine, 4, async s => { try { const sel = 'msdyn_objectid,msdyn_componenttype,msdyn_componenttypename,msdyn_name,msdyn_displayname,msdyn_componentlogicalname,msdyn_workflowcategory,msdyn_subtype,msdyn_description,msdyn_owner,msdyn_statusname';
        parts.components.push(...(await all(`msdyn_solutioncomponentsummaries?$select=${sel}&$filter=(msdyn_solutionid eq ${s.id})`)).map(c => ({ s: s.id, o: c.msdyn_objectid, t: c.msdyn_componenttype, tn: c.msdyn_componenttypename, n: c.msdyn_name, dn: c.msdyn_displayname, l: c.msdyn_componentlogicalname, cat: c.msdyn_workflowcategory, sub: c.msdyn_subtype, d: c.msdyn_description, own: c.msdyn_owner, st: c.msdyn_statusname }))); } catch (e) { console.warn(e); failed.push('components:' + s.id.toLowerCase()); } say(`Reading components, ${++n} of ${mine.length} solutions`); });
      await step('history', 'Reading deployments', async () => (await all('msdyn_solutionhistories?$select=msdyn_name,msdyn_solutionversion,msdyn_operation,msdyn_suboperation,msdyn_status,msdyn_result,msdyn_starttime,msdyn_endtime,msdyn_ispatch,msdyn_exceptionmessage')).filter(h => h.msdyn_operation === 0 || h.msdyn_operation === 1).map(h => ({ id: h.msdyn_solutionhistoryid, n: h.msdyn_name, v: h.msdyn_solutionversion, op: h.msdyn_operation, sub: h.msdyn_suboperation, st: h.msdyn_status, ok: h.msdyn_result, s: h.msdyn_starttime, e: h.msdyn_endtime, patch: h.msdyn_ispatch, err: h.msdyn_exceptionmessage })));
      await step('flows', 'Reading cloud flows', async () => (await all('workflows?$select=workflowid,name,statecode,clientdata,description,modifiedon,_ownerid_value&$filter=category eq 5 and type eq 1')).map(f => ({ id: f.workflowid, n: f.name, on: f.statecode === 1, own: fmt(f, '_ownerid_value'), d: f.description, def: f.clientdata, mod: f.modifiedon })));
      await step('teams', 'Reading security groups', async () => (await all('teams?$select=teamid,name,description,teamtype,azureactivedirectoryobjectid&$filter=teamtype eq 2 or teamtype eq 3')).map(t => ({ id: t.teamid, n: t.name, d: t.description, t: t.teamtype, g: t.azureactivedirectoryobjectid })));
      await step('roles', 'Reading security roles', async () => (await all('roles?$select=roleid,name&$filter=_parentroleid_value eq null&$expand=teamroles_association($select=teamid)')).map(r => ({ id: r.roleid, n: r.name, g: (r.teamroles_association || []).map(t => t.teamid) })));
      await step('users', 'Reading service accounts', async () => (await all('systemusers?$select=fullname,internalemailaddress,applicationid,azureactivedirectoryobjectid&$filter=applicationid ne null and isdisabled eq false')).map(u => ({ id: u.systemuserid, n: u.fullname, e: u.internalemailaddress, a: u.applicationid, o: u.azureactivedirectoryobjectid })));
      /* only a Pipelines host has these two tables, so not having them isn't a problem */
      try { say('Reading pipelines'); parts.envs = (await all('deploymentenvironments?$select=name,environmentid,environmenttype')).map(e => ({ id: e.deploymentenvironmentid, eid: e.environmentid, n: e.name, t: e.environmenttype }));
        parts.runs = (await all('deploymentstageruns?$select=artifactname,artifactversion,operation,stagerunstatus,starttime,endtime,errormessage,_targetdeploymentenvironment_value,_createdby_value')).map(r => ({ id: r.deploymentstagerunid, sol: r.artifactname, v: r.artifactversion, op: r.operation, st: r.stagerunstatus, s: r.starttime, e: r.endtime, err: r.errormessage, env: r._targetdeploymentenvironment_value, by: fmt(r, '_createdby_value') })); } catch (e) {}
      return { when: new Date().toISOString(), parts, failed };
    }
  };

  /* ---------- pulling relevant solutions into the apps (shared/sa-pull.js) ---------- */
  const some = async (reg, t, cols) => { const T = C.TABLES[t], lk = Object.keys(T.lk); for (const r of await all(`${T.set}?$select=${[t + 'id', 'statecode', ...cols, ...lk.map(k => `_${k}_value`)].join(',')}`)) { const x = { id: r[t + 'id'], statecode: r.statecode || 0 }; for (const k of cols) if (r[k] != null) x[k] = r[k]; for (const k of lk) if (r[`_${k}_value`]) x[k] = r[`_${k}_value`]; reg[t].set(x.id, x); } };
  /* a kept solution counts only when every part of its zip is there: leaving the page can cut a save short */
  async function kept() {
    const [zs, ns] = await Promise.all([all('sa_solutionimports?$select=sa_solutionimportid,sa_itemkey,sa_version'), all("annotations?$select=_objectid_value,filename,subject&$filter=objecttypecode eq 'sa_solutionimport' and startswith(filename,'value.part')")]);
    const n = new Map(); for (const a of ns) { const of = +(/ of (\d+)\)$/.exec(a.subject || '') || [])[1] || 1, x = n.get(a._objectid_value) || { got: 0, of }; x.got++; n.set(a._objectid_value, x); }
    /* an admin sees everyone's copies: the newest counts */
    const out = new Map(); for (const z of zs) { const x = n.get(z.sa_solutionimportid), k = lc(z.sa_itemkey); if (z.sa_version && x && x.got >= x.of && !(out.has(k) && C.cmpVer(out.get(k), z.sa_version) >= 0)) out.set(k, z.sa_version); } return out;
  }
  const FETCH = 'Solution Analyser - Fetch a solution';
  /* the flow notes the failed step as it was; people want the sentence in it */
  const reason = s => { const m = [...String(s || '').matchAll(/\\*"message\\*"\s*:\s*\\*"(.*?)\\*"\s*[,}]/g)].map(x => x[1].replace(/\\+/g, '')).filter(x => x && !/^An action failed/.test(x)), step = (/"name"\s*:\s*"(\w+)"/.exec(s) || [])[1]; return 'the export failed' + (m[0] ? `: ${m[0].slice(0, 300)}` : step ? ` at the step “${step.replace(/_/g, ' ')}”. Look at the run history of “${FETCH}”` : ''); };
  const lc = s => String(s ?? '').toLowerCase(), bytes = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }, wait = ms => new Promise(r => setTimeout(r, ms));
  DV.pull = {
    kept,
    async look() {
      const reg = C.newReg(); const [held, live, raw] = await Promise.all([kept(), all('solutions?$select=uniquename,version&$filter=ismanaged eq false and isvisible eq true'), all("sa_scans?$select=sa_scanid,sa_run,sa_kind,sa_scope,sa_count,sa_status,sa_scannedon,sa_data&$filter=(sa_kind eq 'zipdone' or sa_kind eq 'zipfail' or sa_kind eq 'zipask') and statecode eq 0"),
        some(reg, 'sa_environment', ['sa_name', 'sa_url', 'sa_solutionscope']), some(reg, 'sa_solution', ['sa_name', 'sa_uniquename', 'sa_relevance']), some(reg, 'sa_installation', ['sa_version', 'sa_packagetype', 'sa_relevance'])]);
      const here = C.rows(reg, 'sa_environment').find(e => C.host(e.sa_url) === location.host), waiting = new Map(), failed = new Map(), asked = new Map(), old = [];
      for (const r of raw) { const [u, v] = String(r.sa_scope || '').split('|'), k = lc(u), x = { v, run: r.sa_run, id: r.sa_scanid, n: r.sa_count, when: r.sa_scannedon, why: r.sa_kind === 'zipfail' ? reason(r.sa_data) : '', begun: r.sa_status === C.O(1) }, m = r.sa_kind === 'zipdone' ? waiting : r.sa_kind === 'zipfail' ? failed : asked, was = m.get(k), newer = !was || C.cmpVer(v, was.v) > 0 || (v === was.v && String(x.when) > String(was.when)); if (was) old.push(newer ? was : x); if (newer) m.set(k, x); }
      return { reg, here: here && here.id, live: new Map(live.map(s => [lc(s.uniquename), s.version])), held, waiting, failed, asked, old };
    },
    /* the background export: a large solution takes longer than one call may */
    async file(p) {
      const j = await req('POST', 'ExportSolutionAsync', { SolutionName: p.u, Managed: false }); let o = {};
      for (let n = 0; n < 300 && o.statecode !== 3; n++) { await wait(n < 5 ? 1000 : 3000); o = await req('GET', `asyncoperations(${j.AsyncOperationId})?$select=statecode,statuscode,message`); }
      if (o.statecode !== 3) throw new Error('The export is taking too long'); if (o.statuscode !== 30) throw new Error('The export failed' + (o.message ? ': ' + String(o.message).slice(0, 200) : ''));
      const f = (await req('POST', 'DownloadSolutionExportData', { ExportJobId: j.ExportJobId })).ExportSolutionFile; if (!f) throw new Error('The export came back empty'); return bytes(f);
    },
    async left(w) { // the parts of one zip left by the flow
      const rs = (await all(`sa_scans?$select=sa_scanid,sa_count,sa_data&$filter=sa_run eq '${w.run}' and sa_kind eq 'zip'`)).sort((a, b) => a.sa_count - b.sa_count); if (rs.length !== w.n) throw new Error('Part of the export is missing'); return bytes(rs.map(r => r.sa_data).join(''));
    },
    async drop(w) { /* the flow removes its own question; one it never got to is removed here later */ const rs = await all(`sa_scans?$select=sa_scanid&$filter=sa_run eq '${w.run}' and sa_kind ne 'zipask'`); await DV.drop({ rows: rs.map(r => r.sa_scanid), last: w.id }); },
    /* the flow that fetches one solution from another environment: 'on', 'off' or 'missing'. Null when this person may not look */
    async flow() { try { const f = await all(`workflows?$select=workflowid,statecode&$filter=category eq 5 and type eq 1 and name eq '${FETCH}'`); return !f.length ? 'missing' : f.some(x => x.statecode === 1) ? 'on' : 'off'; } catch (e) { return null; } },
    async ask(p) { const run = C.guid('zipask', p.key + '|' + p.v + '|' + Date.now() + Math.random()); await req('POST', 'sa_scans', { sa_name: `zipask for ${p.u}`.slice(0, 400), sa_run: run, sa_kind: 'zipask', sa_scope: `${p.u}|${p.v}`, sa_count: 0, sa_status: C.O(0), sa_scannedon: new Date().toISOString(), sa_data: '[]', 'sa_environmentid@odata.bind': `/sa_environments(${p.env})` }); },
    /* how the questions stand: what is still open, and whether an answer has come */
    async asked() { return (await all("sa_scans?$select=sa_kind,sa_scope,sa_status&$filter=(sa_kind eq 'zipdone' or sa_kind eq 'zipfail' or sa_kind eq 'zipask') and statecode eq 0")).map(r => ({ kind: r.sa_kind, scope: lc(r.sa_scope), begun: r.sa_status === C.O(1) })); }
  };

  /* ---------- test copy ---------- */
  const KEY = 'sa.inventory.v1';
  const TEST = {
    mode: 'test',
    /* the example starts with a choice made: the other teams' solutions in Group Shared aren't relevant */
    preset(reg) { if (C.chosenYet(reg)) return; const theirs = i => /^(HR Systems|Group Finance)$/.test((reg.sa_solution.get(i.sa_solutionid) || {}).sa_publisher); C.choose(reg, { cells: new Map(C.rows(reg, 'sa_installation').map(i => [i.id, !theirs(i)])) }); },
    peek() { let j = null; try { j = JSON.parse(localStorage.getItem(KEY)); } catch (e) {} if (!j || !(j.v >= 3)) return null; const reg = C.newReg(); for (const [t, rs] of Object.entries(j.reg)) if (reg[t]) for (const r of rs) reg[t].set(r.id, r); return reg; },
    async load() {
      let j = null; try { j = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
      const reg = C.newReg(); if (j && j.v >= 1) { for (const [t, rs] of Object.entries(j.reg)) if (reg[t]) for (const r of rs) reg[t].set(r.id, r); TEST.next = j.next; TEST.v1done = j.v1done; TEST.reg = reg; if (j.v < 2) window.InventorySample.others(C, reg); if (j.v < 3) { TEST.preset(reg); TEST.write(); } return reg; }
      window.InventorySample.start(C, reg); TEST.preset(reg); TEST.next = 0; TEST.reg = reg; TEST.write(); return reg;
    },
    write() { try { localStorage.setItem(KEY, JSON.stringify({ v: 3, next: TEST.next, v1done: TEST.v1done, reg: Object.fromEntries(Object.entries(TEST.reg).map(([t, m]) => [t, [...m.values()]])) })); } catch (e) { console.warn(e); } },
    async save() { TEST.write(); }, async waiting() { return []; }, async imported() { return ''; }, async drop() {}, async linkZips() {},
    async v1() { return TEST.v1done ? null : window.InventorySample.v1(); },
    tonight(reg) { const r = window.InventorySample.tonight(C, reg, TEST.next); TEST.next++; TEST.write(); return r; },
    reset() { localStorage.removeItem(KEY); }
  };
  const has = () => new Map(window.Suite.list().filter(s => s.ver).map(s => [s.key, s.ver]));
  TEST.pull = {
    async kept() { return has(); },
    async look() { const reg = TEST.peek() || (await TEST.load()), here = window.InventorySample.E.dev; return { reg, here, live: new Map(C.rows(reg, 'sa_installation').filter(i => i.sa_environmentid === here).map(i => [lc(reg.sa_solution.get(i.sa_solutionid).sa_uniquename), i.sa_version])), held: has(), waiting: new Map(), failed: new Map(), asked: new Map(), old: [] }; },
    async file(p) { await wait(700); return window.InventorySample.zip(p); }, async drop() {}, async ask() {}, async asked() { return []; }, async flow() { return 'on'; }
  };
  window.InventoryData = inDV ? DV : TEST;
})();
