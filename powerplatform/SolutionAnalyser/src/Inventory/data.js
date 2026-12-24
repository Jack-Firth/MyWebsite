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

  /* ---------- test copy ---------- */
  const KEY = 'sa.inventory.v1';
  const TEST = {
    mode: 'test',
    async load() {
      let j = null; try { j = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
      const reg = C.newReg(); if (j && j.v >= 1) { for (const [t, rs] of Object.entries(j.reg)) if (reg[t]) for (const r of rs) reg[t].set(r.id, r); TEST.next = j.next; TEST.v1done = j.v1done; TEST.reg = reg; if (j.v < 2) { window.InventorySample.others(C, reg); TEST.write(); } return reg; }
      window.InventorySample.start(C, reg); TEST.next = 0; TEST.reg = reg; TEST.write(); return reg;
    },
    write() { try { localStorage.setItem(KEY, JSON.stringify({ v: 2, next: TEST.next, v1done: TEST.v1done, reg: Object.fromEntries(Object.entries(TEST.reg).map(([t, m]) => [t, [...m.values()]])) })); } catch (e) { console.warn(e); } },
    async save() { TEST.write(); }, async waiting() { return []; }, async imported() { return ''; }, async drop() {}, async linkZips() {},
    async v1() { return TEST.v1done ? null : window.InventorySample.v1(); },
    tonight(reg) { const r = window.InventorySample.tonight(C, reg, TEST.next); TEST.next++; TEST.write(); return r; },
    reset() { localStorage.removeItem(KEY); }
  };
  window.InventoryData = inDV ? DV : TEST;
})();
