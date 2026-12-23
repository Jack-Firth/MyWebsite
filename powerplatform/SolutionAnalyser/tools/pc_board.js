// Loads BPNL files into Process Canvas itself (headless), reports its errors and warnings, and writes a board file
// (Process Canvas ▸ Import ▸ Board file) holding every process, plus a screenshot.
//   node pc_board.js <out board .json> <screenshot .png> <a.bpnl.txt> [b.bpnl.txt ...]
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PC = path.resolve(__dirname, '../../../docs/ProcessCanvas/index.html');
(async () => {
  const [out, shot, ...files] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1800, height: 1100 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const tmp = path.join(path.dirname(PC), '.sa-pc-board.html');
  fs.writeFileSync(tmp, fs.readFileSync(PC, 'utf8').replace('const store={boards:{},cur:null,deleted:{}};',
    'const store={boards:{},cur:null,deleted:{}};window.__pc={get store(){return store},get B(){return B}};'));
  try { await page.goto('file://' + tmp); await page.waitForTimeout(1000); } finally { fs.unlinkSync(tmp); }
  const codes = files.map(f => fs.readFileSync(f, 'utf8'));
  const r = await page.evaluate(async (codes) => {
    const b = newBoard('Solution Analyser processes'); __pc.store.boards[b.id] = b; openBoard(b.id);
    const report = [];
    for (const c of codes) { const P = parseCode(c); report.push({ title: P.title, pid: P.pid, nodes: P.nodes.length, errs: P.errs }); addProcess(c, {}, { focus: false, fitTo: false }); }
    await new Promise(r => setTimeout(r, 500));
    try { arrangeProcs(procs()); } catch (e) {}
    try { fit(procs().map(p => poolOf(p.id)).filter(Boolean)); } catch (e) {}
    await new Promise(r => setTimeout(r, 500));
    const B = JSON.parse(JSON.stringify(__pc.B)); delete B.cam;
    return { report, board: B };
  }, codes);
  await page.screenshot({ path: shot });
  fs.writeFileSync(out, JSON.stringify(r.board, null, 1));
  await browser.close();
  for (const x of r.report) console.log(`${x.pid}: ${x.nodes} steps, ${x.errs.filter(e => e.l === 'error').length} errors, ${x.errs.filter(e => e.l !== 'error').length} warnings`, x.errs.map(e => `line ${e.ln}: ${e.m}`).join(' | '));
  if (errors.length) console.log('page errors:', errors);
  if (r.report.some(x => x.errs.some(e => e.l === 'error')) || errors.length) process.exit(2);
})().catch(e => { console.error(e); process.exit(1); });
