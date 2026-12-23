// End-to-end check of the Dataverse data layer against tools/mock_dataverse.py.
//   node e2e_dataverse.js <webresources dir> [screenshot dir]
// Adds the sample project in the hub, checks the rows land in the right tables (zip as notes), reloads to check
// it all comes back from "Dataverse", then opens each app to check it loads with no errors.
const { spawn } = require('child_process'), path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const [web, shots] = process.argv.slice(2);
const PORT = 8765, BASE = `http://127.0.0.1:${PORT}/WebResources/sa_/SolutionAnalyser/`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('python3', [path.join(__dirname, 'mock_dataverse.py'), path.resolve(web), String(PORT)], { stdio: 'inherit' });
  await sleep(800);
  const fail = [];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const dump = async () => (await (await fetch(`http://127.0.0.1:${PORT}/__dump`)).json());
  try {
    await page.goto(BASE + 'Forge/index.html'); await sleep(1500);
    const mode = await page.evaluate(() => window.SAStore && window.SAStore.mode);
    if (mode !== 'dataverse') fail.push('data layer mode is ' + mode);
    const ls = await page.evaluate(() => { localStorage.setItem('forge.theme', 'dark'); return localStorage.getItem('forge.theme'); });
    if (ls !== 'dark') fail.push('localStorage shim did not keep a value');
    await page.evaluate(() => { const b = document.querySelector('[data-act="sample"]'); b && b.click(); });
    await sleep(600);
    const ok = await page.evaluate(() => { const b = [...document.querySelectorAll('button.pri, .pri')].filter(x => x.offsetParent && /sample|add/i.test(x.textContent)).pop(); if (b) { b.click(); return b.textContent; } return null; });
    if (!ok) fail.push('no button to add the sample project');
    await sleep(9000);
    await page.evaluate(() => window.SAStore.flush()); await sleep(1500);
    let db = await dump();
    const n = s => Object.keys(db[s] || {}).length;
    const counts = Object.fromEntries(['sa_projects', 'sa_solutionimports', 'sa_diagrams', 'sa_processboards', 'sa_plans', 'sa_requirementsets', 'sa_usersettings', 'sa_storeditems', 'annotations'].map(s => [s, n(s)]));
    console.log('rows after the sample project:', JSON.stringify(counts));
    for (const s of ['sa_projects', 'sa_solutionimports', 'sa_diagrams', 'sa_processboards', 'sa_usersettings', 'annotations']) if (!counts[s]) fail.push('no rows in ' + s);
    const zipNote = Object.values(db.annotations || {}).find(a => /^value\.part/.test(a.filename || ''));
    if (!zipNote) fail.push('the solution zip was not attached as a note');
    const diag = Object.values(db.sa_diagrams || {})[0];
    if (diag && !(diag.sa_source || '').includes('Table')) fail.push('the diagram row has no diagram code in sa_source');
    if (diag && !diag._sa_projectid_value) console.log('note: diagram row not linked to its project row (project key only)');
    if (shots) await page.screenshot({ path: path.join(shots, 'sa-dataverse-hub.png') });
    // a fresh page must read it all back from Dataverse
    const page2 = await ctx.newPage(); page2.on('pageerror', e => errs.push('reload: ' + e.message));
    await page2.goto(BASE + 'Forge/index.html'); await sleep(2000);
    const txt = await page2.evaluate(() => document.body.innerText);
    if (!/Outage Request/.test(txt)) fail.push('after reload the hub does not show the sample project');
    if (/\bForge\b/.test(txt)) fail.push('the hub still says Forge somewhere: ' + (txt.match(/.{0,40}\bForge\b.{0,40}/) || [''])[0]);
    const theme = await page2.evaluate(() => localStorage.getItem('forge.theme')); if (theme !== 'dark') fail.push('setting did not come back after reload');
    for (const app of ['AppAtlas', 'DataverseDiagram', 'ProcessCanvas', 'ProjectPlanner', 'Requirements']) {
      const p = await ctx.newPage(); const e2 = []; p.on('pageerror', e => e2.push(e.message));
      await p.goto(BASE + app + '/index.html'); await sleep(2500);
      const t = await p.evaluate(() => document.body.innerText);
      if (e2.length) fail.push(`${app}: ${e2.join(' | ')}`);
      if (/google/i.test(t)) fail.push(`${app} mentions Google`);
      if (shots) await p.screenshot({ path: path.join(shots, `sa-dataverse-${app}.png`) });
      console.log(app, 'loaded', e2.length ? 'with errors' : 'cleanly', '·', (t.match(/Saved in Dataverse|Outage Request/g) || []).slice(0, 2).join(', '));
      await p.close();
    }
    db = await dump();
    console.log('rows at the end:', JSON.stringify(Object.fromEntries(Object.entries(db).map(([k, v]) => [k, Object.keys(v).length]))));
  } catch (e) { fail.push(String(e)); }
  if (errs.length) fail.push('page errors: ' + [...new Set(errs)].slice(0, 6).join(' | '));
  await browser.close(); srv.kill();
  if (fail.length) { console.log('FAILED:\n - ' + fail.join('\n - ')); process.exit(1); }
  console.log('PASSED');
})();
