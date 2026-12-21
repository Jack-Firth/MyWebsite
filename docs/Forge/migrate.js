/* Forge migration map: how SharePoint lists move to Dataverse tables.

   Dataverse Diagram writes one map per diagram that holds [sharepoint] tables, from the same mapping its
   Attributes Factory export uses, so the names here are the names that export creates. Process Canvas
   (flows), App Atlas (canvas apps) and the Forge hub (Migration view) read it.

   localStorage forge.migrate.v1 = {maps:{<diagram id>: map}}
   map  = {id, name, updated, prefix, lists:[list]}
   list = {key, title, name, site, listid, alias:[names apps and flows use], table, set, primary, primaryTitle, spid,
           cols:[col]}
   col  = {sp, title, type, dv, dvType, kind, target?, targetSet?, nn?, values?{label:value}, note?, sys?}
   kind = text | multi | int | float | dec | money | bool | date | choice | choices | lookup | person |
          nn (several people or items: a many-to-many) | file | image | none (not moved)

   The map is a cache: the diagram is the source, so backups carry the diagram and the map is rebuilt
   the next time Dataverse Diagram opens it. */
(()=>{
const KEY='forge.migrate.v1';
const lc=s=>String(s==null?'':s).toLowerCase();
const norm=s=>lc(s).replace(/^lists\//,'').replace(/[^a-z0-9]/g,'');
const GUID=/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
function load(){try{const j=JSON.parse(localStorage.getItem(KEY));return j&&j.maps?j:{maps:{}}}catch(e){return{maps:{}}}}
function save(st){try{localStorage.setItem(KEY,JSON.stringify(st));return true}catch(e){return false}}
const emit=()=>{try{window.dispatchEvent(new CustomEvent('forge-migrate'))}catch(e){}};
/* saves a map; true when it changed */
function put(map){if(!map||!map.id)return false;const st=load();const old=st.maps[map.id];
 const same=old&&JSON.stringify({...old,updated:0})===JSON.stringify({...map,updated:0});if(same)return false;
 st.maps[map.id]={...map,updated:map.updated||Date.now()};save(st);emit();return true}
function drop(id){const st=load();if(!st.maps[id])return;delete st.maps[id];save(st);emit()}
const get=id=>load().maps[id]||null;
const maps=()=>Object.values(load().maps).sort((a,b)=>(b.updated||0)-(a.updated||0));

/* Dataverse's own plural for a new table's entity set: what flows and the Web API call it */
function entitySet(n){n=lc(n);return /[^aeiou]y$/.test(n)?n.slice(0,-1)+'ies':/(s|x|z|ch|sh)$/.test(n)?n+'es':n+'s'}

/* SharePoint's own columns, which every list has */
const SYS={
 id:{title:'ID',type:'int',kind:'int',dv:'@spid',sys:true,note:'SharePoint item ID: kept in its own column, since Dataverse rows have a GUID'},
 title:{title:'Title',type:'text',kind:'text',dv:'@primary',sys:true},
 created:{title:'Created',type:'datetime',kind:'date',dv:'createdon',sys:true,note:'Set it on import with overriddencreatedon'},
 modified:{title:'Modified',type:'datetime',kind:'date',dv:'modifiedon',sys:true,note:'Dataverse sets this itself'},
 author:{title:'Created By',type:'person',kind:'person',dv:'createdby',target:'systemuser',targetSet:'systemusers',sys:true,note:'Dataverse sets this itself; the person who imports the data shows as creator'},
 editor:{title:'Modified By',type:'person',kind:'person',dv:'modifiedby',target:'systemuser',targetSet:'systemusers',sys:true,note:'Dataverse sets this itself'}};

/* the list a flow, app or person names: by title, internal name, list GUID, a canvas app's data source
   name, or a site URL ending in /Lists/<name>. mapId first, then every other map. */
function findList(name,mapId,only){const raw=String(name||'').trim();if(!raw)return null;const n=norm(raw),g=(GUID.exec(raw)||[])[1];
 const url=/\/lists\/([^/?#]+)/i.exec(raw);const un=url?norm(decodeURIComponent(url[1])):'';
 const all=maps().filter(m=>!only||only.includes(m.id));if(mapId)all.sort((a,b)=>(b.id===mapId)-(a.id===mapId));
 for(const m of all)for(const l of m.lists||[]){
  if(g&&l.listid&&lc(l.listid)===lc(g))return{map:m,list:l};
  if(n&&(norm(l.title)===n||norm(l.name)===n||(l.alias||[]).some(a=>norm(a)===n)))return{map:m,list:l};
  if(un&&(norm(l.name)===un||norm(l.title)===un))return{map:m,list:l}}
 return null}

/* a column of a list: by internal name, display name, or a path such as ProjectUser/Email or
   Project#Id (sub = the part after the column). SharePoint's own columns come from SYS. */
function col(list,name){if(!list)return null;let s=String(name||'').trim();let sub='';
 const m=/^([^/#]+)[/#](.+)$/.exec(s);if(m){s=m[1];sub=m[2]}
 const n=lc(s),nn=norm(s);
 let c=(list.cols||[]).find(x=>lc(x.sp)===n)||(list.cols||[]).find(x=>norm(x.sp)===nn)||(list.cols||[]).find(x=>norm(x.title)===nn);
 if(!c&&SYS[n]){const y=SYS[n];c={sp:y.title==='ID'?'ID':s,...y,dv:y.dv==='@spid'?list.spid:y.dv==='@primary'?list.primary:y.dv}}
 return c?{...c,sub}:null}

/* a choice label's new value */
function choiceValue(c,label){if(!c||!c.values)return null;const v=c.values[label];if(v!=null)return v;
 const k=Object.keys(c.values).find(x=>lc(x)===lc(label));return k==null?null:c.values[k]}

const DVT={text:'Text',multi:'Text',int:'Whole number',float:'Number',dec:'Decimal',money:'Currency',bool:'Yes/No',date:'Date and time',
 choice:'Choice',choices:'Choices',lookup:'Lookup',person:'Lookup to User',nn:'Many-to-many',file:'File',image:'Image',none:'(not moved)'};

/* the map as a file to keep or hand on */
const toFile=map=>JSON.stringify({kind:'forge-migration-map',v:1,...map},null,2);
function fromFile(text){const j=JSON.parse(text);if(!j||j.kind!=='forge-migration-map'||!Array.isArray(j.lists))throw new Error('That isn’t a migration map file');const {kind,v,...m}=j;return m}

/* The approved mapping, written as the plan Microsoft's migrate-to-dataverse skill asks you to confirm
   (github.com/microsoft/power-cat-skills, Power Platform Migration Factory). Paste it into that session so
   it uses these names instead of guessing. */
function forSkill(map,only){const L=(map.lists||[]).filter(l=>!only||only.includes(l.key)||only.includes(l.title));
 const esc=s=>String(s==null?'':s).replace(/\|/g,'\\|');
 let o=`# SharePoint to Dataverse mapping\n\nUse this mapping for migrate-to-dataverse. It was approved in Dataverse Diagram (${esc(map.name)}); don’t change the table or column names.\n`;
 o+=`\nAdd these Dataverse tables to the app as data sources first: ${L.map(l=>'`'+l.set+'`').join(', ')}.\n`;
 for(const l of L){o+=`\n## ${esc(l.title)} → ${l.table}\n\n`;
  const names=[l.title,...(l.alias||[])].filter((x,i,a)=>x&&a.indexOf(x)===i);
  o+=`SharePoint data source name${names.length>1?'s':''} in the app: ${names.map(x=>'`'+x+'`').join(', ')}. Dataverse table: \`${l.table}\` (entity set \`${l.set}\`).\n\n`;
  o+='| SharePoint column | Type | Dataverse column | Type | How to rewrite |\n| --- | --- | --- | --- | --- |\n';
  const rows=[...(l.cols||[])];for(const k of ['id','created','modified','author','editor']){const c=col(l,k);if(c&&!rows.some(r=>lc(r.sp)===k))rows.push(c)}
  for(const c of rows){let how='';
   if(c.kind==='choice'||c.kind==='choices')how=`\`${c.sp}.Value\` becomes \`'${c.title}'\` (a choice: compare with \`'${c.title} (${l.title})'.Option\`)${c.values?'; values '+Object.entries(c.values).map(([k,v])=>`${k} = ${v}`).join(', '):''}`;
   else if(c.kind==='person')how=`\`${c.sp}.Email\` becomes \`'${c.title}'.'Primary Email'\`; \`.DisplayName\` becomes \`.'Full Name'\`; Patch with \`LookUp(Users, 'Primary Email' = …)\``;
   else if(c.kind==='lookup'){const tl=(map.lists||[]).find(x=>x.table===c.target);how=`\`${c.sp}.Value\` becomes \`'${c.title}'.'${tl&&tl.primaryTitle||'Name'}'\`; \`${c.sp}.Id\` becomes \`'${c.title}'.'${tl?tl.spidTitle||'SharePoint ID':'SharePoint ID'}'\` (or the row itself); Patch with \`LookUp(${tl?tl.title:c.target}, …)\``}
   else if(c.kind==='nn')how=`Many-to-many \`${c.nn}\`: use Relate()/Unrelate() instead of Patch`;
   else if(c.kind==='none')how='Not moved: remove or replace';
   else if(lc(c.sp)==='id')how=`\`ID\` becomes \`'${l.spidTitle||'SharePoint ID'}'\` (${c.dv}) for old links; use the row itself (or its GUID) for new ones`;
   else if(c.kind==='bool')how='Yes/No stays true/false';
   o+=`| ${esc(c.sp)} (${esc(c.title)}) | ${esc(c.type)} | ${esc(c.dv||'')} | ${esc(c.dvType||DVT[c.kind]||'')} | ${esc(how||'Same value')} |\n`}}
 o+=`\nDelegation: Dataverse delegates more than SharePoint (In, StartsWith, choice and lookup filters), but Search() and some text functions still don't. Check every Filter() the skill rewrites.\n`;
 return o}

/* ---------- where a solution uses SharePoint ----------
   scan(z) reads a solution zip (Suite.readZip) and returns
   {flows:[{id,name,file,steps:[{name,op,kind,trigger,ref,site,path}]}], apps:[{name,display,lists:[{name,id,title,site}]}], env:{schema:display}}
   ref = {raw, id?, env?, name?, hint?}: the step's "table" as written. resolve() turns it into a mapped list. */
const SPOP={GetItems:'read',GetItem:'read',GetItemChanges:'read',GetFileItems:'read',GetFileItem:'read',GetAttachments:'read',GetOnNewItems:'trigger',GetOnUpdatedItems:'trigger',GetOnChangedItems:'trigger',GetOnDeletedItems:'trigger',GetOnNewFileItems:'trigger',GetOnUpdatedFileItems:'trigger',PostItem:'write',PatchItem:'write',PatchFileItem:'write',DeleteItem:'delete',CreateAttachment:'write',DeleteAttachment:'write',HttpRequest:'http',CreateFile:'file',DeleteFile:'file',GetFileContent:'file',GetFileContentByPath:'file',UpdateFile:'file',CopyFileAsync:'file',MoveFileAsync:'file',GrantAccess:'perm',UnshareItem:'perm',StopSharingItem:'perm',CreateSharingLink:'perm',CheckOutFile:'file',CheckInFile:'file',SetApprovalStatus:'perm'};
const SPAPI=/shared_sharepointonline/i;
const xmlTxt=s=>String(s||'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
function paramName(s){const m=/^@\{?parameters\('((?:[^']|'')*)'\)\}?$/.exec(String(s||'').trim());return m?m[1].replace(/''/g,"'"):null}
function listRef(raw,title){const t=String(raw==null?'':raw).trim();if(!t)return null;const hint=(/\s-\s(.+)$/.exec(String(title||'').replace(/_/g,' '))||[])[1]||'';const h=hint.split(/\s-\s/)[0].replace(/\s*\([^)]*\)\s*$/,'').trim();
 let m;if((m=/^\{?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}?$/i.exec(t)))return{raw:t,id:m[1].toLowerCase(),hint:h};
 const pv=paramName(t);if(pv!=null){const env=(/\(([^()]*)\)\s*$/.exec(pv)||[])[1]||pv;return{raw:t,env,name:pv.replace(/\s*\([^()]*\)\s*$/,'').replace(/\s+/g,' ').trim(),hint:h}}
 if(/^@/.test(t))return{raw:t,expr:true,hint:h};
 return{raw:t,name:t.replace(/^lists\//i,''),hint:h}}
function walkActions(acts,fn,path){for(const [k,a] of Object.entries(acts||{})){if(!a||typeof a!=='object')continue;fn(k,a,path);
 walkActions(a.actions,fn,[...path,k]);if(a.else)walkActions(a.else.actions,fn,[...path,k,'else']);for(const [ck,c] of Object.entries(a.cases||{}))walkActions(c&&c.actions,fn,[...path,k,ck]);if(a.default)walkActions(a.default.actions,fn,[...path,k,'default'])}}
function spSteps(def){const d=def&&(def.definition||def.properties&&def.properties.definition);if(!d)return[];const refs=(def.connectionReferences||(def.properties||{}).connectionReferences)||{};const out=[];
 const isSP=a=>{const h=a.inputs&&a.inputs.host;if(!h)return false;if(SPAPI.test(h.apiId||''))return true;const cr=refs[h.connectionName]||refs[(String(h.connectionName||'').match(/\['([^']+)'\]/)||[])[1]];if(cr&&SPAPI.test((cr.api&&cr.api.name)||cr.apiName||''))return true;return SPAPI.test(JSON.stringify(h.connection||''))};
 const one=(k,a,path,trig)=>{if(!isSP(a))return;const h=a.inputs.host,p=a.inputs.parameters||{};const op=h.operationId||'';
  let raw=p.table;if(op==='HttpRequest'){const u=String(p['parameters/uri']||'');const m=/lists\/getbytitle\('((?:[^']|'')*)'\)/i.exec(u)||/lists\(guid'([0-9a-f-]{36})'\)/i.exec(u);raw=m?m[1].replace(/''/g,"'"):null}
  out.push({name:k,op,kind:trig?'trigger':SPOP[op]||(/^(Post|Patch|Update|Create)/.test(op)?'write':/^Delete/.test(op)?'delete':'read'),trigger:!!trig,ref:listRef(raw,k),site:p.dataset!=null?(paramName(p.dataset)||String(p.dataset)):'',path})};
 for(const [k,a] of Object.entries(d.triggers||{}))if(a&&typeof a==='object')one(k,a,[],true);
 walkActions(d.actions,(k,a,path)=>one(k,a,path,false),[]);return out}
async function scan(z){const out={flows:[],apps:[],env:{}};const cx=z.find('customizations.xml');const cust=cx?await z.text(cx):'';
 for(const n of z.names){const m=/^environmentvariabledefinitions\/([^/]+)\/environmentvariabledefinition\.xml$/i.exec(n);if(!m)continue;const x=await z.text(n)||'';const d=/<displayname default="([^"]*)"/i.exec(x);out.env[m[1].toLowerCase()]=d?xmlTxt(d[1]):m[1]}
 const wfName={};cust.replace(/<Workflow WorkflowId="\{?([0-9a-f-]{36})\}?" Name="([^"]*)"/gi,(m,id,nm)=>{wfName[id.toLowerCase()]=xmlTxt(nm);return m});
 const appName={};cust.replace(/<CanvasApp>\s*<Name>([^<]+)<\/Name>[\s\S]*?<DisplayName>([^<]*)<\/DisplayName>/gi,(m,nm,dn)=>{appName[nm.toLowerCase()]=xmlTxt(dn);return m});
 for(const n of z.names){let def=null,id='',name='';
  if(/^workflows\/.+\.json$/i.test(n)){try{def=JSON.parse(await z.text(n))}catch(e){continue}def=def.properties||def;const g=/-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/i.exec(n);id=g?g[1].toLowerCase():n;name=wfName[id]||n.replace(/^workflows\//i,'').replace(/-[0-9a-f-]{36}\.json$/i,'')}
  else if(/(^|\/)microsoft\.flow\/flows\/[^/]+\/definition\.json$/i.test(n)){let j;try{j=JSON.parse(await z.text(n))}catch(e){continue}def=j.properties||j;id=lc(j.name||n.split('/').slice(-2)[0]);name=(j.properties&&j.properties.displayName)||id}
  if(!def)continue;const steps=spSteps(def);if(steps.length)out.flows.push({id,name,file:n,steps})}
 for(const n of z.names){if(!/\.msapp$/i.test(n))continue;let mz;try{mz=await (z.readZip||window.Suite.readZip)(await z.bytes(n))}catch(e){continue}const dn=mz.names.find(x=>/^references\/datasources\.json$/i.test(x));if(!dn)continue;
  let ds=[];try{ds=JSON.parse(await mz.text(dn)).DataSources||[]}catch(e){}const lists=[];
  for(const x of ds){if(!SPAPI.test(x.ApiId||''))continue;const g=(GUID.exec(String(x.TableName||''))||[])[1];let title='';try{const v=Object.values(x.DataEntityMetadataJson||{})[0];title=(typeof v==='string'?JSON.parse(v):v).title||''}catch(e){}
   lists.push({name:x.Name,id:g?g.toLowerCase():'',title,site:String(x.DatasetName||'').replace(/\/+$/,'')})}
  const key=n.replace(/^canvasapps\//i,'').replace(/_DocumentUri\.msapp$/i,'').replace(/\.msapp$/i,'').toLowerCase();
  if(lists.length)out.apps.push({name:key,display:appName[key]||key,file:n,lists})}
 return out}
/* the mapped list a flow step or app data source means, or null. Tries the list ID, the environment
   variable's name, the app's name for that ID, the name as written, then the step title's hint. */
function resolve(ref,sc,mapIds){if(!ref)return null;const tries=[];const app=id=>{for(const a of (sc&&sc.apps)||[])for(const l of a.lists)if(l.id&&l.id===id)return l;return null};
 if(ref.id){tries.push(ref.id);const a=app(ref.id);if(a){tries.push(a.title,a.name)}}
 if(ref.env){const d=sc&&sc.env[lc(ref.env)];if(d)tries.push(d)}if(ref.name)tries.push(ref.name);if(ref.title)tries.push(ref.title);if(ref.hint)tries.push(ref.hint);
 const ids=mapIds&&mapIds.length?mapIds:null;
 for(const t of tries){const r=findList(t,ids&&ids[0],ids);if(r)return r}
 for(const t of tries){const r=fuzzyList(t,ids);if(r)return r}return null}
/* a list whose title sits inside the name, e.g. "REN Time Booking App User Master List" → User Master */
function fuzzyList(name,ids){const n=norm(name);if(n.length<4)return null;let best=null,bl=0,two=false;
 for(const m of maps()){if(ids&&!ids.includes(m.id))continue;for(const l of m.lists||[])for(const c of [l.title,l.name,...(l.alias||[])]){const k=norm(c);if(k.length<5)continue;
  if(n.includes(k)||k.includes(n)){const sc=Math.min(k.length,n.length);if(sc>bl){best={map:m,list:l};bl=sc;two=false}else if(sc===bl&&best&&best.list!==l)two=true}}}
 return two?null:best}
/* a readable name for a step's list when it isn't mapped */
function refName(ref,sc){if(!ref)return'';if(ref.id){for(const a of (sc&&sc.apps)||[])for(const l of a.lists)if(l.id===ref.id)return l.title||l.name;return ref.hint||('List '+ref.id.slice(0,8))}
 if(ref.env){const d=sc&&sc.env[lc(ref.env)];return d||ref.name}if(ref.expr)return ref.hint||'A list chosen by an expression';return ref.name}

/* ---------- converting a cloud flow from SharePoint to Dataverse ----------
   convertFlow(def, {scan, mapIds, connRef}) takes a flow definition (the Workflows/*.json object) and
   returns {def, report, lists}. SharePoint steps on mapped lists become Dataverse steps with the same names,
   so runAfter and later expressions still point at them; expressions that read their outputs are rewritten
   column by column; steps with no safe Dataverse twin stay as they are and go on the report.
   report = [{step, level: 'ok' | 'check' | 'manual', msg}] */
const DVAPI='/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps',DVCONN='shared_commondataserviceforapps';
const FMT='@OData.Community.Display.V1.FormattedValue';
const OPMAP={GetItems:'ListRecords',GetItem:'GetItem',PostItem:'CreateRecord',PatchItem:'UpdateOnlyRecord',DeleteItem:'DeleteRecord'};
const TRIG={GetOnNewItems:1,GetOnUpdatedItems:4,GetOnChangedItems:4,GetOnDeletedItems:2};
const USERF={email:'internalemailaddress',displayname:'fullname',title:'fullname',claims:'domainname',jobtitle:'jobtitle',department:'address1_name',picture:'entityimage_url'};
const clone=o=>JSON.parse(JSON.stringify(o));
const ANCH0=/\b(outputs|body|items|item|triggerOutputs|triggerBody)\(\s*(?:'((?:[^']|'')*)')?\s*\)/g,ANCH=ANCH0;
/* the accessors after an anchor: ?['a'], ['a/b'], [0] → [{key, a, b}] (a, b = offsets) */
function chainAt(s,i){const parts=[];for(;;){const r=/^\??\[\s*(?:'((?:[^']|'')*)'|(\d+))\s*\]/.exec(s.slice(i,i+400));if(!r)break;parts.push({key:r[2]!=null?'#':r[1].replace(/''/g,"'"),a:i,b:i+r[0].length});i+=r[0].length}return{parts,end:i}}
/* an OData query as tokens: code, 'strings' (which may hold @{…}) and @{…} expressions */
function odataTokens(q){const out=[];let i=0,cur='';const push=(t,v)=>{if(cur){out.push({t:'code',v:cur});cur=''}out.push({t,v})};
 const skipExpr=j=>{let d=0;for(;j<q.length;j++){const c=q[j];if(c==='{')d++;else if(c==='}'){d--;if(!d)return j}else if(c==="'"){j++;while(j<q.length&&q[j]!=="'")j++}}return q.length-1};
 while(i<q.length){const c=q[i];
  if(c==='@'&&q[i+1]==='{'){const j=skipExpr(i);push('expr',q.slice(i,j+1));i=j+1;continue}
  if(c==="'"){let j=i+1;for(;j<q.length;j++){if(q[j]==='@'&&q[j+1]==='{'){j=skipExpr(j);continue}if(q[j]==="'"){if(q[j+1]==="'"){j++;continue}break}}push('str',q.slice(i,j+1));i=j+1;continue}
  cur+=c;i++}
 if(cur)out.push({t:'code',v:cur});return out}
function convertFlow(def0,ctx){ctx=ctx||{};const def=clone(def0);const P=def.properties||def;const D=P.definition;const report=[];const listsUsed=new Map();
 const said=new Set();const say=(step,level,msg)=>{const k=step+'|'+msg;if(said.has(k))return;said.add(k);report.push({step,level,msg})};if(!D)return{def,report:[{step:'',level:'manual',msg:'No flow definition in this file'}],lists:[]};
 const refs=P.connectionReferences=P.connectionReferences||{};
 const isSP=a=>{const h=a&&a.inputs&&a.inputs.host;if(!h)return false;if(SPAPI.test(h.apiId||''))return true;const cr=refs[h.connectionName];return !!(cr&&SPAPI.test((cr.api&&cr.api.name)||''))};
 /* every action by name, with its parent container, so loops and item() can be followed */
 const all={};const visit=(acts,parent)=>{for(const [k,a] of Object.entries(acts||{})){if(!a||typeof a!=='object')continue;all[k]={a,parent};visit(a.actions,k);if(a.else)visit(a.else.actions,k);for(const c of Object.values(a.cases||{}))visit(c&&c.actions,k);if(a.default)visit(a.default.actions,k)}};
 visit(D.actions,null);const trigName=Object.keys(D.triggers||{})[0];
 /* 1. which list each SharePoint step uses */
 const src={};// step name → {L, shape: 'list'|'row', person:{nav:Set(fields)}}
 const steps=[];for(const [k,a] of Object.entries(D.triggers||{}))if(isSP(a))steps.push([k,a,true]);for(const [k,x] of Object.entries(all))if(isSP(x.a))steps.push([k,x.a,false]);
 for(const [k,a,trig] of steps){const op=a.inputs.host.operationId||'';const p=a.inputs.parameters||{};const ref=listRef(op==='HttpRequest'?null:p.table,k);
  const r=ref?resolve(ref,ctx.scan,ctx.mapIds):null;
  if(!r){if(ref)say(k,'manual',`${refName(ref,ctx.scan)||'This list'} isn’t in the migration map, so this step stays on SharePoint. Add the list in Dataverse Diagram and convert again.`);else say(k,'manual',op==='HttpRequest'?'A direct SharePoint HTTP request: rewrite it with Dataverse steps (or the Dataverse Web API) by hand.':'This SharePoint step doesn’t name a list: do it by hand.');continue}
  const L=r.list;listsUsed.set(L.key,L.title);
  if(trig){if(TRIG[op]==null){say(k,'manual',`The ${op} trigger has no Dataverse twin: rebuild the trigger by hand.`);continue}src[k]={L,shape:'row',trig:true,op}}
  else if(OPMAP[op])src[k]={L,shape:op==='GetItems'?'list':'row',op,expand:new Map()};
  else{say(k,'manual',`${op} (${({http:'HTTP request',file:'file',perm:'permissions'})[SPOP[op]]||'this action'}) has no Dataverse twin. Lists of files stay in SharePoint (or move to a File column); permissions become security roles or teams.`)}}
 /* 2. where an expression's data comes from */
 const loopSrc=(name,d)=>{const x=all[name];if(!x||!x.a.foreach||d>5)return null;const s=String(x.a.foreach);const R=new RegExp(ANCH.source,'g');const m=R.exec(s);if(!m)return null;const ch=chainAt(s,R.lastIndex);return srcOf(m[1],m[2],ch.parts,null,d+1)};
 function srcOf(fn,arg,parts,itemSrc,d){arg=arg==null?null:arg.replace(/''/g,"'");
  if(fn==='outputs'||fn==='body'){const k=arg&&arg.replace(/ /g,'_');const s=src[arg]||src[k];return s?{s,step:src[arg]?arg:k}:null}
  if(fn==='triggerOutputs'||fn==='triggerBody'){const s=src[trigName];return s?{s,step:trigName,trig:true}:null}
  if(fn==='items'){const r=loopSrc(arg&&all[arg]?arg:arg&&arg.replace(/ /g,'_'),d||0);return r?{...r,row:true}:null}
  if(fn==='item')return itemSrc?{...itemSrc,row:true}:null;return null}
 /* a column path on a converted source → its new path, or null */
 function mapPath(S,segs,step,mode){const L=S.L;const out=[];let i=0;
  // structure in front of the columns
  while(i<segs.length&&(segs[i]==='body'||segs[i]==='value'||segs[i]==='#'||segs[i]==='headers'||segs[i]==='statusCode')){out.push(segs[i]);if(segs[i]==='headers'||segs[i]==='statusCode')return null;i++}
  if(i>=segs.length)return null;const name=segs[i];const c=col(L,name);if(!c){if(/^\{.*\}$/.test(name)||/^odata/i.test(name))say(step,'check',`${name} is a SharePoint item property with no Dataverse column: change it by hand.`);else say(step,'check',`${L.title} has no column ${name} in the map.`);return null}
  let sub=c.sub||segs[i+1]||'';const used=c.sub?1:segs[i+1]?2:1;const rest=segs.slice(i+used);
  const nav=c.dv==='createdby'||c.dv==='modifiedby'?c.dv:c.dv;
  if(lc(c.sp)==='id'){out.push(L.existing&&!L.table?'':L.table+'id');return{segs:[...out,...rest],c,note:'ID'}}
  switch(c.kind){
   case'person':{if(!sub){out.push('_'+c.dv+'_value');break}const f=USERF[lc(sub)];if(!f){say(step,'check',`${c.sp}/${sub}: no matching user column.`);return null}
    if(S.trig){say(step,'check',`${c.title} (${sub}) on the trigger: Dataverse triggers don’t return the user’s ${sub}. Add a “Get a row by ID” on systemusers with _${c.dv}_value.`);out.push('_'+c.dv+'_value');break}
    if(S.expand){const e=S.expand.get(nav)||new Set();e.add(f);S.expand.set(nav,e)}out.push(nav,f);break}
   case'lookup':{if(!sub){out.push('_'+c.dv+'_value');break}if(lc(sub)==='id'){out.push('_'+c.dv+'_value');say(step,'check',`${c.sp} Id is now the related row’s GUID, not its SharePoint ID.`);break}
    out.push('_'+c.dv+'_value'+FMT);break}
   case'choice':case'choices':{if(lc(sub)==='id'){out.push(c.dv);break}out.push(mode==='raw'?c.dv:c.dv+FMT);if(c.kind==='choices')say(step,'check',`${c.sp} holds several choices: Dataverse gives them as one text (“a; b”) and the values as “1,2”.`);break}
   case'nn':say(step,'manual',`${c.sp} is a many-to-many in Dataverse: read it with “List rows” on the relationship.`);return null;
   case'none':say(step,'check',`${c.sp} isn’t moved to Dataverse.`);return null;
   default:{out.push(c.dv);if(sub&&!/^(value)$/i.test(sub)&&c.type==='person')say(step,'check',`${c.sp}/${sub}: ${c.sp} is a text column in Dataverse now, holding one value.`)}}
  return{segs:[...out,...rest],c}}
 /* rewrite every expression in a string */
 function rewrite(s,step,itemSrc,mode){if(typeof s!=='string'||!/(outputs|body|items|item|trigger\w*)\(/.test(s))return s;let out='',last=0;const ANCH=new RegExp(ANCH0.source,'g');let m;
  while((m=ANCH.exec(s))){const S=srcOf(m[1],m[2],null,itemSrc,0);let ch=chainAt(s,ANCH.lastIndex);
   // first(body('X')?['value'])?['Title']: carry on past the wrapping call
   let parts=ch.parts;let end=ch.end;
   if(S&&parts.length&&/^(value|#)$/.test(parts[parts.length-1].key)&&s[end]===')'){const c2=chainAt(s,end+1);if(c2.parts.length){parts=[...parts,{key:'#',gap:[end,end+1]},...c2.parts];end=c2.end}}
   if(!S||!parts.length){ANCH.lastIndex=Math.max(ANCH.lastIndex,ch.end);continue}
   const segs=[];for(const p of parts)if(!p.gap)segs.push(...String(p.key).split('/').filter(Boolean));
   const r=mapPath(S.s,segs,step,mode);if(!r){ANCH.lastIndex=end;continue}
   // rebuild: keep the anchor and any wrapping call, write one accessor per segment
   const gap=parts.find(p=>p.gap);let rebuilt;
   if(gap){const pre=parts.filter(p=>p.a!=null&&p.a<gap.gap[0]);const nPre=pre.reduce((n,p)=>n+String(p.key).split('/').filter(Boolean).length,0);
    rebuilt=r.segs.slice(0,nPre).map(x=>`?['${x.replace(/'/g,"''")}']`).join('')+')'+r.segs.slice(nPre).filter(x=>x!=='#').map(x=>`?['${x.replace(/'/g,"''")}']`).join('')}
   else rebuilt=r.segs.map(x=>x==='#'?'[0]':`?['${x.replace(/'/g,"''")}']`).join('');
   out+=s.slice(last,ANCH.lastIndex)+rebuilt;last=end;ANCH.lastIndex=end}
  return out+s.slice(last)}
 function rewriteAll(o,step,itemSrc,mode,skip){if(typeof o==='string')return rewrite(o,step,itemSrc,mode);if(Array.isArray(o))return o.map(x=>rewriteAll(x,step,itemSrc,mode));
  if(o&&typeof o==='object'){const n={};for(const [k,v] of Object.entries(o))n[k]=skip&&skip.has(k)?v:rewriteAll(v,step,itemSrc,mode);return n}return o}
 /* SharePoint OData $filter / $orderby → Dataverse */
 function convQuery(q,L,step,S){if(q==null||q==='')return q;q=rewrite(String(q),step,null);const kinds={};
  const T=odataTokens(String(q));
  const mapId=(path)=>{const segs=path.split('/');const c=col(L,segs[0]);if(!c)return null;const sub=c.sub||segs[1]||'';
   if(lc(c.sp)==='id'){if(!L.spid){say(step,'check',`The filter uses ID, and ${L.table} has no column with the SharePoint ID: filter on another column.`);return null}kinds[L.spid]={kind:'int'};return L.spid}
   if(c.kind==='person'){const f=USERF[lc(sub)]||'internalemailaddress';const nav=c.dv;kinds[nav+'/'+f]={kind:'text'};return nav+'/'+f}
   if(c.kind==='lookup'){if(!sub||lc(sub)==='value'){const tl=findList(c.target)||null;return '_'+c.dv+'_value'}if(lc(sub)==='id'){const tl=(maps().flatMap(m=>m.lists)).find(x=>x.table===c.target);if(tl&&tl.spid){kinds[c.dv+'/'+tl.spid]={kind:'int'};return c.dv+'/'+tl.spid}return '_'+c.dv+'_value'}
    const tl=(maps().flatMap(m=>m.lists)).find(x=>x.table===c.target);const tc=tl?col(tl,sub):null;return c.dv+'/'+(tc&&tc.dv||sub.toLowerCase())}
   if(c.kind==='none'||c.kind==='nn'||!c.dv){say(step,'check',`The filter uses ${c.sp}, which has no Dataverse column.`);return null}
   kinds[c.dv]=c;return c.dv};
  for(const t of T)if(t.t==='code')t.v=t.v.replace(/\b([A-Za-z_][\w]*(?:\/[A-Za-z_][\w]*)*)\b(\s*\()?/g,(m,a,fn)=>{if(fn||/^(eq|ne|gt|ge|lt|le|and|or|not|null|true|false|asc|desc|substringof|startswith|endswith|contains|datetime|in|has)$/i.test(a))return m;const n=mapId(a);return n==null?m:n});
  // literals: choice labels → values, 0/1 → false/true, quoted dates → bare
  const fix=(m,f,op,v)=>{const c=kinds[f];if(!c)return m;
   if(c.kind==='choice'||c.kind==='choices'){if(/^'/.test(v)){const lab=v.slice(1,-1).replace(/''/g,"'");const n=choiceValue(c,lab);if(n!=null)return f+op+n;say(step,'check',`Choice “${lab}” on ${c.sp}: its Dataverse value isn’t in the map, so the filter still compares the label.`);return m}return m}
   if(c.kind==='bool'&&/^[01]$/.test(v))return f+op+(v==='1'?'true':'false');
   if(c.kind==='date'&&/^'/.test(v))return f+op+v.slice(1,-1);return m};
  for(let i=0;i<T.length;i++){const t=T[i];if(t.t!=='code')continue;t.v=t.v.replace(/([\w/]+)(\s+(?:eq|ne|gt|ge|lt|le)\s+)(\d+)\b/g,fix);
   const m=/([\w/]+)(\s+(?:eq|ne|gt|ge|lt|le)\s+)$/.exec(t.v);const nx=T[i+1];if(m&&nx&&nx.t==='str'){const r=fix(m[0]+nx.v,m[1],m[2],nx.v);if(r!==m[0]+nx.v){t.v=t.v.slice(0,m.index)+r;nx.v=''}}}
  let out=T.map(t=>t.v).join('');
  out=out.replace(/substringof\(\s*('(?:[^'@]|'')*'|@\{[^}]*\})\s*,\s*([\w/]+)\s*\)/gi,'contains($2,$1)');
  return out}
 /* 3. convert the steps */
 const put=(k,a)=>{if(D.triggers&&D.triggers[k])D.triggers[k]=a;else{const x=all[k];const box=x.parent?null:D.actions;if(box)box[k]=a;else{const pa=all[x.parent].a;for(const bag of [pa.actions,pa.else&&pa.else.actions,...Object.values(pa.cases||{}).map(c=>c&&c.actions),pa.default&&pa.default.actions])if(bag&&bag[k]){bag[k]=a;break}}all[k].a=a}};
 const host=op=>({apiId:DVAPI,operationId:op,connectionName:DVCONN});
 const lookups=[];
 for(const [k,S] of Object.entries(src)){const a=S.trig?D.triggers[k]:all[k].a;const p=a.inputs.parameters||{};const L=S.L;const np={};const done=[];
  if(S.trig){const msg=TRIG[S.op];const t={...a,type:'OpenApiConnectionWebhook',inputs:{host:host('SubscribeWebhookTrigger'),parameters:{'subscriptionRequest/message':msg,'subscriptionRequest/entityname':L.table,'subscriptionRequest/scope':4}}};delete t.recurrence;delete t.splitOn;if(a.conditions)t.conditions=a.conditions;
   D.triggers[k]=t;say(k,S.op==='GetOnChangedItems'||S.op==='GetOnDeletedItems'?'check':'ok',`Now “When a row is ${({1:'added',2:'deleted',4:'added or modified'})[msg]}” on ${L.table}, for the whole organisation.${S.op==='GetOnDeletedItems'?' A deleted row only gives its ID.':''}${S.op==='GetOnChangedItems'?' Set “Select columns” on the trigger to the columns you care about.':''}`);continue}
  const op=OPMAP[S.op];np.entityName=L.set;
  if(S.op==='GetItems'){if(p.$filter)np.$filter=convQuery(p.$filter,L,k,S);if(p.$orderby)np.$orderby=convQuery(p.$orderby,L,k,S);if(p.$top!=null)np.$top=p.$top;if(p.view)say(k,'check','It used a SharePoint view: put that view’s filter in “Filter rows”.');if(p.folderPath)say(k,'check','It read one folder: Dataverse tables have no folders.')}
  else{const id=p.id!=null?rewrite(String(p.id),k,null):'';if(S.op!=='PostItem'){np.recordId=id;if(!/\b(outputs|body|items|item|trigger\w*)\(/.test(String(p.id||''))||id===String(p.id))say(k,'check',`Row ID: Dataverse needs the row’s GUID here, not the SharePoint item ID (${String(p.id||'').slice(0,60)}). Look the row up with “List rows” filtered on ${L.spid||'the SharePoint ID column'} if you only have the old ID.`)}}
  if(S.op==='PostItem'||S.op==='PatchItem'){
   for(const [pk,v] of Object.entries(p)){const m=/^item\/(.+)$/.exec(pk);if(!m)continue;const segs=m[1].split('/');const c=col(L,segs[0]);const sub=c&&(c.sub||segs[1]||'');
    const ve=rewrite(v,k,null,'raw');
    if(!c){say(k,'check',`${m[1]} isn’t in the map, so it was left out.`);continue}
    if(lc(c.sp)==='id')continue;
    if(c.kind==='person'){const nm=('Find_user_'+c.sp+'_for_'+k).replace(/[^\w]/g,'_').slice(0,80);const raw=String(ve);const em=/^@[^{]/.test(raw)?`@{last(split(${raw.slice(1)},'|'))}`:/^@\{/.test(raw)?raw:String(raw).split('|').pop();
     lookups.push({before:k,name:nm,a:{type:'OpenApiConnection',inputs:{host:host('ListRecords'),parameters:{entityName:'systemusers',$select:'systemuserid',$filter:`internalemailaddress eq '${em.replace(/'/g,"''")}'`,$top:1}}}});
     np[`item/${c.dv}@odata.bind`]=`systemusers(@{first(outputs('${nm}')?['body/value'])?['systemuserid']})`;done.push(c.sp);say(k,'check',`${c.title}: a “List rows” on systemusers (${nm}) now finds the user by email first.`);continue}
    if(c.kind==='lookup'){const tl=maps().flatMap(mm=>mm.lists).find(x=>x.table===c.target);const set=c.targetSet||entitySet(c.target||'');
     if(/_value'\]/.test(ve)&&ve!==v)np[`item/${c.dv}@odata.bind`]=`${set}(${/^@[^{]/.test(ve)?'@{'+ve.slice(1)+'}':ve})`;
     else if(tl&&tl.spid)np[`item/${c.dv}@odata.bind`]=`${set}(${tl.spid}=${/^@[^{]/.test(v)?'@{'+String(v).slice(1)+'}':v})`;
     else{say(k,'manual',`${c.title}: set the lookup to a ${c.target} row by hand (${set}(<row GUID>)).`);continue}
     if(!/_value'\]/.test(ve)||ve===v)say(k,'check',`${c.title}: finds the ${tl?tl.title:c.target} row by its SharePoint ID (${tl&&tl.spid}). Add an alternate key on that column.`);done.push(c.sp);continue}
    if(c.kind==='choice'){if(typeof v==='string'&&!/^@/.test(v)){const n=choiceValue(c,v);if(n!=null){np[`item/${c.dv}`]=n;done.push(c.sp);continue}say(k,'check',`${c.title}: “${v}” has no Dataverse value in the map.`);np[`item/${c.dv}`]=v;continue}
     np[`item/${c.dv}`]=ve;if(ve===v)say(k,'check',`${c.title}: Dataverse takes the choice’s number, not its label.`);done.push(c.sp);continue}
    if(c.kind==='choices'||c.kind==='nn'){say(k,'manual',`${c.title} holds several values: set it by hand.`);continue}
    if(c.kind==='none'||!c.dv){say(k,'check',`${c.title} isn’t moved to Dataverse, so it was left out.`);continue}
    np[`item/${c.dv}`]=c.type==='person'&&typeof ve==='string'&&/^@[^{]/.test(ve)?`@{last(split(${ve.slice(1)},'|'))}`:ve;done.push(c.sp)}}
  const na={...a,inputs:{host:host(op),parameters:np}};if(a.inputs.authentication)na.inputs.authentication=a.inputs.authentication;if(a.runtimeConfiguration)na.runtimeConfiguration=a.runtimeConfiguration;
  put(k,na);say(k,'ok',`Now “${({ListRecords:'List rows',GetItem:'Get a row by ID',CreateRecord:'Add a new row',UpdateOnlyRecord:'Update a row',DeleteRecord:'Delete a row'})[op]}” on ${L.set}${done.length?` (${done.length} column${done.length===1?'':'s'})`:''}.`)}
 /* 4. rewrite expressions everywhere: triggers, then each action with its own item() source */
 for(const [k,t] of Object.entries(D.triggers||{})){if(t.conditions)t.conditions=rewriteAll(t.conditions,k,null)}
 const SKIP=new Set(['actions','else','cases','default','runAfter','type','metadata']);
 const walk=acts=>{for(const [k,a] of Object.entries(acts||{})){if(!a||typeof a!=='object')continue;let itemSrc=null;
   const fr=a.inputs&&a.inputs.from;if(typeof fr==='string'){const R=new RegExp(ANCH0.source,'g');const m=R.exec(fr);if(m){const ch=chainAt(fr,R.lastIndex);itemSrc=srcOf(m[1],m[2],ch.parts,null,0)}}
   const conv=src[k]&&!src[k].trig;// converted steps were rewritten as they were built
   for(const key of Object.keys(a))if(!SKIP.has(key)&&!(conv&&key==='inputs'))a[key]=rewriteAll(a[key],k,a.inputs&&a.inputs.from?itemSrc:null);
   walk(a.actions);if(a.else)walk(a.else.actions);for(const c of Object.values(a.cases||{}))if(c)walk(c.actions);if(a.default)walk(a.default.actions)}};
 walk(D.actions);
 /* 5. $expand for people read through converted List rows / Get a row */
 for(const [k,S] of Object.entries(src)){if(!S.expand||!S.expand.size)continue;const a=all[k].a;a.inputs.parameters.$expand=[...S.expand].map(([nav,fs])=>`${nav}($select=${[...fs].join(',')})`).join(',')}
 /* 6. user lookups go in front of the step that needs them */
 for(const u of lookups){const x=all[u.before];const bag=x.parent?(()=>{const pa=all[x.parent].a;for(const b of [pa.actions,pa.else&&pa.else.actions,...Object.values(pa.cases||{}).map(c=>c&&c.actions),pa.default&&pa.default.actions])if(b&&b[u.before])return b})():D.actions;
  const tgt=bag[u.before];u.a.runAfter=tgt.runAfter||{};tgt.runAfter={[u.name]:['Succeeded']};bag[u.name]=u.a}
 /* 7. connection references: add Dataverse, drop SharePoint when no step uses it */
 if(Object.keys(src).length){refs[DVCONN]={runtimeSource:'embedded',connection:{connectionReferenceLogicalName:ctx.connRef||'new_sharedcommondataserviceforapps_forge'},api:{name:DVCONN}}}
 const still=JSON.stringify(D);for(const [k,r] of Object.entries(refs))if(SPAPI.test((r.api&&r.api.name)||'')&&!new RegExp(`"connectionName":"${k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}"`).test(still))delete refs[k];
 if(/sharepointonline/i.test(still))say('','check','Some steps still use SharePoint (see above), so the flow keeps its SharePoint connection.');
 return{def,report,lists:[...listsUsed.values()],converted:Object.keys(src).length}}

/* an unmanaged solution with converted flows, off, ready to import next to the originals */
function flowSolution(flows,o){const x=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 const guid=()=>'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16)});
 const files=[],wfs=[],roots=[];
 for(const f of flows){const id=guid();const nm=(f.name+' (Dataverse)').slice(0,100);const fn=`Workflows/${nm.replace(/[^A-Za-z0-9]/g,'').slice(0,40)}-${id.toUpperCase()}.json`;
  files.push([fn,JSON.stringify(f.def)]);roots.push(`<RootComponent type="29" id="{${id}}" behavior="0" />`);
  wfs.push(`<Workflow WorkflowId="{${id}}" Name="${x(nm)}"><JsonFileName>/${fn}</JsonFileName><Type>1</Type><Subprocess>0</Subprocess><Category>5</Category><Mode>0</Mode><Scope>4</Scope><OnDemand>0</OnDemand><TriggerOnCreate>0</TriggerOnCreate><TriggerOnDelete>0</TriggerOnDelete><AsyncAutodelete>0</AsyncAutodelete><SyncWorkflowLogOnFailure>0</SyncWorkflowLogOnFailure><StateCode>0</StateCode><StatusCode>1</StatusCode><RunAs>1</RunAs><IsTransacted>1</IsTransacted><IntroducedVersion>1.0.0.0</IntroducedVersion><IsCustomizable>1</IsCustomizable><BusinessProcessType>0</BusinessProcessType><IsCustomProcessingStepAllowedForOtherPublishers>1</IsCustomProcessingStepAllowedForOtherPublishers><ModernFlowType>0</ModernFlowType><PrimaryEntity>none</PrimaryEntity><LocalizedNames><LocalizedName languagecode="1033" description="${x(nm)}" /></LocalizedNames></Workflow>`)}
 const cr=`<connectionreferences><connectionreference connectionreferencelogicalname="${x(o.connRef)}"><connectionreferencedisplayname>${x(o.connRefName||'Dataverse (Forge)')}</connectionreferencedisplayname><connectorid>${DVAPI}</connectorid><iscustomizable>1</iscustomizable><promptingbehavior>0</promptingbehavior><statecode>0</statecode><statuscode>1</statuscode></connectionreference></connectionreferences>`;
 const cust=`<?xml version="1.0" encoding="utf-8"?><ImportExportXml xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" OrganizationVersion="9.2.0.0" OrganizationSchemaType="Standard"><Entities /><Roles /><Workflows>${wfs.join('')}</Workflows><FieldSecurityProfiles /><Templates /><EntityMaps /><EntityRelationships /><OrganizationSettings /><optionsets /><CustomControls /><EntityDataProviders />${cr}<Languages><Language>1033</Language></Languages></ImportExportXml>`;
 const nil=n=>`<${n} xsi:nil="true"></${n}>`;const addr=n=>`<Address><AddressNumber>${n}</AddressNumber><AddressTypeCode>1</AddressTypeCode>${['City','County','Country','Fax','FreightTermsCode','ImportSequenceNumber','Latitude','Line1','Line2','Line3','Longitude','Name','PostalCode','PostOfficeBox','PrimaryContactName'].map(nil).join('')}<ShippingMethodCode>1</ShippingMethodCode>${['StateOrProvince','Telephone1','Telephone2','Telephone3','TimeZoneRuleVersionNumber','UPSZone','UTCOffset','UTCConversionTimeZoneCode'].map(nil).join('')}</Address>`;
 const sol=`<?xml version="1.0" encoding="utf-8"?><ImportExportXml version="9.2.0.0" SolutionPackageVersion="9.2" languagecode="1033" generatedBy="CrmLive" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" OrganizationVersion="9.2.0.0" OrganizationSchemaType="Standard"><SolutionManifest><UniqueName>${x(o.uname)}</UniqueName><LocalizedNames><LocalizedName description="${x(o.dname)}" languagecode="1033" /></LocalizedNames><Descriptions><Description description="Cloud flows moved from SharePoint to Dataverse by Forge" languagecode="1033" /></Descriptions><Version>${x(o.ver||'1.0.0.0')}</Version><Managed>0</Managed><Publisher><UniqueName>${x(o.puname)}</UniqueName><LocalizedNames><LocalizedName description="${x(o.pdname||o.puname)}" languagecode="1033" /></LocalizedNames><Descriptions />${nil('EMailAddress')}${nil('SupportingWebsiteUrl')}<CustomizationPrefix>${x(o.prefix)}</CustomizationPrefix><CustomizationOptionValuePrefix>${x(o.oprefix||'10000')}</CustomizationOptionValuePrefix><Addresses>${addr(1)}${addr(2)}</Addresses></Publisher><RootComponents>${roots.join('')}<RootComponent type="10088" schemaName="${x(o.connRef)}" behavior="0" /></RootComponents><MissingDependencies /></SolutionManifest></ImportExportXml>`;
 const ct='<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/octet-stream" /><Default Extension="json" ContentType="application/octet-stream" /></Types>';
 return[['[Content_Types].xml',ct],['solution.xml',sol],['customizations.xml',cust],...files]}
/* the report as Markdown, for the zip and for people */
function reportMd(items){let o='# Flows moved from SharePoint to Dataverse\n\nImport the solution, set the Dataverse connection, then go through each flow below before you turn it on. The original SharePoint flows are untouched.\n';
 for(const f of items){o+=`\n## ${f.name}\n\n${f.converted?`${f.converted} SharePoint step${f.converted===1?'':'s'} converted`:'Nothing converted'}${f.lists.length?' · lists: '+f.lists.join(', '):''}\n\n`;
  const lv={manual:'By hand',check:'Check',ok:'Done'};for(const lev of ['manual','check','ok'])for(const r of f.report.filter(r=>r.level===lev))o+=`- **${lv[lev]}**${r.step?` · ${r.step.replace(/_/g,' ')}`:''}: ${r.msg}\n`}
 return o}

/* ---------- the data: one Power Query per list, for Dataflows ----------
   Each query reads a list with SharePoint.Tables (columns found by internal or display name, so it works
   whichever names the connector gives), turns choice labels into values and people into emails, and keeps
   the SharePoint ID so lookups can find their rows through the alternate key. Lists load in lookup order. */
const mq=s=>'"'+String(s==null?'':s).replace(/"/g,'""')+'"';
const mid=s=>/^[A-Za-z_][A-Za-z0-9_]*$/.test(s)?s:'#'+mq(s);
function loadOrder(lists){const by=new Map(lists.map(l=>[lc(l.table),l]));const out=[],seen=new Set(),on=new Set();
 const go=l=>{if(seen.has(l))return;if(on.has(l))return;on.add(l);for(const c of l.cols||[])if(c.kind==='lookup'){const t=by.get(lc(c.target));if(t&&t!==l)go(t)}on.delete(l);seen.add(l);out.push(l)};
 for(const l of lists)go(l);return out}
function dataflowM(map,only){const lists=(map.lists||[]).filter(l=>l.table&&(!only||only.includes(l.key)));const ord=loadOrder(lists);const byT=new Map(lists.map(l=>[lc(l.table),l]));
 const helpers=`    // a column by its internal name or its display name
    F = (row as record, names as list) => let n = List.First(List.Select(names, each Record.HasFields(row, _)), null) in if n = null then null else Record.Field(row, n),
    // a field of a person or lookup value, whether it comes as a record, a list of them, or plain
    Part = (v, keys as list) => if v = null then null
        else if Value.Is(v, type list) then (if List.IsEmpty(v) then null else @Part(List.First(v), keys))
        else if Value.Is(v, type record) then let k = List.First(List.Select(Record.FieldNames(v), (f) => List.Contains(keys, Text.Lower(f))), null) in if k = null then null else Record.Field(v, k)
        else v,
    Email = (v) => Part(v, {"email", "mail", "useremail"}),
    ItemId = (v) => let x = Part(v, {"id", "lookupid"}) in if x = null then null else Number.From(x),
    Label = (v) => if v = null then null else if Value.Is(v, type list) then Text.Combine(List.Transform(v, (x) => Text.From(if Value.Is(x, type record) then Part(x, {"value", "label", "title"}) else x)), "; ") else if Value.Is(v, type record) then Part(v, {"value", "label", "title"}) else Text.From(v),
    Choice = (v, values as record) => let t = Label(v) in if t = null then null else Record.FieldOrDefault(values, t, null),
    Choices = (v, values as record) => if v = null then null else Text.Combine(List.Transform(List.RemoveNulls(List.Transform(if Value.Is(v, type list) then v else Text.Split(Text.From(v), ";#"), (x) => Record.FieldOrDefault(values, Text.Trim(Text.From(x)), null))), Text.From), ","),`;
 const TY={text:'type text',multi:'type text',int:'Int64.Type',float:'type number',dec:'type number',money:'Currency.Type',bool:'type logical',choice:'Int64.Type',choices:'type text'};
 const queries=[],notes=[];
 for(const l of ord){const fields=[],types=[],lnotes=[];const names=c=>`{${[...new Set([c.sp,c.title].filter(Boolean))].map(mq).join(', ')}}`;
  const add=(dv,expr,ty)=>{fields.push(`        ${mid(dv)} = ${expr}`);if(ty)types.push(`{${mq(dv)}, ${ty}}`)};
  if(l.spid)add(l.spid,'F(_, {"ID", "Id"})','Int64.Type');else lnotes.push('No SharePoint ID column on this table, so rows can’t be matched on a re-run and lookups to it need another key.');
  add('overriddencreatedon','F(_, {"Created"})','type datetimezone');
  for(const c of l.cols||[]){if(!c.dv||c.sys)continue;const v=`F(_, ${names(c)})`;const rec=c.values?`[${Object.entries(c.values).map(([k,x])=>`${mid(k)} = ${x}`).join(', ')}]`:'[]';
   switch(c.kind){
    case'none':lnotes.push(`${c.title||c.sp}: not moved${c.note?' ('+c.note+')':''}.`);break;
    case'choice':add(c.dv,`Choice(${v}, ${rec})`,'Int64.Type');if(!c.values)lnotes.push(`${c.title}: its options aren’t known, so it loads empty. List them in a Choice block in Dataverse Diagram and export again.`);break;
    case'choices':add(c.dv,`Choices(${v}, ${rec})`,'type text');lnotes.push(`${c.title}: a multi-select choice loads as values separated by commas. Check it on a few rows.`);break;
    case'date':add(c.dv,v,/dateonly/i.test(c.type||'')?'type date':'type datetimezone');break;
    case'lookup':{const t=byT.get(lc(c.target));const key=t&&t.spid;add(`${c.dv}.${key||'id'}`,`ItemId(${v})`,'Int64.Type');
     lnotes.push(key?`${c.title}: maps to ${c.dv} through ${t.table}’s SharePoint ID key (${key}). Load ${t.title} first.`:`${c.title}: ${c.target} has no SharePoint ID key, so map ${c.dv} by hand or fill it later with a flow.`);break}
    case'person':add(`${c.dv}.email`,`Email(${v})`,'type text');lnotes.push(`${c.title}: Dataflows can only set a User lookup through an alternate key on systemuser. Without one, load this column empty and fill it with a flow that finds each user by email (kept here as ${c.dv}.email).`);break;
    case'nn':lnotes.push(`${c.title}: several people or items become a many-to-many relationship, which Dataflows can’t load. Fill it with a flow afterwards.`);break;
    case'file':case'image':lnotes.push(`${c.title}: files and images don’t move in a Dataflow. Copy them with a flow.`);break;
    default:{const sp=lc(c.type||'');const ex=sp==='person'?`Email(${v})`:sp==='lookup'?`Label(${v})`:/choice/.test(sp)?`Label(${v})`:v;add(c.dv,ex,TY[c.kind]||'type text')}}}
  const src=l.listid?`Source{[Id = ${mq(l.listid)}]}[Items]`:`Source{[Title = ${mq(l.title)}]}[Items]`;
  const m=`// ${l.title} → ${l.table}\nlet\n    Source = SharePoint.Tables(${mq(l.site||'https://YOURTENANT.sharepoint.com/sites/YOURSITE')}, [Implementation = "2.0", ViewMode = "All"]),\n    Items = ${src},\n${helpers}\n    Rows = Table.FromRecords(List.Transform(Table.ToRecords(Items), each [\n${fields.join(',\n')}\n    ])),\n    Typed = Table.TransformColumnTypes(Rows, {${types.join(', ')}})\nin\n    Typed\n`;
  queries.push({list:l.title,table:l.table,set:l.set,key:l.spid,name:String(l.title).replace(/[^A-Za-z0-9]+/g,' ').trim().replace(/ /g,'_')||l.table,m,notes:lnotes})}
 return queries}
function dataflowReadme(map,qs){let o=`# Moving the rows: ${map.name||'SharePoint lists'} to Dataverse\n\nOne Power Query per list, for a Dataflow (Power Apps ▸ Dataflows ▸ New dataflow ▸ Blank query, paste the query). Load them in this order, so lookups find their rows:\n\n`;
 qs.forEach((q,i)=>o+=`${i+1}. **${q.list}** → \`${q.table}\`${q.key?` (key: \`${q.key}\`)`:''}\n`);
 o+=`\n## Before you load\n\n- Make the tables first (Dataverse Diagram ▸ Export ▸ Excel for Attributes Factory).\n- On each table, add an **alternate key** on its SharePoint ID column. In the Dataflow's *Map tables* step, choose *Load to existing table* and pick that key, so a second run updates rows instead of adding them twice.\n- Columns named \`lookup.key\` map to the lookup through the other table's key. Columns named \`person.email\` hold the email of a person; see the notes.\n- \`overriddencreatedon\` keeps the original Created date. Created By and Modified By can't be set: Dataverse shows whoever runs the Dataflow.\n- The queries find each column by its internal or its display name, because the SharePoint connector's 2.0 implementation uses display names. Check a few rows after the first load.\n`;
 for(const q of qs)if(q.notes.length)o+=`\n## ${q.list}\n\n${q.notes.map(n=>'- '+n).join('\n')}\n`;
 return o}
window.ForgeMigrate={KEY,load,put,drop,get,maps,entitySet,SYS,findList,col,choiceValue,DVT,toFile,fromFile,forSkill,norm,SPOP,listRef,paramName,walkActions,spSteps,scan,resolve,refName,convertFlow,flowSolution,reportMd,loadOrder,dataflowM,dataflowReadme};
})();
