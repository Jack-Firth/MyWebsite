// Reads Dataverse Diagram code with Dataverse Diagram itself (headless), and writes what the solution build needs:
// tables, columns, relationships (with Dataverse Diagram's schema names), choices, issues, and the forms and views
// XML from Dataverse Diagram's own "Forms, views and business rules" export.
//   node dd_model.js <diagram code .txt> <out .json> [screenshot .png]
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const DD = path.resolve(__dirname, '../../../docs/DataverseDiagram/index.html');
(async () => {
  const [src, out, shot] = process.argv.slice(2);
  const code = fs.readFileSync(src, 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // the page script is a block, so expose its state through a hook in a temporary copy
  const tmp = path.join(path.dirname(DD), '.sa-dd-model.html');
  fs.writeFileSync(tmp, fs.readFileSync(DD, 'utf8').replace('const store={projects:{},cur:null,deleted:{}};',
    'const store={projects:{},cur:null,deleted:{}};window.__dd={get store(){return store},get B(){return B},get M(){return M}};'));
  try { await page.goto('file://' + tmp); } finally { setTimeout(() => fs.existsSync(tmp) && fs.unlinkSync(tmp), 3000); }
  await page.waitForTimeout(800);
  const r = await page.evaluate(async (code) => {
    const store = __dd.store; const p = newProject('Solution Analyser', code); store.projects[p.id] = p; openProject(p.id); reparse(); const B = __dd.B;
    await new Promise(r => setTimeout(r, 600));
    const tables = [...B.tables.values()].filter(t => !t.std && !t.ext).map(t => ({ name: t.name, key: t.key, display: t.display, settings: t.settings, note: t.note,
      cols: t.cols.filter(c => !c.implicit).map(c => ({ name: c.name, key: c.key, display: c.display, type: c.type, arg: c.arg, required: c.required, primary: c.primary, note: c.note, set: c.set })) }));
    const rels = B.rels.map(r => ({ kind: r.kind, many: r.many, mcol: r.mcol, one: r.one, schema: r.schema, beh: r.beh, req: r.req, lbl: r.lbl }));
    const choices = [...B.choices.values()].map(c => ({ name: c.name, key: c.key, display: c.display, local: c.local, opts: c.opts.map(o => ({ name: o.name, label: o.label, value: o.value, color: o.color })) }));
    const issues = B.issues.filter(i => i.sev === 'error' || i.sev === 'warning').map(i => ({ ln: i.ln, sev: i.sev, msg: i.msg }));
    const fvt = fvTables().map(t => t.key);
    const fv = fvSolution({ uname: 'SolutionAnalyserForms', dname: 'Solution Analyser forms', ver: '1.0.0.0', prefix: 'sa', puname: 'SolutionAnalyser', oprefix: '41730', tables: fvt });
    const cust = fv.files.find(f => f[0] === 'customizations.xml')[1];
    return { tables, rels, choices, issues, fvNotes: fv.notes, fvXml: cust, project: B.project };
  }, code);
  r.pageErrors = errors;
  if (shot) {
    await page.evaluate(() => { try { ACT.fit && ACT.fit(); } catch (e) {} });
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot });
  }
  fs.writeFileSync(out, JSON.stringify(r, null, 1));
  await browser.close();
  console.log(`${r.tables.length} tables, ${r.rels.length} relationships, ${r.choices.length} choices, ${r.issues.length} issues, ${errors.length} page errors`);
})().catch(e => { console.error(e); process.exit(1); });
