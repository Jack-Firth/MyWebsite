"""Build Solution Analyser from the website's Forge apps.

    python3 build.py [--out dist] [--version 2.0.0.6] [--label "master @ abc1234"]

Writes, under --out (default ./dist):
  webresources/   the apps as Dataverse web resources (sa_/SolutionAnalyser/<App>/...)
  solution/       the unpacked solution (solution.xml, customizations.xml, [Content_Types].xml, WebResources/)
  SolutionAnalyser_<version>.zip   the unmanaged solution to import
  test/<App>/     one folder per app for the private test copies (test mode: no Dataverse, data stays in the browser)

What changes on the way (the website itself is left as it is):
  - "Forge" becomes "Solution Analyser" in everything people read. Folder names and storage keys stay,
    so links between the apps keep working.
  - Everything Google goes: sign-in, Firebase sync (fb.js and its config), Google Fonts. The fonts are
    bundled as a web resource instead.
  - src/sa-pull.js brings the solutions marked relevant in the Inventory into every app.
  - src/sa-store.js loads first on every page and keeps the apps' data in Dataverse tables.
The tables, forms and views come from model/SolutionAnalyser.dd.txt (Dataverse Diagram code), so the diagram
and the solution can't drift apart. tools/dd_model.js reads that file with Dataverse Diagram itself.
"""
import argparse, base64, hashlib, json, os, re, shutil, subprocess, sys, uuid, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
DOCS = os.path.join(REPO, 'docs')
INVENTORY = 'Inventory'  # Solution Inventory V2: written for this solution (src/Inventory), not copied from the website
APPS = [INVENTORY, 'Forge', 'AppAtlas', 'DataverseDiagram', 'ProcessCanvas', 'ProjectPlanner', 'Requirements']
TITLES = {INVENTORY: 'Inventory', 'Forge': 'Solution Analyser', 'AppAtlas': 'App Atlas', 'DataverseDiagram': 'Dataverse Diagram',
          'ProcessCanvas': 'Process Canvas', 'ProjectPlanner': 'Project Planner', 'Requirements': 'Requirements'}
WR_ROOT = 'sa_/SolutionAnalyser'
SKIP = re.compile(r'(\.md|fb\.js|\.png|\.jpe?g)$', re.I)
NAMES = '|'.join(APPS)

# ---------------------------------------------------------------- transforming the apps
def cut_function(s, name):
    """Empty every `[async ]function name(...){...}` (braces counted, good enough for these files)."""
    pos = 0
    while True:
        m = re.compile(r'(async\s+)?function\s+' + re.escape(name) + r'\s*\([^)]*\)\s*\{').search(s, pos)
        if not m: return s
        i, d = m.end(), 1
        while d and i < len(s):
            c = s[i]
            if c == '{': d += 1
            elif c == '}': d -= 1
            i += 1
        rep = f'function {name}(){{}}'
        s = s[:m.start()] + rep + s[i:]; pos = m.start() + len(rep)

def rename_forge(s):
    # "Forge" in anything people read. Not in paths (Forge/), identifiers (ForgeApps), regexes (/Forge\/) or lowercase keys (forge:).
    return re.sub(r'(?<![\w/.\\$-])Forge(?![\w/\\$])', 'Solution Analyser', s)

GOOGLE_TEXT = [
    ("'Saved to your Google account'", "'Saved in Dataverse'"), ("Saved to your Google account", "Saved in Dataverse"),
    ("your Google account", "Dataverse"), ("Google account", "Dataverse"), ("Sign in with Google", "Sign in"),
    ("kind==='google'", "kind==='dataverse'"), ("'On this device'", "'Saved in Dataverse'"), ("On this device", "Saved in Dataverse"),
    ("from this device and your ${cloud.kind==='dataverse'?'Google ':''}account", "from Dataverse"),
]
FONT_LINKS = re.compile(r'\s*<link[^>]+fonts\.(googleapis|gstatic)\.com[^>]*>', re.I)

def transform_html(h, depth):
    up = '../' * depth
    h = FONT_LINKS.sub('', h, count=0)
    h = h.replace('<head>', f'<head>\n<script src="{up}shared/sa-store.js"></script>\n<link rel="stylesheet" href="{up}shared/sa-fonts.css">\n<script defer src="{up}shared/sa-pull.js"></script>', 1)
    return transform_js(h)

def transform_js(s):
    for f in ('initCloud', 'googleSignIn', 'initGoogle'):
        s = cut_function(s, f)
    s = re.sub(r'const FBC=\{[^}]*\};', 'const FBC=null;', s)
    s = re.sub(r"const GSVG='[^']*';", "const GSVG='';", s)
    s = s.replace('fb.js', '')
    s = s.replace('googleSignIn', 'accountSignIn').replace('initGoogle', 'initAccount')
    s = re.sub(r'/\*(?:(?!\*/).)*?(?:Google|Firebase)(?:(?!\*/).)*?\*/', '/* Sign-in removed: Solution Analyser keeps its data in Dataverse */', s, flags=re.S)
    for a, b in GOOGLE_TEXT: s = s.replace(a, b)
    s = rename_forge(s)
    # links name folders; web resources need the page itself
    s = re.sub(rf'href="\.\./({NAMES})/"', r'href="../\1/index.html"', s)
    for f in APPS: s = s.replace(f"path:'{f}/'", f"path:'{f}/index.html'")
    return s

# the Inventory joins the app switcher of every app
INV_LOGO = '<rect x="1.5" y="2" width="21" height="5.5" rx="2" fill="#0f6cbd"/><rect x="1.5" y="9.25" width="9.5" height="5.5" rx="2" fill="#038387"/><rect x="13" y="9.25" width="9.5" height="5.5" rx="2" fill="#038387"/><rect x="1.5" y="16.5" width="9.5" height="5.5" rx="2" fill="#ca5010"/><path d="M13.5 19.2l2.8 2.6 5.4-5.2" fill="none" stroke="#8764b8" stroke-width="1.8"/>'
def add_inventory(s):
    a, b = 'const APPS={hub:', 'const LOGO={hub:'
    if s.count(a) != 1 or s.count(b) != 1: raise SystemExit('Forge/suite.js has changed: the Inventory can no longer be added to its app list')
    return (s.replace(a, "const APPS={iv:{name:'Inventory',path:'Inventory/index.html',desc:'What is where, and what changed'},hub:")
             .replace(b, "const LOGO={iv:'" + INV_LOGO + "',hub:"))

# solutions are pulled in while people work, so reading a zip must not save over what changed in the meantime
def patch(s, name, pairs):
    for a, b in pairs:
        if s.count(a) != 1: raise SystemExit(f'Forge/{name} has changed: "{a[:60]}" is no longer there once')
        s = s.replace(a, b)
    return s
BACKGROUND = [('const ix=load();const res=resolver(sol.tables,ix);', 'let ix=load();const res=resolver(sol.tables,ix);'), (' ix.sols[sol.key]=sol;', ' ix=load();ix.sols[sol.key]=sol;')]
SAMPLE_ZIP = [('window.ForgeSample={create,', 'window.ForgeSample={zip:solutionZip,create,')]

def leftover_google(s):
    return sorted(set(m.group(0) for m in re.finditer(r'.{0,30}(google|firebase|gstatic|FBX).{0,30}', s, re.I)))

def build_apps(out, version):
    """Copy the apps into out/<App>/ transformed, plus out/shared/."""
    problems = []
    for app in APPS:
        base = os.path.join(HERE, 'src') if app == INVENTORY else DOCS; src = os.path.join(base, app)
        for root, _, files in os.walk(src):
            for fn in files:
                if SKIP.search(fn): continue
                p = os.path.join(root, fn); rel = os.path.relpath(p, base); dst = os.path.join(out, rel)
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                s = open(p, encoding='utf-8').read()
                depth = rel.count(os.sep)
                s = transform_html(s, depth) if fn.endswith('.html') else transform_js(s) if fn.endswith('.js') else s
                if rel == os.path.join('Forge', 'suite.js'): s = patch(add_inventory(s), 'suite.js', BACKGROUND)
                if rel == os.path.join('Forge', 'sample.js'): s = patch(s, 'sample.js', SAMPLE_ZIP)
                if app == INVENTORY: s = s.replace('__LOGO__', INV_LOGO).replace('__VERSION__', version)
                left = leftover_google(s)
                if left: problems.append((rel, left))
                open(dst, 'w', encoding='utf-8').write(s)
    sh = os.path.join(out, 'shared'); os.makedirs(sh, exist_ok=True)
    for f in ('sa-store.js', 'sa-pull.js'): shutil.copyfile(os.path.join(HERE, 'src', f), os.path.join(sh, f))
    css = []
    for fam, w, f in [('IBM Plex Sans', 400, 'ibm-plex-sans-latin-400'), ('IBM Plex Sans', 500, 'ibm-plex-sans-latin-500'), ('IBM Plex Sans', 600, 'ibm-plex-sans-latin-600'),
                      ('IBM Plex Sans', 700, 'ibm-plex-sans-latin-700'), ('JetBrains Mono', 400, 'jetbrains-mono-latin-400'), ('JetBrains Mono', 500, 'jetbrains-mono-latin-500')]:
        b = base64.b64encode(open(os.path.join(HERE, 'src', 'fonts', f + '-normal.woff2'), 'rb').read()).decode()
        css.append(f"@font-face{{font-family:'{fam}';font-style:normal;font-weight:{w};font-display:swap;src:url(data:font/woff2;base64,{b}) format('woff2')}}")
    open(os.path.join(sh, 'sa-fonts.css'), 'w').write('/* IBM Plex Sans and JetBrains Mono, SIL Open Font License 1.1 */\n' + '\n'.join(css) + '\n'
        '/* no sign-in in Solution Analyser: Dataverse knows who you are */\n#acct,#m-acct{display:none!important}\n')
    if problems:
        for rel, left in problems: print('Google left in', rel, left[:5], file=sys.stderr)
        raise SystemExit('Google references are still in the build')

# ---------------------------------------------------------------- test copies
PILL = ('<div id="sa-test-pill" title="A private test copy of Solution Analyser. It has no Dataverse, so data stays in this browser." '
        'style="position:fixed;left:8px;bottom:8px;z-index:2147483000;font:600 11px/1 system-ui,sans-serif;background:#8764b8;color:#fff;'
        'padding:5px 8px;border-radius:999px;opacity:.85;cursor:pointer" onclick="this.remove()">Solution Analyser test copy · {label}</div>')
# routes the apps' own <a download> saves through Claude's downloads capability in the test copies
SHIM = open(os.path.join(HERE, 'tools', 'downloads-shim.html'), encoding='utf-8').read()

TEST_TITLES = {'Forge': 'Solution Analyser (test)', **{k: f'SA {v} (test)' for k, v in TITLES.items() if k != 'Forge'}}
BLURBS = {
    'Inventory': 'Test copy of the Inventory in Solution Analyser: which version of every Power Platform solution is in which environment, with apps, flows, roles, deployments, release notes and what needs attention, filled in by scanning. Shows a made-up tenant; data stays in this browser.',
    'Forge': 'Test copy of the Solution Analyser hub for Power Platform: import a solution zip, group diagrams, boards, plans and requirements into projects, and see links and impact across the apps. Data stays in this browser.',
    'AppAtlas': 'Test copy of App Atlas in Solution Analyser: map the canvas, model-driven and generative page apps in a Power Platform solution, review screens and controls, and trace data sources.',
    'DataverseDiagram': 'Test copy of Dataverse Diagram in Solution Analyser: an entity relationship diagram editor for Dataverse tables, columns, relationships, forms and views, written as code.',
    'ProcessCanvas': 'Test copy of Process Canvas in Solution Analyser: a swimlane process map whiteboard written in BPNL text, which also draws Power Automate cloud flows from a solution.',
    'ProjectPlanner': 'Test copy of Project Planner in Solution Analyser: plan a Power Platform build as a timeline with RACI and RAID, written in PPML.',
    'Requirements': 'Test copy of Requirements in Solution Analyser: gather and track requirements in RQML with MoSCoW priority, status, acceptance criteria and traces to processes, tables and apps.'}

def build_tests(web, out, label):
    for app in APPS:
        dst = os.path.join(out, app); shutil.rmtree(dst, ignore_errors=True)
        for f in APPS + ['shared']: shutil.copytree(os.path.join(web, f), os.path.join(dst, f))
        for f in APPS:
            p = os.path.join(dst, f, 'index.html'); h = open(p, encoding='utf-8').read()
            h = h.replace('</body>', PILL.format(label=label) + '\n</body>', 1).replace('<head>', '<head>' + SHIM, 1)
            h = h.replace('Saved in Dataverse', 'Saved in this browser (test copy)')
            open(p, 'w', encoding='utf-8').write(h)
        h = open(os.path.join(dst, app, 'index.html'), encoding='utf-8').read()
        h = h.replace('"../', '"').replace("'../", "'")
        h = re.sub(rf'''(src\s*=\s*["'])(?!https?:|data:|blob:|/|\$\{{|(?:{NAMES}|shared)/)([\w.-]+\.js)''', rf'\1{app}/\2', h)
        h = re.sub(r'<title>[^<]*</title>', f'<title>{TEST_TITLES[app]}</title>\n<meta name="claude:search" content="{BLURBS[app]}">', h, count=1)
        open(os.path.join(dst, 'index.html'), 'w', encoding='utf-8').write(h)

# ---------------------------------------------------------------- the solution
def gid(*parts):
    return str(uuid.UUID(hashlib.md5(('solutionanalyser|' + '|'.join(parts)).encode()).hexdigest()))

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--out', default=os.path.join(HERE, 'dist')); ap.add_argument('--version', default='2.0.0.6')
    ap.add_argument('--label', default=None); ap.add_argument('--skip-model', action='store_true')
    a = ap.parse_args()
    label = a.label or subprocess.run(['git', '-C', REPO, 'log', '-1', '--format=%h %cd', '--date=format:%d %b'], capture_output=True, text=True).stdout.strip()
    shutil.rmtree(a.out, ignore_errors=True)
    web = os.path.join(a.out, 'webresources'); build_apps(web, a.version)
    build_tests(web, os.path.join(a.out, 'test'), label)
    sys.path.insert(0, os.path.join(HERE, 'tools'))
    import solution  # noqa: E402  (tools/solution.py)
    model = solution.read_model(os.path.join(HERE, 'model', 'SolutionAnalyser.dd.txt'), os.path.join(a.out, 'model.json'))
    z = solution.build(model, web, os.path.join(a.out, 'solution'), a.version, WR_ROOT, TITLES)
    print('Built', z)
    import flows  # noqa: E402  (tools/flows.py)
    print('Built', flows.build(a.out, a.version))

if __name__ == '__main__':
    main()
