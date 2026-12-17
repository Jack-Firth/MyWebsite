/* Forge Works: draws what an app's screens look like, straight from a solution export.
   Used by App Atlas. Nothing here is sent anywhere.
   Canvas apps, custom pages and components: each control's place, size, colours and text are worked out
   from its own formulas where they can be (numbers, RGBA, named formulas, App.Width, Parent.Width, If, the
   values OnStart sets), and laid out the way Power Apps does: auto-layout containers, galleries, forms and
   components. A formula that needs data or what the user did is left as a grey placeholder.
   Model-driven apps: forms (tabs, sections, fields), views and the site map.
   Every part is drawn with data-pc="<App Atlas node id>", so a click can select it. */
(function(){
'use strict';
const lc=s=>String(s==null?'':s).toLowerCase();
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(v,d)=>typeof v==='number'&&isFinite(v)?v:(typeof v==='string'&&v.trim()!==''&&isFinite(+v)?+v:d);

/* ================= a small Power Fx reader ================= */
const LEX=/\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"((?:[^"]|"")*)"|'((?:[^']|'')*)'|(\d*\.?\d+(?:[eE][+-]?\d+)?)|([A-Za-z_][\w]*)|(<=|>=|<>|&&|\|\||[^\s])/y;
function lex(s){const T=[];LEX.lastIndex=0;let m;while(LEX.lastIndex<s.length&&(m=LEX.exec(s))){
  if(m[1]!=null)T.push({t:'s',v:m[1].replace(/""/g,'"')});else if(m[2]!=null)T.push({t:'i',v:m[2].replace(/''/g,"'"),q:1});
  else if(m[3]!=null)T.push({t:'n',v:+m[3]});else if(m[4]!=null)T.push({t:'i',v:m[4]});else if(m[5]!=null)T.push({t:'o',v:m[5]})}
 return T}
const PC=new Map();
function parse(src){src=String(src==null?'':src);if(PC.has(src))return PC.get(src);let ast=null;
 try{const T=lex(src);let p=0;
  const isO=v=>T[p]&&T[p].t==='o'&&T[p].v===v,isK=v=>T[p]&&T[p].t==='i'&&!T[p].q&&T[p].v===v;
  const want=v=>{if(!isO(v))throw 0;p++};
  const list=end=>{const a=[];if(isO(end)){p++;return a}for(;;){a.push(seq());if(isO(',')){p++;continue}want(end);return a}};
  const seq=()=>{let e=or();while(isO(';')){p++;if(!T[p]||isO(')')||isO(','))break;e={k:'seq',a:e,b:or()}}return e};
  const or=()=>{let e=and();while(isO('||')||isK('Or')){p++;e={k:'or',a:e,b:and()}}return e};
  const and=()=>{let e=not();while(isO('&&')||isK('And')){p++;e={k:'and',a:e,b:not()}}return e};
  const not=()=>{if(isO('!')||(isK('Not')&&!(T[p+1]&&T[p+1].v==='('))){p++;return{k:'not',a:not()}}return cmp()};
  const cmp=()=>{let e=cat();for(;;){const t=T[p];if(t&&t.t==='o'&&['=','<>','<','>','<=','>='].includes(t.v)){p++;e={k:'bin',o:t.v,a:e,b:cat()}}else if(isK('in')||isK('exactin')){p++;cat();e={k:'u'}}else return e}};
  const cat=()=>{let e=add();while(isO('&')){p++;e={k:'bin',o:'&',a:e,b:add()}}return e};
  const add=()=>{let e=mul();while(isO('+')||isO('-')){const o=T[p++].v;e={k:'bin',o,a:e,b:mul()}}return e};
  const mul=()=>{let e=un();while(isO('*')||isO('/')){const o=T[p++].v;e={k:'bin',o,a:e,b:un()}}return e};
  const un=()=>{if(isO('-')){p++;return{k:'neg',a:un()}}if(isO('+')){p++;return un()}return post()};
  const post=()=>{let e=prim();for(;;){if(isO('.')||isO('!')&&T[p+1]&&T[p+1].t==='i'){p++;const t=T[p++];if(!t||t.t!=='i')throw 0;e={k:'mem',a:e,m:t.v}}
    else if(isO('%')){p++;e={k:'bin',o:'/',a:e,b:{k:'n',v:100}}}else if(isK('As')){p+=2}else return e}};
  const prim=()=>{const t=T[p++];if(!t)throw 0;if(t.t==='n'||t.t==='s')return{k:t.t,v:t.v};
   if(t.t==='i'){if(!t.q&&isO('(')){p++;return{k:'call',f:t.v,a:list(')')}}if(!t.q&&/^(true|false)$/i.test(t.v))return{k:'b',v:lc(t.v)==='true'};return{k:'id',v:t.v}}
   if(t.v==='('){const e=seq();want(')');return e}
   if(t.v==='['){return{k:'tab',a:list(']')}}
   if(t.v==='{'){const f=[];if(isO('}')){p++;return{k:'rec',f}}for(;;){const n=T[p++];if(!n||n.t!=='i'&&n.t!=='s')throw 0;want(':');f.push([n.v,seq()]);if(isO(',')){p++;continue}want('}');return{k:'rec',f}}}
   throw 0};
  ast=seq();if(p<T.length&&!isO(';'))ast=null}catch(e){ast=null}
 if(PC.size>20000)PC.clear();PC.set(src,ast);return ast}

/* values: number, string, boolean, null (Blank), undefined (can't tell), {c:[r,g,b,a]} colour, records, arrays (tables),
   {ref:inst-or-control} a control, {ns:'Color'} an enum, {en:'Center'} an enum value */
const NS=new Set(['Color','Align','VerticalAlign','FontWeight','Font','BorderStyle','LayoutMode','LayoutDirection','LayoutAlignItems','LayoutJustifyContent','AlignInContainer','LayoutOverflow','DisplayMode','Icon','ImagePosition','Layout','Overflow','TextMode','TextFormat','Transition','ScreenTransition','DateTimeZone','RadioLayout','TextPosition','Direction','PenMode','ZoomControl','TeachingBubble','Live','TextRole','TabListSize','ButtonAppearance','Appearance','Shape','FormPattern','DataSourceInfo','StartOfWeek','SortOrder','ErrorKind','ListItemTemplate','FormMode','Transition','DateTimeFormat','Fill','TextInputType','TextInputMode']);
let probe=null;
function cssRGBA(s){s=String(s).trim();let m=/^#([0-9a-f]{3,8})$/i.exec(s);if(m){let h=m[1];if(h.length<6)h=h.split('').map(c=>c+c).join('');const n=parseInt(h.slice(0,6),16);return{c:[n>>16&255,n>>8&255,n&255,h.length===8?parseInt(h.slice(6),16)/255:1]}}
 try{probe=probe||document.createElement('canvas').getContext('2d');probe.fillStyle='#010203';probe.fillStyle=s;const f=probe.fillStyle;if(f==='#010203'&&lc(s)!=='#010203')return undefined;
  m=/^#([0-9a-f]{6})$/i.exec(f);if(m){const n=parseInt(m[1],16);return{c:[n>>16&255,n>>8&255,n&255,1]}}m=/rgba?\(([^)]+)\)/.exec(f);if(m){const a=m[1].split(',').map(Number);return{c:[a[0],a[1],a[2],a[3]==null?1:a[3]]}}}catch(e){}
 return undefined}
const isCol=v=>v&&typeof v==='object'&&Array.isArray(v.c);
const css=v=>isCol(v)?`rgba(${v.c[0]|0},${v.c[1]|0},${v.c[2]|0},${+v.c[3].toFixed(3)})`:null;
const truthy=v=>v===undefined?undefined:v===null?false:typeof v==='boolean'?v:typeof v==='number'?v!==0:typeof v==='string'?(lc(v)==='true'?true:lc(v)==='false'?false:undefined):!!v;
const str=v=>v===undefined?undefined:v===null?'':typeof v==='string'?v:typeof v==='number'?String(+v.toFixed(10)):typeof v==='boolean'?String(v):v&&v.en?v.en:undefined;
const field=(o,k)=>{if(!o||typeof o!=='object')return undefined;if(k in o)return o[k];const l=lc(k);for(const x in o)if(lc(x)===l)return o[x];return undefined};
const asTable=v=>Array.isArray(v)?v:undefined;
const THEME={Primary:'#0f6cbd',Darker10:'#115ea3',Darker20:'#0f548c',Darker30:'#0c3b5e',Darker40:'#0a2e4a',Darker50:'#082338',Darker60:'#061724',Darker70:'#030b12',Lighter10:'#2886de',Lighter20:'#479ef5',Lighter30:'#62abf5',Lighter40:'#77b7f7',Lighter50:'#96c6fa',Lighter60:'#b4d6fa',Lighter70:'#cfe4fa',Lighter80:'#ebf3fc'};

const F={
 If:(a,E)=>{for(let i=0;i+1<a.length;i+=2){const c=truthy(E(a[i]));if(c===true)return E(a[i+1])}return a.length%2?E(a[a.length-1]):null},
 Switch:(a,E)=>{const v=E(a[0]);if(v!==undefined)for(let i=1;i+1<a.length;i+=2){const m=E(a[i]);if(m!==undefined&&str(m)===str(v))return E(a[i+1])}return a.length%2===0?E(a[a.length-1]):(v===undefined?undefined:null)},
 RGBA:(a,E)=>{const v=a.map(E).map(x=>num(x,NaN));return v.length>=4&&v.every(x=>!isNaN(x))?{c:[v[0],v[1],v[2],Math.max(0,Math.min(1,v[3]))]}:undefined},
 ColorValue:(a,E)=>{const s=str(E(a[0]));return s?cssRGBA(s):undefined},
 ColorFade:(a,E)=>{const c=E(a[0]),f=num(E(a[1]),NaN);if(!isCol(c)||isNaN(f))return c;const t=f>0?255:0,k=Math.abs(f);return{c:[0,1,2].map(i=>c.c[i]+(t-c.c[i])*k).concat(c.c[3])}},
 Min:(a,E)=>{const v=a.map(x=>num(E(x),NaN));return v.some(isNaN)?undefined:Math.min(...v)},Max:(a,E)=>{const v=a.map(x=>num(E(x),NaN));return v.some(isNaN)?undefined:Math.max(...v)},
 Sum:(a,E)=>{if(a.length<2){return undefined}const v=a.map(x=>num(E(x),NaN));return v.some(isNaN)?undefined:v.reduce((p,q)=>p+q,0)},
 Abs:(a,E)=>{const v=num(E(a[0]),NaN);return isNaN(v)?undefined:Math.abs(v)},Sqrt:(a,E)=>{const v=num(E(a[0]),NaN);return isNaN(v)?undefined:Math.sqrt(v)},
 Power:(a,E)=>{const x=num(E(a[0]),NaN),y=num(E(a[1]),NaN);return isNaN(x)||isNaN(y)?undefined:Math.pow(x,y)},
 Mod:(a,E)=>{const x=num(E(a[0]),NaN),y=num(E(a[1]),NaN);return isNaN(x)||isNaN(y)||!y?undefined:x-y*Math.floor(x/y)},
 Int:(a,E)=>{const v=num(E(a[0]),NaN);return isNaN(v)?undefined:Math.floor(v)},Trunc:(a,E)=>{const v=num(E(a[0]),NaN);return isNaN(v)?undefined:Math.trunc(v)},
 Round:(a,E)=>{const v=num(E(a[0]),NaN),d=num(E(a[1]),0);return isNaN(v)?undefined:Math.round(v*10**d)/10**d},
 RoundUp:(a,E)=>{const v=num(E(a[0]),NaN),d=num(E(a[1]),0);return isNaN(v)?undefined:Math.ceil(v*10**d)/10**d},
 RoundDown:(a,E)=>{const v=num(E(a[0]),NaN),d=num(E(a[1]),0);return isNaN(v)?undefined:Math.floor(v*10**d)/10**d},
 Value:(a,E)=>{const v=E(a[0]);return typeof v==='number'?v:num(str(v),undefined)},
 Text:(a,E)=>{const v=E(a[0]);if(v instanceof Date)return v.toLocaleDateString('en-GB');return str(v)},
 Upper:(a,E)=>{const s=str(E(a[0]));return s==null?s:s.toUpperCase()},Lower:(a,E)=>{const s=str(E(a[0]));return s==null?s:s.toLowerCase()},
 Proper:(a,E)=>{const s=str(E(a[0]));return s==null?s:s.toLowerCase().replace(/\b\w/g,c=>c.toUpperCase())},
 Len:(a,E)=>{const s=str(E(a[0]));return s==null?undefined:s.length},Trim:(a,E)=>{const s=str(E(a[0]));return s==null?s:s.trim().replace(/\s+/g,' ')},TrimEnds:(a,E)=>{const s=str(E(a[0]));return s==null?s:s.trim()},
 Left:(a,E)=>{const s=str(E(a[0])),n=num(E(a[1]),NaN);return s==null||isNaN(n)?undefined:s.slice(0,n)},Right:(a,E)=>{const s=str(E(a[0])),n=num(E(a[1]),NaN);return s==null||isNaN(n)?undefined:n?s.slice(-n):''},
 Mid:(a,E)=>{const s=str(E(a[0])),i=num(E(a[1]),NaN),n=a[2]?num(E(a[2]),NaN):1e9;return s==null||isNaN(i)||isNaN(n)?undefined:s.substr(i-1,n)},
 Concatenate:(a,E)=>{const v=a.map(x=>str(E(x)));return v.some(x=>x===undefined)?undefined:v.join('')},
 Substitute:(a,E)=>{const s=str(E(a[0])),o=str(E(a[1])),n=str(E(a[2]));if(s==null||o==null||n==null)return undefined;return o?s.split(o).join(n):s},
 Coalesce:(a,E)=>{for(const x of a){const v=E(x);if(v===undefined)return undefined;if(v!==null&&v!=='')return v}return null},
 IsBlank:(a,E)=>{const v=E(a[0]);return v===undefined?undefined:v===null||v===''},IsEmpty:(a,E)=>{const v=E(a[0]);return Array.isArray(v)?!v.length:undefined},
 Blank:()=>null,Not:(a,E)=>{const v=truthy(E(a[0]));return v===undefined?undefined:!v},
 And:(a,E)=>{let u=false;for(const x of a){const v=truthy(E(x));if(v===false)return false;if(v===undefined)u=true}return u?undefined:true},
 Or:(a,E)=>{let u=false;for(const x of a){const v=truthy(E(x));if(v===true)return true;if(v===undefined)u=true}return u?undefined:false},
 CountRows:(a,E)=>{const v=asTable(E(a[0]));return v?v.length:undefined},First:(a,E)=>{const v=asTable(E(a[0]));return v?(v[0]===undefined?null:v[0]):undefined},
 Last:(a,E)=>{const v=asTable(E(a[0]));return v?(v.length?v[v.length-1]:null):undefined},Index:(a,E)=>{const v=asTable(E(a[0])),i=num(E(a[1]),NaN);return v&&!isNaN(i)?(v[i-1]===undefined?null:v[i-1]):undefined},
 Table:(a,E)=>{const v=a.map(E);return v.every(x=>x&&typeof x==='object'&&!Array.isArray(x))?v:undefined},
 EncodeUrl:(a,E)=>{const s=str(E(a[0]));return s==null?s:encodeURIComponent(s)},Char:(a,E)=>{const n=num(E(a[0]),NaN);return isNaN(n)?undefined:String.fromCharCode(n)},UniChar:(a,E)=>{const n=num(E(a[0]),NaN);return isNaN(n)?undefined:String.fromCodePoint(n)},
 StartsWith:(a,E)=>{const s=str(E(a[0])),t=str(E(a[1]));return s==null||t==null?undefined:lc(s).startsWith(lc(t))},EndsWith:(a,E)=>{const s=str(E(a[0])),t=str(E(a[1]));return s==null||t==null?undefined:lc(s).endsWith(lc(t))},
 Find:(a,E)=>{const t=str(E(a[0])),s=str(E(a[1]));if(s==null||t==null)return undefined;const i=s.indexOf(t);return i<0?null:i+1},
 User:()=>({FullName:'Signed-in user',Email:'user@contoso.com',Image:undefined}),Today:()=>new Date(),Now:()=>new Date(),
 Date:(a,E)=>{const v=a.map(x=>num(E(x),NaN));return v.some(isNaN)?undefined:new Date(v[0],v[1]-1,v[2])},
 With:(a,E,X)=>{const r=E(a[0]);return r&&typeof r==='object'&&!Array.isArray(r)?X(a[1],r):undefined},
 Self:()=>undefined};

function evalAst(n,X){if(!n)return undefined;switch(n.k){
 case 'n':case 's':case 'b':return n.v;case 'u':return undefined;
 case 'seq':evalAst(n.a,X);return evalAst(n.b,X);
 case 'id':return X.id(n.v);
 case 'mem':{if(n.a.k==='id'&&NS.has(n.a.v)&&!X.has(n.a.v))return n.a.v==='Color'?cssRGBA(n.m)||undefined:{en:n.m};
  const b=evalAst(n.a,X);if(b===undefined||b===null)return b;if(b.ref)return X.prop(b.ref,n.m);if(b.ns)return b.ns==='Color'?cssRGBA(n.m):{en:n.m};if(b.app)return X.app(n.m);
  if(b.fn)return b.fn(n.m);if(typeof b==='object'&&!Array.isArray(b))return field(b,n.m);if(Array.isArray(b))return b.map(r=>field(r,n.m));return undefined}
 case 'call':{const f=F[n.f];const E=x=>evalAst(x,X);if(f)return f(n.a,E,(body,rec)=>evalAst(body,X.with(rec)));return undefined}
 case 'rec':{const o={};for(const [k,v] of n.f)o[k]=evalAst(v,X);return o}
 case 'tab':{const v=n.a.map(x=>evalAst(x,X));return v.map(x=>x&&typeof x==='object'&&!Array.isArray(x)&&!isCol(x)?x:{Value:x})}
 case 'neg':{const v=num(evalAst(n.a,X),NaN);return isNaN(v)?undefined:-v}
 case 'not':{const v=truthy(evalAst(n.a,X));return v===undefined?undefined:!v}
 case 'and':{const a=truthy(evalAst(n.a,X));if(a===false)return false;const b=truthy(evalAst(n.b,X));return b===false?false:a===undefined||b===undefined?undefined:true}
 case 'or':{const a=truthy(evalAst(n.a,X));if(a===true)return true;const b=truthy(evalAst(n.b,X));return b===true?true:a===undefined||b===undefined?undefined:false}
 case 'bin':{const a=evalAst(n.a,X),b=evalAst(n.b,X);
  if(n.o==='&'){const x=str(a),y=str(b);return x===undefined||y===undefined?undefined:x+y}
  if(a===undefined||b===undefined)return undefined;
  if(n.o==='='||n.o==='<>'){const eq=isCol(a)&&isCol(b)?a.c.join()===b.c.join():(a===null||b===null)?(a===null||a==='')&&(b===null||b===''):typeof a==='number'||typeof b==='number'?num(a,NaN)===num(b,NaN):lc(str(a))===lc(str(b));return n.o==='='?eq:!eq}
  const x=num(a===null?0:a,NaN),y=num(b===null?0:b,NaN);if(isNaN(x)||isNaN(y))return undefined;
  switch(n.o){case '+':return x+y;case '-':return x-y;case '*':return x*y;case '/':return y?x/y:undefined;case '<':return x<y;case '>':return x>y;case '<=':return x<=y;case '>=':return x>=y}return undefined}}
 return undefined}

/* named formulas (App.Formulas) and the first value each variable is given */
function appScope(app){const cx=app.cx;if(cx._scr)return cx._scr;const S={nf:{},vars:{},media:cx.media||{},doc:cx.doc||{w:1366,h:768},allVars:new Set([...(cx.sets?Object.keys(cx.sets):[]),...(cx.ctx?Object.keys(cx.ctx).map(k=>k.split('|')[1]):[])])};cx._scr=S;
 const fx=cx.appCtl&&cx.appCtl.rules.Formulas;if(fx){let d=0,st=0,q=false;const s=String(fx);
  for(let i=0;i<=s.length;i++){const c=s[i];if(c==='"')q=!q;if(q)continue;if(c==='('||c==='{'||c==='[')d++;else if(c===')'||c==='}'||c===']')d--;
   else if((c===';'||i===s.length)&&d<=0){const seg=s.slice(st,i);const m=/^\s*(?:\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*([A-Za-z_]\w*|'[^']+')\s*=([\s\S]*)$/.exec(seg);if(m)S.nf[m[1].replace(/^'|'$/g,'')]=m[2];st=i+1}}}
 // the values App.OnStart gives variables (each screen adds its own OnVisible ones when it's drawn)
 S.varsFrom=(srcs,into)=>{const out=Object.assign({},into||{});const save=S.vars;S.vars=out;try{for(const src of srcs)if(src)scanSets(String(src))}finally{S.vars=save}return out};
 const appP=p=>p==='Width'||p==='DesignWidth'?S.doc.w:p==='Height'||p==='DesignHeight'?S.doc.h:undefined;
 const tryConst=e=>{const ast=parse(e);if(!ast)return undefined;let used=false;const X={has:n=>n==='App'||n in S.vars,id:n=>{if(n==='App')return{app:1};if(n in S.vars)return S.vars[n];if(n==='Color')return{ns:'Color'};used=true;return undefined},prop:()=>{used=true},app:appP,with(){return this}};
  const v=evalAst(ast,X);return used||v===undefined?undefined:v};
 const scanSets=s=>{
  for(const m of s.matchAll(/\bSet\s*\(\s*([A-Za-z_]\w*)\s*,/g)){const v=m[1];if(v in S.vars)continue;const rest=s.slice(m.index+m[0].length);const arg=topArg(rest);const val=tryConst(arg);if(val!==undefined)S.vars[v]=val}
  for(const m of s.matchAll(/\bUpdateContext\s*\(\s*\{/g)){const inner=topArg(s.slice(m.index+m[0].length),'}');for(const kv of splitTop(inner)){const km=/^\s*([A-Za-z_]\w*)\s*:([\s\S]*)$/.exec(kv);if(km&&!(km[1] in S.vars)){const val=tryConst(km[2]);if(val!==undefined)S.vars[km[1]]=val}}}};
 S.vars=S.varsFrom([cx.appCtl&&cx.appCtl.rules.OnStart]);
 return S}
function topArg(s,end){let d=0,q=false;for(let i=0;i<s.length;i++){const c=s[i];if(c==='"'){q=!q;continue}if(q)continue;if(c==='('||c==='{'||c==='[')d++;else if(c===')'||c==='}'||c===']'){if(!d)return s.slice(0,i);d--}else if(c===','&&!d&&!end)return s.slice(0,i)}return s}
function splitTop(s){const out=[];let d=0,cur='',q=false;for(const c of s){if(c==='"')q=!q;if(!q){if(c==='('||c==='{'||c==='[')d++;else if(c===')'||c==='}'||c===']')d--}if(c===','&&!d&&!q){out.push(cur);cur=''}else cur+=c}out.push(cur);return out}

/* ================= canvas screens ================= */
const CAT=t=>{t=lc(t);
 if(/^(label|powerapps_corecontrols_textcanvas|moderntext|text_?canvas)$/.test(t))return'label';
 if(/^(button|powerapps_corecontrols_buttoncanvas|modernbutton|timer)$/.test(t))return'button';
 if(/^(text|powerapps_corecontrols_textinputcanvas|powerapps_corecontrols_numberinput|moderntextinput|richtexteditor|peninput)$/.test(t))return'input';
 if(/^(dropdown|combobox|powerapps_corecontrols_comboboxcanvas.*|moderndropdown|moderncombobox|listbox)$/.test(t))return'select';
 if(/datepicker/.test(t))return'date';
 if(/^(toggleswitch|toggle|moderntoggle)$/.test(t))return'toggle';if(/checkbox/.test(t))return'check';if(/^radio|modernradio/.test(t))return'radio';
 if(/icon$/.test(t))return'icon';if(t==='image'||t==='camera'||t==='barcodescanner')return'image';if(t==='rectangle'||/^(arrow|triangle|star|pentagon|hexagon|octagon)/.test(t))return'rect';if(t==='circle')return'circle';
 if(t==='groupcontainer')return'box';if(t==='group')return'group';if(t==='gallery')return'gallery';if(t==='gallerytemplate'||t==='hostcontrol'||t==='appinfo')return'none';
 if(t==='form'||t==='formviewer')return'form';if(t==='typeddatacard'||t==='datacard')return'card';if(t==='htmlviewer')return'html';
 if(/tablist/.test(t))return'tabs';if(/avatar/.test(t))return'avatar';if(/spinner/.test(t))return'spinner';if(/progress/.test(t))return'progress';
 if(t==='slider'||/slider/.test(t))return'slider';if(t==='rating')return'rating';
 if(/label|text(canvas)?$/.test(t))return'label';if(/button/.test(t))return'button';if(/textinput|numberinput|textbox/.test(t))return'input';if(/dropdown|combobox|picker/.test(t))return'select';
 return'other'};
const ICON={add:'+',addtocalendar:'+',cancel:'✕',close:'✕',check:'✓',checkbadge:'✓',chevronright:'›',chevronleft:'‹',chevronup:'⌃',chevrondown:'⌄',arrowright:'→',arrowleft:'←',arrowup:'↑',arrowdown:'↓',
 back:'←',next:'→',search:'⌕',edit:'✎',trash:'🗑',save:'💾',home:'⌂',hamburgermenu:'☰',menu:'☰',filter:'⧩',reload:'↻',refresh:'↻',information:'ⓘ',warning:'⚠',error:'⊘',person:'👤',people:'👥',
 calendarblank:'📅',calendar:'📅',settings:'⚙',details:'☰',mail:'✉',phone:'☎',lock:'🔒',unlock:'🔓',star:'★',like:'♥',download:'⤓',upload:'⤒',share:'⇪',sort:'⇅',more:'⋯',morevertical:'⋮',view:'👁',hide:'⊘',
 cameraaperture:'◉',camera:'📷',document:'📄',folder:'📁',history:'⟲',clock:'🕑',location:'⌖',globe:'🌐',enhancefilters:'⧩',print:'⎙',send:'➤',help:'?',questionmark:'?',bell:'🔔',notebook:'📓',waffle:'⋮⋮'};
const WEIGHT={lighter:300,light:300,normal:400,semibold:600,bold:700};
function fontCSS(v){const f=v&&v.en?v.en:str(v);if(!f)return'';return`font-family:${JSON.stringify(f).replace(/"/g,"'")},'Segoe UI','IBM Plex Sans',sans-serif;`}

/* renders one screen or component; opts:{sel, hidden(bool), thumb(bool)}. returns {html,w,h,rects:Map(id->{x,y,w,h,name,hidden})} */
function canvasScreen(app,name,opts){opts=opts||{};const cx=app.cx;if(!cx||!cx.byName)return null;const root=cx.byName.get(name);if(!root)return null;
 const SC0=appScope(app);const isComp=(cx.comps||[]).includes(name);
 const SC=Object.assign({},SC0,{vars:SC0.varsFrom([root.rules.OnVisible],SC0.vars)});
 const rects=new Map(),byInst=new Map();let busy=new Set();const instByName=new Map();let count=0;
 const W=isComp?null:SC.doc.w,H=isComp?null:SC.doc.h;
 // evaluation in the scope of an instance
 function scope(inst,extra){const X={
   has:n=>!!(extra&&n in extra)||lookup(n,inst)!==undefined||SC.nf[n]!=null||n in SC.vars,
   id:n=>{if(extra&&field(extra,n)!==undefined)return field(extra,n);if(n==='Self')return{ref:inst};if(n==='Parent')return inst.parent?{ref:inst.parent}:{ref:inst};if(n==='ThisItem')return inst.item||{};
    if(n==='App')return{app:1};if(n==='ThisRecord')return extra||{};if(n==='Color')return{ns:'Color'};const r=lookup(n,inst);if(r)return{ref:r};
    if(n in SC.vars)return SC.vars[n];if(SC.nf[n]!=null)return named(n);if(SC.media[n])return SC.media[n];if(NS.has(n))return{ns:n};
    // a variable nothing sets up front is Blank until the app sets it, as in Power Apps; data sources and the rest can't be known
    if(SC.allVars.has(n))return null;return undefined},
   prop:(r,p)=>propOf(r,p),
   app:p=>p==='Width'||p==='DesignWidth'||p==='MinScreenWidth'?SC.doc.w:p==='Height'||p==='DesignHeight'||p==='MinScreenHeight'?SC.doc.h:p==='ActiveScreen'?{ref:rootInst}:p==='SizeBreakpoints'?[{Value:600},{Value:900},{Value:1200}]:p==='Theme'?{Colors:Object.fromEntries(Object.entries(THEME).map(([k,v])=>[k,cssRGBA(v)]))}:undefined,
   with:rec=>scope(inst,Object.assign({},extra||{},rec))};return X}
 const nfMemo={},nfBusy=new Set();
 function named(n){if(n in nfMemo)return nfMemo[n];if(nfBusy.has(n))return undefined;nfBusy.add(n);const v=evalAst(parse(SC.nf[n]),scope(rootInst));nfBusy.delete(n);return nfMemo[n]=v}
 // a name, seen from inside an instance: the component it sits in first, then the screen, then anywhere in the app
 function lookup(n,inst){for(let i=inst;i;i=i.parent)if(i.compMap){if(i.compDef===n)return i;const r=i.compMap.get(n);if(r)return r}
  const r=instByName.get(n);if(r)return r;const c=cx.byName.get(n);if(c&&c.screen!=='App'){ghosts[n]=ghosts[n]||{c,ghost:true,parent:null,uid:'g'+n,cat:c.comp?'comp':CAT(c.tpl),compOf:c.comp||null};return ghosts[n]}return undefined}
 const ghosts={};
 function rule(inst,p){const c=inst.c;let s=c.rules[p];if(s==null&&c.dyn)s=c.dyn[p];if(s==null&&inst.compOf){const d=cx.byName.get(inst.compOf);if(d)s=d.rules[p]}return s}
 function val(inst,p){inst.memo=inst.memo||{};if(p in inst.memo)return inst.memo[p];const s=rule(inst,p);if(s==null)return undefined;const k=inst;if(busy.has(k.uid+'|'+p))return undefined;
  busy.add(k.uid+'|'+p);let v;try{v=evalAst(parse(s),scope(inst))}finally{busy.delete(k.uid+'|'+p)}inst.memo[p]=v;return v}
 function propOf(inst,p){if(inst.ghost&&['X','Y','Width','Height'].includes(p))return num(val(inst,p),undefined);
  if(p==='X')return inst.rx!=null?inst.rx:num(val(inst,'X'),0);if(p==='Y')return inst.ry!=null?inst.ry:num(val(inst,'Y'),0);
  if(p==='Width')return inst.w!=null?inst.w:num(val(inst,'Width'),undefined);if(p==='Height')return inst.h!=null?inst.h:num(val(inst,'Height'),undefined);
  if(p==='TemplateHeight'||p==='TemplateWidth'){const g=inst.cat==='gallery'?inst:null;if(g&&g.tw)return p==='TemplateHeight'?g.th:g.tw;return num(val(inst,'TemplateSize'),undefined)}
  if(p==='Size'&&rule(inst,p)==null)return 13;
  if(p==='Selected'||p==='SelectedItems'||p==='SelectedText'){const it=val(inst,'Items');const d=val(inst,'Default')??val(inst,'DefaultSelectedItems');
   let r;if(d&&typeof d==='object')r=Array.isArray(d)?d[0]:d;else if(typeof d==='string'||typeof d==='number')r={Value:d};else if(Array.isArray(it))r=it[0]||null;else return undefined;return p==='SelectedItems'?(r?[r]:[]):r}
  if(p==='Text'&&(inst.cat==='input'||inst.cat==='select'||inst.cat==='date')){const d=val(inst,'Default')??val(inst,'Value');return d===undefined?undefined:str(d)??''}
  if(p==='Value'&&rule(inst,'Value')==null){const d=val(inst,'Default');return d}
  if(p==='AllItems'||p==='Items')return val(inst,'Items');
  if(p==='Mode'&&rule(inst,'Mode')==null){const d=val(inst,'DefaultMode');return d!==undefined?d:{en:'Edit'}}
  if(p==='DisplayName'&&inst.cat==='card'){const d=val(inst,'DisplayName');if(d!==undefined)return d;return inst.c.name.replace(/_DataCard\d*$/i,'')}
  if((p==='Valid'||p==='Unsaved'||p==='Updates'||p==='Error'||p==='LastSubmit')&&inst.cat==='form')return p==='Valid'?true:p==='Unsaved'?false:undefined;
  return val(inst,p)}

 let uid=0;const mk=(c,parent,extra)=>{const t=c.tpl||'';const comp=c.comp||'';const o={uid:++uid,c,parent,cat:comp?'comp':CAT(t),compOf:comp||null,kids:[],...(extra||{})};return o};
 const rootInst=mk(root,null,{rx:0,ry:0});rootInst.cat=isComp?'compdef':'screen';
 if(isComp){rootInst.compMap=new Map();rootInst.compDef=root.name}
 rootInst.w=W!=null?W:num(val(rootInst,'Width'),640);rootInst.h=H!=null?H:num(val(rootInst,'Height'),isComp?480:640);
 if(isComp){if(rootInst.w<20)rootInst.w=640;if(rootInst.h<10)rootInst.h=480}

 const kidsOf=inst=>{if(inst.cat==='comp'){const d=cx.byName.get(inst.compOf);return d?d.kids:[]}return inst.c.kids||[]};
 const orderZ=list=>list.map((k,i)=>({k,i,z:num(val(k,'ZIndex'),i)})).sort((a,b)=>a.z-b.z||a.i-b.i).map(x=>x.k);
 const visOf=k=>{const v=truthy(val(k,'Visible'));return v!==false};
 const DEFSZ={label:[160,40],button:[160,40],input:[320,40],select:[320,40],date:[320,40],toggle:[160,40],check:[160,32],radio:[160,64],icon:[64,64],image:[160,160],rect:[160,40],circle:[100,100],box:[200,200],gallery:[320,480],form:[400,400],card:[400,80],html:[320,160],tabs:[300,40],other:[160,80],comp:[320,160]};
 const size=(k,p)=>{const v=num(val(k,p),NaN);if(!isNaN(v))return Math.max(0,v);const d=DEFSZ[k.cat]||[100,40];return p==='Width'?d[0]:d[1]};

 function layoutKids(P,inGroupOf){const names=kidsOf(P);if(!names.length)return;
  const map=P.compMap||null;
  let ks=names.map(n=>cx.byName.get(n)).filter(Boolean).filter(c=>CAT(c.tpl)!=='none'||c.comp);
  const insts=ks.map(c=>{const k=mk(c,inGroupOf||P);if(k.cat==='comp'){k.compMap=new Map();k.compDef=k.compOf}return k});
  for(const k of insts){if(map)map.set(k.c.name,k);else if(!P.inComp&&!instByName.has(k.c.name))instByName.set(k.c.name,k);k.inComp=!!(map||P.inComp);if(map)k.compMap0=map;}
  // controls inside a component instance see the component's names
  if(map||P.inComp)for(const k of insts){let q=P;while(q&&!q.compMap)q=q.parent;if(q)q.compMap.set(k.c.name,k)}
  for(const k of insts){k.vis=visOf(k);count++}
  const vis=insts.filter(k=>k.vis);const auto=P.cat==='box'&&/auto/i.test(str(val(P,'LayoutMode'))||'')&&rule(P,'LayoutMode')!=null;
  if(P.cat==='gallery'){layoutGallery(P,insts)}
  else if(P.cat==='form'){layoutForm(P,insts)}
  else if(auto){flex(P,vis);for(const k of insts)if(!k.vis){flex(P,[...vis,k],k)}}
  else for(const k of insts){k.w=size(k,'Width');k.h=size(k,'Height');k.rx=num(val(k,'X'),0);k.ry=num(val(k,'Y'),0)}
  P.kids=orderZ(insts);
  for(const k of P.kids){if(k.cat==='group'){// a classic group: its controls sit in the group's parent's space
    k.rx=0;k.ry=0;k.w=P.w;k.h=P.h;k.c={...k.c};layoutKids(k,P);const b=bboxOf(k.kids);k.bb=b}
   else layoutKids(k)}}
 function bboxOf(list){let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;for(const k of list){x1=Math.min(x1,k.rx);y1=Math.min(y1,k.ry);x2=Math.max(x2,k.rx+k.w);y2=Math.max(y2,k.ry+k.h)}return x1===Infinity?{x:0,y:0,w:0,h:0}:{x:x1,y:y1,w:x2-x1,h:y2-y1}}
 function flex(P,list,only){const H_=/horizontal/i.test(str(val(P,'LayoutDirection'))||'');const gap=num(val(P,'LayoutGap'),0);
  const pt=num(val(P,'PaddingTop'),0),pb=num(val(P,'PaddingBottom'),0),pl=num(val(P,'PaddingLeft'),0),pr=num(val(P,'PaddingRight'),0);
  const ai=lc(str(val(P,'LayoutAlignItems'))||'start'),jc=lc(str(val(P,'LayoutJustifyContent'))||'start'),wrap=truthy(val(P,'LayoutWrap'))===true;
  const IM=H_?P.w-pl-pr:P.h-pt-pb,IC=H_?P.h-pt-pb:P.w-pl-pr;const MP=H_?'Width':'Height',CP=H_?'Height':'Width';
  const it=list.map(k=>{const fp=num(val(k,'FillPortions'),0);const mn=num(val(k,'LayoutMin'+MP),0);let aic=lc(str(val(k,'AlignInContainer'))||'setbycontainer');if(aic==='setbycontainer')aic=ai;
   return{k,fp,main:fp>0?mn:size(k,MP),cross:aic==='stretch'?IC:size(k,CP),aic}});
  const lines=[];let cur=[],used=0;for(const x of it){if(wrap&&cur.length&&used+gap+x.main>IM){lines.push(cur);cur=[];used=0}used+=(cur.length?gap:0)+x.main;cur.push(x)}if(cur.length)lines.push(cur);
  let co=0;for(const L of lines){const sum=L.reduce((s,x)=>s+x.main,0)+gap*(L.length-1);const fps=L.reduce((s,x)=>s+x.fp,0);let free=IM-sum;
   if(fps>0&&free>0){for(const x of L)if(x.fp>0)x.main+=free*x.fp/fps;free=0}
   let m=0,g=gap;if(free>0){if(jc==='center')m=free/2;else if(jc==='end')m=free;else if(jc==='spacebetween'&&L.length>1)g=gap+free/(L.length-1)}
   const lc_=wrap?Math.max(...L.map(x=>x.cross)):IC;
   for(const x of L){const cp=x.aic==='center'?(lc_-x.cross)/2:x.aic==='end'?lc_-x.cross:0;
    if(!only||x.k===only){x.k.w=H_?x.main:x.cross;x.k.h=H_?x.cross:x.main;x.k.rx=H_?pl+m:pl+co+cp;x.k.ry=H_?pt+co+cp:pt+m}m+=x.main+g}
   co+=lc_+gap}}
 function layoutGallery(G,insts){const hz=/horizontal/i.test(str(val(G,'Layout'))||G.c.variant||'');const pad=num(val(G,'TemplatePadding'),0);const wc=Math.max(1,num(val(G,'WrapCount'),1));
  const ts=num(val(G,'TemplateSize'),hz?200:Math.min(160,G.h/4||80));G.tw=hz?ts:Math.max(20,(G.w-pad)/wc-pad);G.th=hz?Math.max(20,(G.h-pad)/wc-pad):ts;G.hz=hz;G.pad=pad;G.wc=wc;
  for(const k of insts){k.w=size(k,'Width');k.h=size(k,'Height');k.rx=num(val(k,'X'),0);k.ry=num(val(k,'Y'),0);k.inGal=G}}
 function layoutForm(Fm,insts){const cols=Math.max(1,num(val(Fm,'Columns'),3));let x=0,y=0,rh=0;
  const cards=insts.slice().sort((a,b)=>num(val(a,'Y'),0)-num(val(b,'Y'),0)||num(val(a,'X'),0)-num(val(b,'X'),0));
  for(const k of cards){let w=num(val(k,'Width'),NaN);if(isNaN(w)||w<=0)w=Fm.w/cols;w=Math.min(w,Fm.w);const h=Math.max(30,num(val(k,'Height'),80));
   if(x>0&&x+w>Fm.w+1){x=0;y+=rh;rh=0}k.rx=x;k.ry=y;k.w=w;k.h=k.vis?h:0;x+=w;rh=Math.max(rh,k.vis?h:0)}}
 layoutKids(rootInst);

 // ---- drawing ----
 const S={sel:opts.sel||null};
 function col(k,p,d){const v=val(k,p);return css(v)||d}
 function text(k,p){const s=rule(k,p);if(s==null)return{t:''};const v=val(k,p);const t=str(v);if(t!==undefined&&(t!==''||/^\s*""\s*$/.test(s)||!/[A-Za-z]/.test(s)))return{t};
  let q=String(s).trim();for(let i=0;i<3;i++)q=q.replace(/^(?:Text|Upper|Lower|Proper|Trim|Coalesce)\(([\s\S]*?)(?:,[^,()]*)?\)$/,'$1').trim();const m=/^(?:ThisItem|ThisRecord|[A-Za-z_]\w*(?:\s*\.\s*Selected)?)\s*\.\s*(?:'((?:[^']|'')+)'|([A-Za-z_]\w*))(?:\s*\.\s*(?:'((?:[^']|'')+)'|([A-Za-z_]\w*)))?$/.exec(q);
  return{t:m?(m[3]||m[4]||m[1]||m[2]).replace(/''/g,"'"):(q.length<26&&!/\n/.test(q)?q:'ƒx'),ph:true}}
 function textStyle(k,cat){const sz=num(val(k,'Size'),num(val(k,'FontSize'),cat==='label'||cat==='button'?13:12));const fw=val(k,'FontWeight');const w=WEIGHT[lc(fw&&fw.en||str(fw)||'')]||(cat==='button'?600:400);
  const al=lc((val(k,'Align')||{}).en||str(val(k,'Align'))||val(k,'TextAlignment')&&(val(k,'TextAlignment').en)||'');const va=lc((val(k,'VerticalAlign')||{}).en||str(val(k,'VerticalAlign'))||(cat==='label'?'middle':'middle'));
  const it=truthy(val(k,'Italic'))===true||truthy(val(k,'FontItalic'))===true,ul=truthy(val(k,'Underline'))===true||truthy(val(k,'FontUnderline'))===true;
  const pad=['PaddingTop','PaddingRight','PaddingBottom','PaddingLeft'].map(p=>num(val(k,p),cat==='label'?5:cat==='button'?0:5));
  const wrap=cat==='label'&&truthy(val(k,'Wrap'))!==false;
  return`font-size:${(sz*4/3).toFixed(1)}px;font-weight:${w};${fontCSS(val(k,'Font'))}${it?'font-style:italic;':''}${ul?'text-decoration:underline;':''}padding:${pad.map(p=>p+'px').join(' ')};justify-content:${al==='center'?'center':al==='right'||al==='end'?'flex-end':al==='justify'?'stretch':'flex-start'};text-align:${al==='center'?'center':al==='right'||al==='end'?'right':'left'};align-items:${va==='top'?'flex-start':va==='bottom'?'flex-end':'center'};white-space:${wrap?'normal':'nowrap'};`}
 const border=k=>{const t=num(val(k,'BorderThickness'),0);const bs=lc((val(k,'BorderStyle')||{}).en||'solid');if(!t||bs==='none')return'';return`border:${t}px ${bs==='dashed'?'dashed':bs==='dotted'?'dotted':'solid'} ${col(k,'BorderColor','#8a8886')};`};
 const radius=k=>{const r=['RadiusTopLeft','RadiusTopRight','RadiusBottomRight','RadiusBottomLeft'].map(p=>num(val(k,p),NaN));const br=num(val(k,'BorderRadius'),NaN);
  if(r.every(isNaN))return isNaN(br)?'':`border-radius:${br}px;`;return`border-radius:${r.map(x=>(isNaN(x)?0:x)+'px').join(' ')};`};
 const idOf=k=>{let q=k;for(let i=k;i;i=i.parent)if(i.cat==='comp'&&i!==k)q=i;return q===rootInst?(isComp?'scr:'+name:'scr:'+name):'ctl:'+q.c.name};
 function draw(k,ox,oy,ghostRow){const vis=k.vis!==false;const showHid=!vis&&(opts.hidden||(S.selPath&&S.selPath.has(k.uid)));if(!vis&&!showHid)return'';
  const id=k===rootInst?(isComp?'scr:'+name:'scr:'+name):idOf(k);const ax=ox+(k.rx||0),ay=oy+(k.ry||0);
  if(!ghostRow&&!rects.has(id)&&k!==rootInst){const r=k.cat==='group'&&k.bb?{x:ax+k.bb.x,y:ay+k.bb.y,w:k.bb.w,h:k.bb.h}:{x:ax,y:ay,w:k.w,h:k.h};r.name=k.c.name;r.hidden=!vis;rects.set(id,r)}
  if(k.cat==='group')return k.kids.map(c=>draw(c,ax,ay,ghostRow)).join('');
  const cat=k.cat;let st=`left:${k.rx||0}px;top:${k.ry||0}px;width:${Math.max(0,k.w)}px;height:${Math.max(0,k.h)}px;`;let inner='',cls='pc c-'+cat+(showHid?' hid':'');
  const fill=col(k,'Fill',null);const tr=num(val(k,'Transparency'),0);
  if(cat==='screen'||cat==='compdef'){st=`left:0;top:0;width:${k.w}px;height:${k.h}px;background:${fill||'#fff'};`}
  else if(cat==='label'||cat==='button'){const t=text(k,'Text');const c=col(k,'Color',null)||col(k,'FontColor',null)||(cat==='button'?'#fff':'#201f1e');
   const bf=cat==='button'?(fill||(/^powerapps|modern/i.test(k.c.tpl)?'#0f6cbd':'#3860b2')):fill;
   st+=`${bf?'background:'+bf+';':''}color:${c};${border(k)}${radius(k)||(cat==='button'&&!/^button$/i.test(k.c.tpl)?'border-radius:4px;':'')}${textStyle(k,cat)}`;inner=`<span class="tx${t.ph?' ph':''}">${esc(t.t)}</span>`}
  else if(cat==='input'||cat==='select'||cat==='date'){const t=text(k,cat==='input'?'Default':'Default');const hint=str(val(k,'HintText'))||str(val(k,'Placeholder'))||str(val(k,'InputTextPlaceholder'))||'';
   const s=t.t&&!t.ph?t.t:'';st+=`background:${fill||'#fff'};color:${col(k,'Color','#201f1e')};${border(k)||'border:1px solid #8a8886;'}${radius(k)||'border-radius:4px;'}${textStyle(k,'input')}`;
   inner=`<span class="tx${s?'':' ph'}">${esc(s||hint||(t.ph?t.t:''))}</span>${cat==='select'?'<i class="dd">⌄</i>':cat==='date'?'<i class="dd">📅</i>':''}`}
  else if(cat==='toggle'||cat==='check'||cat==='radio'){const t=text(k,'Text');const tx=cat==='radio'?'':esc(t.t);
   st+=`color:${col(k,'Color','#201f1e')};${textStyle(k,'label')}`;inner=cat==='toggle'?`<i class="tg"></i><span class="tx">${tx}</span>`:cat==='check'?`<i class="cb"></i><span class="tx${t.ph?' ph':''}">${tx}</span>`:`<span class="rd"><i></i>Option 1</span><span class="rd"><i></i>Option 2</span>`}
  else if(cat==='icon'){const ic=val(k,'Icon');const nm=lc(ic&&ic.en||'');st+=`${fill?'background:'+fill+';':''}color:${col(k,'Color','#0f6cbd')};${border(k)}${radius(k)}font-size:${Math.max(8,Math.min(k.w,k.h)*.62)}px;`;inner=`<span class="ic">${esc(ICON[nm]||ICON[nm.replace(/\d+$/,'')]||'◆')}</span>`}
  else if(cat==='image'){const im=val(k,'Image');const u=typeof im==='string'&&/^(data:|blob:)/.test(im)?im:null;const pos=lc((val(k,'ImagePosition')||{}).en||'fit');
   st+=`${fill?'background:'+fill+';':''}${border(k)}${radius(k)}`;inner=u?`<img alt="" src="${esc(u)}" style="object-fit:${pos==='fill'?'cover':pos==='stretch'?'fill':pos==='center'?'none':'contain'}">`:`<span class="imph">🖼</span>`;if(!u)cls+=' noimg'}
  else if(cat==='rect'||cat==='circle'){st+=`background:${fill||'#0f6cbd'};${border(k)}${cat==='circle'?'border-radius:50%;':radius(k)}`}
  else if(cat==='html'){const t=text(k,'HtmlText');const s=t.ph?t.t:String(t.t).replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/[ \t]+/g,' ').trim();st+=`${fill?'background:'+fill+';':''}${border(k)}color:${col(k,'Color','#201f1e')};font-size:${num(val(k,'Size'),11)*4/3}px;`;inner=`<span class="tx${t.ph?' ph':''}" style="white-space:pre-line;align-self:flex-start;padding:4px">${esc(s.slice(0,600))}</span>`}
  else if(cat==='tabs'){const it=asTable(val(k,'Items'))||[];st+=`${fill?'background:'+fill+';':''}${textStyle(k,'label')}`;inner=it.length?it.slice(0,12).map((r,i)=>`<span class="tab${i?'':' on'}">${esc(str(field(r,'Value'))??'')}</span>`).join(''):`<span class="tab on ph">Tab</span><span class="tab ph">Tab</span>`;cls+=' c-tabs'}
  else if(cat==='avatar'){st+=`background:#e0e0e0;border-radius:50%;color:#605e5c;`;inner='<span class="ic">👤</span>'}
  else if(cat==='spinner'){inner='<span class="spn"></span>'}
  else if(cat==='progress'||cat==='slider'||cat==='rating'){inner=cat==='rating'?'<span class="ic" style="font-size:16px;color:#ffb900">★★★☆☆</span>':'<i class="bar"></i>'}
  else if(cat==='box'||cat==='comp'||cat==='gallery'||cat==='form'||cat==='card'){st+=`${fill&&!/,0\)$/.test(fill)?'background:'+fill+';':''}${border(k)}${radius(k)}`;if(truthy(val(k,'DropShadow'))===true||/(light|semilight|semibold|bold)/i.test(((val(k,'DropShadow')||{}).en)||''))st+='box-shadow:0 1.6px 3.6px rgba(0,0,0,.13),0 .3px .9px rgba(0,0,0,.11);'}
  else if(cat==='other'){cls+=' unk';inner=`<span class="unkl">${esc(k.c.tpl.length>24?'Control':k.c.tpl)}</span>`}
  if(tr>0)st+=`opacity:${1-tr};`;
  let kids='';
  if(cat==='gallery'){const rows=[];const tf=col(k,'TemplateFill',null);const n=Math.min(40,k.hz?Math.ceil(k.w/(k.tw+k.pad||1)):Math.ceil(k.h/(k.th+k.pad||1)));
   for(let i=0;i<Math.max(1,n);i++){const r=Math.floor(i/k.wc),c=i%k.wc;const x=k.hz?k.pad+r*(k.tw+k.pad):k.pad+c*(k.tw+k.pad),y=k.hz?k.pad+c*(k.th+k.pad):k.pad+r*(k.th+k.pad);if(k.hz?x>k.w:y>k.h)break;
    rows.push(`<div class="grow${i?' rep':''}" style="left:${x}px;top:${y}px;width:${k.tw}px;height:${k.th}px;${tf?'background:'+tf:''}">${k.kids.map(c=>draw(c,ax+x,ay+y,ghostRow||i>0)).join('')}</div>`);if(rows.length>=k.wc*12)break}kids=rows.join('')}
  else kids=k.kids.map(c=>draw(c,cat==='screen'||cat==='compdef'?0:ax,cat==='screen'||cat==='compdef'?0:ay,ghostRow)).join('');
  return`<div class="${cls}" ${ghostRow?'':`data-pc="${esc(id)}"`} style="${st}">${inner}${kids}</div>`}
 // the path to the selected control, so a hidden one can still be shown
 if(S.sel){const nm=String(S.sel).replace(/^(ctl|scr):/,'');const walk=(k,path)=>{if(k.c.name===nm&&k!==rootInst){S.selPath=new Set([...path,k.uid]);return true}for(const c of k.kids)if(walk(c,[...path,k.uid]))return true;return false};walk(rootInst,[])}
 const html=draw(rootInst,0,0,false);
 rects.set('scr:'+name,{x:0,y:0,w:rootInst.w,h:rootInst.h,name});
 return{html,w:rootInst.w,h:rootInst.h,rects,count,
  peek:(n,p)=>{const i=n===name?rootInst:lookup(n,rootInst);if(!i)return'no such control';return{rule:rule(i,p),value:i.ghost?val(i,p):propOf(i,p),box:[i.rx,i.ry,i.w,i.h],vis:i.vis}}}}

/* ================= model-driven apps ================= */
const CLS={'e7a81278-8635-4d9e-8d4d-59480b391c5b':'grid','270bd3db-d9af-4782-9025-509e298dec0a':'lookup','5b773807-9fb2-42db-97c3-7a91eff8adff':'date','e0dece4b-6fc8-4a8f-a065-082708572369':'memo','3ef39988-22bb-4f0b-bbbe-64b5a3748aee':'choice','67fac785-cd58-4f9f-abb3-4b7ddc6ed5ed':'bool','9fdf5f91-88b1-47f4-ad53-c11efc01a01d':'web','06375649-c143-495e-a496-c962e5b4488e':'notes','f9a8a302-114e-466a-b582-6771b2ae0d92':'bool'};
const kidsOf=(el,n)=>el?[...el.children].filter(c=>c.localName===n):[];
const labOf=el=>{const l=el&&kidsOf(el,'labels')[0];const x=l&&(kidsOf(l,'label').find(c=>c.getAttribute('languagecode')==='1033')||l.firstElementChild);return x?x.getAttribute('description')||'':''};
function fieldBox(type,colType,label,f){const t=type||({lookup:'lookup',customer:'lookup',owner:'lookup',datetime:'date',picklist:'choice',state:'choice',status:'choice',bit:'bool',memo:'memo',multiselectpicklist:'choice'}[colType])||'text';
 if(t==='grid')return`<div class="mgrid"><div class="mgh"><b>${esc(label)}</b><span>+ New</span></div><div class="mgr"><span></span><span></span><span></span></div><div class="mgr"><span></span><span></span><span></span></div></div>`;
 if(t==='notes')return`<div class="mtl"><b>Timeline</b><i></i><i></i></div>`;if(t==='web')return`<div class="mweb">${esc(label||'Web resource')}</div>`;
 return`<div class="mf${t==='memo'?' memo':''}"><label>${esc(label)}</label><span class="mv">${t==='lookup'?'<i>🔍</i>':t==='choice'?'<i>⌄</i>':t==='date'?'<i>📅</i>':t==='bool'?'<em class="tgl"></em>No':''}</span></div>`}
function mdaForm(M,formNode,opts){opts=opts||{};const f=formNode.form;if(!f||!f.xml)return null;const d=new DOMParser().parseFromString(f.xml,'application/xml');const t=M.tables[f.table]||{cols:{},display:f.table};
 const sel=String(opts.sel||'');const rects=null;const fid=formNode.id;
 const tabs=[...d.getElementsByTagName('tab')];let active=1;const m=/^fx~(?:tab|sec|fld):(\d+)/.exec(sel);if(m)active=+m[1];
 const fl=(ctl,cell,id)=>{const fd=(ctl.getAttribute('datafieldname')||'').toLowerCase();const cls=(ctl.getAttribute('classid')||'').toLowerCase().replace(/[{}]/g,'');const c=t.cols[fd];
  const label=labOf(cell)||(c&&c.d)||fd||'';const hid=cell&&cell.getAttribute('visible')==='false';
  return`<div class="mcell${hid?' hid':''}" ${id?`data-pc="${esc(id)}"`:''}>${fieldBox(CLS[cls],c&&c.t,label,fd)}</div>`};
 // header fields
 const hd=d.getElementsByTagName('header')[0];let head='';if(hd)head=[...hd.getElementsByTagName('control')].slice(0,4).map(c=>{const fd=(c.getAttribute('datafieldname')||'').toLowerCase();const col=t.cols[fd];return`<div class="mhf"><b>---</b><small>${esc(labOf(c.parentElement)||(col&&col.d)||fd)}</small></div>`}).join('');
 let h=`<div class="mform" data-pc="${esc(fid)}"><div class="mcmd"><span>←</span><span>💾 Save</span><span>Save &amp; close</span><span>+ New</span><span>🗑 Delete</span><span>↻ Refresh</span></div>
  <div class="mhead"><div><div class="mtitle">New ${esc(t.display)}</div><div class="msub">${esc(t.display)} · ${esc(formNode.name)} ⌄</div></div><div class="mhfs">${head}</div></div><div class="mtabs">`;
 tabs.forEach((tab,i)=>{const lb=labOf(tab)||tab.getAttribute('name')||'Tab '+(i+1);const hid=tab.getAttribute('visible')==='false';h+=`<span class="mtab${i+1===active?' on':''}${hid?' hid':''}" data-pc="fx~tab:${i+1}">${esc(lb)}</span>`});
 h+='</div>';const tab=tabs[active-1];
 if(tab){h+=`<div class="mbody" data-pc="fx~tab:${active}">`;let si=0;const secIx=new Map([...tab.getElementsByTagName('section')].map(s=>[s,++si]));
  const cols=kidsOf(kidsOf(tab,'columns')[0],'column');for(const c of cols.length?cols:[tab]){const w=parseFloat(c.getAttribute&&c.getAttribute('width'))||100;h+=`<div class="mcol" style="flex:${w} 1 0">`;
   for(const sec of c.getElementsByTagName('section')){const s=secIx.get(sec);const sid=`fx~sec:${active}.${s}`;const lb=labOf(sec)||sec.getAttribute('name')||'';const show=sec.getAttribute('showlabel')!=='false';const hid=sec.getAttribute('visible')==='false';
    h+=`<div class="msec${hid?' hid':''}" data-pc="${esc(sid)}">${show&&lb?`<div class="msh">${esc(lb)}</div>`:''}`;
    for(const row of sec.getElementsByTagName('row')){const cells=kidsOf(row,'cell');if(!cells.length)continue;h+='<div class="mrow">';
     for(const cell of cells){const ctl=kidsOf(cell,'control')[0];if(!ctl){h+='<div class="mcell empty"></div>';continue}h+=fl(ctl,cell,`fx~fld:${active}.${s}.${ctl.getAttribute('id')}`)}h+='</div>'}
    h+='</div>'}h+='</div>'}h+='</div>'}
 h+='</div>';return{html:h,w:1100,h:null}}
function mdaView(M,table,view){const t=M.tables[table]||{cols:{},display:table};const cols=(view&&view.cols&&view.cols.length?view.cols:['name']).slice(0,10);const ws=view&&view.widths||[];
 return`<div class="mview" data-pc="${view?esc('view:'+view.id):''}"><div class="mcmd"><span>+ New</span><span>🗑 Delete</span><span>↻ Refresh</span><span>📊 Visualise</span><span>⋯</span></div>
  <div class="mvh"><b>${esc(view?view.name:t.display)} ⌄</b><span class="mvs">🔍 Filter by keyword</span></div>
  <div class="mtbl"><div class="mth"><span style="flex:0 0 32px">○</span>${cols.map((c,i)=>`<span style="flex:0 0 ${Math.max(60,ws[i]||120)}px">${esc((t.cols[c]&&t.cols[c].d)||c)} ⌄</span>`).join('')}</div>
  ${Array.from({length:6},(_,r)=>`<div class="mtr"><span style="flex:0 0 32px">○</span>${cols.map((c,i)=>`<span style="flex:0 0 ${Math.max(60,ws[i]||120)}px"><i style="width:${30+((r*7+i*13)%55)}%"></i></span>`).join('')}</div>`).join('')}</div>
  <div class="mfoot">Rows: 6</div></div>`}
/* the model-driven app shell: header, site map navigation, and what the selected item opens */
function mdaShell(M,app,opts){opts=opts||{};const sel=opts.sel||'';const byId=new Map(app.nodes.map(n=>[n.id,n]));const N=id=>byId.get(id);
 let selSub=null,selView=null;const sn=N(sel);
 if(sn&&sn.kind==='sub')selSub=sn;else if(sn&&sn.kind==='view'){selView=sn;const tb=sn.parent;selSub=app.nodes.find(n=>n.kind==='sub'&&'table:'+n.props.entity===tb)||null}
 else if(sn&&sn.kind==='table')selSub=app.nodes.find(n=>n.kind==='sub'&&n.props.entity===sn.table)||null;
 else if(sn&&(sn.kind==='group'||sn.kind==='area')){const s=app.nodes.find(n=>n.kind==='sub'&&(n.parent===sn.id||N(n.parent)&&N(n.parent).parent===sn.id));selSub=s||null}
 const subs=app.nodes.filter(n=>n.kind==='sub');if(!selSub&&!selView)selSub=subs[0]||null;
 const areas=app.nodes.filter(n=>n.kind==='area');const area=selSub?N(N(selSub.parent)&&N(selSub.parent).parent):(sn&&sn.kind==='area'?sn:areas[0]);
 let h=`<div class="mshell" data-pc="app"><div class="mbar"><span class="waf">⋮⋮⋮</span><b>${esc(app.name)}</b><span class="msrch">🔍 Search</span><span style="margin-left:auto">💡 ⚙ ? 👤</span></div><div class="mmain"><nav class="mnav"><div class="mni">☰</div><div class="mni">🏠 Home</div><div class="mni">🕑 Recent ⌄</div><div class="mni">📌 Pinned ⌄</div>`;
 for(const g of app.nodes.filter(n=>n.kind==='group'&&(!area||n.parent===area.id))){h+=`<div class="mng" data-pc="${esc(g.id)}">${esc(g.name)}</div>`;
  for(const s of app.nodes.filter(n=>n.kind==='sub'&&n.parent===g.id))h+=`<div class="mni sub${selSub&&s.id===selSub.id?' on':''}" data-pc="${esc(s.id)}"><i>${s.props.entity?'▦':s.props.genpage||s.props.page?'▣':s.props.webres?'⧉':'🔗'}</i>${esc(s.name)}</div>`}
 if(areas.length>1)h+=`<div class="marea">${areas.map(a=>`<span data-pc="${esc(a.id)}" class="${area&&a.id===area.id?'on':''}">${esc(a.name)}</span>`).join('')}</div>`;
 h+='</nav><div class="mcont">';
 const tb=selView?selView.parent:selSub&&selSub.props.entity?'table:'+selSub.props.entity:null;
 if(tb){const tn=N(tb);const views=app.nodes.filter(n=>n.kind==='view'&&n.parent===tb);const pub=views.filter(x=>x.view&&x.view.qt===0);const v=selView||pub.find(x=>x.view.def)||pub[0]||views[0];h+=mdaView(M,tb.slice(6),v&&v.view)}
 else if(selSub)h+=`<div class="mpage" data-pc="${esc(selSub.id)}"><b>${esc(selSub.name)}</b><span>${esc(selSub.props.Opens||'')}${selSub.props.URL?' · '+esc(selSub.props.URL):''}</span></div>`;
 h+='</div></div></div>';return{html:h,w:1280,h:720}}

window.ForgeScreens={canvasScreen,mdaForm,mdaView,mdaShell,parse,eval:(src,X)=>evalAst(parse(src),X)};
})();
