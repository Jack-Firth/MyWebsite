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

window.ForgeMigrate={KEY,load,put,drop,get,maps,entitySet,SYS,findList,col,choiceValue,DVT,toFile,fromFile,forSkill,norm,SPOP,listRef,paramName,walkActions,spSteps,scan,resolve,refName};
})();
