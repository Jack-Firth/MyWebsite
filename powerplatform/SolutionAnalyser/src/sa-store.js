/* Solution Analyser data layer.
   Every Solution Analyser app was written to save into the browser (localStorage and IndexedDB).
   Inside Dataverse this script runs first on every page and moves all of that into Dataverse tables:

   - localStorage: the apps' main stores are split into one row per item (one diagram, one board,
     one plan...) in that app's table, and everything else is a per-user row in sa_usersetting.
     Rows are read once when the page opens (so the apps can stay synchronous) and written back a
     moment after each change.
   - IndexedDB: imported solution zips go on the sa_solutionimport row as note attachments (split into
     4 MB parts so the default attachment limit is fine); other cached values go in sa_storeditem.

   Nothing is kept in the browser. Open pages share changes through a BroadcastChannel so that the
   apps' cross-window "storage" events still work.

   Outside Dataverse (the test copies) it runs in test mode: data stays in this browser only and a
   banner says so. Add ?sa_mode=dataverse or ?sa_mode=test to force a mode. */
(function () {
  'use strict';
  if (window.SAStore) return;
  const qmode = (new URLSearchParams(location.search).get('sa_mode') || '').toLowerCase();
  const inDV = qmode ? qmode === 'dataverse' : /\/webresources\//i.test(location.pathname);
  const API = (window.SA_API_BASE || location.origin) + '/api/data/v9.2/';
  const PREFIX_TEST = 'sa-test:';

  /* ---------- which table each store goes to ---------- */
  // key: localStorage key. colls: property holding {id: item} -> entity set for its rows.
  // cols(item): readable columns written beside the JSON, so the rows make sense in Dataverse views.
  const S = s => (s == null ? null : String(s));
  const T = ms => (ms ? new Date(ms).toISOString() : null);
  const N = n => (Number.isFinite(+n) ? Math.round(+n) : null);
  const ROUTES = {
    'forgesuite.v1': {
      sols: { set: 'sa_solutionimports', cols: s => ({ sa_uniquename: S(s.uname), sa_version: S(s.ver), sa_prefix: S(s.prefix), sa_filename: S(s.file), sa_importedon: T(s.when),
        sa_tablecount: N(Object.keys(s.tables || {}).length), sa_flowcount: N((s.flows || []).length), sa_appcount: N((s.apps || []).length) }) },
      work: { set: 'sa_projects', cols: w => ({ sa_description: S(w.note), sa_itemcount: N((w.items || []).length) }) }
    },
    'dvdiagram.v1': { projects: { set: 'sa_diagrams', src: 'dsl' } },
    'pcanvas.v1': { boards: { set: 'sa_processboards', src: b => (b.items || []).map(i => i.src || i.bpnl || '').filter(Boolean).join('\n\n') } },
    'projectplanner.v1': { plans: { set: 'sa_plans', src: 'src' } },
    'requirements.v1': { sets: { set: 'sa_requirementsets', src: 'src' } },
    'appatlas.v1': { reviews: { set: 'sa_appreviews', name: (r, k) => k } }
  };
  // IndexedDB database/store -> where values go
  const IDB_ROUTES = { 'forgesuite/zips': { set: 'sa_solutionimports', notes: true } };
  const SETTINGS = 'sa_usersettings', ITEMS = 'sa_storeditems', PROJECTS = 'sa_projects';
  const SINGLE = { sa_solutionimports: 'sa_solutionimportid', sa_projects: 'sa_projectid', sa_diagrams: 'sa_diagramid', sa_processboards: 'sa_processboardid',
    sa_plans: 'sa_planid', sa_requirementsets: 'sa_requirementsetid', sa_appreviews: 'sa_appreviewid', sa_usersettings: 'sa_usersettingid', sa_storeditems: 'sa_storeditemid' };
  const LOGICAL = Object.fromEntries(Object.entries(SINGLE).map(([k, v]) => [k, v.slice(0, -2)]));
  const MAXTEXT = 1000000, PART = 4 * 1024 * 1024;

  /* ---------- status banner ---------- */
  let banner = null;
  function status(text, bad) {
    if (!document.body) { addEventListener('DOMContentLoaded', () => status(text, bad), { once: true }); return; }
    if (!banner) {
      banner = document.createElement('div'); banner.id = 'sa-store-status';
      banner.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:2147483000;font:600 11px/1 "IBM Plex Sans",system-ui,sans-serif;padding:5px 8px;border-radius:999px;opacity:.9;cursor:pointer';
      banner.onclick = () => banner.remove(); document.body.appendChild(banner);
    }
    banner.textContent = text; banner.title = text; banner.hidden = false;
    banner.style.background = bad ? '#c50f1f' : inDV ? '#0f6cbd' : '#8764b8'; banner.style.color = '#fff';
    clearTimeout(status.t); if (inDV && !bad) status.t = setTimeout(() => { if (banner) banner.hidden = true; }, 1800);
  }

  /* ---------- test mode: browser storage, clearly marked ---------- */
  if (!inDV) {
    const real = window.localStorage;
    const shim = {
      getItem: k => real.getItem(PREFIX_TEST + k), setItem: (k, v) => real.setItem(PREFIX_TEST + k, String(v)), removeItem: k => real.removeItem(PREFIX_TEST + k),
      clear: () => { for (const k of Object.keys(real)) if (k.startsWith(PREFIX_TEST)) real.removeItem(k); },
      key: i => Object.keys(real).filter(k => k.startsWith(PREFIX_TEST)).map(k => k.slice(PREFIX_TEST.length))[i] ?? null,
      get length() { return Object.keys(real).filter(k => k.startsWith(PREFIX_TEST)).length; }
    };
    try { Object.defineProperty(window, 'localStorage', { configurable: true, get: () => shim }); } catch (e) {}
    const plain = 'Test copy: no Dataverse here, data stays in this browser';
    window.SAStore = { mode: 'test', ready: Promise.resolve(), flush: async () => {}, say: t => status(t || plain) };
    status(plain);
    return;
  }

  /* ---------- Web API ---------- */
  const H = { 'Accept': 'application/json', 'Content-Type': 'application/json; charset=utf-8', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0' };
  function xget(url) { // synchronous: the apps read their stores synchronously when they start
    const x = new XMLHttpRequest(); x.open('GET', url, false);
    for (const [k, v] of Object.entries(H)) if (k !== 'Content-Type') x.setRequestHeader(k, v);
    x.setRequestHeader('Prefer', 'odata.include-annotations="*",odata.maxpagesize=500');
    x.send(); if (x.status >= 400) throw new Error('Dataverse ' + x.status + ': ' + x.responseText.slice(0, 300));
    return JSON.parse(x.responseText || '{}');
  }
  function xall(url) { const out = []; let u = url; while (u) { const j = xget(u); out.push(...(j.value || [])); u = j['@odata.nextLink'] || null; } return out; }
  async function req(method, path, body, extra) {
    const r = await fetch(path.startsWith('http') ? path : API + path, { method, headers: { ...H, ...(extra || {}) }, body: body == null ? undefined : JSON.stringify(body), credentials: 'same-origin', keepalive: method !== 'GET' && JSON.stringify(body || '').length < 60000 });
    if (!r.ok) throw new Error('Dataverse ' + r.status + ': ' + (await r.text()).slice(0, 300));
    if (r.status === 204) { const loc = r.headers.get('OData-EntityId') || ''; const m = /\(([0-9a-f-]{36})\)/i.exec(loc); return { id: m ? m[1] : null }; }
    return r.json();
  }
  async function getAll(path) { const out = []; let u = API + path; while (u) { const j = await req('GET', u, null, { 'Prefer': 'odata.maxpagesize=500' }); out.push(...(j.value || [])); u = j['@odata.nextLink'] || null; } return out; }
  const esc = s => String(s).replace(/'/g, "''");

  /* ---------- who is signed in ---------- */
  let USER = null;
  try { USER = xget(API + 'WhoAmI').UserId; } catch (e) { console.error('Solution Analyser: could not reach Dataverse', e); }

  /* ---------- rows: one per (entity set, item key) ---------- */
  const rows = new Map(); // `${set}|${key}` -> {id, json, pending}
  const rk = (set, key) => set + '|' + key;
  async function ensureRow(set, key, fields) {
    const r = rows.get(rk(set, key)) || {}; rows.set(rk(set, key), r);
    if (r.id) { if (fields) await req('PATCH', `${set}(${r.id})`, fields); return r.id; }
    if (!r.pending) r.pending = (async () => {
      const body = { sa_itemkey: key, sa_name: String(key).slice(0, 400), ...(fields || {}) };
      /* solutions are pulled in by every open page, so someone else may have added this one since we started */
      const there = set === 'sa_solutionimports' ? (await getAll(`${set}?$select=${SINGLE[set]}&$filter=sa_itemkey eq '${esc(key)}'`))[0] : null;
      if (there) { r.id = there[SINGLE[set]]; await req('PATCH', `${set}(${r.id})`, fields || {}); } else { const x = await req('POST', set, body); r.id = x.id || x[SINGLE[set]]; }
      return r.id; })().finally(() => { r.pending = null; });
    else if (fields) { const id = await r.pending; await req('PATCH', `${set}(${id})`, fields); return id; }
    return r.pending;
  }
  async function deleteRow(set, key) { const r = rows.get(rk(set, key)); if (!r) return; const id = r.id || await r.pending; rows.delete(rk(set, key)); if (id) await req('DELETE', `${set}(${id})`).catch(e => console.warn(e)); }

  /* ---------- notes: big values as attachments, in parts ---------- */
  function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function writeNotes(set, id, name, u8) {
    const old = await getAll(`annotations?$select=annotationid&$filter=_objectid_value eq ${id} and startswith(filename,'${esc(name)}.part')`);
    for (const n of old) await req('DELETE', `annotations(${n.annotationid})`).catch(() => {});
    const parts = Math.max(1, Math.ceil(u8.length / PART));
    for (let i = 0; i < parts; i++) {
      await req('POST', 'annotations', { subject: `Solution Analyser: ${name} (${i + 1} of ${parts})`, filename: `${name}.part${String(i + 1).padStart(3, '0')}`, mimetype: 'application/octet-stream',
        documentbody: b64(u8.subarray(i * PART, (i + 1) * PART)), [`objectid_${LOGICAL[set]}@odata.bind`]: `/${set}(${id})` });
    }
  }
  async function readNotes(id, name) {
    const ns = await getAll(`annotations?$select=filename,documentbody&$filter=_objectid_value eq ${id} and startswith(filename,'${esc(name)}.part')&$orderby=filename asc`);
    if (!ns.length) return null; const parts = ns.map(n => unb64(n.documentbody || '')); const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
  }
  function readNotesSync(id, name) {
    const ns = xall(API + `annotations?$select=filename,documentbody&$filter=_objectid_value eq ${id} and startswith(filename,'${esc(name)}.part')&$orderby=filename asc`);
    return new TextDecoder().decode(ns.map(n => unb64(n.documentbody || '')).reduce((a, b) => { const c = new Uint8Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; }, new Uint8Array(0)));
  }

  /* ---------- localStorage, backed by Dataverse ---------- */
  const cache = new Map(), synced = new Map(); // key -> string; `${set}|${itemKey}` -> json last written
  const settingRows = new Map(); // key -> {id}
  const settingVal = new Map(); // key -> value last written
  let loadErr = null;
  function preload() {
    if (!USER) { loadErr = 'Dataverse is not reachable'; return; }
    try {
      for (const r of xall(API + `${SETTINGS}?$select=sa_usersettingid,sa_itemkey,sa_value&$filter=_ownerid_value eq ${USER}`)) {
        settingRows.set(r.sa_itemkey, { id: r.sa_usersettingid }); settingVal.set(r.sa_itemkey, r.sa_value);
        cache.set(r.sa_itemkey, r.sa_value === '@notes' ? readNotesSync(r.sa_usersettingid, 'value') : (r.sa_value ?? ''));
      }
      for (const [key, route] of Object.entries(ROUTES)) {
        let base = null; try { base = cache.has(key) ? JSON.parse(cache.get(key)) : null; } catch (e) {}
        let any = !!base; base = base || {};
        for (const [coll, c] of Object.entries(route)) {
          const items = {};
          for (const r of xall(API + `${c.set}?$select=${SINGLE[c.set]},sa_itemkey,sa_data`)) {
            const json = r.sa_data === '@notes' ? readNotesSync(r[SINGLE[c.set]], 'data') : r.sa_data;
            rows.set(rk(c.set, r.sa_itemkey), { id: r[SINGLE[c.set]] });
            try { items[r.sa_itemkey] = JSON.parse(json); synced.set(rk(c.set, r.sa_itemkey), json); any = true; } catch (e) { console.warn('Solution Analyser: unreadable row', c.set, r.sa_itemkey); }
          }
          base[coll] = items;
        }
        if (any) cache.set(key, JSON.stringify(base));
      }
    } catch (e) { loadErr = e.message || String(e); console.error(e); }
  }
  preload();

  const timers = new Map(), inflight = new Set();
  function schedule(key) { clearTimeout(timers.get(key)); timers.set(key, setTimeout(() => { timers.delete(key); track(write(key)); }, 700)); }
  function track(p) { inflight.add(p); p.catch(e => { console.error(e); status('Couldn’t save to Dataverse: ' + (e.message || e), true); }).finally(() => { inflight.delete(p); if (!inflight.size && !timers.size) status('Saved in Dataverse'); }); return p; }
  async function writeSetting(key, value) {
    if (settingVal.get(key) === value && (value != null || !settingRows.has(key))) return;
    settingVal.set(key, value);
    const big = value != null && value.length > MAXTEXT;
    let r = settingRows.get(key);
    if (value == null) { if (r) { settingRows.delete(key); await req('DELETE', `${SETTINGS}(${r.id})`).catch(() => {}); } return; }
    const body = { sa_name: key.slice(0, 400), sa_itemkey: key, sa_value: big ? '@notes' : value };
    if (!r) { r = { pending: req('POST', SETTINGS, body) }; settingRows.set(key, r); const x = await r.pending; r.id = x.id || x.sa_usersettingid; r.pending = null; }
    else { if (r.pending) await r.pending; await req('PATCH', `${SETTINGS}(${r.id})`, body); }
    if (big) await writeNotes(SETTINGS, r.id, 'value', new TextEncoder().encode(value));
  }
  async function write(key) {
    const value = cache.has(key) ? cache.get(key) : null, route = ROUTES[key];
    if (!route) return writeSetting(key, value);
    let j = null; try { j = value == null ? null : JSON.parse(value); } catch (e) { return writeSetting(key, value); }
    const rest = { ...(j || {}) };
    for (const [coll, c] of Object.entries(route)) {
      const items = (j && j[coll]) || {}; delete rest[coll];
      const keys = new Set(Object.keys(items));
      for (const [k, item] of Object.entries(items)) {
        const json = JSON.stringify(item); const id = rk(c.set, k);
        if (synced.get(id) === json) continue;
        const big = json.length > MAXTEXT; const src = typeof c.src === 'function' ? c.src(item) : c.src ? item[c.src] : null;
        const fields = { sa_name: String((c.name ? c.name(item, k) : item.name || item.title) || k).slice(0, 400), sa_data: big ? '@notes' : json,
          ...(c.src ? { sa_source: src == null ? null : String(src).slice(0, MAXTEXT) } : {}), sa_updatedon: T(item.updated || item.when), ...(c.cols ? c.cols(item) : {}) };
        const pk = item.work || null;
        if (c.set !== PROJECTS) { fields.sa_projectkey = pk; const pr = pk && rows.get(rk(PROJECTS, pk)); if (pr && pr.id) fields['sa_projectid@odata.bind'] = `/${PROJECTS}(${pr.id})`; }
        const rid = await ensureRow(c.set, k, fields);
        if (big) await writeNotes(c.set, rid, 'data', new TextEncoder().encode(json));
        synced.set(id, json);
      }
      for (const id of [...synced.keys()]) { const [set, k] = [id.slice(0, id.indexOf('|')), id.slice(id.indexOf('|') + 1)]; if (set === c.set && !keys.has(k)) { synced.delete(id); await deleteRow(set, k); } }
    }
    if (key === 'forgesuite.v1' && j && j.work) await linkProjects(j.work);
    await writeSetting(key, j == null ? null : JSON.stringify(rest));
  }
  // A project lists its diagrams, boards and solutions; point those rows at the project row too.
  const KIND = { dd: 'sa_diagrams', pc: 'sa_processboards', sol: 'sa_solutionimports' }, linked = new Map();
  async function linkProjects(work) {
    for (const [wk, w] of Object.entries(work)) {
      const pr = rows.get(rk(PROJECTS, wk)); const pid = pr && (pr.id || await pr.pending); if (!pid) continue;
      for (const it of w.items || []) {
        const set = KIND[it.a]; if (!set) continue; const r = rows.get(rk(set, it.id)); const cid = r && (r.id || await r.pending);
        if (!cid || linked.get(set + '|' + it.id) === pid) continue;
        await req('PATCH', `${set}(${cid})`, { sa_projectkey: wk, 'sa_projectid@odata.bind': `/${PROJECTS}(${pid})` }); linked.set(set + '|' + it.id, pid);
      }
    }
  }

  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('sa-store') : null;
  const announce = (key, oldValue, newValue) => { if (bc) bc.postMessage({ key, oldValue, newValue }); };
  if (bc) bc.onmessage = e => { const { key, oldValue, newValue } = e.data || {}; if (newValue == null) cache.delete(key); else cache.set(key, newValue);
    try { dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, url: location.href })); } catch (err) {} };

  const shim = {
    getItem(k) { k = String(k); return cache.has(k) ? cache.get(k) : null; },
    setItem(k, v) { k = String(k); v = String(v); const old = shim.getItem(k); if (old === v) return; cache.set(k, v); announce(k, old, v); status('Saving…'); schedule(k); },
    removeItem(k) { k = String(k); const old = shim.getItem(k); if (old == null) return; cache.delete(k); announce(k, old, null); schedule(k); },
    clear() { for (const k of [...cache.keys()]) shim.removeItem(k); },
    key(i) { return [...cache.keys()][i] ?? null; },
    get length() { return cache.size; }
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, get: () => shim });

  /* ---------- IndexedDB, backed by Dataverse ---------- */
  // Values are encoded as JSON, with binary kept as base64, and stored as note attachments.
  const enc = v => JSON.stringify(v, function (k, x) { const o = this[k];
    if (o instanceof ArrayBuffer) return { $ab: b64(new Uint8Array(o)) };
    if (ArrayBuffer.isView(o)) return { $u8: b64(new Uint8Array(o.buffer, o.byteOffset, o.byteLength)) };
    if (o instanceof Map) return { $map: [...o] }; if (o instanceof Set) return { $set: [...o] }; if (o instanceof Date) return { $date: o.getTime() };
    return x; });
  const dec = s => JSON.parse(s, (k, x) => { if (x && typeof x === 'object') { if ('$ab' in x) return unb64(x.$ab).buffer; if ('$u8' in x) return unb64(x.$u8);
    if ('$map' in x) return new Map(x.$map); if ('$set' in x) return new Set(x.$set); if ('$date' in x) return new Date(x.$date); } return x; });
  const idbMem = new Map(); // `${db}/${store}|${key}` -> value (read once per page)
  async function idbGet(path, key) {
    const mk = path + '|' + key; if (idbMem.has(mk)) return idbMem.get(mk);
    const rt = IDB_ROUTES[path];
    let id = null;
    if (rt) { const r = rows.get(rk(rt.set, key)); id = r && (r.id || await r.pending); }
    else { const f = await getAll(`${ITEMS}?$select=sa_storeditemid&$filter=sa_store eq '${esc(path)}' and sa_itemkey eq '${esc(key)}'`); if (f[0]) { id = f[0].sa_storeditemid; rows.set(rk(ITEMS, path + '|' + key), { id }); } }
    if (!id) { idbMem.set(mk, undefined); return undefined; }
    const u8 = await readNotes(id, 'value'); const v = u8 ? dec(new TextDecoder().decode(u8)) : undefined; idbMem.set(mk, v); return v;
  }
  async function idbPut(path, key, value) {
    idbMem.set(path + '|' + key, value); const rt = IDB_ROUTES[path];
    const id = rt ? await ensureRow(rt.set, key) : await ensureRow(ITEMS, path + '|' + key, { sa_store: path, sa_itemkey: key, sa_name: (path + ' ' + key).slice(0, 400) });
    await writeNotes(rt ? rt.set : ITEMS, id, 'value', new TextEncoder().encode(enc(value)));
    if (rt) idbMem.delete(path + '|' + key); // zips are big: read them again when needed
  }
  async function idbDelete(path, key) {
    idbMem.delete(path + '|' + key); const rt = IDB_ROUTES[path];
    if (rt) { const r = rows.get(rk(rt.set, key)); const id = r && (r.id || await r.pending); if (id) for (const n of await getAll(`annotations?$select=annotationid&$filter=_objectid_value eq ${id} and startswith(filename,'value.part')`)) await req('DELETE', `annotations(${n.annotationid})`).catch(() => {}); return; }
    const f = await getAll(`${ITEMS}?$select=sa_storeditemid&$filter=sa_store eq '${esc(path)}' and sa_itemkey eq '${esc(key)}'`);
    for (const r of f) await req('DELETE', `${ITEMS}(${r.sa_storeditemid})`); rows.delete(rk(ITEMS, path + '|' + key));
  }
  async function idbKeys(path) {
    const rt = IDB_ROUTES[path];
    if (rt) return [...rows.keys()].filter(k => k.startsWith(rt.set + '|')).map(k => k.slice(rt.set.length + 1));
    return (await getAll(`${ITEMS}?$select=sa_itemkey&$filter=sa_store eq '${esc(path)}'`)).map(r => r.sa_itemkey);
  }
  async function idbClear(path) { for (const k of await idbKeys(path)) await idbDelete(path, k); }

  function request(run, tx) {
    const rq = { result: undefined, error: null, onsuccess: null, onerror: null, readyState: 'pending' };
    tx._n++;
    track(Promise.resolve().then(run).then(v => { rq.result = v; rq.readyState = 'done'; rq.onsuccess && rq.onsuccess({ target: rq }); },
      e => { rq.error = e; tx.error = e; rq.readyState = 'done'; rq.onerror && rq.onerror({ target: rq }); }).finally(() => tx._done()));
    return rq;
  }
  function transaction(dbName, names) {
    const tx = { error: null, oncomplete: null, onerror: null, onabort: null, _n: 0, _ended: false,
      _done() { if (--tx._n > 0 || tx._ended) return; tx._ended = true; setTimeout(() => (tx.error ? tx.onerror && tx.onerror({ target: tx }) : tx.oncomplete && tx.oncomplete({ target: tx })), 0); },
      objectStore(n) { const path = dbName + '/' + n; return {
        get: k => request(() => idbGet(path, String(k)), tx), put: (v, k) => request(() => idbPut(path, String(k), v).then(() => k), tx),
        add: (v, k) => request(() => idbPut(path, String(k), v).then(() => k), tx), delete: k => request(() => idbDelete(path, String(k)), tx),
        getAllKeys: () => request(() => idbKeys(path), tx), clear: () => request(() => idbClear(path), tx),
        count: () => request(() => idbKeys(path).then(k => k.length), tx) }; } };
    tx._n++; setTimeout(() => tx._done(), 0); // a transaction with no requests still completes
    return tx;
  }
  const fakeIDB = {
    open(name) {
      const rq = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      rq.result = { name, objectStoreNames: { contains: () => true }, createObjectStore: () => ({}), close() {}, transaction: (names) => transaction(name, names) };
      setTimeout(() => { if (!USER) { rq.error = new Error('Dataverse is not reachable'); rq.onerror && rq.onerror({ target: rq }); return; }
        rq.onsuccess && rq.onsuccess({ target: rq }); }, 0);
      return rq;
    },
    deleteDatabase() { const rq = {}; setTimeout(() => rq.onsuccess && rq.onsuccess({ target: rq }), 0); return rq; }
  };
  Object.defineProperty(window, 'indexedDB', { configurable: true, get: () => fakeIDB });

  async function flush() { for (const [k, t] of [...timers]) { clearTimeout(t); timers.delete(k); track(write(k)); } await Promise.allSettled([...inflight]); }
  addEventListener('pagehide', () => { flush(); });
  window.SAStore = { mode: 'dataverse', user: USER, ready: Promise.resolve(), flush, routes: ROUTES, say: t => status(t || 'Saved in Dataverse') };
  status(loadErr ? 'Couldn’t load from Dataverse: ' + loadErr : 'Saved in Dataverse', !!loadErr);
})();
