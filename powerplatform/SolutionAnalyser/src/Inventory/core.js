/* Solution Inventory V2: the part that turns what a scan read into the inventory.
   No page and no network here: it works on a register held in memory and lists the rows to write, so the page, the
   tests and the test copy (which has no Dataverse) all run the same code.

   A scan arrives as a "run": { env, when, parts: {solutions, components, history, flows, ...}, failed: [kinds] }.
   The nightly cloud flow and the page's own "Scan this environment" both produce that shape (short field names, listed
   at each step below).

   Two rules keep people's work safe:
   - facts the scan knows (versions, dates, state) are always brought up to date;
   - anything a person may write (names of owners, purpose, descriptions, links) is only filled in while it is empty.
   Row IDs are worked out from what the row is about, so scanning twice, or two people at once, never makes doubles. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.InventoryCore = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const O = n => 417300000 + n;
  const L = (...a) => a;
  /* ---------- the tables ---------- */
  const lookups = { sol: ['sa_solutionid', 'sa_solution'], env: ['sa_environmentid', 'sa_environment'], comp: ['sa_componentid', 'sa_component'] };
  const T = (one, many, lk, cols, more) => ({ one, many, lk: Object.fromEntries(lk.map(x => (typeof x === 'string' ? lookups[x] : x))), cols, ...(more || {}) });
  const TABLES = {
    sa_environment: T('Environment', 'Environments', [], L('sa_name', 'sa_url', 'sa_type', 'sa_purpose', 'sa_owner', 'sa_requestedby', 'sa_requestedon', 'sa_ppenvironmentid', 'sa_securitygroup', 'sa_adminsecuritygroup', 'sa_link', 'sa_region', 'sa_version', 'sa_scanrequestedon', 'sa_lastscannedon', 'sa_scanresult', 'sa_filledby', 'sa_solutionscope', 'sa_skipsolutions')),
    sa_solution: T('Solution', 'Solutions', [['sa_devenvironmentid', 'sa_environment'], ['sa_deployenvironmentid', 'sa_environment']], L('sa_name', 'sa_uniquename', 'sa_purpose', 'sa_stakeholder', 'sa_link', 'sa_publisher', 'sa_latestversion', 'sa_lastdeployedon', 'sa_componentcount', 'sa_filledby', 'sa_relevance')),
    sa_installation: T('Installed solution', 'Installed solutions', ['sol', 'env'], L('sa_name', 'sa_version', 'sa_packagetype', 'sa_installedon', 'sa_modifiedon', 'sa_lastseenon', 'sa_ppsolutionid', 'sa_components', 'sa_relevance')),
    sa_component: T('Component', 'Components', ['sol', 'env'], L('sa_name', 'sa_product', 'sa_componenttype', 'sa_description', 'sa_componentowner', 'sa_link', 'sa_linkprod', 'sa_state', 'sa_connectors', 'sa_objectid', 'sa_filledby')),
    sa_solutionversion: T('Solution version', 'Solution versions', ['sol', ['sa_solutionimportid', 'sa_solutionimport']], L('sa_name', 'sa_uniquename', 'sa_version', 'sa_packagetype', 'sa_publisher', 'sa_firstseenon', 'sa_componentcount', 'sa_summary')),
    sa_deployment: T('Deployment', 'Deployments', ['sol', 'env', ['sa_solutionversionid', 'sa_solutionversion'], ['sa_previousversionid', 'sa_solutionversion']], L('sa_name', 'sa_description', 'sa_method', 'sa_operation', 'sa_status', 'sa_startedon', 'sa_completedon', 'sa_deployedbyname', 'sa_sourcetable', 'sa_sourceid', 'sa_result')),
    sa_componentchange: T('Component change', 'History', ['sol', 'env', 'comp', ['sa_deploymentid', 'sa_deployment']], L('sa_name', 'sa_componenttype', 'sa_changetype', 'sa_componentname', 'sa_objectid', 'sa_tablename', 'sa_changedon', 'sa_details')),
    sa_releasenote: T('Release note', 'Release notes', [['sa_deploymentid', 'sa_deployment'], ['sa_solutionversionid', 'sa_solutionversion']], L('sa_name', 'sa_status', 'sa_generatedon', 'sa_body')),
    sa_securityrole: T('Security role', 'Security roles', ['sol', 'env', ['sa_securitygroupid', 'sa_securitygroup']], L('sa_name', 'sa_description', 'sa_link', 'sa_objectid', 'sa_filledby')),
    sa_securitygroup: T('Security group', 'Security groups', ['sol', 'env'], L('sa_name', 'sa_description', 'sa_type', 'sa_groupid', 'sa_link', 'sa_filledby')),
    sa_serviceaccount: T('Service account', 'Service accounts', ['sol', 'env'], L('sa_name', 'sa_email', 'sa_description', 'sa_objectid', 'sa_link', 'sa_filledby')),
    sa_sharedmailbox: T('Shared mailbox', 'Shared mailboxes', ['sol', 'env'], L('sa_name', 'sa_email', 'sa_description', 'sa_mailboxowner', 'sa_filledby')),
    sa_document: T('Related document', 'Related documents', ['sol', 'comp'], L('sa_name', 'sa_description', 'sa_link', 'sa_filledby')),
    sa_lesson: T('Lesson learned', 'Lessons learned', ['sol', 'comp', 'env'], L('sa_name', 'sa_description', 'sa_bestpractice', 'sa_link', 'sa_filledby')),
    sa_usefullink: T('Useful link', 'Useful links', ['sol'], L('sa_name', 'sa_description', 'sa_link', 'sa_filledby'))
  };
  for (const [k, t] of Object.entries(TABLES)) { t.key = k; t.set = k + 's'; }
  /* ---------- choices (values match model/SolutionAnalyser.dd.txt) ---------- */
  const ch = a => Object.fromEntries(a.map((l, i) => [O(i), l]));
  const CHOICES = {
    sa_environment: { sa_type: ch(['Development', 'Test', 'UAT', 'Production', 'Sandbox', 'Default']) },
    sa_component: { sa_product: ch(['Power Apps', 'Power Automate', 'Power BI', 'Dataverse', 'Copilot Studio']) },
    sa_deployment: { sa_method: ch(['Manual import', 'Power Platform Pipelines', 'Azure DevOps', 'GitHub Actions', 'PAC CLI', 'Other']), sa_operation: ch(['Install', 'Upgrade', 'Update', 'Patch', 'Uninstall']), sa_status: ch(['Queued', 'Running', 'Succeeded', 'Failed', 'Cancelled']) },
    sa_componentchange: { sa_changetype: ch(['Added', 'Updated', 'Removed']) },
    sa_releasenote: { sa_status: ch(['Draft', 'Published']) },
    sa_securitygroup: { sa_type: ch(['Dataverse team', 'Environment', 'Microsoft 365']) }
  };
  const CTYPES = ch(['Table', 'Column', 'Relationship', 'Choice', 'Form', 'View', 'Model-driven app', 'Canvas app', 'Cloud flow', 'Web resource', 'Plug-in', 'Security role', 'Environment variable', 'Connection reference', 'Other', 'Automated flow', 'Scheduled flow', 'Instant flow', 'Custom page', 'Component', 'Report', 'Dashboard', 'Workspace', 'Process or business rule', 'Custom connector', 'Copilot agent']);
  CHOICES.sa_component.sa_componenttype = CTYPES; CHOICES.sa_componentchange.sa_componenttype = CTYPES;
  const PKG = ch(['Managed', 'Unmanaged']), BY = ch(['Scan', 'By hand', 'Solution Inventory', 'Solution zip']);
  const REL = ch(['Relevant', 'Not relevant']); CHOICES.sa_solution = { sa_relevance: REL }; CHOICES.sa_environment.sa_solutionscope = ch(['Every solution', 'Only the ones chosen', 'Not relevant']);
  CHOICES.sa_installation = { sa_packagetype: PKG, sa_relevance: REL }; CHOICES.sa_solutionversion = { sa_packagetype: PKG };
  for (const [k, t] of Object.entries(TABLES)) if (t.cols.includes('sa_filledby')) (CHOICES[k] = CHOICES[k] || {}).sa_filledby = BY;
  const DEV = O(0), TEST = O(1), UAT = O(2), PROD = O(3), SAND = O(4), DEFAULT = O(5);
  const FLOWS = [O(8), O(15), O(16), O(17)], APPS = [O(6), O(7), O(18), O(19)], REPORTS = [O(20), O(21), O(22)];
  const productOf = t => FLOWS.includes(t) || t === O(23) ? O(1) : APPS.includes(t) || t === O(13) || t === O(24) ? O(0) : REPORTS.includes(t) ? O(2) : t === O(25) ? O(4) : O(3);

  /* ---------- small helpers ---------- */
  const lc = s => String(s == null ? '' : s).trim().toLowerCase();
  const has = v => v !== undefined && v !== null && v !== '';
  function hash(str) { // cyrb128: four 32-bit words, plenty to tell rows apart
    let a = 1779033703, b = 3144134277, c = 1013904242, d = 2773480762;
    for (let i = 0, k; i < str.length; i++) { k = str.charCodeAt(i); a = b ^ Math.imul(a ^ k, 597399067); b = c ^ Math.imul(b ^ k, 2869860233); c = d ^ Math.imul(c ^ k, 951274213); d = a ^ Math.imul(d ^ k, 2716044179); }
    a = Math.imul(c ^ (a >>> 18), 597399067); b = Math.imul(d ^ (b >>> 22), 2869860233); c = Math.imul(a ^ (c >>> 17), 951274213); d = Math.imul(b ^ (d >>> 19), 2716044179);
    a ^= b ^ c ^ d; b ^= a; c ^= a; d ^= a;
    return [a, b, c, d].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  function guid(table, key) { const h = hash(table + '|' + lc(key)); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; }
  function cmpVer(a, b) { const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; }
  const ms = d => { const t = d ? Date.parse(d) : NaN; return Number.isNaN(t) ? 0 : t; };
  const host = u => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).host.toLowerCase(); } catch (e) { return ''; } };
  const cleanUrl = u => { const h = host(String(u || '').trim()); return h ? 'https://' + h : ''; };
  const isTrue = v => v === true || v === 1 || /^(true|1|yes)$/i.test(String(v));
  const uniq = a => [...new Set(a.filter(has))];

  /* ---------- the register, and the changes to write ---------- */
  function newReg() { return Object.fromEntries(Object.keys(TABLES).map(k => [k, new Map()])); }
  const active = r => r && r.statecode !== 1;
  const rows = (reg, t) => [...reg[t].values()].filter(active);
  function tx(reg) {
    const ops = new Map();
    /* facts overwrite; fill only goes into empty columns */
    function put(t, id, facts, fill) {
      let r = reg[t].get(id); const isNew = !r; if (isNew) { r = { id }; reg[t].set(id, r); }
      if (r.statecode === 1 && r.sa_filledby === O(1)) return r; // hidden by a person: leave it be
      const ch = {};
      for (const [k, v] of Object.entries(facts || {})) if (v !== undefined && (r[k] ?? null) !== (v ?? null)) ch[k] = v ?? null;
      for (const [k, v] of Object.entries(fill || {})) if (has(v) && !has(r[k])) ch[k] = v;
      if (r.statecode === 1 && !('statecode' in ch)) { ch.statecode = 0; ch.statuscode = 1; }
      if (!isNew && !Object.keys(ch).length) return r;
      Object.assign(r, ch);
      const key = t + '|' + id, op = ops.get(key) || { t, id, isNew, fields: {} }; Object.assign(op.fields, ch); ops.set(key, op);
      return r;
    }
    const retire = (t, id) => { const r = reg[t].get(id); if (active(r)) put(t, id, { statecode: 1, statuscode: 2 }); };
    return { put, retire, ops: () => [...ops.values()] };
  }

  /* ---------- reading what a scan brings ---------- */
  const MS_PUB = /^(microsoft|dynamics|msdyn|mscrm|mspp|adx|powerapps|crmhub|appsource)/i;
  /* solutions: {id,u:unique name,n:name,v:version,m:managed,i:installed,c:changed,d:description,p:publisher,pu:publisher unique name} */
  function isOurs(s) {
    if (/^(default|active|basic|system)$/i.test(s.u || '') || /^common data services default solution$/i.test(s.n || '')) return false;
    return !(MS_PUB.test(s.pu || '') || /^microsoft\b/i.test(s.p || '') || /^(msdyn|mspp_|msft_|adx_)/i.test(s.u || ''));
  }
  const CODE = { 1: O(0), 2: O(1), 9: O(3), 10: O(2), 20: O(11), 24: O(4), 26: O(5), 31: O(20), 60: O(21), 61: O(9), 80: O(6), 90: O(10), 91: O(10), 92: O(10), 300: O(7), 371: O(24), 372: O(24), 380: O(12) };
  const LOGICAL = { connectionreference: O(13), bot: O(25), powerbireport: O(20), powerbidataset: O(20), canvasapp: O(7), appmodule: O(6), connector: O(24), environmentvariabledefinition: O(12), systemform: O(4), savedquery: O(5) };
  /* components: {o:object id,t:type code,tn:type name,n:name,dn:display name,l:table it is a row of,cat:workflow category,sub:subtype,d:description,own:owner,st:status} */
  function typeOf(c, flow) {
    const code = Math.round(+c.t), l = lc(c.l), tn = lc(c.tn);
    if (code === 29 || l === 'workflow') { if (flow) return flow.type; const cat = String(c.cat ?? ''); return cat === '5' || /cloud flow|modern/.test(tn) ? O(8) : O(23); }
    if (code === 300 || l === 'canvasapp') { const s = String(c.sub ?? ''); return s === '2' || /custom page/.test(tn) ? O(18) : s === '1' || /component librar/.test(tn) ? O(19) : O(7); }
    if (CODE[code]) return CODE[code]; if (LOGICAL[l]) return LOGICAL[l];
    return /agent|copilot|chatbot/.test(tn) ? O(25) : /report/.test(tn) ? O(20) : O(14);
  }
  const CONN = { shared_commondataserviceforapps: 'Dataverse', shared_commondataservice: 'Dataverse', shared_office365: 'Outlook', shared_office365users: 'Office 365 Users', shared_office365groups: 'Office 365 Groups', shared_sharepointonline: 'SharePoint', shared_teams: 'Teams', shared_approvals: 'Approvals', shared_powerbi: 'Power BI', shared_excelonlinebusiness: 'Excel', shared_onedriveforbusiness: 'OneDrive', shared_sql: 'SQL Server', shared_powerplatformforadmins: 'Power Platform for Admins', shared_flowmanagement: 'Power Automate Management' };
  const connName = n => CONN[n] || n.replace(/^shared_/, '').replace(/[-_]/g, ' ');
  /* flows: {id,n:name,on,own:owner,d:description,def:the flow's definition as JSON text,mod} */
  function readFlow(f) {
    const out = { type: O(8), connectors: [], mailboxes: [], sites: [], hash: has(f.def) ? hash(String(f.def)).slice(0, 12) : null };
    let j; try { j = JSON.parse(f.def); } catch (e) { return out; }
    const p = (j && j.properties) || j || {}, d = p.definition || {};
    const trig = Object.values(d.triggers || {})[0];
    if (trig) out.type = trig.type === 'Recurrence' ? O(16) : trig.type === 'Request' ? O(17) : O(15);
    out.connectors = uniq(Object.entries(p.connectionReferences || {}).map(([k, v]) => connName((v.api && v.api.name) || String(v.id || k).split('/').pop()))).sort();
    const val = v => { // a parameter (an environment variable) stands for its default value
      const m = /^@?\{?parameters\('((?:[^']|'')+)'\)\}?$/.exec(String(v)); if (!m) return String(v);
      const q = (d.parameters || {})[m[1].replace(/''/g, "'")]; return q && has(q.defaultValue) ? String(q.defaultValue) : ''; };
    (function walk(x) {
      if (!x || typeof x !== 'object') return;
      for (const [k, v] of Object.entries(x)) {
        if (typeof v === 'string') {
          const key = k.split('/').pop();
          if (/^(mailboxaddress|originalmailboxaddress)$/i.test(key)) { const e = val(v).trim(); if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) out.mailboxes.push(e.toLowerCase()); }
          if (key === 'dataset') { const s = val(v).trim(); if (/^https:\/\/[^/]+\.sharepoint\.com/i.test(s)) out.sites.push(s.replace(/\/$/, '')); }
        } else walk(v);
      }
    })(d);
    out.mailboxes = uniq(out.mailboxes); out.sites = uniq(out.sites); return out;
  }
  const SVC = /(^|[\s._-])(svc|srv|service|automation|system|robot|bot|sa)([\s._-]|$)|service ?account/i;

  /* ---------- which environment is it ---------- */
  function guessType(name, url, org, sols) {
    const s = ' ' + lc(name) + ' ' + host(url).split('.')[0] + ' ', w = re => new RegExp('(^|[^a-z])(' + re + ')([^a-z]|$)').test(s) || new RegExp('(' + re + ')\\d*[\\s]').test(s);
    if (w('non-?prod(uction)?')) return TEST; if (w('uat|pre-?prod(uction)?|staging')) return UAT; if (w('test|sit|qa')) return TEST; if (w('dev|development|developer')) return DEV; if (w('prod|production|live')) return PROD;
    const t = org && org.type; if (/^(12|default)$/i.test(t)) return DEFAULT; if (/^(13|developer)$/i.test(t)) return DEV; if (/^(5|customertest)$/i.test(t)) return SAND;
    if (sols && sols.length > 1) return sols.filter(x => !isTrue(x.m)).length > sols.length / 2 ? DEV : undefined; return undefined;
  }
  const maker = env => (env && has(env.sa_ppenvironmentid) ? `https://make.powerapps.com/environments/${env.sa_ppenvironmentid}` : '');
  function linkTo(c, type, env, sid) {
    if (!env) return ''; const e = env.sa_ppenvironmentid, u = cleanUrl(env.sa_url);
    if (type === O(6)) return u ? `${u}/main.aspx?appid=${c.o}` : '';
    if (!e) return ''; if (type === O(7)) return `https://apps.powerapps.com/play/e/${e}/a/${c.o}`;
    if (FLOWS.includes(type)) return `https://make.powerautomate.com/environments/${e}/solutions/${sid}/flows/${c.o}/details`;
    return `${maker(env)}/solutions/${sid}`;
  }

  /* ---------- finding a row that is already there ---------- */
  const byName = (reg, t, name, test) => [...reg[t].values()].find(r => lc(r.sa_name) === lc(name) && (!test || test(r)));
  function envFor(reg, q) {
    const all = [...reg.sa_environment.values()];
    return (q.eid && all.find(r => lc(r.sa_ppenvironmentid) === lc(q.eid))) || (q.url && all.find(r => host(r.sa_url) && host(r.sa_url) === host(q.url))) || (q.name && all.find(r => lc(r.sa_name) === lc(q.name))) || null;
  }
  function solFor(reg, u, n) {
    const all = [...reg.sa_solution.values()];
    return all.find(r => has(r.sa_uniquename) && lc(r.sa_uniquename) === lc(u)) || all.find(r => !has(r.sa_uniquename) && (lc(r.sa_name) === lc(n) || lc(r.sa_name) === lc(u))) || null;
  }
  const verId = (u, v) => guid('sa_solutionversion', u + '|' + v);

  /* ---------- which solutions and environments are relevant ---------- */
  /* An environment counts every solution, only the chosen ones, or none. A solution is relevant, not relevant or not
     chosen yet, and one environment can differ from that (ours in Test, someone else's in Shared). Nothing is deleted:
     what isn't relevant is left out of the lists and isn't read by scans. */
  const REL_YES = O(0), REL_NO = O(1), CHOSEN = O(1), NO_ENV = O(2);
  function scope(reg) {
    const at = new Map(), of = new Map(); for (const i of rows(reg, 'sa_installation')) { at.set(i.sa_solutionid + '|' + i.sa_environmentid, i); if (!of.has(i.sa_solutionid)) of.set(i.sa_solutionid, []); of.get(i.sa_solutionid).push(i); }
    const E = id => reg.sa_environment.get(id) || {}, env = id => E(id).sa_solutionscope !== NO_ENV;
    const pair = (sid, eid) => { if (!env(eid)) return false; const i = at.get(sid + '|' + eid), s = reg.sa_solution.get(sid) || {}, v = (i && i.sa_relevance) ?? s.sa_relevance; return has(v) ? v === REL_YES : E(eid).sa_solutionscope !== CHOSEN; };
    const memo = new Map(), sol = id => { if (!memo.has(id)) { const mine = of.get(id); memo.set(id, mine ? mine.some(i => pair(id, i.sa_environmentid)) : (reg.sa_solution.get(id) || {}).sa_relevance !== REL_NO); } return memo.get(id); };
    let given; const viaRole = id => { if (!given) given = new Set(rows(reg, 'sa_securityrole').filter(r => row('sa_securityrole', r)).map(r => r.sa_securitygroupid)); return given.has(id); };
    /* found by a scan, tied to no solution: noise in an environment where only some solutions are ours */
    const loose = r => env(r.sa_environmentid) && !(E(r.sa_environmentid).sa_solutionscope === CHOSEN && r.sa_filledby === O(0));
    function row(t, r) {
      const s = r.sa_solutionid, e = r.sa_environmentid;
      if (t === 'sa_environment') return env(r.id); if (t === 'sa_solution') return sol(r.id); if (t === 'sa_solutionversion') return !s || sol(s);
      if (['sa_installation', 'sa_deployment', 'sa_componentchange', 'sa_securityrole'].includes(t)) return s ? (e ? pair(s, e) : sol(s)) : env(e);
      if (t === 'sa_releasenote') { const d = reg.sa_deployment.get(r.sa_deploymentid), v = reg.sa_solutionversion.get(r.sa_solutionversionid); return d ? row('sa_deployment', d) : !v || row('sa_solutionversion', v); }
      if (t === 'sa_securitygroup') return (s ? (e ? pair(s, e) : sol(s)) : loose(r)) || viaRole(r.id);
      if (s) return sol(s); const c = r.sa_componentid && reg.sa_component.get(r.sa_componentid); return c ? row('sa_component', c) : loose(r);
    }
    return { env, pair, sol, row, chosen: id => E(id).sa_solutionscope === CHOSEN };
  }
  /* the register with only what is relevant */
  function only(reg) { const S = scope(reg), out = newReg(); for (const t of Object.keys(TABLES)) for (const [id, r] of reg[t]) if (S.row(t, r)) out[t].set(id, r); return out; }
  /* new solutions in an environment where each one is chosen, that nobody has looked at yet */
  const undecided = reg => rows(reg, 'sa_installation').filter(i => (reg.sa_environment.get(i.sa_environmentid) || {}).sa_solutionscope === CHOSEN && !has(i.sa_relevance) && active(reg.sa_solution.get(i.sa_solutionid)) && !has(reg.sa_solution.get(i.sa_solutionid).sa_relevance));
  const wants = (reg, envId, s) => { const x = solFor(reg, s.u, s.n); return scope(reg).pair(x ? x.id : '', envId); };
  /* nobody has said yet what is relevant, so everything counts */
  const chosenYet = reg => rows(reg, 'sa_solution').some(s => has(s.sa_relevance));
  /* Which relevant solutions the apps should have, and where the newest copy can be had. Only an unmanaged solution can be
     exported. at: {here: this environment, live: Map(name -> version unmanaged here now), held: Map(name -> version the apps
     have), waiting: Map(name -> {v} left by the flow), off: {name: 1} removed by a person, empty: {name: version} with nothing
     in it to show}. Names are lower case. Null until someone has chosen what is relevant. */
  function toPull(reg, at) {
    if (!chosenYet(reg)) return null; const S = scope(reg), by = new Map(), out = [];
    for (const i of rows(reg, 'sa_installation')) if (S.pair(i.sa_solutionid, i.sa_environmentid)) { if (!by.has(i.sa_solutionid)) by.set(i.sa_solutionid, []); by.get(i.sa_solutionid).push(i); }
    for (const s of rows(reg, 'sa_solution')) {
      const key = lc(s.sa_uniquename); if (!key || !S.sol(s.id)) continue; const inst = by.get(s.id) || [];
      const open = inst.filter(i => i.sa_packagetype === O(1) && i.sa_environmentid !== at.here).map(i => ({ env: i.sa_environmentid, v: i.sa_version })); if (at.live.has(key) && (!at.here || S.pair(s.id, at.here))) open.unshift({ env: at.here, v: at.live.get(key) });
      const best = open.reduce((a, b) => (!a || cmpVer(b.v, a.v) > 0 ? b : a), null), w = at.waiting.get(key), held = at.held.get(key), newer = v => !has(held) || cmpVer(v, held) > 0;
      const p = { id: s.id, key, u: s.sa_uniquename, n: s.sa_name, held, v: held, env: null }, set = (state, v, env) => Object.assign(p, { state, v, env: env || null });
      const left = w && newer(w.v) && (!best || cmpVer(w.v, best.v) >= 0);
      if (left) set('waiting', w.v); else if (best && newer(best.v)) set(at.live.has(key) && best.env === at.here ? 'here' : w && newer(w.v) ? 'waiting' : 'flow', best.env !== at.here && w && newer(w.v) ? w.v : best.v, best.env); else p.state = has(held) ? 'have' : inst.length ? 'managed' : 'nowhere';
      if (p.state !== 'have' && at.off[key]) p.state = 'off'; else if (['here', 'waiting', 'flow'].includes(p.state) && at.empty[key] === p.v) p.state = 'empty';
      out.push(p);
    }
    return out.sort((a, b) => lc(a.n).localeCompare(lc(b.n)));
  }
  /* envs: Map(id -> O(0..2)); cells: Map(installation id -> ticked); alone: Map(id of a solution installed nowhere -> ticked) */
  function choose(reg, { envs, cells, alone }) {
    const X = tx(reg), by = new Map(); for (const [id, v] of envs || []) if ((reg.sa_environment.get(id).sa_solutionscope ?? O(0)) !== v) X.put('sa_environment', id, { sa_solutionscope: v });
    for (const [id, on] of cells || []) { const s = reg.sa_installation.get(id).sa_solutionid; if (!by.has(s)) by.set(s, []); by.get(s).push([id, on]); }
    for (const [s, list] of by) { const any = list.some(x => x[1]); X.put('sa_solution', s, { sa_relevance: any ? REL_YES : REL_NO }); for (const [id, on] of list) X.put('sa_installation', id, { sa_relevance: on === any ? null : REL_NO }); }
    for (const [s, on] of alone || []) X.put('sa_solution', s, { sa_relevance: on ? REL_YES : REL_NO });
    settle(reg, X); return X.ops();
  }
  /* what follows from the choices: figures on each solution, what the flow should leave unread, and which solution a shared part is listed under */
  function settle(reg, X) {
    const S = scope(reg), inst = rows(reg, 'sa_installation'), skip = new Map();
    for (const i of inst) if (!S.pair(i.sa_solutionid, i.sa_environmentid)) { const u = lc((reg.sa_solution.get(i.sa_solutionid) || {}).sa_uniquename); if (u) skip.set(i.sa_environmentid, [...(skip.get(i.sa_environmentid) || []), u]); }
    for (const e of rows(reg, 'sa_environment')) X.put('sa_environment', e.id, { sa_skipsolutions: skip.has(e.id) ? `|${uniq(skip.get(e.id)).sort().join('|')}|` : null });
    const lost = rows(reg, 'sa_component').filter(c => c.sa_solutionid && has(c.sa_objectid) && !S.sol(c.sa_solutionid));
    if (lost.length) { const home = new Map(); for (const i of inst) if (S.pair(i.sa_solutionid, i.sa_environmentid)) try { for (const x of JSON.parse(i.sa_components || '[]')) if (!home.has(x.o)) home.set(x.o, i.sa_solutionid); } catch (e) {}
      for (const c of lost) { const s = home.get(lc(c.sa_objectid)); if (s) X.put('sa_component', c.id, { sa_solutionid: s }); } }
    totals(reg, X);
  }

  /* ---------- one scan of one environment ---------- */
  function processRun(reg, run) {
    const X = tx(reg), P = run.parts || {}, when = run.when || new Date().toISOString(), failed = new Set(run.failed || []);
    const env = reg.sa_environment.get(run.env); if (!env) throw new Error('That environment isn’t in the inventory any more');
    const org = (P.org || [])[0], solsAll = P.solutions || [], ours = solsAll.filter(isOurs), SC = scope(reg), stats = { solutions: 0, skipped: 0, components: 0, changes: 0, deployments: 0, notes: 0 };
    X.put('sa_environment', env.id, { sa_lastscannedon: when, sa_region: org ? org.geo : undefined, sa_version: org ? org.ver : undefined }, org ? { sa_ppenvironmentid: org.eid, sa_url: cleanUrl(org.url) } : {});
    /* the pipelines host may have listed this environment before anyone added it by URL: join the two */
    for (const twin of org && has(org.eid) ? rows(reg, 'sa_environment') : []) {
      if (twin.id === env.id || lc(twin.sa_ppenvironmentid) !== lc(org.eid) || has(twin.sa_lastscannedon)) continue;
      const { id: _, statecode: _s, statuscode: _c, ...keep } = twin; X.put('sa_environment', env.id, {}, keep);
      for (const [t, T] of Object.entries(TABLES)) for (const [k, to] of Object.entries(T.lk)) if (to === 'sa_environment') for (const r of [...reg[t].values()]) if (r[k] === twin.id) X.put(t, r.id, { [k]: env.id, ...(t === 'sa_deployment' && String(r.sa_name).endsWith(' to ' + twin.sa_name) ? { sa_name: r.sa_name.slice(0, -twin.sa_name.length) + env.sa_name } : {}) });
      X.put('sa_environment', twin.id, { sa_ppenvironmentid: null, statecode: 1, statuscode: 2 });
    }
    X.put('sa_environment', env.id, {}, { sa_type: guessType(env.sa_name, env.sa_url, org, ours), sa_link: maker(env), sa_filledby: O(0) });

    /* flows first: they say what kind of flow each one is, and which mailboxes and sites are used */
    const flows = new Map(); for (const f of P.flows || []) flows.set(lc(f.id), { ...f, ...readFlow(f) });
    const compsBy = new Map(); for (const c of P.components || []) { const k = lc(c.s); if (!compsBy.has(k)) compsBy.set(k, []); compsBy.get(k).push(c); }
    const instId = sid => guid('sa_installation', env.id + '|' + sid);
    const solOfObj = new Map(), seenInst = new Set(), diffs = [], firstLook = new Set(), lastLook = new Map();

    for (const s of ours) {
      let sol = solFor(reg, s.u, s.n); const sid = sol ? sol.id : guid('sa_solution', s.u);
      sol = X.put('sa_solution', sid, { sa_uniquename: s.u, sa_publisher: s.p }, { sa_name: s.n || s.u, sa_purpose: s.d, sa_filledby: O(0) });
      const man = isTrue(s.m), iid = instId(sid), old = reg.sa_installation.get(iid), was = old && active(old) ? { ver: old.sa_version, comps: old.sa_components, seen: old.sa_lastseenon } : null; seenInst.add(iid);
      if (!SC.pair(sid, env.id)) { // listed so it can be chosen later, but not read; its first scan after that starts afresh
        stats.skipped++; X.put('sa_installation', iid, { sa_name: `${sol.sa_name} in ${env.sa_name}`, sa_solutionid: sid, sa_environmentid: env.id, sa_version: s.v, sa_packagetype: man ? O(0) : O(1), sa_installedon: s.i, sa_modifiedon: s.c, sa_lastseenon: when, sa_ppsolutionid: s.id, sa_components: null }); continue; }
      stats.solutions++; if (was) lastLook.set(sid, was.seen);
      X.put('sa_solutionversion', verId(s.u, s.v), { sa_solutionid: sid }, { sa_name: `${s.u} ${s.v}`, sa_uniquename: s.u, sa_version: s.v, sa_packagetype: man ? O(0) : O(1), sa_publisher: s.p, sa_firstseenon: when });
      /* what is in it */
      const cs = (compsBy.get(lc(s.id)) || []).filter(c => has(c.o)); const usable = cs.length > 0 && !failed.has('components') && !failed.has('components:' + lc(s.id));
      let snap;
      if (usable) {
        stats.components += cs.length;
        snap = cs.map(c => { const f = flows.get(lc(c.o)); const e = { o: lc(c.o), t: typeOf(c, f), n: c.dn || c.n || (f && f.n) || c.o }; if (f && f.hash) e.h = f.hash; return e; }).sort((a, b) => (a.o < b.o ? -1 : 1));
        for (const c of cs) solOfObj.set(lc(c.o), sid);
        for (const c of cs) component(c, sid, s.id);
        let before = null; try { before = was && was.comps ? JSON.parse(was.comps) : null; } catch (e) {}
        if (!before) firstLook.add(sid);
        else {
          const m = new Map(before.map(x => [x.o, x])), now = new Set(snap.map(x => x.o)), d = [];
          for (const x of snap) { const b = m.get(x.o); if (!b) d.push([O(0), x]); else if (b.h && x.h && b.h !== x.h) d.push([O(1), x]); else if (b.n !== x.n) d.push([O(1), x, b.n]); }
          for (const b of before) if (!now.has(b.o)) d.push([O(2), b]);
          if (d.length) diffs.push({ sid, d, from: was.ver, to: s.v, since: was.seen });
        }
        X.put('sa_solutionversion', verId(s.u, s.v), { sa_componentcount: cs.length });
      } else if (!was || !was.comps) firstLook.add(sid);
      const json = snap && JSON.stringify(snap);
      X.put('sa_installation', iid, { sa_name: `${sol.sa_name} in ${env.sa_name}`, sa_solutionid: sid, sa_environmentid: env.id, sa_version: s.v, sa_packagetype: man ? O(0) : O(1), sa_installedon: s.i, sa_modifiedon: s.c, sa_lastseenon: when, sa_ppsolutionid: s.id, sa_components: json && json.length < 1e6 ? json : undefined });
    }
    /* solutions that were here and aren't any more */
    if (solsAll.length && !failed.has('solutions')) for (const r of rows(reg, 'sa_installation')) if (r.sa_environmentid === env.id && !seenInst.has(r.id)) X.retire('sa_installation', r.id);

    function component(c, sid, ppsid) {
      const o = lc(c.o), f = flows.get(o), type = typeOf(c, f); if (type === O(11)) return; // roles have their own list
      const name = c.dn || (f && f.n) || c.n || c.o; const all = [...reg.sa_component.values()];
      const r = reg.sa_component.get(guid('sa_component', o)) || compByObj(o) || all.find(x => !has(x.sa_objectid) && lc(x.sa_name) === lc(name) && (!x.sa_solutionid || x.sa_solutionid === sid));
      const id = r ? r.id : guid('sa_component', o), isProd = env.sa_type === PROD, isDev = env.sa_type === DEV, link = linkTo(c, type, env, ppsid);
      const facts = { sa_objectid: o, sa_componenttype: type, sa_product: productOf(type) };
      if (f) { if (isProd || !prodHas(o)) facts.sa_state = isTrue(f.on) ? 'On' : 'Off'; if (f.connectors.length) facts.sa_connectors = f.connectors.join(', ').slice(0, 2000); }
      X.put('sa_component', id, facts, { sa_name: name, sa_solutionid: sid, sa_environmentid: env.id, sa_description: c.d || (f && f.d), sa_componentowner: c.own || (f && f.own), sa_link: isDev || !isProd ? link : '', sa_linkprod: isProd ? link : '', sa_filledby: O(0) });
      idx.set(o, id);
    }
    /* deployments: solution history {id,n:solution,v,op,sub,st,ok,s:start,e:end,patch,err}, then pipeline runs */
    const ourName = new Map(); for (const r of reg.sa_solution.values()) { if (has(r.sa_uniquename)) ourName.set(lc(r.sa_uniquename), r); } for (const r of reg.sa_solution.values()) if (!ourName.has(lc(r.sa_name))) ourName.set(lc(r.sa_name), r);
    function deployment(d) { // d: {src,sid,envId,sol,v,start,end,status,op,by,err,method}
      const u = d.sol.sa_uniquename || d.sol.sa_name, near = x => Math.abs(ms(x.sa_startedon || x.sa_completedon) - ms(d.start || d.end)) < 3 * 3600e3;
      const direct = guid('sa_deployment', d.envId + '|' + d.src + '|' + d.sid);
      const same = reg.sa_deployment.get(direct) || rows(reg, 'sa_deployment').find(x => x.sa_sourcetable === d.src && x.sa_sourceid === d.sid && x.sa_environmentid === d.envId) || rows(reg, 'sa_deployment').filter(x => x.sa_sourcetable !== d.src && x.sa_environmentid === d.envId && x.sa_solutionid === d.sol.id && x.sa_solutionversionid === verId(u, d.v) && near(x)).sort((a, b) => Math.abs(ms(a.sa_startedon) - ms(d.start)) - Math.abs(ms(b.sa_startedon) - ms(d.start)))[0];
      const id = same ? same.id : direct, e = reg.sa_environment.get(d.envId);
      if (has(d.v)) X.put('sa_solutionversion', verId(u, d.v), { sa_solutionid: d.sol.id }, { sa_name: `${u} ${d.v}`, sa_uniquename: u, sa_version: d.v, sa_firstseenon: d.end || d.start || when });
      const facts = { sa_status: d.status };
      const r = X.put('sa_deployment', id, facts, { sa_name: `${d.sol.sa_name} ${d.v || ''} to ${e ? e.sa_name : '?'}`.replace(/\s+/g, ' '), sa_solutionid: d.sol.id, sa_environmentid: d.envId, sa_solutionversionid: has(d.v) ? verId(u, d.v) : null, sa_operation: d.op, sa_startedon: d.start, sa_completedon: d.end, sa_deployedbyname: d.by, sa_result: d.err, sa_method: d.method, sa_sourcetable: d.src, sa_sourceid: d.sid });
      if (!same) stats.deployments++; return r;
    }
    for (const h of P.history || []) {
      const op = +h.op, sub = +h.sub; if (op !== 0 && op !== 1) continue; if (op === 0 && sub === 4) continue;
      const sol = ourName.get(lc(String(h.n || '').replace(/_Upgrade$/i, ''))); if (!sol || !SC.pair(sol.id, env.id)) continue;
      const st = +h.st, status = st === 0 ? O(1) : st === 2 ? O(0) : isTrue(h.ok) ? O(2) : O(3);
      deployment({ src: 'msdyn_solutionhistory', sid: lc(h.id), envId: env.id, sol, v: h.v, start: h.s, end: h.e, status, op: op === 1 ? O(4) : isTrue(h.patch) ? O(3) : sub === 2 || sub === 5 ? O(1) : sub === 3 ? O(2) : O(0), err: h.err });
    }
    /* pipelines, when this environment is a Pipelines host. envs: {id,eid,n,t}; runs: {id,sol,v,op,st,s,e,err,env,by} */
    const hostEnv = new Map();
    for (const p of P.envs || []) {
      if (!has(p.eid) && !has(p.n)) continue; let r = envFor(reg, { eid: p.eid }) || envFor(reg, { name: p.n }); const id = r ? r.id : guid('sa_environment', p.eid || p.n);
      r = X.put('sa_environment', id, {}, { sa_name: p.n, sa_ppenvironmentid: p.eid, sa_type: guessType(p.n, r && r.sa_url) || (+p.t === 200000000 ? DEV : undefined), sa_filledby: O(0) }); X.put('sa_environment', id, {}, { sa_link: maker(r) }); hostEnv.set(lc(p.id), id);
    }
    for (const p of P.runs || []) {
      if (+p.op === 200000201) continue; const sol = ourName.get(lc(p.sol)), envId = hostEnv.get(lc(p.env)); if (!sol || !envId || !SC.pair(sol.id, envId)) continue;
      const status = { 200000000: O(0), 200000001: O(1), 200000002: O(2), 200000003: O(3) }[+p.st]; if (status === undefined) continue;
      const r = deployment({ src: 'deploymentstagerun', sid: lc(p.id), envId, sol, v: p.v, start: p.s, end: p.e, status, by: p.by, err: p.err, method: O(1) });
      X.put('sa_deployment', r.id, { sa_method: O(1) }, { sa_deployedbyname: p.by });
    }
    /* a version nobody logged (history can be trimmed): the installed solution itself is the evidence */
    for (const s of ours) { if (!isTrue(s.m)) continue; const sol = solFor(reg, s.u, s.n), vid = verId(s.u, s.v); if (!SC.pair(sol.id, env.id)) continue;
      if (!rows(reg, 'sa_deployment').some(x => x.sa_environmentid === env.id && x.sa_solutionid === sol.id && x.sa_solutionversionid === vid && x.sa_status === O(2))) deployment({ src: 'solution', sid: s.u + ' ' + s.v, envId: env.id, sol, v: s.v, start: s.c, end: s.c, status: O(2) }); }
    /* what was there before each one, and how it usually gets there */
    const groups = new Map(); for (const d of rows(reg, 'sa_deployment')) { if (!d.sa_solutionid || !d.sa_environmentid) continue; const k = d.sa_solutionid + '|' + d.sa_environmentid; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
    for (const g of groups.values()) { g.sort((a, b) => ms(a.sa_startedon || a.sa_completedon) - ms(b.sa_startedon || b.sa_completedon)); let prev = null, how = null;
      for (const d of g) { const fill = {}; if (prev && prev !== d.sa_solutionversionid) fill.sa_previousversionid = prev; if (how && !has(d.sa_method)) fill.sa_method = how; if (Object.keys(fill).length) X.put('sa_deployment', d.id, {}, fill);
        if (d.sa_status === O(2)) prev = d.sa_operation === O(4) ? null : d.sa_solutionversionid; if (has(d.sa_method) && d.sa_method !== O(1)) how = d.sa_method; } }

    /* what changed since the last scan, tied to the deployment that did it */
    const touched = new Map();
    for (const { sid, d, from, to, since } of diffs) {
      const sol = reg.sa_solution.get(sid); const dep = from === to ? null : (groups.get(sid + '|' + env.id) || []).filter(x => x.sa_status === O(2) && x.sa_solutionversionid === verId(sol.sa_uniquename, to)).pop();
      if (dep) touched.set(dep.id, true);
      for (const [kind, x, wasName] of d) { stats.changes++;
        X.put('sa_componentchange', guid('sa_componentchange', env.id + '|' + since + '|' + x.o + '|' + kind), { sa_name: `${x.n} ${CHOICES.sa_componentchange.sa_changetype[kind].toLowerCase()} in ${env.sa_name}`, sa_componentname: x.n, sa_componenttype: x.t, sa_changetype: kind, sa_objectid: x.o, sa_solutionid: sid, sa_environmentid: env.id, sa_deploymentid: dep ? dep.id : null, sa_componentid: idx.get(x.o) || compId(x.o), sa_changedon: (dep && (dep.sa_completedon || dep.sa_startedon)) || when, sa_details: JSON.stringify({ from, to, ...(wasName ? { was: wasName } : {}) }) }); }
    }
    /* parts that are in no environment any more */
    const still = new Set(); for (const r of rows(reg, 'sa_installation')) { try { for (const x of JSON.parse(r.sa_components || '[]')) still.add(x.o); } catch (e) {} }
    for (const { d } of diffs) for (const [kind, x] of d) if (kind === O(2) && !still.has(x.o)) { const id = compId(x.o); if (id) X.retire('sa_component', id); }

    access(); mailboxesAndSites();
    /* release notes for what this scan saw happen (not for history from before the first scan) */
    for (const d of rows(reg, 'sa_deployment')) if (d.sa_status === O(2) && d.sa_environmentid === env.id && d.sa_operation !== O(4) && !firstLook.has(d.sa_solutionid) && lastLook.has(d.sa_solutionid) && ms(d.sa_completedon || d.sa_startedon) > ms(lastLook.get(d.sa_solutionid))) touched.set(d.id, true);
    for (const id of touched.keys()) { const nid = guid('sa_releasenote', id); if (reg.sa_releasenote.has(nid)) continue; X.put('sa_releasenote', nid, noteFor(reg, id, when)); stats.notes++; }
    settle(reg, X);
    const bad = [...failed].map(k => k.split(':')[0]); const msg = `${stats.solutions} solution${stats.solutions === 1 ? '' : 's'}, ${stats.components} components read` + (stats.skipped ? `, ${stats.skipped} not relevant` : '') + (bad.length ? `. Couldn’t read: ${uniq(bad).map(k => KINDS[k] || k).join(', ')}` : '');
    X.put('sa_environment', env.id, { sa_scanresult: msg });
    return { ops: X.ops(), stats, message: msg };

    function access() {
      /* teams: {id,n,d,t:2 security group or 3 Microsoft 365,g:Entra ID}; roles: {id,n,g:[team ids]}; users: {id,n,e,a:app id,o:Entra ID} */
      const teams = new Map(), roleSol = new Map(); for (const t of P.teams || []) teams.set(lc(t.id), t);
      const groupRow = (t, sid) => { const g = lc(t.g); if (!g) return null; const ex = [...reg.sa_securitygroup.values()].find(r => (lc(r.sa_groupid) === g || (!has(r.sa_groupid) && lc(r.sa_name) === lc(t.n))) && (!r.sa_environmentid || r.sa_environmentid === env.id));
        const id = ex ? ex.id : guid('sa_securitygroup', env.id + '|' + g);
        X.put('sa_securitygroup', id, { sa_groupid: g }, { sa_name: t.n, sa_description: t.d, sa_type: +t.t === 3 ? O(2) : O(0), sa_link: `https://entra.microsoft.com/#view/Microsoft_AAD_IAM/GroupDetailsMenuBlade/~/Overview/groupId/${g}`, sa_environmentid: env.id, sa_solutionid: sid, sa_filledby: O(0) }); return id; };
      for (const r of P.roles || []) { const sid = solOfObj.get(lc(r.id)); if (!sid) continue; roleSol.set(lc(r.id), sid);
        const mine = (r.g || []).map(t => teams.get(lc(typeof t === 'object' ? t.teamid || t.id : t))).filter(t => t && has(t.g)); const ids = mine.map(t => groupRow(t, sid));
        const ex = [...reg.sa_securityrole.values()].find(x => (lc(x.sa_objectid) === lc(r.id) || (!has(x.sa_objectid) && lc(x.sa_name) === lc(r.n))) && (!x.sa_environmentid || x.sa_environmentid === env.id));
        X.put('sa_securityrole', ex ? ex.id : guid('sa_securityrole', env.id + '|' + r.id), { sa_objectid: lc(r.id) }, { sa_name: r.n, sa_solutionid: sid, sa_environmentid: env.id, sa_securitygroupid: ids[0], sa_description: mine.length > 1 ? 'Given to: ' + mine.map(t => t.n).join(', ') : '', sa_link: has(env.sa_ppenvironmentid) ? `https://admin.powerplatform.microsoft.com/environments/${env.sa_ppenvironmentid}/securityroles/${r.id}/roleeditor` : '', sa_filledby: O(0) }); }
      const every = SC.env(env.id) && !SC.chosen(env.id); if (every) for (const t of teams.values()) groupRow(t);
      const acct = (key, name, facts, fill) => { const ex = [...reg.sa_serviceaccount.values()].find(r => (fill.sa_objectid && lc(r.sa_objectid) === lc(fill.sa_objectid)) || (fill.sa_email && lc(r.sa_email) === lc(fill.sa_email)) || lc(r.sa_name) === lc(name)); X.put('sa_serviceaccount', ex ? ex.id : guid('sa_serviceaccount', key), facts, { sa_name: name, sa_environmentid: env.id, sa_filledby: O(0), ...fill }); };
      const owns = new Map(); for (const [o, f] of flows) if (has(f.own) && solOfObj.has(o)) { if (!owns.has(f.own)) owns.set(f.own, []); owns.get(f.own).push(o); }
      for (const u of P.users || []) { if (!has(u.a) || /^#/.test(u.n || '')) continue; const mine = owns.get(u.n) || []; if (!every && !mine.length) continue;
        acct(u.o || u.a, u.n, {}, { sa_objectid: u.o || u.a, sa_email: u.e, sa_description: `Application user, app ID ${u.a}` + (mine.length ? `. Owns ${mine.length} flow${mine.length === 1 ? '' : 's'}` : ''), sa_link: u.o ? `https://entra.microsoft.com/#view/Microsoft_AAD_IAM/ManagedAppMenuBlade/~/Overview/objectId/${u.o}/appId/${u.a}` : '', sa_solutionid: mine.length ? solOfObj.get(mine[0]) : null }); }
      for (const [n, mine] of owns) if (SVC.test(n)) acct('owner|' + n, n, {}, { sa_description: `Owns ${mine.length} flow${mine.length === 1 ? '' : 's'} in ${env.sa_name}`, sa_solutionid: solOfObj.get(mine[0]) });
    }
    function mailboxesAndSites() {
      const mb = new Map(), st = new Map(); for (const [o, f] of flows) { const sid = solOfObj.get(o); if (!sid) continue; for (const m of f.mailboxes) (mb.get(m) || mb.set(m, { sid, f: [] }).get(m)).f.push(f.n); for (const s of f.sites) (st.get(s) || st.set(s, { sid, f: [] }).get(s)).f.push(f.n); }
      const used = a => `Used by ${a.length === 1 ? 'the flow' : a.length + ' flows:'} ${a.slice(0, 6).join(', ')}${a.length > 6 ? '…' : ''}`;
      for (const [m, v] of mb) { const ex = [...reg.sa_sharedmailbox.values()].find(r => lc(r.sa_email) === m); X.put('sa_sharedmailbox', ex ? ex.id : guid('sa_sharedmailbox', m), { sa_email: m }, { sa_name: m.split('@')[0], sa_description: used(v.f), sa_solutionid: v.sid, sa_environmentid: env.id, sa_filledby: O(0) }); }
      for (const [s, v] of st) { const ex = [...reg.sa_usefullink.values()].find(r => lc(r.sa_link).replace(/\/$/, '') === lc(s)); X.put('sa_usefullink', ex ? ex.id : guid('sa_usefullink', s), {}, { sa_name: 'SharePoint: ' + decodeURIComponent(s.split('/').pop()), sa_link: s, sa_description: used(v.f), sa_solutionid: v.sid, sa_filledby: O(0) }); }
    }
    function compByObj(o) { const id = compId(o); return id && reg.sa_component.get(id); }
    function compId(o) { if (!compId.m) { compId.m = new Map(); for (const r of reg.sa_component.values()) if (has(r.sa_objectid)) compId.m.set(lc(r.sa_objectid), r.id); } return compId.m.get(o) || idx.get(o) || null; }
    function prodHas(o) { if (!prodHas.s) { prodHas.s = new Set(); for (const r of rows(reg, 'sa_installation')) { const e = reg.sa_environment.get(r.sa_environmentid); if (!e || e.id === env.id || e.sa_type !== PROD) continue; try { for (const x of JSON.parse(r.sa_components || '[]')) prodHas.s.add(x.o); } catch (err) {} } } return prodHas.s.has(o); }
  }
  const idx = new Map();
  const KINDS = { solutions: 'solutions', components: 'components', history: 'solution history', flows: 'cloud flows', roles: 'security roles', teams: 'security groups', users: 'service accounts', runs: 'pipeline runs', envs: 'pipeline environments', org: 'environment details' };

  /* ---------- the figures on each solution ---------- */
  function totals(reg, X) {
    const S = scope(reg), inst = rows(reg, 'sa_installation').filter(i => S.pair(i.sa_solutionid, i.sa_environmentid)), deps = rows(reg, 'sa_deployment').filter(d => S.pair(d.sa_solutionid, d.sa_environmentid));
    for (const s of reg.sa_solution.values()) {
      if (!active(s)) continue; const mine = inst.filter(i => i.sa_solutionid === s.id); if (!mine.length) continue;
      const E = i => reg.sa_environment.get(i.sa_environmentid) || {}, un = mine.filter(i => i.sa_packagetype === O(1));
      const dev = un.find(i => E(i).sa_type === DEV) || (un.length === 1 && E(un[0]).sa_type !== PROD ? un[0] : null), prod = mine.find(i => E(i).sa_type === PROD);
      const last = deps.filter(d => d.sa_solutionid === s.id && d.sa_status === O(2) && (!dev || d.sa_environmentid !== dev.sa_environmentid)).map(d => d.sa_completedon || d.sa_startedon).filter(has).sort((a, b) => ms(b) - ms(a))[0];
      const size = i => { try { return JSON.parse(i.sa_components || '[]').length; } catch (e) { return 0; } }, n = size(dev || {}) || Math.max(...mine.map(size));
      const facts = { sa_latestversion: mine.map(i => i.sa_version).sort((a, b) => cmpVer(b, a))[0], sa_componentcount: n || undefined, sa_lastdeployedon: last };
      for (const [k, i] of [['sa_devenvironmentid', dev], ['sa_deployenvironmentid', prod]]) if (i) facts[k] = i.sa_environmentid; else if (s[k] && !S.pair(s.id, s[k])) facts[k] = null;
      const at = dev || prod || mine[0]; X.put('sa_solution', s.id, facts, { sa_link: maker(E(at)) && has(at.sa_ppsolutionid) ? `${maker(E(at))}/solutions/${at.sa_ppsolutionid}` : '' });
    }
  }

  /* ---------- release notes ---------- */
  function noteFor(reg, depId, when) {
    const d = reg.sa_deployment.get(depId), s = reg.sa_solution.get(d.sa_solutionid) || {}, e = reg.sa_environment.get(d.sa_environmentid) || {}, v = reg.sa_solutionversion.get(d.sa_solutionversionid) || {}, pv = reg.sa_solutionversion.get(d.sa_previousversionid);
    const ch = rows(reg, 'sa_componentchange').filter(c => c.sa_deploymentid === depId), G = [['Apps', APPS], ['Cloud flows', FLOWS], ['Tables, columns and choices', [O(0), O(1), O(2), O(3)]], ['Forms and views', [O(4), O(5)]], ['Reports', REPORTS], ['Security roles', [O(11)]], ['Environment variables and connections', [O(12), O(13), O(24)]]];
    const day = x => (x ? new Date(x).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : 'an unknown date');
    const word = CHOICES.sa_componentchange.sa_changetype, out = [`# ${s.sa_name || v.sa_uniquename || 'Solution'} ${v.sa_version || ''}`.trim(), ''];
    out.push(`Deployed to **${e.sa_name || 'an unknown environment'}** on ${day(d.sa_completedon || d.sa_startedon)}${d.sa_deployedbyname ? ` by ${d.sa_deployedbyname}` : ''}${has(d.sa_method) ? `, using ${CHOICES.sa_deployment.sa_method[d.sa_method]}` : ''}.${pv ? ` It replaced version ${pv.sa_version}.` : ''}`, '');
    if (s.sa_purpose) out.push(`**What it is for:** ${s.sa_purpose}`, '');
    const n = k => ch.filter(c => c.sa_changetype === k).length; out.push('## Summary', '', ch.length ? `${n(O(0))} added, ${n(O(1))} updated, ${n(O(2))} removed.` : 'No components were added or removed, and no cloud flow changed. Edits inside apps, tables and forms aren’t compared by the scan: open both versions in App Atlas or Dataverse Diagram to see those.', '');
    const used = new Set(); const sec = (t, list) => { if (!list.length) return; out.push(`## ${t}`, ''); for (const c of list.sort((a, b) => a.sa_changetype - b.sa_changetype || lc(a.sa_componentname).localeCompare(lc(b.sa_componentname)))) { used.add(c); let was = ''; try { was = JSON.parse(c.sa_details || '{}').was || ''; } catch (x) {} out.push(`- **${word[c.sa_changetype]}** ${c.sa_componentname} (${lc(CTYPES[c.sa_componenttype] || 'part')})${was ? `, was called ${was}` : ''}`); } out.push(''); };
    for (const [t, types] of G) sec(t, ch.filter(c => types.includes(c.sa_componenttype))); sec('Other parts', ch.filter(c => !used.has(c)));
    const off = rows(reg, 'sa_component').filter(c => c.sa_solutionid === s.id && FLOWS.includes(c.sa_componenttype) && c.sa_state === 'Off'); if (off.length && e.sa_type === PROD) out.push('## To check', '', ...off.map(c => `- ${c.sa_name} is turned off`), '');
    return { sa_name: `${s.sa_name || v.sa_uniquename} ${v.sa_version || ''} to ${e.sa_name || '?'}`, sa_deploymentid: depId, sa_solutionversionid: d.sa_solutionversionid || null, sa_status: e.sa_type === PROD ? O(0) : O(1), sa_generatedon: when || new Date().toISOString(), sa_body: out.join('\n').trim() + '\n' };
  }

  /* ---------- what needs someone's attention ---------- */
  function attention(whole, now) {
    const reg = only(whole);
    const out = [], t0 = ms(now) || Date.now(), add = (sev, title, detail, t, id) => out.push({ sev, title, detail, t, id }), inst = rows(reg, 'sa_installation'), deps = rows(reg, 'sa_deployment');
    const latest = new Map(); for (const d of deps) { const k = d.sa_solutionid + '|' + d.sa_environmentid, x = latest.get(k); if (!x || ms(d.sa_startedon || d.sa_completedon) > ms(x.sa_startedon || x.sa_completedon)) latest.set(k, d); }
    for (const d of latest.values()) if (d.sa_status === O(3)) add('err', `${d.sa_name} failed`, String(d.sa_result || 'The last import failed').slice(0, 180), 'sa_deployment', d.id);
    for (const e of rows(reg, 'sa_environment')) {
      if (!has(e.sa_url)) add('warn', `${e.sa_name} can’t be scanned yet`, 'Add its URL and the rest fills itself in', 'sa_environment', e.id);
      else if (!e.sa_lastscannedon) add('warn', `${e.sa_name} hasn’t been scanned`, 'Scan it now, or wait for tonight’s scan', 'sa_environment', e.id);
      else if (t0 - ms(e.sa_lastscannedon) > 3 * 864e5) add('warn', `${e.sa_name} was last scanned ${Math.floor((t0 - ms(e.sa_lastscannedon)) / 864e5)} days ago`, 'Check that the “Scan every night” flow is turned on', 'sa_environment', e.id);
      if (/Couldn’t read/.test(e.sa_scanresult || '')) add('warn', `Part of ${e.sa_name} couldn’t be read`, e.sa_scanresult, 'sa_environment', e.id);
    }
    for (const i of inst) { const e = reg.sa_environment.get(i.sa_environmentid), s = reg.sa_solution.get(i.sa_solutionid); if (!e || !s) continue;
      if (i.sa_packagetype === O(1) && [TEST, UAT, PROD].includes(e.sa_type)) add('err', `${s.sa_name} is unmanaged in ${e.sa_name}`, 'It can be edited there directly', 'sa_solution', s.id);
      if (e.sa_type === PROD && cmpVer(i.sa_version, s.sa_latestversion) < 0) add('info', `${s.sa_name}: ${e.sa_name} is behind`, `It has ${i.sa_version}, the newest is ${s.sa_latestversion}`, 'sa_solution', s.id);
      if (e.sa_type === PROD) { let c = []; try { c = JSON.parse(i.sa_components || '[]').map(x => x.o); } catch (x) {} const S = new Set(c); for (const r of rows(reg, 'sa_component')) if (r.sa_state === 'Off' && S.has(lc(r.sa_objectid))) add('warn', `${r.sa_name} is off in ${e.sa_name}`, `Cloud flow in ${s.sa_name}`, 'sa_component', r.id); } }
    for (const n of rows(reg, 'sa_releasenote')) if (n.sa_status === O(0)) add('info', `Release note to review: ${n.sa_name}`, 'Written from the scan, not published yet', 'sa_releasenote', n.id);
    for (const s of rows(reg, 'sa_solution')) { const miss = [!has(s.sa_purpose) && 'purpose', !has(s.sa_stakeholder) && 'key stakeholder'].filter(Boolean); if (miss.length) add('info', `${s.sa_name} has no ${miss.join(' or ')}`, 'Only a person can fill this in', 'sa_solution', s.id); }
    const fresh = new Map(); for (const i of undecided(whole)) fresh.set(i.sa_environmentid, (fresh.get(i.sa_environmentid) || 0) + 1);
    for (const [e, n] of fresh) add('info', `${n} new solution${n === 1 ? '' : 's'} in ${whole.sa_environment.get(e).sa_name}`, 'Choose whether they are relevant', 'choose', e);
    const rank = { err: 0, warn: 1, info: 2 }; return out.sort((a, b) => rank[a.sev] - rank[b.sev]);
  }

  /* ---------- bringing in Solution Inventory version 1 (isi_ tables) ---------- */
  const V1_SETS = { isi_environment: 'isi_environments', isi_solution: 'isi_solutions', isi_securitygroups: 'isi_securitygroupses', isi_securityroles: 'isi_securityroleses', isi_component: 'isi_components', isi_serviceaccounts: 'isi_serviceaccountses', isi_sharedmailboxes: 'isi_sharedmailboxeses', isi_deployments: 'isi_deploymentses', isi_relateddocuments: 'isi_relateddocumentses', isi_lessonslearned: 'isi_lessonslearneds', isi_usefullinks: 'isi_usefullinkses', isi_history: 'isi_histories' };
  function importV1(reg, v1) {
    const X = tx(reg), ids = {}, counts = {}, BYV1 = O(2), pick = (map, v) => (has(v) ? map[v] : undefined), P1 = 999990000;
    const link = (r, col, t) => (r['_' + col + '_value'] ? ids[t + '|' + r['_' + col + '_value']] : null);
    const each = (t, fn) => { for (const r of v1[t] || []) { const old = r[t + 'id'], res = fn(r); if (!res) continue; const { to, match, facts, name } = res; const all = [...reg[to].values()]; const ex = reg[to].get(old) || (match && all.find(match)); const id = ex ? ex.id : old;
      ids[t + '|' + old] = id; const f = { sa_name: name || r.isi_name || r.isi_title, sa_filledby: BYV1, ...facts }; if (!TABLES[to].cols.includes('sa_filledby')) delete f.sa_filledby; X.put(to, id, {}, f); if (r.statecode === 1 && !ex) X.put(to, id, { statecode: 1, statuscode: 2, ...(TABLES[to].cols.includes('sa_filledby') ? { sa_filledby: O(1) } : {}) }); counts[to] = (counts[to] || 0) + 1; } };
    each('isi_environment', r => ({ to: 'sa_environment', match: x => (has(r.isi_environment_id) && lc(x.sa_ppenvironmentid) === lc(r.isi_environment_id)) || (host(r.isi_environmenturl) && host(x.sa_url) === host(r.isi_environmenturl)) || lc(x.sa_name) === lc(r.isi_name),
      facts: { sa_type: pick({ [P1]: DEV, [P1 + 1]: TEST, [P1 + 2]: PROD }, r.isi_environmenttype), sa_url: cleanUrl(r.isi_environmenturl), sa_ppenvironmentid: r.isi_environment_id, sa_purpose: r.isi_environmentpurpose, sa_owner: r.isi_environmentowner, sa_requestedby: r.isi_environmentrequestedby, sa_requestedon: r.isi_environmentrequestedon, sa_securitygroup: r.isi_environmentsecuritygroup, sa_adminsecuritygroup: r.isi_environmentadminsecuritygroup, sa_link: r.isi_link } }));
    each('isi_solution', r => ({ to: 'sa_solution', match: x => lc(x.sa_name) === lc(r.isi_name) || lc(x.sa_uniquename) === lc(r.isi_name), facts: { sa_purpose: r.isi_solutionpurpose, sa_stakeholder: r.isi_keystakeholder, sa_link: r.isi_link, sa_devenvironmentid: link(r, 'isi_relatedenvironment', 'isi_environment'), sa_deployenvironmentid: link(r, 'isi_relateddeploymentenvironment', 'isi_environment') } }));
    const both = r => ({ sa_solutionid: link(r, 'isi_relatedsolution', 'isi_solution'), sa_environmentid: link(r, 'isi_relatedenvironment', 'isi_environment') });
    each('isi_securitygroups', r => ({ to: 'sa_securitygroup', match: x => has(r.isi_securitygroupid) && lc(x.sa_groupid) === lc(r.isi_securitygroupid), facts: { sa_description: r.isi_description, sa_type: pick({ [P1]: O(0), [P1 + 1]: O(1), [P1 + 2]: O(2) }, r.isi_securitygrouptype), sa_groupid: r.isi_securitygroupid, sa_link: r.isi_securitygroupurl, ...both(r) } }));
    each('isi_securityroles', r => ({ to: 'sa_securityrole', match: x => lc(x.sa_name) === lc(r.isi_name) && x.sa_environmentid === both(r).sa_environmentid, facts: { sa_description: r.isi_description, sa_link: r.isi_securityroleurl, sa_securitygroupid: link(r, 'isi_relatedsecuritygroup', 'isi_securitygroups'), ...both(r) } }));
    const CT = { 0: O(7), 1: O(6), 2: O(18), 3: O(15), 4: O(16), 5: O(17), 6: O(20), 7: O(21), 8: O(22), 9: O(19) };
    each('isi_component', r => ({ to: 'sa_component', match: x => lc(x.sa_name) === lc(r.isi_name) && (!r._isi_relatedsolution_value || !x.sa_solutionid || x.sa_solutionid === both(r).sa_solutionid), facts: { sa_product: pick({ [P1]: O(0), [P1 + 1]: O(1), [P1 + 2]: O(2) }, r.isi_product), sa_componenttype: has(r.isi_type) ? CT[r.isi_type - P1] : undefined, sa_description: r.isi_description, sa_componentowner: r.isi_componentowner, sa_link: r.isi_link, sa_linkprod: r.isi_linkprod, ...both(r) } }));
    each('isi_serviceaccounts', r => ({ to: 'sa_serviceaccount', match: x => (has(r.isi_objectid) && lc(x.sa_objectid) === lc(r.isi_objectid)) || (has(r.isi_email) && lc(x.sa_email) === lc(r.isi_email)), facts: { sa_email: r.isi_email, sa_description: r.isi_description, sa_objectid: r.isi_objectid, sa_link: r.isi_accountlink, sa_solutionid: both(r).sa_solutionid } }));
    each('isi_sharedmailboxes', r => ({ to: 'sa_sharedmailbox', match: x => has(r.isi_email) && lc(x.sa_email) === lc(r.isi_email), facts: { sa_email: r.isi_email, sa_description: r.isi_description, sa_mailboxowner: r.isi_mailboxowner, ...both(r) } }));
    each('isi_deployments', r => ({ to: 'sa_deployment', facts: { sa_description: [r.isi_description, has(r.isi_deploymentversion) ? 'Version: ' + r.isi_deploymentversion : ''].filter(has).join('\n'), sa_method: pick({ [P1]: O(0), [P1 + 1]: O(2), [P1 + 2]: O(1) }, r.isi_deploymentmethod), sa_deployedbyname: r.isi_deployedby, sa_environmentid: link(r, 'isi_relatedenvironment', 'isi_environment'), sa_completedon: r.createdon, sa_status: O(2), sa_sourcetable: 'isi_deployments', sa_sourceid: r.isi_deploymentsid } }));
    const comp = r => link(r, 'isi_relatedcomponent', 'isi_component');
    each('isi_relateddocuments', r => ({ to: 'sa_document', facts: { sa_description: r.isi_description, sa_link: r.isi_link, sa_componentid: comp(r), sa_solutionid: both(r).sa_solutionid } }));
    each('isi_lessonslearned', r => ({ to: 'sa_lesson', facts: { sa_description: r.isi_description, sa_bestpractice: r.isi_bestpractice, sa_link: r.isi_documentlink, sa_componentid: comp(r), ...both(r) } }));
    each('isi_usefullinks', r => ({ to: 'sa_usefullink', match: x => has(r.isi_link) && lc(x.sa_link) === lc(r.isi_link), facts: { sa_description: r.isi_description, sa_link: r.isi_link, sa_solutionid: both(r).sa_solutionid } }));
    each('isi_history', r => ({ to: 'sa_componentchange', facts: { sa_details: r.isi_details, sa_componentid: comp(r), sa_changedon: r.createdon } }));
    return { ops: X.ops(), counts };
  }

  /* ---------- solutions imported as zips in the hub ---------- */
  function importZips(reg, sols) {
    const X = tx(reg); let n = 0;
    for (const s of Object.values(sols || {})) {
      if (!has(s.uname)) continue; let sol = solFor(reg, s.uname, s.name); if (!sol) n++; const sid = sol ? sol.id : guid('sa_solution', s.uname); const on = new Date(s.when || Date.now()).toISOString();
      sol = X.put('sa_solution', sid, {}, { sa_uniquename: s.uname, sa_name: s.name || s.uname, sa_filledby: O(3) }); if (cmpVer(s.ver, sol.sa_latestversion) > 0) X.put('sa_solution', sid, { sa_latestversion: s.ver });
      X.put('sa_solutionversion', verId(s.uname, s.ver), { sa_solutionid: sid }, { sa_name: `${s.uname} ${s.ver}`, sa_uniquename: s.uname, sa_version: s.ver, sa_firstseenon: on });
      const have = o => [...reg.sa_component.values()].some(r => lc(r.sa_objectid) === o); const add = (o, name, type, more) => { o = lc(o); if (have(o) || byName(reg, 'sa_component', name, r => r.sa_solutionid === sid)) return; X.put('sa_component', guid('sa_component', o), {}, { sa_name: name, sa_objectid: /^[0-9a-f-]{36}$/.test(o) ? o : '', sa_componenttype: type, sa_product: productOf(type), sa_solutionid: sid, sa_filledby: O(3), ...(more || {}) }); };
      for (const f of s.flows || []) { const tr = (f.uses || []).find(u => u.kind === 'trigger'); add(f.id, f.name, tr ? O(15) : O(8), { sa_state: f.on === false ? 'Off' : 'On' }); }
      for (const a of s.apps || []) { const k = lc(a.kind || a.type); add(s.uname + '|' + a.key, a.name, /model|mda/.test(k) ? O(6) : /page|gen/.test(k) ? O(18) : O(7)); }
    }
    return { ops: X.ops(), count: n };
  }

  /* ---------- scan rows from the cloud flow, put back together ---------- */
  /* rows: sa_scan records. A run is ready once its "done" row is in. */
  function assemble(scanRows) {
    const by = new Map(); for (const r of scanRows) { const k = r.sa_run; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    const out = []; for (const [run, rs] of by) { const done = rs.find(r => r.sa_kind === 'done'); if (!done) continue;
      const x = { run, env: done.sa_environmentid, when: done.sa_scannedon, parts: {}, failed: [], rows: rs.map(r => r.id), last: done.id };
      for (const r of rs) { if (r.sa_kind === 'done') continue; if (r.sa_kind === 'error') { x.failed.push(r.sa_scope); continue; } let d; try { d = JSON.parse(r.sa_data); } catch (e) { x.failed.push(r.sa_kind + (r.sa_scope ? ':' + lc(r.sa_scope) : '')); continue; } if (!Array.isArray(d)) d = [d]; if (r.sa_kind === 'components') d.forEach(c => { c.s = r.sa_scope; }); (x.parts[r.sa_kind] = x.parts[r.sa_kind] || []).push(...d); }
      out.push(x); }
    return out.sort((a, b) => ms(a.when) - ms(b.when));
  }
  const PUBLIC = { TABLES, CHOICES, O, FLOWS, APPS, REPORTS, KINDS, V1_SETS, DEV, TEST, UAT, PROD, guid, hash, cmpVer, host, cleanUrl, newReg, rows, active, tx, isOurs, readFlow, guessType, processRun: (reg, run) => { idx.clear(); return processRun(reg, run); }, noteFor, scope, only, undecided, wants, choose, settle, chosenYet, toPull, attention, importV1, importZips, assemble, totals };
  return PUBLIC;
});
