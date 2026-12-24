/* Brings every solution marked relevant in the Inventory into the apps, so nobody has to export and import zips.
   Runs on every page a moment after it opens. Which solutions, and from where, is decided by toPull() in Inventory/core.js:
     - unmanaged in this environment: exported here, in the background
     - unmanaged somewhere else: exported by the "Fetch a solution" flow, asked by the nightly scan or by
       this page, which leaves the zip in sa_scan; taken in here, and watched for while someone waits
     - managed everywhere: Dataverse can't export it, so the hub says to import its zip by hand
   Each is fetched once per version. A solution someone removes from the hub stays removed until they bring it back.
   In the test copies the zips are made up (Inventory/sample.js). */
(function () {
  'use strict';
  if (window.SAPull || !window.Suite || !window.SAStore) return;
  const ROOT = document.currentScript.src.replace(/shared\/sa-pull\.js(\?.*)?$/, ''), IV = !!window.InventoryData, HUB = document.querySelector('.lpane[data-p="sol"]');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = ROOT + src; s.onload = ok; s.onerror = () => no(new Error('Couldn’t load ' + src)); document.head.appendChild(s); });
  let C, D, plan, look, flow = null, working = null, again = null, note = '', trouble = '';
  async function parts() { if (!window.InventoryCore) await script('Inventory/core.js'); if (!window.InventorySample && SAStore.mode === 'test') await script('Inventory/sample.js'); if (!window.InventoryData) await script('Inventory/data.js'); C = window.InventoryCore; D = window.InventoryData.pull; }

  /* ---------- what people decided, shared by everyone: {off: {name: 1}, empty: {name: version}} ---------- */
  let dbp; const db = () => dbp || (dbp = new Promise((ok, no) => { const r = indexedDB.open('sapull', 1); r.onupgradeneeded = () => r.result.createObjectStore('notes'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
  async function store(mode, fn) { const t = (await db()).transaction('notes', mode), q = fn(t.objectStore('notes')); return new Promise((ok, no) => { t.oncomplete = () => ok(q.result); t.onerror = () => no(t.error); }); }
  const notes = async () => ({ off: {}, empty: {}, ...((await store('readonly', s => s.get('notes'))) || {}) });
  let line = Promise.resolve(); const change = fn => (line = line.catch(() => {}).then(async () => { const n = await notes(); fn(n); await store('readwrite', s => s.put(n, 'notes')); }));

  /* a solution that leaves the hub was removed by a person; one that comes back is wanted again */
  const names = () => new Set(Suite.list().map(s => s.key)); let had = names();
  Suite.on(() => { const now = names(), gone = [...had].filter(k => !now.has(k) && (!plan || plan.some(p => p.key === k))), back = [...now].filter(k => !had.has(k)); had = now;
    for (const p of plan || []) { if (gone.includes(p.key)) p.state = 'off'; else if (back.includes(p.key) && p.state === 'off') p.state = 'have'; }
    if (gone.length || (back.length && plan && !working)) change(n => { for (const k of gone) n.off[k] = 1; for (const k of back) delete n.off[k]; }).catch(console.warn); draw(); });

  /* a failure isn't tried again on every page someone opens, only an hour later or when asked */
  const FK = 'sa.pull.failed', fails = () => { try { return JSON.parse(sessionStorage.getItem(FK)) || {}; } catch (e) { return {}; } }, failed = (k, x) => { const f = fails(); if (x) f[k] = x; else delete f[k]; try { sessionStorage.setItem(FK, JSON.stringify(f)); } catch (e) {} };

  async function round(o) {
    await parts(); look = await D.look(); await line.catch(() => {}); const n = await notes(); plan = C.toPull(look.reg, { ...look, off: n.off, empty: n.empty }); trouble = ''; draw(); if (!plan) return;
    if (plan.some(p => p.state === 'flow')) flow = await D.flow();
    const f = fails(), todo = plan.filter(p => p.state === 'here' || p.state === 'waiting');
    for (const p of plan) { const x = f[p.key], y = look.failed.get(p.key); if (p.state === 'flow') { const a = look.asked.get(p.key); if (a && a.v === p.v && Date.now() - Date.parse(a.when) < 432e5) { p.asked = Date.parse(a.when); p.begun = a.begun; } else if (y && y.v === p.v) p.err = y.why; } if (!o.force && todo.includes(p) && x && x.v === p.v && Date.now() - x.at < 36e5) { p.err = x.why; todo.splice(todo.indexOf(p), 1); } }
    let i = 0; for (const p of todo) {
      note = `Getting ${p.n}${todo.length > 1 ? ` (${++i} of ${todo.length})` : ''}…`; SAStore.say(note); draw(); const w = p.state === 'waiting' ? look.waiting.get(p.key) : null;
      try {
        const buf = w ? await D.left(w) : await D.file(p);
        await Suite.indexZip(buf, `${p.u}_${String(p.v).replace(/\./g, '_')}.zip`); await SAStore.flush();
        const kept = (await D.kept()).get(p.key); if (!kept || C.cmpVer(kept, p.v) < 0) throw new Error('It couldn’t be saved');
        p.state = 'have'; p.held = p.v; p.err = ''; failed(p.key);
      } catch (e) {
        if (/^No tables, cloud flows or apps/.test(e.message)) { p.state = 'empty'; await change(n => { n.empty[p.key] = p.v; }).catch(console.warn); }
        else { console.warn('Pulling in', p.u, e); p.err = e.message || String(e); failed(p.key, { v: p.v, at: Date.now(), why: p.err }); }
      }
      draw();
    }
    /* clear away what the flow left once it is kept or no longer wanted. What was removed or is empty stays, so the flow doesn't fetch it again */
    const by = new Map(plan.map(p => [p.key, p])), done = [...look.old];
    for (const [k, w] of look.waiting) { const p = by.get(k); if (!p || (p.state === 'have' && p.held && C.cmpVer(p.held, w.v) >= 0)) done.push(w); }
    for (const [k, w] of look.failed) { const p = by.get(k); if (!p || p.state !== 'flow' || p.v !== w.v) done.push(w); }
    for (const w of done) await D.drop(w).catch(e => console.warn('Clearing up', e));
    for (const [k, w] of look.asked) { const p = by.get(k); if ((!p || !p.asked) && Date.now() - Date.parse(w.when) > 36e5) await D.drop(w).catch(console.warn); }
    if (o.ask && flow !== 'off' && flow !== 'missing') for (const p of plan) if (p.state === 'flow' && !p.asked && hasUrl(p) && (!o.only || o.only === p.key)) try {
      const old = look.failed.get(p.key); if (old) await D.drop(old).catch(console.warn); await D.ask(p); p.asked = Date.now(); p.begun = false; p.err = ''; } catch (e) { p.err = e.message || String(e); }
    watch();
  }
  /* while something is on its way, look every few seconds and take it in when it lands */
  let timer = null; const hasUrl = p => !!(look.reg.sa_environment.get(p.env) || {}).sa_url, due = () => (plan || []).filter(p => p.state === 'flow' && p.asked && !p.err && Date.now() - p.asked < 24e5);
  function watch() {
    if (timer || !due().length) return; timer = setTimeout(async () => {
      timer = null; if (working) { return watch(); } let landed = false;
      if (!document.hidden) try { const rs = await D.asked(); for (const p of due()) { const mine = rs.filter(r => r.scope === `${p.key}|${String(p.v).toLowerCase()}`), a = mine.find(r => r.kind === 'zipask'); if (a) p.begun = a.begun; else landed = true; if (mine.some(r => r.kind === 'zipdone')) landed = true; } } catch (e) { console.warn('Watching for a solution', e); }
      if (landed) run(); else { draw(); watch(); }
    }, window.SA_PULL_EVERY || 6000);
  }
  /* one page at a time in this browser; a second call while one runs goes round once more */
  function run(o) {
    o = o || {}; if (working) { again = { ...(again || {}), ...(o.ask ? { ask: true } : {}), ...(o.force ? { force: true } : {}) }; if (o.ask) again.only = o.only; return working; }
    const go = () => round(o).catch(e => { console.warn('Pulling in solutions', e); trouble = e.message || String(e); });
    working = (navigator.locks ? navigator.locks.request('sa-pull', { ifAvailable: !(o.ask || o.force) }, l => (l ? go() : null)) : go()).finally(() => { working = null; if (note) SAStore.say(''); note = ''; draw(); if (again) { const x = again; again = null; run(x); } }); draw(); return working;
  }

  /* ---------- the hub's Solutions list says how it stands ---------- */
  let box; const envName = id => ((look && look.reg.sa_environment.get(id)) || {}).sa_name || 'another environment';
  const FLOW = '“Solution Analyser - Fetch a solution”', slow = p => p.asked && !p.begun && Date.now() - p.asked > 12e4;
  const away = p => (p.asked && p.begun ? `${envName(p.env)} is exporting it now. It appears here when it is ready` : flow === 'missing' ? `the flow that fetches it from ${envName(p.env)} isn’t in this environment. Import the newest SolutionAnalyserFlows zip and turn on ${FLOW}` : flow === 'off' ? `the flow that fetches it from ${envName(p.env)} is turned off. Turn on ${FLOW} in Power Automate, then try again` : !hasUrl(p) ? `${envName(p.env)} has no URL in the Inventory, so the flow can’t reach it` :
    slow(p) ? `asked ${FLOW} to get it from ${envName(p.env)} ${Math.round((Date.now() - p.asked) / 6e4)} minutes ago, but it hasn’t started. Check its run history and its Dataverse connection in Power Automate` : p.asked ? `asked for it from ${envName(p.env)}. Waiting for the flow to start` : `it is in ${envName(p.env)}, and the nightly scan fetches it`);
  const why = p => (p.err ? p.err : p.state === 'flow' ? away(p) : p.state === 'managed' ? 'only managed copies found, which can’t be exported. Import its .zip' : p.state === 'nowhere' ? 'not found in any scanned environment' : p.state === 'empty' ? 'no tables, cloud flows or apps in it' : 'removed by hand');
  function draw() {
    dispatchEvent(new Event('sa-pull')); if (!HUB) return; if (!box) { box = document.createElement('div'); box.id = 'sapull'; box.style.cssText = 'font-size:12.5px;padding:8px 12px;border-bottom:1px solid var(--line);color:var(--muted);max-height:40vh;overflow:auto'; HUB.style.gridTemplateRows = 'auto auto minmax(0,1fr)'; HUB.insertBefore(box, HUB.querySelector('.list')); }
    const out = (plan || []).filter(p => p.state !== 'have' && (p.err || !['here', 'waiting'].includes(p.state))), n = (plan || []).filter(p => p.held || p.state === 'have').length, btn = (a, t, k) => `<button class="btn sm" data-pull="${a}"${k ? ` data-k="${esc(k)}"` : ''} style="margin:4px 6px 0 0">${t}</button>`;
    box.hidden = !plan && plan !== null && !trouble; const open = box.querySelector('details') && box.querySelector('details').open;
    box.innerHTML = trouble ? `Couldn’t check for relevant solutions: ${esc(trouble)}<br>${btn('force', 'Try again')}` : !plan ? `Choose which solutions are yours under <a href="${ROOT}Inventory/index.html">What’s relevant</a> in the Inventory, and they are pulled in here.` :
      `<div role="status">${note ? esc(note) : `${n} of ${plan.length} relevant solution${plan.length === 1 ? '' : 's'} pulled in`}</div>${out.length ? `<details${open ? ' open' : ''}><summary style="cursor:pointer">${out.length} not here${out.some(p => p.held) ? ' or out of date' : ''}</summary>${out.map(p => `<div style="margin-top:6px"><b style="color:var(--ink)">${esc(p.n)}</b>: ${esc(why(p))}${p.state === 'off' ? '<br>' + btn('back', 'Bring back', p.key) : ''}</div>`).join('')}</details>` : ''}${note ? '' : btn('force', 'Check now')}`;
  }
  if (HUB) HUB.addEventListener('click', async e => { const b = e.target.closest('[data-pull]'); if (!b) return; if (b.dataset.pull === 'back') get(b.dataset.k); else run({ force: true, ask: true }); });

  /* how one solution stands, for the Inventory's details */
  const of = k => { const p = (plan || []).find(x => x.key === k); return p ? { state: p.state, coming: !!p.asked && !p.err && !slow(p) && flow !== 'off' && flow !== 'missing', busy: working && ['here', 'waiting'].includes(p.state) && !p.err ? note || 'Checking…' : '', why: p.err || !['have', 'here', 'waiting'].includes(p.state) ? why(p) : '' } : null; };
  const get = async k => { const p = (plan || []).find(x => x.key === k); if (p && p.state === 'off') await change(n => { delete n.off[k]; }).catch(console.warn); if (p && slow(p)) p.asked = 0; return run({ force: true, ask: true, only: k }); };
  window.SAPull = { run, of, get, get plan() { return plan; } };
  /* the Inventory starts it itself, once its own rows are in */
  if (!IV) setTimeout(() => run(), 1200);
})();
