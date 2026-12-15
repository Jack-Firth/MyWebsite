/* Forge code editor: the same VS Code-style keys and autocomplete for every Forge app's code pane.
   ForgeEditor.attach(textarea, opts) adds them to a plain <textarea>. Each app keeps its own highlighting
   and parser, and tells the editor what to suggest through opts.suggest.

   opts:
     indent      '\t' (default) or '  ': what Tab inserts and Ctrl+] adds
     indentAfter (lineBeforeCaret) => true to indent the next line one more step. Default: line ends with {
     strip       (line) => the line without its comment, used by indentAfter. Default: cuts at //
     suggest     ({value, pos, before, line, force}) => {from, to, items:[{label, hint, ins|snip, close, again}]} or null
                 ins is inserted as is. snip may hold $0 (where the caret goes) and newlines (indented to match).
                 close is a closing character added after ins unless it's already there. again reopens suggestions.
     def         (pos) => go to the definition of what's at pos. F12 and Ctrl+click. Return false if nothing there.
     gotoLine    () => ask for a line and go there (Ctrl+G). Leave out to let Ctrl+G reach the page.
     onEscape    () => called on Esc when no suggestions are open
     onAction    (name) => told after 'comment', 'move', 'copy', 'delete', 'select-next', 'suggest'
     lineHeight  () => px per line, if the textarea's own line-height isn't set in px
   Returns {suggest(force), close(), get open(), toggleComment(), moveLines(dir), insert(text)}.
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
.fe-sug .ft{font:11px var(--ui,system-ui,sans-serif);color:var(--muted,#605e5c);padding:4px 8px 2px;border-top:1px solid var(--line,#e1dfdd);margin-top:2px}`;
let box=null;const mctx=document.createElement('canvas').getContext('2d');
function popup(){if(box)return box;const st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);
 box=document.createElement('div');box.className='fe-sug';box.hidden=true;box.setAttribute('role','listbox');box.setAttribute('aria-label','Suggestions');document.body.appendChild(box);return box}
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);

/* The keys every Forge code pane understands, for the apps' help panels */
const KEYS=[['Ctrl+Space','Suggest what can go here'],['Enter or Tab','Insert the highlighted suggestion'],['Alt+↑ ↓','Move lines'],['Shift+Alt+↑ ↓','Copy lines'],['Ctrl+Shift+K','Delete lines'],
 ['Ctrl+Enter','New line below (Shift: above)'],['Ctrl+/','Comment or uncomment'],['Ctrl+] [  Tab  Shift+Tab','Indent, outdent'],['Ctrl+D','Select word, then the next match'],['Ctrl+L','Select line'],
 ['Ctrl+Shift+\\','Jump to the matching bracket'],['Home','First character, then start of line'],['Ctrl+G','Go to line'],['F12 or Ctrl+click','Go to definition']];

function attach(ta,o){o=o||{};const IND=o.indent||'\t';const strip=o.strip||(l=>l.replace(/\/\/.*$/,''));
 const indentAfter=o.indentAfter||(l=>/[{(]\s*$/.test(strip(l)));
 let S=null,busy=false;const B=popup();
 const act=n=>{if(o.onAction)try{o.onAction(n)}catch(e){}};
 /* edits go through insertText so Ctrl+Z works; our own edits don't open suggestions */
 function insert(t){ta.focus({preventScroll:true});if(t===''&&ta.selectionStart===ta.selectionEnd)return;busy=true;let ok=false;try{ok=document.execCommand(t===''?'delete':'insertText',false,t)}catch(e){}
  if(!ok){ta.setRangeText(t,ta.selectionStart,ta.selectionEnd,'end');ta.dispatchEvent(new Event('input',{bubbles:true}))}busy=false}
 function replace(a,b,t,s0,s1){ta.setSelectionRange(a,b);insert(t);if(s0!=null)ta.setSelectionRange(s0,s1)}
 function selLines(){const v=ta.value,s0=ta.selectionStart,s1=ta.selectionEnd,a=v.lastIndexOf('\n',s0-1)+1,e=s1>s0&&v[s1-1]==='\n'?s1-1:s1;let b=v.indexOf('\n',e);if(b<0)b=v.length;return[a,b]}
 function moveLines(dir){const v=ta.value,[a,b]=selLines(),s0=ta.selectionStart,s1=ta.selectionEnd,blk=v.slice(a,b);
  if(dir<0){if(a===0)return;const pa=v.lastIndexOf('\n',a-2)+1,prev=v.slice(pa,a-1),d=prev.length+1;replace(pa,b,blk+'\n'+prev,s0-d,s1-d)}
  else{if(b>=v.length)return;let ne=v.indexOf('\n',b+1);if(ne<0)ne=v.length;const next=v.slice(b+1,ne),d=next.length+1;replace(a,ne,next+'\n'+blk,s0+d,s1+d)}act('move')}
 function copyLines(dir){const v=ta.value,[a,b]=selLines(),s0=ta.selectionStart,s1=ta.selectionEnd,blk=v.slice(a,b);
  if(dir>0)replace(b,b,'\n'+blk,s0+blk.length+1,s1+blk.length+1);else replace(a,a,blk+'\n',s0,s1);act('copy')}
 function deleteLines(){const v=ta.value;let [a,b]=selLines();if(b<v.length)b++;else if(a>0)a--;ta.setSelectionRange(a,b);busy=true;let ok=false;try{ok=document.execCommand('delete')}catch(e){}busy=false;if(!ok)insert('');
  const p=Math.min(a+(v[a]==='\n'&&a>0?1:0),ta.value.length);ta.setSelectionRange(p,p);act('delete')}
 function newLine(above){const v=ta.value,[a,b]=selLines(),line=v.slice(a,b);let ind=/^[\t ]*/.exec(line)[0];if(above){replace(a,a,ind+'\n',a+ind.length,a+ind.length);return}
  if(indentAfter(line))ind+=IND;const t='\n'+ind;replace(b,b,t,b+t.length,b+t.length)}
 function shiftLines(out){const v=ta.value,[a,b]=selLines(),s0=ta.selectionStart,s1=ta.selectionEnd,L=v.slice(a,b).split('\n');const w=IND==='\t'?4:IND.length,re=new RegExp('^(\\t| {1,'+w+'})');
  const N=L.map(l=>out?l.replace(re,''):(l||L.length===1?IND+l:l));const nb=N.join('\n');const d0=N[0].length-L[0].length;
  replace(a,b,nb,Math.max(a,s0+d0),s1===s0?Math.max(a,s0+d0):a+nb.length-(b-s1))}
 function toggleComment(){const v=ta.value,[a,b]=selLines(),L=v.slice(a,b).split('\n'),all=L.filter(l=>l.trim()).every(l=>/^\s*\/\//.test(l));
  const N=L.map(l=>all?l.replace(/^(\s*)\/\/ ?/,'$1'):l.trim()?l.replace(/^(\s*)/,'$1// '):l).join('\n');replace(a,b,N,a,a+N.length);act('comment')}
 function reveal(i){const ln=ta.value.slice(0,i).split('\n').length-1,lh=lineH();let el=ta;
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
 function lineH(){if(o.lineHeight)return o.lineHeight();const st=getComputedStyle(ta),lh=parseFloat(st.lineHeight);return isNaN(lh)?parseFloat(st.fontSize)*1.4:lh}
 function ctx(force){const v=ta.value,p=ta.selectionStart;if(ta.selectionEnd!==p)return null;const ls=v.lastIndexOf('\n',p-1)+1;
  return{value:v,pos:p,before:v.slice(ls,p),lineStart:ls,line:v.slice(0,ls).split('\n').length-1,force:!!force}}
 function suggest(force){if(!o.suggest){close();return}const c=ctx(force);let r=null;if(c)try{r=o.suggest(c)}catch(e){console.warn('ForgeEditor suggest',e)}
  if(!r||!r.items||!r.items.length){close();return}let items=r.items.slice(0,40);
  const typed=c.value.slice(r.from,r.to);if(!force&&items.length===1&&!items[0].snip&&(items[0].ins||items[0].label)===typed){close();return}
  S={from:r.from,to:r.to,items,i:0,force:!!force};draw();if(force)act('suggest')}
 function draw(){if(!S){B.hidden=true;return}const v=ta.value,ls=v.lastIndexOf('\n',S.from-1)+1,li=v.slice(0,S.from).split('\n').length-1;
  const st=getComputedStyle(ta),tab=+st.tabSize||4,col=v.slice(ls,S.from).replace(/\t/g,' '.repeat(tab)).length;mctx.font=`${st.fontSize} ${st.fontFamily}`;
  const cw=mctx.measureText('MMMMMMMMMM').width/10,rc=ta.getBoundingClientRect(),lh=lineH();
  B.innerHTML=S.items.map((x,i)=>`<button type="button" tabindex="-1" class="${i===S.i?'on':''}" data-si="${i}" role="option" aria-selected="${i===S.i}"><span>${esc(x.label)}</span><small>${esc(x.hint||'')}</small></button>`).join('')+'<div class="ft">↑↓ choose · Enter or Tab insert · Esc close</div>';B.hidden=false;B._owner=api;
  const own=/(auto|scroll)/.test(st.overflowY+st.overflowX);/* a textarea that grows inside a scrolling pane doesn't scroll itself */
  let X=rc.left+parseFloat(st.paddingLeft)+col*cw-4-(own?ta.scrollLeft:0),Y=rc.top+parseFloat(st.paddingTop)+(li+1)*lh+2-(own?ta.scrollTop:0);
  if(Y>innerHeight||Y<rc.top-lh){close();return}if(Y+B.offsetHeight>innerHeight-8)Y=Y-lh-B.offsetHeight-4;
  B.style.left=Math.max(4,Math.min(X,innerWidth-B.offsetWidth-4))+'px';B.style.top=Y+'px';const on=B.querySelector('.on');if(on)on.scrollIntoView({block:'nearest'})}
 function close(){S=null;if(B._owner===api||!B._owner)B.hidden=true}
 function accept(i){if(!S)return;const x=S.items[i],from=S.from,to=S.to;let t;
  if(x.snip!=null){const v=ta.value,ls=v.lastIndexOf('\n',from-1)+1,ind=/^[\t ]*/.exec(v.slice(ls,from))[0];t=x.snip.split('\n').map((l,j)=>j?ind+l:l).join('\n')}else t=x.ins!=null?x.ins:x.label;
  const k=t.indexOf('$0');t=t.replace('$0','');let skip=false;if(x.close){if(ta.value[to]===x.close)skip=true;else if(k<0)t+=x.close}
  S=null;B.hidden=true;replace(from,to,t);let p=k>=0?from+k:from+t.length+(skip?1:0);ta.setSelectionRange(p,p);
  if(x.again||/[@(\[:]\s*$/.test(t.slice(0,k>=0?k:t.length))&&x.again!==false)setTimeout(()=>suggest(false),0)}
 /* ---------- keys ---------- */
 function key(e){const c=e.ctrlKey||e.metaKey,k=e.key;
  if(S){if(k==='ArrowDown'||k==='ArrowUp'){e.preventDefault();S.i=(S.i+(k==='ArrowDown'?1:-1)+S.items.length)%S.items.length;draw();return}
   if(k==='PageDown'||k==='PageUp'){e.preventDefault();S.i=Math.max(0,Math.min(S.items.length-1,S.i+(k==='PageDown'?8:-8)));draw();return}
   if((k==='Enter'||k==='Tab')&&!c&&!e.shiftKey&&!e.altKey){e.preventDefault();accept(S.i);return}
   if(k==='Escape'){e.preventDefault();e.stopPropagation();close();return}}
  if(e.altKey&&!c&&(k==='ArrowUp'||k==='ArrowDown')){e.preventDefault();(e.shiftKey?copyLines:moveLines)(k==='ArrowUp'?-1:1);close();return}
  if(c&&e.shiftKey&&k.toLowerCase()==='k'){e.preventDefault();deleteLines();close();return}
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
 ta.addEventListener('input',e=>{if(busy)return;const t=e.inputType||'';if(S||/^insert/.test(t)&&t!=='insertLineBreak'&&t!=='insertFromPaste')suggest(!!(S&&S.force))});
 ta.addEventListener('keyup',e=>{if(S&&/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key))suggest(S.force)});
 ta.addEventListener('click',e=>{close();if((e.ctrlKey||e.metaKey)&&o.def)o.def(ta.selectionStart)});
 ta.addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==ta)close()},120));
 ta.addEventListener('scroll',()=>{if(S)draw()});
 document.addEventListener('scroll',e=>{if(S&&e.target!==B&&e.target.contains&&e.target.contains(ta))draw()},true);
 addEventListener('resize',()=>{if(S)draw()});
 B.addEventListener('mousedown',e=>{if(B._owner!==api)return;const b=e.target.closest('[data-si]');e.preventDefault();if(b)accept(+b.dataset.si)});
 const api={suggest,close,get open(){return !!S},toggleComment,moveLines,copyLines,deleteLines,insert,shiftLines,selectNext};return api}

/* Helpers the apps share when building suggestions */
const match=(q,...xs)=>{q=String(q||'').toLowerCase();if(!q)return 1;let best=0;for(const x of xs){const s=String(x||'').toLowerCase();if(s.startsWith(q))return 2;if(s.includes(q))best=1}return best};
function rank(items,q,fields){return items.map(x=>({x,s:match(q,...(fields?fields(x):[x.label]))})).filter(r=>r.s).sort((a,b)=>b.s-a.s).map(r=>r.x)}
window.ForgeEditor={attach,KEYS,match,rank};
})();
