/* Forge code editor: the same VS Code-style keys and autocomplete for every Forge app's code pane.
   ForgeEditor.attach(textarea, opts) adds them to a plain <textarea>. Each app keeps its own highlighting
   and parser, and tells the editor what to suggest through opts.suggest.

   opts:
     indent      '\t' (default) or '  ': what Tab inserts and Ctrl+] adds
     indentAfter (lineBeforeCaret) => true to indent the next line one more step. Default: line ends with {
     strip       (line) => the line without its comment, used by indentAfter. Default: cuts at //
     suggest     ({value, pos, before, line, force}) => {from, to, items:[{label, hint, ins|snip, close, again}]} or null
                 ins is inserted as is. snip may hold newlines (indented to match), $0 (where the caret ends up) and
                 fields like ${1:John Smith}: the example text is selected so typing replaces it, and Tab / Shift+Tab
                 move between the fields in number order.
                 close is a closing character added after ins unless it's already there. again reopens suggestions.
     def         (pos) => go to the definition of what's at pos. F12 and Ctrl+click. Return false if nothing there.
     gotoLine    () => ask for a line and go there (Ctrl+G). Leave out to let Ctrl+G reach the page.
     onEscape    () => called on Esc when no suggestions are open
     onAction    (name) => told after 'comment', 'move', 'copy', 'delete', 'select-next', 'suggest'
     lineHeight  () => px per line, if the textarea's own line-height isn't set in px
     alignAt     where Alt+A may start a new column, so it only adds spaces where the language ignores them.
                 A RegExp tested on the text after a space (outside quotes and brackets), or 'words' for every
                 space. Default /^[\[{@]/: before [settings], {JSON} and @refs. // comments always start a column,
                 and the top-level commas of a {JSON} cell line up too. false turns Alt+A off.
     quotes      characters that open a string Alt+A never splits, and that folding skips braces in. Default '"'
     gutter      the line-number element; its fold arrows (from ForgeEditor.gutter) open and close blocks
   Returns {suggest(force), close(), get open(), toggleComment(), moveLines(dir), insert(text), fold(ln), unfold(ln), foldAll(), unfoldAll()}.

   Folding: a block can be folded when its first line opens a { that closes on a later line, or when the lines
   under it are indented further. The textarea keeps only what's on screen; the folded lines are kept by the
   editor and a marker of invisible characters stays at the end of the first line. ta.value, selectionStart,
   selectionEnd, setSelectionRange and setRangeText are wrapped so the app always reads and writes the whole
   text, in whole-text positions; going to a position inside a fold opens it. The app paints its highlight and
   line numbers through ForgeEditor.view(ta, htmlLines) and ForgeEditor.gutter(ta, i => [class, html]), and
   scrolls with ForgeEditor.viewLine(ta, line) so folded lines above don't count.

   Editing from code: ForgeEditor.edit(ta, from, to, text) replaces part of the text (whole-text positions) as one
   undo step and one 'input' event, touching only the part that differs. Don't call execCommand('insertText') with
   several lines yourself: browsers send two input events per line, and an app that repaints on each one hangs.

   Painting: ForgeEditor.paint(ta, hl, gutter, htmlLines, fmt) draws the highlight and the line numbers and only
   touches the lines that changed. ForgeEditor.memo(fn) remembers a line's highlight so it's worked out once.
*/
(function(){
'use strict';
const PAIRS={'{':'}','[':']','(':')','"':'"'};
const CSS=`.fe-sug{position:fixed;z-index:1000;background:var(--panel,#fff);color:var(--ink,#201f1e);border:1px solid var(--line,#e1dfdd);border-radius:7px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:4px;min-width:240px;max-width:460px;max-height:290px;overflow:auto;font:13px var(--mono,ui-monospace,monospace)}
.fe-sug[hidden]{display:none}
.fe-sug button{display:flex;gap:12px;width:100%;border:0;background:none;color:inherit;font:inherit;padding:4px 8px;border-radius:4px;cursor:pointer;text-align:left;align-items:baseline}
.fe-sug button.on{background:var(--accent-soft,#ebf3fc)}
.fe-sug span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:none;max-width:60%}
.fe-sug small{margin-left:auto;color:var(--muted,#605e5c);font:12px var(--ui,system-ui,sans-serif);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fe-pill{display:inline-block;margin-left:8px;padding:0 6px;border-radius:4px;background:var(--accent-soft,#ebf3fc);color:var(--accent,#0f6cbd);font:11px/16px var(--ui,system-ui,sans-serif);vertical-align:1px}
.fe-g{position:relative}
.fe-ch{position:absolute;top:0;right:-15px;width:13px;height:100%;cursor:pointer;opacity:0;pointer-events:auto;display:flex;align-items:center;justify-content:center;color:var(--muted,#605e5c)}
.fe-ch::before{content:"";width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-top:5px solid currentColor}
.fe-ch.fc{opacity:1;color:var(--accent,#0f6cbd)}.fe-ch.fc::before{border-top:4px solid transparent;border-bottom:4px solid transparent;border-left:5px solid currentColor;border-right:0}
*:hover>.fe-g>.fe-ch,.fe-ch:focus-visible{opacity:1}.fe-ch:hover{color:var(--ink,#201f1e)}
.fe-sug .ft{font:11px var(--ui,system-ui,sans-serif);color:var(--muted,#605e5c);padding:4px 8px 2px;border-top:1px solid var(--line,#e1dfdd);margin-top:2px}`;
/* fold marker: invisible joiners at the end of a folded block's first line, carrying the fold's number */
const MK='\u200D\u200C\u200D',MKRE=/\u200D\u200C\u200D([\u200C\u200D]{12})/g,MKL=15;
const enc=id=>MK+Array.from({length:12},(_,i)=>(id>>(11-i))&1?'\u200D':'\u200C').join('');
const dec=s=>[...s].reduce((n,c)=>n*2+(c==='\u200D'?1:0),0);
const REG=new Map();let UID=0;
/* ---------- one edit, one input event ---------- */
let hush=null;const NSTART=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'selectionStart');
addEventListener('input',e=>{if(hush&&e.target===hush&&e.isTrusted)e.stopImmediatePropagation()},true);
const told=(ta,type)=>ta.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:type||'insertText'}));
/* types over the native selection so Ctrl+Z takes it back in one go. False if the browser wouldn't (box hidden, say) */
function typeIn(ta,t){if(document.activeElement!==ta)return false;let ok=false;const was=hush,P=HTMLTextAreaElement.prototype,at=NSTART.get.call(ta)+t.length;hush=ta;
 try{if(t==='')ok=document.execCommand('delete',false);
  else ok=t.includes('\n')&&document.execCommand('insertHTML',false,t.replace(/&/g,'&amp;').replace(/</g,'&lt;'))||document.execCommand('insertText',false,t);
  /* insertHTML leaves the caret before a line break at the very end */
  if(ok&&t&&NSTART.get.call(ta)!==at)P.setSelectionRange.call(ta,at,at)}catch(e){}
 hush=was;if(ok)told(ta,t===''?'deleteContentBackward':'insertText');return ok}
/* the part of old that differs from t: [from, to, new text] */
function trim(old,t){const m=Math.min(old.length,t.length);let a=0,b=0;while(a<m&&old.charCodeAt(a)===t.charCodeAt(a))a++;
 while(b<m-a&&old.charCodeAt(old.length-1-b)===t.charCodeAt(t.length-1-b))b++;
 const low=c=>c>=0xDC00&&c<0xE000;while(a>0&&(low(old.charCodeAt(a))||low(t.charCodeAt(a))))a--;while(b>0&&low(t.charCodeAt(t.length-b)))b--;
 return[a,old.length-b,t.slice(a,t.length-b)]}
function edit(ta,a,b,t){t=String(t==null?'':t).replace(/\r\n?/g,'\n');const [x,y,n]=trim(ta.value.slice(a,b),t);if(x===y&&!n)return false;
 const x0=ta._forgeEditor,go=()=>{let ok=false;if(ta.offsetParent!==null){ta.focus({preventScroll:true});ta.setSelectionRange(a+x,a+y);ok=typeIn(ta,n)}if(!ok){ta.setRangeText(n,a+x,a+y,'end');told(ta)}ta.setSelectionRange(a+t.length,a+t.length)};
 if(x0)x0.quietly(go);else go();return true}
/* ---------- painting: one <div> per line, and only the lines that changed are touched ---------- */
function patch(el,N,wrap){const O=el._fe;
 if(!O||el.childElementCount!==O.length){el.innerHTML=N.map(wrap).join('');el._fe=N;return}
 let a=0,e0=O.length,e1=N.length;const m=Math.min(e0,e1);while(a<m&&O[a]===N[a])a++;while(e0>a&&e1>a&&O[e0-1]===N[e1-1]){e0--;e1--}
 el._fe=N;if(a===e0&&a===e1)return;
 if(e0-a===e1-a){const d=[];for(let i=a;i<e0;i++)if(O[i]!==N[i])d.push(i);
  if(d.length<=300){const K=el.children,R=d.map(i=>K[i]);d.forEach((i,k)=>{R[k].outerHTML=wrap(N[i])});return}}
 if(e0-a+e1-a>4000||e0-a>O.length/2&&O.length>200){el.innerHTML=N.map(wrap).join('');return}
 const K=el.children,ref=K[e0]||null;for(let i=e0-1;i>=a;i--)K[i].remove();
 const h=N.slice(a,e1).map(wrap).join('');if(ref)ref.insertAdjacentHTML('beforebegin',h);else el.insertAdjacentHTML('beforeend',h)}
const hlWrap=h=>`<div class="fe-l">${h}\n</div>`,asIs=h=>h;
function paint(ta,hl,gut,H,fmt){const x=ta._forgeEditor;patch(hl,x?x.view(H):H,hlWrap);if(gut)patch(gut,gutterRows(ta,fmt),asIs)}
function memo(fn){let M=new Map();return l=>{let h=M.get(l);if(h===undefined){if(M.size>20000)M=new Map();h=fn(l);M.set(l,h)}return h}}
function gutterRows(ta,fmt){const x=ta._forgeEditor;if(x)return x.gutterRows(fmt);const n=(ta.value.match(/\n/g)||[]).length+1,h=[];for(let i=0;i<n;i++){const f=fmt?fmt(i):null,[c,t]=Array.isArray(f)?f:['',f==null?String(i+1):f];h.push(`<div class="fe-g${c?' '+c:''}">${t}</div>`)}return h}
let box=null;const mctx=document.createElement('canvas').getContext('2d');
function popup(){if(box)return box;const st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);
 box=document.createElement('div');box.className='fe-sug';box.hidden=true;box.setAttribute('role','listbox');box.setAttribute('aria-label','Suggestions');document.body.appendChild(box);return box}
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);

/* The keys every Forge code pane understands, for the apps' help panels */
const KEYS=[['Ctrl+Space','Suggest what can go here'],['Enter or Tab','Insert the highlighted suggestion'],['Alt+↑ ↓','Move lines'],['Shift+Alt+↑ ↓','Copy lines'],['Ctrl+Shift+K','Delete lines'],
 ['Ctrl+Enter','New line below (Shift: above)'],['Ctrl+/','Comment or uncomment'],['Ctrl+] [  Tab  Shift+Tab','Indent, outdent'],['Ctrl+D','Select word, then the next match'],['Ctrl+L','Select line'],
 ['Alt+A','Line up the selected lines in columns'],['Ctrl+Shift+[  ]','Fold, unfold the block at the caret (or click the arrow by a line number)'],['Ctrl+Alt+[  ]','Fold all, unfold all'],['Tab in a snippet','Next example field (Shift+Tab: back, Esc: done)'],['Ctrl+Shift+\\','Jump to the matching bracket'],['Home','First character, then start of line'],['Ctrl+G','Go to line'],['F12 or Ctrl+click','Go to definition']];

function attach(ta,o){o=o||{};const IND=o.indent||'\t';const strip=o.strip||(l=>l.replace(/\/\/.*$/,''));
 const indentAfter=o.indentAfter||(l=>/[{(]\s*$/.test(strip(l)));
 let S=null,busy=false;const B=popup();
 const act=n=>{if(o.onAction)try{o.onAction(n)}catch(e){}};
 /* ---------- folding (see the note at the top) ---------- */
 const P=HTMLTextAreaElement.prototype,pd=n=>Object.getOwnPropertyDescriptor(P,n),dV=pd('value'),dS=pd('selectionStart'),dE=pd('selectionEnd');
 const nv=()=>dV.get.call(ta),ns=()=>dS.get.call(ta),ne=()=>dE.get.call(ta),nsel=(a,b,d)=>P.setSelectionRange.call(ta,a,b,d);
 const chunks=new Map(),uid=++UID;let nextId=1,cache={v:null},rcache={t:null};
 function newChunk(hid,head){let id=nextId;const v=nv();for(let k=0;k<4096;k++){id=(nextId+k)%4095+1;if(v.indexOf(enc(id))<0)break}nextId=id%4095+1;chunks.set(id,{hid,head});cver++;return id}
 let cver=0;
 /* the whole text, and how on-screen positions map to it */
 function model(){const v=nv();if(cache.v===v&&cache.c===cver)return cache;const segs=[],hid=[];let full='';
  if(v.indexOf(MK)<0){cache={v,c:cver,full:v,segs:[{n:0,f:0,len:v.length}],hid,vmap:null,heads:new Map()};return cache}
  const rem=[],ins=[];MKRE.lastIndex=0;let r;
  while((r=MKRE.exec(v))){const id=dec(r[1]);let e=v.indexOf('\n',r.index);if(e<0)e=v.length;rem.push(r.index);ins.push({e,id,t:(chunks.get(id)||{}).hid||''})}
  ins.sort((a,b)=>a.e-b.e);let i=0,ri=0,ii=0;
  for(;;){const nr=ri<rem.length?rem[ri]:Infinity,ni=ii<ins.length?ins[ii].e:Infinity,nx=Math.min(nr,ni),to=Math.min(nx,v.length);
   if(to>i){segs.push({n:i,f:full.length,len:to-i});full+=v.slice(i,to);i=to}
   if(nx===Infinity)break;
   if(nr<=ni){i=nr+MKL;ri++}else{const x=ins[ii++];if(x.t)hid.push({f:full.length,len:x.t.length,id:x.id,n:x.e});full+=x.t}}
  /* line maps: vmap[full line] = screen line or -1; heads: full line -> fold id */
  const vmap=[],heads=new Map();let ln=0,vl=0,pos=0;
  for(const h of hid){while(true){const nl=full.indexOf('\n',pos);if(nl<0||nl>=h.f)break;vmap[ln++]=vl++;pos=nl+1}
   heads.set(ln,h.id);const n=(h.f+h.len>h.f?full.slice(h.f,h.f+h.len).split('\n').length-1:0);vmap[ln++]=vl++;for(let k=0;k<n;k++)vmap[ln++]=-1;pos=h.f+h.len+1}
  while(pos<=full.length){const nl=full.indexOf('\n',pos);vmap[ln++]=vl++;if(nl<0)break;pos=nl+1}
  cache={v,c:cver,full,segs,hid,vmap,heads};return cache}
 function toFull(n){const m=model();let f=0,got=false;for(const s of m.segs){if(s.n>n||got&&s.n===n)break;f=s.f+Math.min(n-s.n,s.len);got=true}return f}
 function toView(f,open){let m=model();for(const h of m.hid)if(f>h.f&&f<h.f+h.len){if(!open)return h.n;unfoldId(h.id);return toView(f,false)}
  let n=0,got=false;for(const s of m.segs){if(s.f>f||got&&s.f===f)break;n=s.n+Math.min(f-s.f,s.len);got=true}return n}
 const plain=()=>nv().indexOf(MK)<0;
 Object.defineProperty(ta,'value',{configurable:true,get:()=>plain()?nv():model().full,set:v=>setAll(String(v==null?'':v))});
 Object.defineProperty(ta,'selectionStart',{configurable:true,get:()=>plain()?ns():toFull(ns()),set:a=>ta.setSelectionRange(a,Math.max(a,ta.selectionEnd))});
 Object.defineProperty(ta,'selectionEnd',{configurable:true,get:()=>plain()?ne():toFull(ne()),set:b=>ta.setSelectionRange(Math.min(ta.selectionStart,b),b)});
 ta.setSelectionRange=function(a,b,d){if(plain())return nsel(a,b,d);toView(a,true);toView(b,true);nsel(toView(a),toView(b),d)};
 ta.setRangeText=function(t,a,b,mode){if(arguments.length<3)return P.setRangeText.call(ta,t);if(!plain()){toView(a,true);toView(b,true);a=toView(a);b=toView(b)}return P.setRangeText.call(ta,t,a,b,mode||'preserve')};
 /* foldable blocks: first line -> last hidden line */
 function ranges(L){const key=L.join('\n');if(rcache.t===key)return rcache.R;const R=new Map(),st=[],Q=o.quotes||'"';
  for(let i=0;i<L.length;i++){const s=strip(L[i]);let q=null;
   for(let j=0;j<s.length;j++){const c=s[j];if(q){if(c==='\\')j++;else if(c===q)q=null;continue}if(Q.includes(c)){q=c;continue}
    if(c==='{')st.push(i);else if(c==='}'&&st.length){const a=st.pop(),e=/^\s*\}/.test(s)&&j===s.indexOf('}')?i-1:i;if(e>a&&!(R.get(a)>=e))R.set(a,e)}}}
  const ind=l=>{let w=0;for(const ch of l){if(ch===' ')w++;else if(ch==='\t')w+=4-w%4;else break}return w};
  for(let i=0;i<L.length;i++){if(R.has(i)||!L[i].trim())continue;const w=ind(L[i]);let j=i+1,last=-1;
   for(;j<L.length;j++){if(!L[j].trim())continue;if(ind(L[j])<=w)break;last=j}if(last>i)R.set(i,last)}
  rcache={t:key,R};return R}
 function lineStartF(L,ln){let a=0;for(let i=0;i<ln;i++)a+=L[i].length+1;return a}
 function keepScroll(fn){const els=[];for(let el=ta;el&&el!==document.documentElement;el=el.parentElement)els.push([el,el.scrollTop,el.scrollLeft]);fn();for(const [el,t,l] of els){el.scrollTop=t;el.scrollLeft=l}}
 let fbusy=false;
 function editNative(a,b,t){keepScroll(()=>{busy=fbusy=true;let ok=false;if(ta.offsetParent!==null){ta.focus({preventScroll:true});nsel(a,b);ok=typeIn(ta,t)}
  if(!ok){P.setRangeText.call(ta,t,a,b,'end');told(ta)}busy=fbusy=false})}
 function withSel(fn){const a=ta.selectionStart,b=ta.selectionEnd,d=ta.selectionDirection;fn();return[a,b,d]}
 function fold(ln){const m=model(),L=m.full.split('\n');if(ln==null)ln=foldTarget(L);if(ln==null||m.heads.has(ln))return false;const e=ranges(L).get(ln);if(e==null)return false;
  const a=lineStartF(L,ln)+L[ln].length,b=lineStartF(L,e)+L[e].length,id=newChunk(m.full.slice(a,b),L[ln]);
  let [s0,s1,d]=withSel(()=>{});const cl=x=>x>a&&x<=b?a:x;editNative(toView(a),toView(b),enc(id));ta.setSelectionRange(cl(s0),cl(s1),d);act('fold');return true}
 /* Ctrl+Shift+[: the block the caret's line starts, else the smallest block around it */
 function foldTarget(L){const ln=ta.value.slice(0,ta.selectionStart).split('\n').length-1,R=ranges(L),m=model();if(R.has(ln)&&!m.heads.has(ln))return ln;
  let best=null;for(const [a,e] of R)if(a<ln&&ln<=e+1&&!m.heads.has(a)&&(best==null||a>best))best=a;return best}
 function unfoldId(id){const v=nv(),k=v.indexOf(enc(id)),c=chunks.get(id);if(k<0||!c)return false;let e=v.indexOf('\n',k);if(e<0)e=v.length;
  /* replace from the line start: the marker joins the character before it, so a range can't start inside it */
  const ls=v.lastIndexOf('\n',k-1)+1,f0=toFull(ns()),f1=toFull(ne());editNative(ls,e,v.slice(ls,k)+v.slice(k+MKL,e)+c.hid);nsel(toView(f0),toView(f1));act('unfold');return true}
 function unfold(ln){const m=model();if(ln==null){ln=ta.value.slice(0,ta.selectionStart).split('\n').length-1}const id=m.heads.get(ln);return id!=null&&unfoldId(id)}
 function nativeOf(full,pick){const L=full.split('\n'),R=ranges(L),out=[];let skip=-1;
  for(let i=0;i<L.length;i++){if(i<=skip)continue;const e=pick.has(i)?R.get(i):null;
   if(e!=null){out.push(L[i]+enc(newChunk('\n'+L.slice(i+1,e+1).join('\n'),L[i])));skip=e}else out.push(L[i])}return out.join('\n')}
 function foldAll(){const full=ta.value,R=ranges(full.split('\n')),pick=new Set();let end=-1;for(const a of [...R.keys()].sort((x,y)=>x-y)){if(a<=end)continue;pick.add(a);end=R.get(a)}
  const [s0,s1]=[ta.selectionStart,ta.selectionEnd],nt=nativeOf(full,pick);if(nt===nv())return;editNative(0,nv().length,nt);ta.setSelectionRange(Math.min(s0,full.length),Math.min(s1,full.length));
  const m=model();for(const h of m.hid)if(s0>h.f&&s0<h.f+h.len){nsel(h.n,h.n);break}act('fold')}
 function unfoldAll(){if(plain())return;const full=ta.value,s0=ta.selectionStart,s1=ta.selectionEnd;editNative(0,nv().length,full);nsel(s0,s1);act('unfold')}
 /* the app replaced the text: fold the same blocks again where their first lines are still there */
 function setAll(v){v=v.replace(MKRE,'');if(plain()){dV.set.call(ta,v);return}const m=model(),L=m.full.split('\n'),keep=[];
  for(const [ln] of m.heads){const t=L[ln];let k=0;for(let i=0;i<ln;i++)if(L[i]===t)k++;keep.push([t,k])}
  const N=v.split('\n'),R=ranges(N),pick=new Set();for(const [t,k] of keep){let c=0;for(let i=0;i<N.length;i++)if(N[i]===t&&c++===k){if(R.has(i))pick.add(i);break}}
  dV.set.call(ta,pick.size?nativeOf(v,pick):v)}
 /* Backspace or Delete that would join a folded line with its neighbour opens the fold first */
 function guardDelete(e){const back=e.key==='Backspace';if(!back&&e.key!=='Delete')return;const v=nv(),p=ns();if(p!==ne()||v.indexOf(MK)<0)return;
  const ls=v.lastIndexOf('\n',p-1)+1;let le=v.indexOf('\n',p);if(le<0)le=v.length;const line=v.slice(ls,le);MKRE.lastIndex=0;const r=MKRE.exec(line);
  const ids=[];const add=s=>{MKRE.lastIndex=0;let x;while((x=MKRE.exec(s)))ids.push(dec(x[1]))};
  if(back){if(p===ls&&ls>0)add(v.slice(v.lastIndexOf('\n',ls-2)+1,ls-1));else if(r&&(e.ctrlKey||e.altKey||e.metaKey||p>ls+r.index&&p<=ls+r.index+MKL))ids.push(dec(r[1]))}
  else if(r&&(p>=ls+r.index||!v.slice(p,le).replace(MKRE,'')||e.ctrlKey))ids.push(dec(r[1]));
  ids.forEach(unfoldId)}
 /* copy and cut carry the folded lines too */
 function clip(e){if(plain()||ns()===ne())return;const a=ta.selectionStart,b=ta.selectionEnd;e.preventDefault();e.clipboardData.setData('text/plain',ta.value.slice(a,b));if(e.type==='cut')replace(a,b,'')}
 ta.addEventListener('copy',clip);ta.addEventListener('cut',clip);
 /* a click past the end of a folded line (on the ⋯) opens it */
 ta.addEventListener('click',e=>{if(plain()||ns()!==ne())return;const v=nv(),p=ns();let le=v.indexOf('\n',p);if(le<0)le=v.length;if(p!==le)return;const ls=v.lastIndexOf('\n',p-1)+1;MKRE.lastIndex=0;const r=MKRE.exec(v.slice(ls,le));if(!r)return;
  const st=getComputedStyle(ta),tab=+st.tabSize||4;mctx.font=`${st.fontSize} ${st.fontFamily}`;const cw=mctx.measureText('MMMMMMMMMM').width/10,col=v.slice(ls,le).replace(MKRE,'').replace(/\t/g,' '.repeat(tab)).length;
  const x=e.clientX-ta.getBoundingClientRect().left-parseFloat(st.paddingLeft)+(/(auto|scroll)/.test(st.overflowX)?ta.scrollLeft:0);if(x>col*cw+2)unfoldId(dec(r[1]))});
 function gutterRows(fmt){const m=model(),L=m.full.split('\n'),R=ranges(L),h=[];
  for(let i=0;i<L.length;i++){if(m.vmap&&m.vmap[i]<0)continue;const f=fmt?fmt(i):null,[cls,txt]=Array.isArray(f)?f:['',f==null?String(i+1):f],fo=!!(m.heads&&m.heads.has(i));
   h.push(`<div class="fe-g${cls?' '+cls:''}">${txt}${fo||R.has(i)?`<b class="fe-ch${fo?' fc':''}" data-fe="${uid}" data-fold="${i}" title="${fo?'Unfold':'Fold'} (Ctrl+Shift+${fo?']':'['})"></b>`:''}</div>`)}return h}
 function viewHTML(H){const m=model();if(!m.hid.length)return H;const out=[];
  for(let i=0;i<H.length;i++){if(m.vmap[i]<0)continue;const id=m.heads.get(i);let h=H[i];
   if(id!=null){const n=(chunks.get(id)||{hid:''}).hid.split('\n').length-1;h+=`<span class="fe-pill" title="${n} folded line${n===1?'':'s'}: click to open">⋯</span>`}out.push(h)}return out}
 const viewLine=ln=>{const m=model();if(!m.vmap)return ln;let i=Math.min(ln,m.vmap.length-1);while(i>0&&m.vmap[i]<0)i--;return Math.max(0,m.vmap[i]||0)};
 /* ---------- snippet fields: ${1:John Smith} ---------- */
 let SN=null;
 function parseSnip(t){const stops=[];let out='',last=0,r;const re=/\$\{(\d+):([^}]*)\}|\$(\d+)/g;
  while((r=re.exec(t))){out+=t.slice(last,r.index);const n=+(r[1]||r[3]),x=r[2]||'';stops.push({n,a:out.length,b:out.length+x.length});out+=x;last=re.lastIndex}
  out+=t.slice(last);stops.sort((x,y)=>(x.n||1e9)-(y.n||1e9));return{text:out,stops}}
 function snipGo(i){if(!SN)return;if(i<0)i=0;if(i>=SN.stops.length){SN=null;return}SN.i=i;const s=SN.stops[i];ta.setSelectionRange(s.a,s.b);reveal(s.a);if(i===SN.stops.length-1)SN=null}
 ta.addEventListener('beforeinput',e=>{if(SN&&!fbusy)SN.pre={s:ta.selectionStart,e:ta.selectionEnd,len:ta.value.length,t:e.inputType||''}});
 function snipInput(){if(fbusy)return;const len=ta.value.length,d=len-SN.len,x=SN.pre,cur=SN.stops[SN.i];SN.len=len;SN.pre=null;if(!d&&!x)return;
  if(x){const s=x.t==='deleteContentBackward'&&x.s===x.e?x.s-1:x.s,en=x.t==='deleteContentForward'&&x.s===x.e?x.e+1:x.e;if(s<cur.a||en>cur.b){SN=null;return}}
  else{const p=ta.selectionStart;if(p<cur.a||p>cur.b+d){SN=null;return}}
  cur.b+=d;SN.stops.forEach((t,k)=>{if(k!==SN.i&&t.a>=cur.a&&(t.a>cur.a||k>SN.i)){t.a+=d;t.b+=d}})}
 /* edits go through insertText so Ctrl+Z works; our own edits don't open suggestions */
 function insert(t){ta.focus({preventScroll:true});if(t===''&&ta.selectionStart===ta.selectionEnd)return;quietly(()=>{if(!typeIn(ta,t)){ta.setRangeText(t,ta.selectionStart,ta.selectionEnd,'end');told(ta)}});reveal(ta.selectionStart)}
 function quietly(fn){const was=busy;busy=true;try{fn()}finally{busy=was}}
 function replace(a,b,t,s0,s1){edit(ta,a,b,t);if(s0!=null)ta.setSelectionRange(s0,s1)}
 function selLines(){const v=ta.value,s0=ta.selectionStart,s1=ta.selectionEnd,a=v.lastIndexOf('\n',s0-1)+1,e=s1>s0&&v[s1-1]==='\n'?s1-1:s1;let b=v.indexOf('\n',e);if(b<0)b=v.length;if(!plain())for(const h of model().hid)if(h.f===b){b=h.f+h.len;break}return[a,b]}
 function moveLines(dir){const v=ta.value,[a,b]=selLines(),s0=ta.selectionStart,s1=ta.selectionEnd,blk=v.slice(a,b);
  if(dir<0){if(a===0)return;const pa=v.lastIndexOf('\n',a-2)+1,prev=v.slice(pa,a-1),d=prev.length+1;replace(pa,b,blk+'\n'+prev,s0-d,s1-d)}
  else{if(b>=v.length)return;let ne=v.indexOf('\n',b+1);if(ne<0)ne=v.length;const next=v.slice(b+1,ne),d=next.length+1;replace(a,ne,next+'\n'+blk,s0+d,s1+d)}act('move')}
 function copyLines(dir){const v=ta.value,[a,b]=selLines(),s0=ta.selectionStart,s1=ta.selectionEnd,blk=v.slice(a,b);
  if(dir>0)replace(b,b,'\n'+blk,s0+blk.length+1,s1+blk.length+1);else replace(a,a,blk+'\n',s0,s1);act('copy')}
 function deleteLines(){const v=ta.value;let [a,b]=selLines();if(b<v.length)b++;else if(a>0)a--;ta.setSelectionRange(a,b);insert('');
  const p=Math.min(a+(v[a]==='\n'&&a>0?1:0),ta.value.length);ta.setSelectionRange(p,p);act('delete')}
 function newLine(above){const v=ta.value,[a,b]=selLines(),line=v.slice(a,b);let ind=/^[\t ]*/.exec(line)[0];if(above){replace(a,a,ind+'\n',a+ind.length,a+ind.length);return}
  if(indentAfter(line))ind+=IND;const t='\n'+ind;replace(b,b,t,b+t.length,b+t.length)}
 function shiftLines(out){const v=ta.value,[a,b]=selLines(),s0=ta.selectionStart,s1=ta.selectionEnd,L=v.slice(a,b).split('\n');const w=IND==='\t'?4:IND.length,re=new RegExp('^(\\t| {1,'+w+'})');
  const N=L.map(l=>out?l.replace(re,''):(l||L.length===1?IND+l:l));const nb=N.join('\n');const d0=N[0].length-L[0].length;
  replace(a,b,nb,Math.max(a,s0+d0),s1===s0?Math.max(a,s0+d0):a+nb.length-(b-s1))}
 function toggleComment(){const v=ta.value,[a,b]=selLines(),L=v.slice(a,b).split('\n'),all=L.filter(l=>l.trim()).every(l=>/^\s*\/\//.test(l));
  const N=L.map(l=>all?l.replace(/^(\s*)\/\/ ?/,'$1'):l.trim()?l.replace(/^(\s*)/,'$1// '):l).join('\n');replace(a,b,N,a,a+N.length);act('comment')}
 function reveal(i){const ln=nv().slice(0,toView(i)).split('\n').length-1,lh=lineH();let el=ta;
  while(el&&el!==document.body){if(el.scrollHeight>el.clientHeight+2&&/(auto|scroll)/.test(getComputedStyle(el).overflowY)||el===ta&&ta.scrollHeight>ta.clientHeight+2)break;el=el.parentElement}
  if(!el||el===document.body)return;const y=ln*lh+(el===ta?0:ta.offsetTop);if(y<el.scrollTop+lh||y>el.scrollTop+el.clientHeight-3*lh)el.scrollTop=Math.max(0,y-el.clientHeight/3)}
 function selectNext(){const v=ta.value,s0=ta.selectionStart,s1=ta.selectionEnd;
  if(s0===s1){let a=s0,b=s0;while(a>0&&/[\w#@-]/.test(v[a-1]))a--;while(b<v.length&&/[\w-]/.test(v[b]))b++;if(b>a)ta.setSelectionRange(a,b);return}
  const t=v.slice(s0,s1);let i=v.indexOf(t,s1);if(i<0)i=v.indexOf(t);if(i>=0){ta.setSelectionRange(i,i+t.length);reveal(i)}act('select-next')}
 function smartHome(shift){const v=ta.value,back=ta.selectionDirection==='backward',p=ta.selectionStart===ta.selectionEnd?ta.selectionStart:back?ta.selectionStart:ta.selectionEnd;
  const ls=v.lastIndexOf('\n',p-1)+1,fi=ls+/^[\t ]*/.exec(v.slice(ls))[0].length,t=p===fi?ls:fi;
  if(shift){const an=back?ta.selectionEnd:ta.selectionStart;ta.setSelectionRange(Math.min(t,an),Math.max(t,an),t<an?'backward':'forward')}else ta.setSelectionRange(t,t)}
 function matchBracket(){const v=ta.value,p=ta.selectionStart,O='{[(',C='}])';let i=-1;
  for(const q of [p,p-1])if(q>=0&&(O+C).includes(v[q])){i=q;break}if(i<0)return;
  const c=v[i],open=O.includes(c),pair=open?C[O.indexOf(c)]:O[C.indexOf(c)],dir=open?1:-1;let d=0;
  for(let j=i;j>=0&&j<v.length;j+=dir){if(v[j]===c)d++;else if(v[j]===pair){d--;if(!d){ta.setSelectionRange(j,j);reveal(j);return}}}}
 /* ---------- suggestions ---------- */
 /* Alt+A: line up the selected lines (or the block of lines around the caret with the same indent) in columns */
 function align(){if(o.alignAt===false)return;const v=ta.value;let a,b;
  if(v.slice(ta.selectionStart,ta.selectionEnd).includes('\n'))[a,b]=selLines();
  else{[a,b]=selLines();const ind=/^[\t ]*/.exec(v.slice(a,b))[0],same=(x,y)=>{const l=v.slice(x,y);return l.trim()&&/^[\t ]*/.exec(l)[0]===ind};
   if(!v.slice(a,b).trim())return;
   while(a>0){const p=v.lastIndexOf('\n',a-2)+1;if(!same(p,a-1))break;a=p}
   while(b<v.length){let n=v.indexOf('\n',b+1);if(n<0)n=v.length;if(!same(b+1,n))break;b=n}}
  const old=v.slice(a,b),L=old.split('\n');if(L.length<2)return;
  const ln=v.slice(a,ta.selectionStart).split('\n').length-1,had=ta.selectionStart!==ta.selectionEnd;
  const N=alignLines(L,{at:o.alignAt,quotes:o.quotes,tab:parseInt(getComputedStyle(ta).tabSize)||4}),t=N.join('\n');
  if(t===old)return;let s0=a,s1=a+t.length;if(!had){s0=s1=a+N.slice(0,ln+1).join('\n').length}
  replace(a,b,t,s0,s1);if(o.onAction)o.onAction('align')}
 function lineH(){if(o.lineHeight)return o.lineHeight();const st=getComputedStyle(ta),lh=parseFloat(st.lineHeight);return isNaN(lh)?parseFloat(st.fontSize)*1.4:lh}
 function ctx(force){const v=ta.value,p=ta.selectionStart;if(ta.selectionEnd!==p)return null;const ls=v.lastIndexOf('\n',p-1)+1;
  return{value:v,pos:p,before:v.slice(ls,p),lineStart:ls,line:v.slice(0,ls).split('\n').length-1,force:!!force}}
 function suggest(force){if(!o.suggest){close();return}const c=ctx(force);let r=null;if(c)try{r=o.suggest(c)}catch(e){console.warn('ForgeEditor suggest',e)}
  if(!r||!r.items||!r.items.length){close();return}let items=r.items.slice(0,40);
  const typed=c.value.slice(r.from,r.to);if(!force&&items.length===1&&!items[0].snip&&(items[0].ins||items[0].label)===typed){close();return}
  S={from:r.from,to:r.to,items,i:0,force:!!force};reveal(c.pos);draw();if(force)act('suggest')}
 function draw(){if(!S){B.hidden=true;return}const v=nv(),fr=toView(S.from),ls=v.lastIndexOf('\n',fr-1)+1,li=v.slice(0,fr).split('\n').length-1;
  const st=getComputedStyle(ta),tab=+st.tabSize||4,col=v.slice(ls,fr).replace(/\t/g,' '.repeat(tab)).length;mctx.font=`${st.fontSize} ${st.fontFamily}`;
  const cw=mctx.measureText('MMMMMMMMMM').width/10,rc=ta.getBoundingClientRect(),lh=lineH();
  B.innerHTML=S.items.map((x,i)=>`<button type="button" tabindex="-1" class="${i===S.i?'on':''}" data-si="${i}" role="option" aria-selected="${i===S.i}"><span>${esc(x.label)}</span><small>${esc(x.hint||'')}</small></button>`).join('')+'<div class="ft">↑↓ choose · Enter or Tab insert · Esc close</div>';B.hidden=false;B._owner=api;
  const own=/(auto|scroll)/.test(st.overflowY+st.overflowX);/* a textarea that grows inside a scrolling pane doesn't scroll itself */
  let X=rc.left+parseFloat(st.paddingLeft)+col*cw-4-(own?ta.scrollLeft:0),Y=rc.top+parseFloat(st.paddingTop)+(li+1)*lh+2-(own?ta.scrollTop:0);
  if(Y>innerHeight||Y<rc.top-lh){close();return}if(Y+B.offsetHeight>innerHeight-8)Y=Y-lh-B.offsetHeight-4;
  B.style.left=Math.max(4,Math.min(X,innerWidth-B.offsetWidth-4))+'px';B.style.top=Y+'px';const on=B.querySelector('.on');if(on)on.scrollIntoView({block:'nearest'})}
 function close(){S=null;if(B._owner===api||!B._owner)B.hidden=true}
 function accept(i){if(!S)return;const x=S.items[i],from=S.from,to=S.to;let t;
  if(x.snip!=null){const v=ta.value,ls=v.lastIndexOf('\n',from-1)+1,ind=/^[\t ]*/.exec(v.slice(ls,from))[0];t=x.snip.split('\n').map((l,j)=>j?ind+l:l).join('\n')}else t=x.ins!=null?x.ins:x.label;
  const ps=x.snip!=null?parseSnip(t):{text:t,stops:[]},fin=ps.stops.find(z=>z.n===0),k=fin?fin.a:-1,fields=ps.stops.filter(z=>z.n>0);t=ps.text;
  let skip=false;if(x.close){if(ta.value[to]===x.close)skip=true;else if(k<0)t+=x.close}
  S=null;B.hidden=true;SN=null;replace(from,to,t);let p=k>=0?from+k:from+t.length+(skip?1:0);
  if(fields.length){SN={stops:[...fields.map(z=>({n:z.n,a:from+z.a,b:from+z.b})),{n:0,a:p,b:p}],i:0,len:ta.value.length};snipGo(0);act('snippet');return}
  ta.setSelectionRange(p,p);
  if(x.again||/[@(\[:]\s*$/.test(t.slice(0,k>=0?k:t.length))&&x.again!==false)setTimeout(()=>suggest(false),0)}
 /* ---------- keys ---------- */
 function key(e){const c=e.ctrlKey||e.metaKey,k=e.key;
  if(S){if(k==='ArrowDown'||k==='ArrowUp'){e.preventDefault();S.i=(S.i+(k==='ArrowDown'?1:-1)+S.items.length)%S.items.length;draw();return}
   if(k==='PageDown'||k==='PageUp'){e.preventDefault();S.i=Math.max(0,Math.min(S.items.length-1,S.i+(k==='PageDown'?8:-8)));draw();return}
   if((k==='Enter'||k==='Tab')&&!c&&!e.shiftKey&&!e.altKey){e.preventDefault();accept(S.i);return}
   if(k==='Escape'){e.preventDefault();e.stopPropagation();close();return}}
  if(SN&&k==='Tab'&&!c&&!e.altKey){e.preventDefault();snipGo(SN.i+(e.shiftKey?-1:1));return}
  if(SN&&k==='Escape'){e.preventDefault();e.stopPropagation();SN=null;return}
  if(SN&&k==='Enter'&&!c)SN=null;
  if(c&&(e.shiftKey||e.altKey)&&(e.code==='BracketLeft'||e.code==='BracketRight'||k==='{'||k==='}'||k==='['||k===']')){const open=e.code==='BracketRight'||k===']'||k==='}';e.preventDefault();close();
   if(e.altKey&&!e.shiftKey)(open?unfoldAll:foldAll)();else(open?unfold:fold)();return}
  guardDelete(e);
  if(e.altKey&&!c&&(k==='ArrowUp'||k==='ArrowDown')){e.preventDefault();(e.shiftKey?copyLines:moveLines)(k==='ArrowUp'?-1:1);close();return}
  if(c&&e.shiftKey&&k.toLowerCase()==='k'){e.preventDefault();deleteLines();close();return}
  if(e.altKey&&!c&&!e.shiftKey&&(e.code==='KeyA'||k.toLowerCase()==='a')&&o.alignAt!==false){e.preventDefault();close();align();return}
  if(c&&e.shiftKey&&(k==='|'||k==='\\'||e.code==='Backslash')){e.preventDefault();matchBracket();return}
  if(c&&k==='Enter'){e.preventDefault();newLine(e.shiftKey);close();return}
  if(c&&!e.altKey&&(k==='/'||e.code==='Slash')){e.preventDefault();toggleComment();return}
  if(c&&!e.altKey&&(k===']'||k==='[')){e.preventDefault();shiftLines(k==='[');return}
  if(c&&!e.shiftKey&&!e.altKey&&k.toLowerCase()==='d'){e.preventDefault();selectNext();return}
  if(c&&!e.shiftKey&&!e.altKey&&k.toLowerCase()==='l'){e.preventDefault();const [a,b]=selLines();ta.setSelectionRange(a,Math.min(b+1,ta.value.length));return}
  if(c&&!e.shiftKey&&!e.altKey&&k.toLowerCase()==='g'&&o.gotoLine){e.preventDefault();o.gotoLine();return}
  if(c&&(k===' '||e.code==='Space')){e.preventDefault();suggest(true);return}
  if(k==='F12'&&o.def){e.preventDefault();o.def(ta.selectionStart);return}
  if(k==='Home'&&!c&&!e.altKey){e.preventDefault();smartHome(e.shiftKey);return}
  if(k==='Tab'&&!c&&!e.altKey){e.preventDefault();const v=ta.value;if(e.shiftKey||v.slice(ta.selectionStart,ta.selectionEnd).includes('\n'))shiftLines(e.shiftKey);else insert(IND);return}
  if(k==='Enter'&&!c&&!e.altKey&&!e.isComposing){const v=ta.value,s=ta.selectionStart,ls=v.lastIndexOf('\n',s-1)+1,line=v.slice(ls,s);let ind=/^[\t ]*/.exec(line)[0];
   const open=indentAfter(line),between=/[{(\[]\s*$/.test(strip(line))&&'}])'.includes(v[ta.selectionEnd]||'');e.preventDefault();close();
   if(between){insert('\n'+ind+IND+'\n'+ind);const p=s+ind.length+IND.length+1;ta.setSelectionRange(p,p)}else insert('\n'+ind+(open?IND:''));return}
  if((k==='}'||k===')'||k===']')&&!c&&!e.altKey){const v=ta.value,s=ta.selectionStart;
   if(s===ta.selectionEnd&&v[s]===k){e.preventDefault();close();ta.setSelectionRange(s+1,s+1);return}
   if(k==='}'){const ls=v.lastIndexOf('\n',s-1)+1,before=v.slice(ls,s);if(before&&/^[\t ]+$/.test(before)){e.preventDefault();const nb=before.endsWith(IND)?before.slice(0,-IND.length):before.replace(/(\t| {1,4})$/,'');replace(ls,s,nb+'}');return}}}
  if(PAIRS[k]&&!c&&!e.altKey){const s=ta.selectionStart,t=ta.selectionEnd,v=ta.value;
   if(s!==t){e.preventDefault();replace(s,t,k+v.slice(s,t)+PAIRS[k],s+1,t+1);return}
   if(k==='"'&&v[s]==='"'){e.preventDefault();ta.setSelectionRange(s+1,s+1);return}
   if(!v[s]||/[\s\]})),]/.test(v[s])){if(k==='"'&&/[\w"]/.test(v[s-1]||''))return;e.preventDefault();insert(k+PAIRS[k]);ta.setSelectionRange(s+1,s+1);if(S||k==='['||k==='(')suggest(false);return}}
  if(k==='Backspace'&&!c&&!e.altKey&&ta.selectionStart===ta.selectionEnd){const s=ta.selectionStart,v=ta.value;if(PAIRS[v[s-1]]&&v[s]===PAIRS[v[s-1]]){e.preventDefault();replace(s-1,s+1,'');return}}
  if(k==='Escape'&&o.onEscape){o.onEscape(e)}}
 ta.addEventListener('keydown',key);
 ta.addEventListener('input',e=>{if(SN)snipInput();if(busy)return;const t=e.inputType||'';if(SN&&!S)return;if(S||/^insert/.test(t)&&t!=='insertLineBreak'&&t!=='insertFromPaste')suggest(!!(S&&S.force))});
 ta.addEventListener('keyup',e=>{if(S&&/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key))suggest(S.force)});
 ta.addEventListener('click',e=>{close();if(SN){const p=ta.selectionStart,s=SN.stops[SN.i];if(!s||p<s.a||p>s.b)SN=null}if((e.ctrlKey||e.metaKey)&&o.def)o.def(ta.selectionStart)});
 ta.addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==ta)close()},120));
 ta.addEventListener('scroll',()=>{if(S)draw()});
 document.addEventListener('scroll',e=>{if(S&&e.target!==B&&e.target.contains&&e.target.contains(ta))draw()},true);
 addEventListener('resize',()=>{if(S)draw()});
 B.addEventListener('mousedown',e=>{if(B._owner!==api)return;const b=e.target.closest('[data-si]');e.preventDefault();if(b)accept(+b.dataset.si)});
 if(o.gutter)o.gutter.classList.add('fe-gut');
 const api={suggest,close,get open(){return !!S},toggleComment,moveLines,copyLines,deleteLines,insert,shiftLines,selectNext,align,
  fold,unfold,foldAll,unfoldAll,toggleFold:ln=>model().heads.has(ln)?unfold(ln):fold(ln),get folded(){return !plain()},quietly,view:viewHTML,gutterRows,gutter:f=>gutterRows(f).join(''),viewLine,get snippet(){return !!SN}};
 REG.set(uid,api);ta._forgeEditor=api;return api}

/* Split lines into cells and pad them so the cells line up. Leading indent and the text inside cells are kept;
   only the spaces between cells change, so running it again gives the same result. */
function cellsOf(body,at,Q){const cells=[];let st=0,typ='',q=null,d=0,obj=false;
 const kind=x=>x[0]==='['||x[0]==='{'||x[0]==='@'?x[0]:x.startsWith('//')?'//':x[0]==='~'?'~':/^\d+(\.\d+)?%/.test(x)?'%':at==='words'?'w':(/^[A-Za-z]+/.exec(x)||[x[0]])[0].toLowerCase();
 const cut=(i,t)=>{const c=body.slice(st,i).replace(/\s+$/,'');if(c||cells.length)cells.push({t:typ,s:c});st=i;typ=t};
 for(let i=0;i<body.length;i++){const c=body[i];
  if(q){if(c==='\\')i++;else if(c===q)q=null;continue}
  const gap=i>0&&/\s/.test(body[i-1])&&!/\s/.test(c);
  if(gap&&body.startsWith('//',i)){cut(i,'//');break}
  if(gap&&d===0&&(at==='words'||at.test(body.slice(i)))){cut(i,kind(body.slice(i)));if(c==='{')obj=true}
  if(c===','&&d===1&&obj){cut(i,',');continue}
  if(Q.includes(c)){q=c;continue}
  if('{[('.includes(c))d++;else if('}])'.includes(c)){d=Math.max(0,d-1);if(!d)obj=false}}
 cells.push({t:typ,s:body.slice(st).replace(/\s+$/,'')});return cells}
function alignLines(L,o){o=o||{};const at=o.at==null?/^[\[{@]/:o.at,Q=o.quotes||'"',tab=o.tab||4;
 const vis=s=>{let w=0;for(const ch of s)w=ch==='\t'?w+tab-w%tab:w+1;return w};
 const rows=L.map(l=>{const ind=/^[\t ]*/.exec(l)[0],body=l.slice(ind.length).replace(/\s+$/,'');return body?{ind,c:cellsOf(body,at,Q)}:null});
 /* one column order for every row: merge each row's cell kinds into it, keeping the order (longest common subsequence) */
 let G=[];for(const r of rows){if(!r)continue;const S=r.c.map(x=>x.t),n=G.length,m=S.length,dp=[];
  for(let i=n;i>=0;i--){dp[i]=[];for(let j=m;j>=0;j--)dp[i][j]=i===n||j===m?0:G[i]===S[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1])}
  const M=[];let i=0,j=0;while(i<n||j<m){if(i<n&&j<m&&G[i]===S[j]){M.push(G[i]);i++;j++}else if(j>=m||i<n&&dp[i+1][j]>=dp[i][j+1])M.push(G[i++]);else M.push(S[j++])}G=M}
 const W=G.map(()=>0);
 for(const r of rows){if(!r)continue;let g=0;r.at=r.c.map(x=>{while(G[g]!==x.t)g++;return g++});
  r.c.forEach((x,k)=>{const w=(r.at[k]===0?vis(r.ind):0)+[...x.s].length;if(k<r.c.length-1)W[r.at[k]]=Math.max(W[r.at[k]],w)})}
 return L.map((l,i)=>{const r=rows[i];if(!r)return l;let out=r.ind,col=vis(r.ind),start=0;
  r.c.forEach((x,k)=>{const g=r.at[k];let target=0;for(let j=0;j<g;j++)if(W[j])target+=W[j]+1;
   if(k)out+=' '.repeat(Math.max(1,target-col));else out+=' '.repeat(Math.max(0,target-col));
   out+=x.s;col=vis(out)});return out})}

/* Helpers the apps share when building suggestions */
const match=(q,...xs)=>{q=String(q||'').toLowerCase();if(!q)return 1;let best=0;for(const x of xs){const s=String(x||'').toLowerCase();if(s.startsWith(q))return 2;if(s.includes(q))best=1}return best};
function rank(items,q,fields){return items.map(x=>({x,s:match(q,...(fields?fields(x):[x.label]))})).filter(r=>r.s).sort((a,b)=>b.s-a.s).map(r=>r.x)}
/* fold arrows in any gutter */
document.addEventListener('mousedown',e=>{const b=e.target.closest&&e.target.closest('.fe-ch[data-fe]');if(!b)return;e.preventDefault();e.stopPropagation();const x=REG.get(+b.dataset.fe);if(x)x.toggleFold(+b.dataset.fold)},true);
const of=ta=>ta&&ta._forgeEditor||null;
window.ForgeEditor={attach,edit,paint,memo,KEYS,match,rank,alignLines,of,
 view:(ta,H)=>{const x=of(ta);return x?x.view(H):H},
 gutter:(ta,fmt)=>gutterRows(ta,fmt).join(''),
 viewLine:(ta,ln)=>{const x=of(ta);return x?x.viewLine(ln):ln}};
})();
