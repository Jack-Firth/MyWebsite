/* Forge Works suite: shared by the Forge hub, Dataverse Diagram, Process Canvas, App Atlas, Project Planner and Requirements.
   One solution .zip is read once and kept on this device:
   - the zip itself in IndexedDB (forgesuite / zips), so either app can open it without another upload
   - a small index in localStorage (forgesuite.v1): tables, columns, relationships, and every place a
     cloud flow touches a Dataverse table or column
   Nothing here is sent anywhere. */
(function(){
'use strict';
const LSK='forgesuite.v1',DBN='forgesuite',VER=1;
const ROOT=(()=>{const s=document.currentScript&&document.currentScript.src;return s?s.replace(/Forge\/suite\.js(\?.*)?$/,''):'../'})();
const APPS={hub:{name:'Forge',path:'Forge/',desc:'Solutions, links and impact'},aa:{name:'App Atlas',path:'AppAtlas/',desc:'Apps, screens and review'},dd:{name:'Dataverse Diagram',path:'DataverseDiagram/',desc:'Tables, columns and relationships'},pc:{name:'Process Canvas',path:'ProcessCanvas/',desc:'Processes and cloud flows'},pp:{name:'Project Planner',path:'ProjectPlanner/',desc:'Timeline, RACI and RAID for the build'},rq:{name:'Requirements',path:'Requirements/',desc:'Gather, agree and trace requirements'}};
const lc=s=>String(s==null?'':s).toLowerCase();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- storage ---------- */
function load(){try{const j=JSON.parse(localStorage.getItem(LSK)||'null');if(j&&j.v===VER&&j.sols)return j}catch(e){}return{v:VER,sols:{}}}
function save(ix){try{localStorage.setItem(LSK,JSON.stringify(ix));return true}catch(e){return false}}
let dbP=null;
function db(){if(dbP)return dbP;return dbP=new Promise((res,rej)=>{try{const r=indexedDB.open(DBN,1);r.onupgradeneeded=()=>r.result.createObjectStore('zips');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}})}
async function idb(mode,fn){const d=await db();return new Promise((res,rej)=>{const t=d.transaction('zips',mode);const st=t.objectStore('zips');const rq=fn(st);t.oncomplete=()=>res(rq&&rq.result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)})}
const putZip=(k,v)=>idb('readwrite',s=>s.put(v,k));
const getZip=k=>idb('readonly',s=>s.get(k));
const delZip=k=>idb('readwrite',s=>s.delete(k));

/* ---------- zip ---------- */
async function readZip(buf){const dv=new DataView(buf),td=new TextDecoder();let e=buf.byteLength-22;
 while(e>=0&&dv.getUint32(e,true)!==0x06054b50)e--;if(e<0)throw new Error('That file isn’t a .zip');
 const n=dv.getUint16(e+10,true);let off=dv.getUint32(e+16,true);const ents=new Map();
 for(let i=0;i<n;i++){if(dv.getUint32(off,true)!==0x02014b50)break;const meth=dv.getUint16(off+10,true),cs=dv.getUint32(off+20,true),nl=dv.getUint16(off+28,true),xl=dv.getUint16(off+30,true),cl=dv.getUint16(off+32,true),lho=dv.getUint32(off+42,true);
  const name=td.decode(new Uint8Array(buf,off+46,nl)).replace(/\\/g,'/').replace(/^\//,'');off+=46+nl+xl+cl;if(!name.endsWith('/'))ents.set(name,{meth,cs,lho})}
 const names=[...ents.keys()];
 return{names,find:n=>names.find(x=>lc(x)===lc(n))||null,async text(name){const f=ents.get(name);if(!f)return null;const ln=dv.getUint16(f.lho+26,true),lx=dv.getUint16(f.lho+28,true);const data=new Uint8Array(buf,f.lho+30+ln+lx,f.cs);
  let out;if(f.meth===0)out=td.decode(data);else if(f.meth===8){if(typeof DecompressionStream==='undefined')throw new Error('This browser can’t unzip files. Try a current Edge, Chrome, Firefox or Safari.');out=await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()}else throw new Error('Unsupported zip compression');
  return out.replace(/^﻿/,'')},
  async bytes(name){const f=ents.get(name);if(!f)return null;const ln=dv.getUint16(f.lho+26,true),lx=dv.getUint16(f.lho+28,true);const data=new Uint8Array(buf,f.lho+30+ln+lx,f.cs);
  if(f.meth===0)return data.slice().buffer;if(f.meth===8){if(typeof DecompressionStream==='undefined')throw new Error('This browser can’t unzip files. Try a current Edge, Chrome, Firefox or Safari.');return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()}throw new Error('Unsupported zip compression')}}}
const APPS_V='2026122201'; // bump when apps.js changes, so browsers don't keep an old copy
/* ---------- apps (read by Forge/apps.js, loaded the first time it's needed) ---------- */
let appsP=null;
function loadApps(){if(window.ForgeApps)return Promise.resolve(window.ForgeApps);if(appsP)return appsP;
 return appsP=new Promise((res,rej)=>{const s=document.createElement('script');s.src=ROOT+'Forge/apps.js?v='+APPS_V;s.onload=()=>window.ForgeApps?res(window.ForgeApps):rej(new Error('App reader didn’t load'));s.onerror=()=>{appsP=null;rej(new Error('App reader didn’t load'))};document.head.appendChild(s)})}
/* the last solution read, so importing doesn't read the same file twice */
let lastParse={buf:null,M:null};
async function parseApps(buf,prog){if(lastParse.buf===buf&&lastParse.M)return lastParse.M;const A=await loadApps();const M=await A.parse(await readZip(buf),readZip,prog);lastParse={buf,M};return M}

/* ---------- customizations.xml ---------- */
const kids=(el,n)=>el?[...el.children].filter(c=>lc(c.localName)===lc(n)):[];
const kid=(el,n)=>kids(el,n)[0]||null;
const txt=(el,n)=>{const c=kid(el,n);return c?c.textContent.trim():''};
function label(el,wrap,item,lang){const ls=kids(kid(el,wrap),item);const p=ls.find(l=>l.getAttribute('languagecode')===lang)||ls.find(l=>l.getAttribute('languagecode')==='1033')||ls[0];return p?(p.getAttribute('description')||'').trim():''}
const plural=s=>/[^aeiou]y$/.test(s)?s.slice(0,-1)+'ies':/(s|x|ch|sh)$/.test(s)?s+'es':s+'s';
function readCustomisations(xml){const d=new DOMParser().parseFromString(xml,'application/xml');if(d.getElementsByTagName('parsererror').length)throw new Error('customizations.xml couldn’t be read');
 const root=d.documentElement;const lang=(kids(kid(root,'Languages'),'Language')[0]||{textContent:'1033'}).textContent.trim();
 const tables={},rels=[],wf={};
 for(const E of kids(kid(root,'Entities'),'Entity')){const info=kid(kid(E,'EntityInfo'),'entity');const schema=(info&&info.getAttribute('Name'))||txt(E,'Name');if(!schema)continue;const logical=lc(schema);
  const t={name:logical,display:(info&&label(info,'LocalizedNames','LocalizedName',lang))||(kid(E,'Name')&&kid(E,'Name').getAttribute('LocalizedName'))||schema,set:lc(info&&txt(info,'EntitySetName'))||plural(logical),cols:{}};
  for(const A of kids(kid(info,'attributes'),'attribute')){const ln=lc(txt(A,'LogicalName')||A.getAttribute('PhysicalName'));if(!ln)continue;t.cols[ln]={d:label(A,'displaynames','displayname',lang)||ln,t:lc(txt(A,'Type'))}}
  tables[logical]=t}
 for(const R of d.getElementsByTagName('EntityRelationship')){const ty=txt(R,'EntityRelationshipType');const name=R.getAttribute('Name')||'';
  if(ty==='OneToMany'){const many=lc(txt(R,'ReferencingEntityName')),one=lc(txt(R,'ReferencedEntityName')),col=lc(txt(R,'ReferencingAttributeName'));if(many&&one)rels.push({name,kind:'N:1',many,one,col})}
  else if(ty==='ManyToMany'){const a=lc(txt(R,'FirstEntityName')||txt(R,'Entity1LogicalName')),b=lc(txt(R,'SecondEntityName')||txt(R,'Entity2LogicalName')),it=lc(txt(R,'IntersectEntityName'));if(a&&b)rels.push({name,kind:'N:N',many:a,one:b,col:'',intersect:it})}}
 for(const W of d.getElementsByTagName('Workflow')){const id=lc(W.getAttribute('WorkflowId')).replace(/[{}]/g,'');const jf=lc(txt(W,'JsonFileName')).replace(/^\//,'');const cat=txt(W,'Category');
  if(cat==='5'&&jf)wf[jf]={id,name:W.getAttribute('Name')||id,on:txt(W,'StateCode')!=='0'}}
 return{tables,rels,wf}}

/* ---------- cloud flows: where they touch Dataverse ---------- */
const DV_API=/commondataservice(forapps)?$/i;
const OPK={ListRecords:'read',GetItem:'read',GetRelevantRows:'read',GetEntityFileImageFieldContent:'read',CreateRecord:'write',UpdateRecord:'write',UpdateOnlyRecord:'write',UpsertRecord:'write',AssociateEntities:'write',DisassociateEntities:'write',UpdateEntityFileImageFieldContent:'write',DeleteRecord:'delete',SubscribeWebhookTrigger:'trigger',PerformBoundAction:'action',PerformUnboundAction:'action'};
const OPN={ListRecords:'List rows',GetItem:'Get a row by ID',GetRelevantRows:'Search rows',CreateRecord:'Add a new row',UpdateRecord:'Update a row',UpdateOnlyRecord:'Update a row',UpsertRecord:'Upsert a row',DeleteRecord:'Delete a row',AssociateEntities:'Relate rows',DisassociateEntities:'Unrelate rows',SubscribeWebhookTrigger:'When a row is added, modified or deleted',PerformBoundAction:'Perform a bound action',PerformUnboundAction:'Perform an unbound action',GetEntityFileImageFieldContent:'Download a file or an image',UpdateEntityFileImageFieldContent:'Upload a file or an image'};
const ODATA=new Set(['eq','ne','gt','ge','lt','le','and','or','not','null','true','false','asc','desc','contains','startswith','endswith','any','all','in','has']);
const stepName=k=>String(k).replace(/_/g,' ');
function apiOf(a,cr){const h=(a.inputs&&a.inputs.host)||{};if(h.apiId)return String(h.apiId).split('/').pop();const cn=h.connectionName||(typeof h.connection==='string'?h.connection:h.connection&&h.connection.name)||'';const r=cr&&cr[cn];return r?((r.api&&r.api.name)||r.apiName||String(r.id||'').split('/').pop()||''):''}
function walk(acts,path,out){for(const [k,a] of Object.entries(acts||{})){if(!a||typeof a!=='object')continue;out.push({k,a,path});
 if(a.type==='If'){walk(a.actions,[...path,stepName(k)+' (yes)'],out);walk(a.else&&a.else.actions,[...path,stepName(k)+' (no)'],out)}
 else if(a.type==='Switch'){for(const [cn,c] of Object.entries(a.cases||{}))walk(c&&c.actions,[...path,`${stepName(k)} (${stepName(cn)})`],out);walk(a.default&&a.default.actions,[...path,stepName(k)+' (default)'],out)}
 else if(a.actions)walk(a.actions,[...path,stepName(k)],out)}return out}
const normCol=c=>{c=lc(c).replace(/@odata\.bind$/,'').trim();const m=/^_(.+)_value$/.exec(c);return m?m[1]:c};
function idents(s){const o=new Set();String(s||'').replace(/'(?:[^']|'')*'/g,' ').replace(/\b_?[a-z][a-z0-9_]*\b/gi,m=>{const n=normCol(m);if(!ODATA.has(n))o.add(n);return m});return o}
function fetchCols(x){const o=new Set();String(x||'').replace(/\battribute\s*=\s*["']([\w]+)["']/gi,(m,a)=>{o.add(lc(a));return m}).replace(/<attribute\s+name\s*=\s*["']([\w]+)["']/gi,(m,a)=>{o.add(lc(a));return m});return o}
function exprRefs(json){const out=[];const re=/(outputs|body)\('([^']+)'\)\??\[['"](?:body\/)?([A-Za-z_][\w@.]*)['"]\]|(triggerOutputs|triggerBody)\(\)\??\[['"](?:body\/)?([A-Za-z_][\w@.]*)['"]\]|items\('([^']+)'\)\??\[['"]([A-Za-z_][\w@.]*)['"]\]/g;let m;
 while((m=re.exec(json))){if(m[2])out.push({step:m[2],col:m[3]});else if(m[4])out.push({step:'@trigger',col:m[5]});else out.push({loop:m[6],col:m[7]})}return out}

/* Builds a resolver from Dataverse entity set or logical names to the tables known to this solution and to the rest of the index */
function resolver(tables,ix){const by={};const add=t=>{by[lc(t.name)]=by[lc(t.name)]||t.name;if(t.set)by[lc(t.set)]=by[lc(t.set)]||t.name};
 for(const t of Object.values(tables))add(t);if(ix)for(const s of Object.values(ix.sols))for(const t of Object.values(s.tables||{}))add(t);
 return n=>{n=lc(n).trim();if(!n||/^@/.test(n))return n;if(by[n])return by[n];const a=n.replace(/ies$/,'y');if(by[a])return by[a];const b=n.replace(/(ss|x|ch|sh)es$/,'$1');if(by[b])return by[b];const c=n.replace(/s$/,'');if(by[c])return by[c];return c}}

function scanFlow(def,res,known){const d=(def&&def.definition)||{},cr=def.connectionReferences||{};const uses=[];const stepTable={};
 const trig=Object.entries(d.triggers||{})[0];const steps=[];if(trig)steps.push({k:trig[0],a:trig[1],path:[],trig:true});walk(d.actions,[],steps);
 // first pass: which table each Dataverse step works on
 for(const st of steps){const a=st.a,h=(a.inputs&&a.inputs.host)||{};const api=apiOf(a,cr);const p=(a.inputs&&a.inputs.parameters)||{};
  const raw=p.entityName||p['subscriptionRequest/entityname']||'';if(!raw||!(DV_API.test(api)||OPK[h.operationId]))continue;
  st.dv={op:h.operationId||'',table:res(raw),p};stepTable[st.trig?'@trigger':st.k]=st.dv.table}
 const loopSrc={};for(const st of steps)if(st.a.type==='Foreach'){const m=/(?:outputs|body)\('([^']+)'\)/.exec(String(st.a.foreach||''));if(m)loopSrc[st.k]=m[1]}
 const colsOK=(t,c)=>{const k=known(t);return !k||!!k[c]};
 for(const st of steps){const a=st.a;let u=null;
  if(st.dv){const {op,table,p}=st.dv;const kind=OPK[op]||'read';const cols=new Set();
   for(const [k,v] of Object.entries(p)){if(/^item\//.test(k))cols.add(normCol(k.slice(5)))}
   for(const c of String(p['$select']||'').split(','))if(c.trim())cols.add(normCol(c));
   for(const c of String(p['subscriptionRequest/filteringattributes']||'').split(','))if(c.trim())cols.add(normCol(c));
   for(const k of ['$filter','$orderby','subscriptionRequest/filterexpression'])for(const c of idents(p[k]))if(colsOK(table,c)&&(known(table)||c.includes('_')))cols.add(c);
   for(const c of fetchCols(p.fetchXml))cols.add(c);
   u={step:st.k,path:st.path,trig:!!st.trig,kind,op:OPN[op]||op,table,cols:[...cols].filter(c=>c&&!/^item$/.test(c))};uses.push(u)}
  // columns read from earlier Dataverse steps through expressions, e.g. outputs('Get_task')?['body/rdp_name']
  const js=JSON.stringify(st.trig?(a.conditions||[]):[a.inputs,a.expression,a.foreach]);const byT={};
  for(const r of exprRefs(js)){let src=r.step;if(r.loop)src=loopSrc[r.loop];if(!src)continue;const key=src==='@trigger'?'@trigger':src.replace(/ /g,'_');const t=stepTable[key]||stepTable[src];if(!t)continue;const c=normCol(r.col);if(!c||c==='value'||c.startsWith('@'))continue;if(!colsOK(t,c))continue;
   (byT[t]=byT[t]||{src:new Set(),cols:new Set()}).cols.add(c);byT[t].src.add(stepName(src==='@trigger'?'trigger':src))}
  for(const [t,v] of Object.entries(byT)){const same=u&&u.table===t;const cols=[...v.cols].filter(c=>!(same&&u.cols.includes(c)));if(!cols.length)continue;uses.push({step:st.k,path:st.path,trig:!!st.trig,kind:'ref',op:'Uses '+[...v.src].join(', '),table:t,cols})}}
 return uses}

/* ---------- indexing a solution ---------- */
async function indexZip(buf,fname,prog){const z=await readZip(buf);let sol={key:'',name:String(fname||'Solution').replace(/\.zip$/i,'').replace(/_\d+_\d+_\d+_\d+(_managed)?$/i,'').replace(/_/g,' '),uname:'',ver:'',prefix:'',when:Date.now(),file:fname||'',tables:{},rels:[],flows:[]};
 const sx=z.find('solution.xml');if(sx){const d=new DOMParser().parseFromString(await z.text(sx),'application/xml');const m=d.getElementsByTagName('SolutionManifest')[0];
  if(m){sol.uname=txt(m,'UniqueName');const ln=kid(kid(m,'LocalizedNames'),'LocalizedName');sol.name=(ln&&ln.getAttribute('description'))||sol.uname||sol.name;sol.ver=txt(m,'Version');const p=kid(m,'Publisher');if(p)sol.prefix=lc(txt(p,'CustomizationPrefix'))}}
 let wf={};const cx=z.find('customizations.xml');if(cx){const c=readCustomisations(await z.text(cx));sol.tables=c.tables;sol.rels=c.rels;wf=c.wf}
 sol.key=lc(sol.uname)||('file:'+lc(sol.name));
 const ix=load();const res=resolver(sol.tables,ix);
 const known=t=>{const x=sol.tables[t];if(x)return x.cols;for(const s of Object.values(ix.sols))if(s.key!==sol.key&&s.tables&&s.tables[t])return s.tables[t].cols;return null};
 for(const n of z.names){let def=null,id='',name='',on=true;
  if(/^workflows\/.+\.json$/i.test(n)){const mt=wf[lc(n)];let j;try{j=JSON.parse(await z.text(n))}catch(e){continue}def=j.properties||j;const g=/-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/i.exec(n);
   id=mt?mt.id:(g?lc(g[1]):lc(n));name=mt?mt.name:n.replace(/^workflows\//i,'').replace(/-[0-9a-f-]{36}\.json$/i,'').replace(/\.json$/i,'');if(mt)on=mt.on}
  else if(/(^|\/)microsoft\.flow\/flows\/[^/]+\/definition\.json$/i.test(n)){let j;try{j=JSON.parse(await z.text(n))}catch(e){continue}def=j.properties||j;id=lc(j.name||n.split('/').slice(-2)[0]);name=(j.properties&&j.properties.displayName)||id;on=!(j.properties&&j.properties.state==='Stopped')}
  if(!def||!def.definition)continue;sol.flows.push({id,name,on,uses:scanFlow(def,res,known)})}
 sol.flows.sort((a,b)=>a.name.localeCompare(b.name));
 try{const A=await loadApps();const M=await A.parse(z,readZip,prog);lastParse={buf,M};sol.apps=A.summary(M)}catch(e){console.warn(e);sol.apps=[]}
 if(!Object.keys(sol.tables).length&&!sol.flows.length&&!sol.apps.length)throw new Error('No tables, cloud flows or apps found in that zip');
 ix.sols[sol.key]=sol;
 // re-resolve the other solutions' flows now that more tables are known
 const res2=resolver({},ix);for(const s of Object.values(ix.sols))for(const f of s.flows)for(const u of f.uses)u.table=res2(u.table);
 if(!save(ix))throw new Error('This browser’s storage is full, so the solution couldn’t be kept');
 try{await putZip(sol.key,{name:fname||sol.name+'.zip',when:sol.when,buf})}catch(e){}
 emit();return sol}

/* ---------- queries ---------- */
const list=()=>Object.values(load().sols).sort((a,b)=>(b.when||0)-(a.when||0));
const get=k=>load().sols[k]||null;
async function storedZip(k){const r=await getZip(k);return r||null}
/* Suite.zip(key) gives a stored solution {name,when,buf}; Suite.zip([[name,data],…]) writes a new zip (see writeZip) */
function zip(x){return Array.isArray(x)?writeZip(x):storedZip(x)}
async function remove(k){const ix=load();delete ix.sols[k];if(ix.links)delete ix.links[k];for(const w of Object.values(ix.work||{}))w.items=w.items.filter(x=>!(x.a==='sol'&&x.id===k));save(ix);try{await delZip(k)}catch(e){}emit()}
function resolveTable(n){return resolver({},load())(n)}
function findTable(n){const t=resolveTable(n);for(const s of list())if(s.tables&&s.tables[t])return{sol:s,table:s.tables[t]};return null}
/* every flow step that touches table t (optionally one column c) */
function usage(t,c){t=resolveTable(t);c=c?normCol(c):null;const out=[];
 for(const s of list())for(const f of s.flows)for(const u of f.uses){if(u.table!==t)continue;if(c&&!u.cols.includes(c))continue;out.push({sol:s,flow:f,use:u})}return out}
function flowsUsing(t){const by=new Map();for(const x of usage(t)){const k=x.sol.key+'|'+x.flow.id;if(!by.has(k))by.set(k,{sol:x.sol,flow:x.flow,kinds:new Set(),cols:new Set(),steps:[]});const o=by.get(k);o.kinds.add(x.use.kind==='ref'?'read':x.use.kind);x.use.cols.forEach(c=>o.cols.add(c));o.steps.push(x.use)}return[...by.values()]}
function colCounts(t){const m={};for(const x of usage(t))for(const c of x.use.cols){m[c]=m[c]||new Set();m[c].add(x.sol.key+'|'+x.flow.id)}const o={};for(const k in m)o[k]=m[k].size;return o}
function relsFor(t,c){t=resolveTable(t);c=c?normCol(c):null;const seen=new Set(),out=[];for(const s of list())for(const r of s.rels||[]){if(r.many!==t&&r.one!==t)continue;if(c&&!(r.many===t&&r.col===c)&&!(r.one===t&&c===t+'id'))continue;const k=r.name||r.many+r.col+r.one;if(seen.has(k))continue;seen.add(k);out.push({...r,sol:s})}return out}
/* every app part (form, view, screen, control, page) that uses table t (optionally one column c) */
function appUsage(t,c){t=resolveTable(t);c=c?normCol(c):null;const out=[];
 for(const s of list())for(const a of s.apps||[])for(const u of a.uses||[]){if(resolveTable(u.t)!==t)continue;if(c&&!(u.c||[]).includes(c))continue;out.push({sol:s,app:a,use:u})}return out}
/* reads the apps again from the stored zip, for solutions imported before Forge knew about apps */
async function refreshApps(k){const ix=load();const s=ix.sols[k];if(!s)return null;const z=await storedZip(k);if(!z||!z.buf)return null;
 const A=await loadApps();const M=await A.parse(await readZip(z.buf),readZip);const ix2=load();if(!ix2.sols[k])return M;ix2.sols[k].apps=A.summary(M);save(ix2);emit();return M}
function impact(t,c){t=resolveTable(t);c=c?normCol(c):null;const ft=findTable(t);const col=ft&&c?ft.table.cols[c]:null;
 return{table:t,col:c,display:ft?ft.table.display:t,colDisplay:col?col.d:c,known:!!ft,uses:usage(t,c),rels:relsFor(t,c),
  writes:usage(t,c).filter(x=>x.use.kind==='write'||x.use.kind==='delete').length,
  trig:usage(t,c).filter(x=>x.use.kind==='trigger').length,apps:appUsage(t,c)}}
function search(q){q=lc(q).trim();if(!q)return[];const out=[];const seen=new Set();
 for(const s of list())for(const t of Object.values(s.tables||{})){const tm=lc(t.name).includes(q)||lc(t.display).includes(q)||lc(t.set).includes(q);if(tm&&!seen.has(t.name)){seen.add(t.name);out.push({t:t.name,d:t.display,sol:s.name})}
  for(const [c,v] of Object.entries(t.cols||{})){if(out.length>60)break;if(lc(c).includes(q)||lc(v.d).includes(q)){const k=t.name+'.'+c;if(seen.has(k))continue;seen.add(k);out.push({t:t.name,d:t.display,c,cd:v.d,sol:s.name})}}}
 // tables only seen in flows
 for(const s of list())for(const f of s.flows)for(const u of f.uses){if(!seen.has(u.table)&&lc(u.table).includes(q)){seen.add(u.table);out.push({t:u.table,d:u.table,sol:s.name,flowOnly:true})}}
 return out.slice(0,60)}

/* ---------- moving between the apps ---------- */
function url(app,params){const u=new URL(ROOT+APPS[app].path,location.href);for(const [k,v] of Object.entries(params||{}))if(v!=null&&v!=='')u.searchParams.set(k,v);return u.toString()}
const open=(app,params)=>{location.href=url(app,params)};
function params(){const p=new URLSearchParams(location.search);const o={};for(const [k,v] of p)o[k]=v;return o}
function clearParams(){try{history.replaceState(null,'',location.pathname+location.hash)}catch(e){}}

/* ---------- app logos (the same marks as each app's header) ---------- */
const LOGO={hub:'<rect x="2" y="2" width="9" height="9" rx="2" fill="#0f6cbd"/><rect x="13" y="2" width="9" height="9" rx="2" fill="#ca5010"/><rect x="2" y="13" width="9" height="9" rx="2" fill="#038387"/><rect x="13" y="13" width="9" height="9" rx="2" fill="#8764b8"/>',
 dd:'<rect x="1.5" y="2.5" width="9" height="8" rx="2" fill="#0f6cbd"/><rect x="13.5" y="13.5" width="9" height="8" rx="2" fill="#038387"/><path d="M10.5 6.5h4a2 2 0 0 1 2 2v5" fill="none" stroke="#8764b8" stroke-width="1.8"/>',
 pc:'<rect x="2" y="2" width="8" height="6" rx="2" fill="#0f6cbd"/><path d="M17 9.5l4.5 4.5-4.5 4.5-4.5-4.5z" fill="#ca5010"/><rect x="2" y="16" width="8" height="6" rx="2" fill="#038387"/><path d="M6 8v8M10 19h3.5M10 5h7v4" fill="none" stroke="#8764b8" stroke-width="1.6"/>',
 aa:'<rect x="2.5" y="1.5" width="9" height="21" rx="2.2" fill="#038387"/><rect x="15" y="2.5" width="7.5" height="6" rx="2" fill="#0f6cbd"/><rect x="15" y="15.5" width="7.5" height="6" rx="2" fill="#0f6cbd"/><path d="M11.5 5.5h3.5M11.5 18.5h3.5" fill="none" stroke="#8764b8" stroke-width="1.8"/>',
 pp:'<rect x="1.5" y="2" width="10" height="5.5" rx="2" fill="#0f6cbd"/><rect x="7" y="9.25" width="10.5" height="5.5" rx="2" fill="#038387"/><path d="M11.5 4.75H14v4.5M17.5 12h2.5v4" fill="none" stroke="#8764b8" stroke-width="1.8"/><path d="M20 16.2l3.3 3.4-3.3 3.4-3.3-3.4z" fill="#ca5010"/>',
 rq:'<rect x="1.5" y="2" width="9" height="5.5" rx="2" fill="#0f6cbd"/><rect x="1.5" y="9.25" width="9" height="5.5" rx="2" fill="#0f6cbd"/><rect x="1.5" y="16.5" width="9" height="5.5" rx="2" fill="#038387"/><path d="M10.5 4.75H14v14.5h-3.5M10.5 12h6.5" fill="none" stroke="#8764b8" stroke-width="1.8"/><path d="M20 8.6l3.4 3.4-3.4 3.4-3.4-3.4z" fill="#ca5010"/>',
 sol:'<path d="M4.5 7.5L7 3.5h10l2.5 4z" fill="#8a8886"/><rect x="3" y="7" width="18" height="14" rx="2.5" fill="#605e5c"/><rect x="9" y="11" width="6" height="2.2" rx="1.1" fill="#fff"/>'};
const logo=(k,sz)=>`<svg class="suite-logo" width="${sz||22}" height="${sz||22}" viewBox="0 0 24 24" aria-hidden="true">${LOGO[k]||''}</svg>`;

/* ---------- app switcher in each header ---------- */
/* ---------- two windows on the same work ----------
   Each app keeps its whole store under one key, so a second tab or a pop-up holding an older copy could
   write over newer work. Suite.sync(key,fn) passes on what another window has just saved, Suite.newer takes
   the items that are newer there, or deleted there, into this window's store and says which changed. */
function sync(key,fn){addEventListener('storage',e=>{if(e.key!==key||!e.newValue)return;let j=null;try{j=JSON.parse(e.newValue)}catch(x){}if(j&&typeof j==='object')fn(j)})}
function newer(mine,theirs,coll){const out=[],M=mine[coll]=mine[coll]||{},T=theirs[coll]||{},D=mine.deleted=mine.deleted||{};
 for(const [id,t] of Object.entries(theirs.deleted||{})){if(!(D[id]>=t))D[id]=t;if(M[id]&&!T[id]&&(M[id].updated||0)<=t){delete M[id];out.push(id)}}
 for(const [id,x] of Object.entries(T))if(x&&(!M[id]?!(D[id]>(x.updated||0)):(x.updated||0)>(M[id].updated||0))){M[id]=x;out.push(id)}
 return out}

/* ---------- the parts every app's window shares ----------
   Theme: one choice for the whole suite (forge.theme: light, dark or system), whichever app it's made in.
   Buttons with data-th set it. An app that draws colours itself listens with Suite.theme.on(fn).
   Keys: Ctrl+B hides or shows the left pane, Ctrl+Alt+B the details pane, ? opens help. */
const THEME=(()=>{const K='forge.theme',subs=[],root=document.documentElement,ok=v=>v==='light'||v==='dark';
 const get=()=>ok(root.dataset.theme)?root.dataset.theme:'';
 const mark=()=>document.querySelectorAll('button[data-th]').forEach(b=>{const on=b.dataset.th===get();b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on))});
 const show=v=>{if(ok(v))root.dataset.theme=v;else delete root.dataset.theme;mark();subs.forEach(f=>{try{f(get())}catch(e){console.warn(e)}})};
 const set=v=>{try{localStorage.setItem(K,ok(v)?v:'system')}catch(e){}show(v)};
 /* a choice made before the suite shared one is kept: the first app opened passes its own on */
 const adopt=v=>{let c=null;try{c=localStorage.getItem(K)}catch(e){}if(c==null&&ok(v))set(v)};
 addEventListener('storage',e=>{if(e.key===K)show(e.newValue)});
 document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('button[data-th]');if(b)set(b.dataset.th)});
 return{get,set,adopt,mark,on:f=>subs.push(f)}})();
const BASE=`.btn{font-weight:400}.btn.pri{font-weight:500}.btn[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent);color:var(--accent)}.btn:disabled{opacity:.5;cursor:default}
.menu button,.menu label{font-size:14px}.menu .segr button{flex:1;width:auto;justify-content:center;padding:6px 8px;font-size:13px}.menu .segr button.on{background:var(--accent-soft);color:var(--accent);font-weight:600}
.tabs button,.ltabs button{font-weight:500}
.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:120;max-width:min(560px,92vw);padding:9px 16px;border-radius:8px;background:var(--ink);color:var(--panel);font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.2)}.toast[hidden]{display:none}
.zoom{position:absolute;right:14px;bottom:14px;z-index:10;display:flex;align-items:center;gap:0;padding:0;overflow:hidden;background:var(--panel);border:1px solid var(--line);border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.08)}
.zoom>button{border:0;border-radius:0;background:none;color:var(--ink);height:36px;min-width:36px;padding:0 9px;font-size:14px;cursor:pointer;display:grid;place-items:center;white-space:nowrap}.zoom>button[hidden]{display:none}.zoom button:hover{background:var(--soft)}
.zoom #zl{min-width:52px;font:12px var(--ui);color:var(--muted)}.zoom .sep{width:1px;height:36px;margin:0;background:var(--line);flex:none}
.zoom .swipe{display:flex;align-items:center;gap:2px;padding:0 4px 0 10px}.zoom .swipe span{min-width:0;margin-right:4px;font:12px var(--ui);color:var(--muted);white-space:nowrap}
.zoom .swipe button{display:flex;gap:5px;align-items:center;height:28px;min-width:0;padding:0 8px;border:0;border-radius:6px;background:none;font-size:12.5px;color:var(--muted);cursor:pointer}.zoom .swipe button[aria-pressed=true]{background:var(--accent-soft);color:var(--accent);font-weight:500}.zoom .swipe button:hover:not([aria-pressed=true]){background:var(--soft)}
#mapb[aria-pressed=true]{background:var(--accent-soft);color:var(--accent)}
.noswipe .zoom .swipe,.noswipe .zoom .swipe+.sep{display:none}
@media (pointer:coarse){.zoom .swipe,.zoom .swipe+.sep{display:none}}@media (max-width:620px){.zoom .swipe span{display:none}}@media (max-width:480px){.zoom .swipe,.zoom .swipe+.sep{display:none}}`;
/* A header that runs out of room drops its less useful words one step at a time, so no button ends up
   scrolled out of sight */
const FIT=`.fit1 .st,.fit1 .stt{font-size:0;gap:0}.fit2 .brand span,.fit3 .suite-ch span,.fit3 #fvb span{display:none}.fit4 .acct{font-size:0;gap:0}.fit5 .btn:not(.ico){padding:0 8px}.fit5{gap:4px!important}.fit5 .pbtn{max-width:150px}`;
function fitHeader(){const h=document.querySelector('header.top');if(!h)return;let w=0,busy=0,was='';
 /* measuring lays the page out, so only when the words, the buttons shown or the width differ */
 const fit=()=>{busy=0;const k=w+h.textContent+[...h.children].map(c=>c.hidden?0:1).join('');if(k===was)return;was=k;for(let i=1;i<=5;i++)h.classList.remove('fit'+i);for(let i=1;i<=5&&h.scrollWidth>h.clientWidth;i++)h.classList.add('fit'+i)};
 const ask=()=>{if(!busy)busy=requestAnimationFrame(fit)};
 new ResizeObserver(()=>{if(h.clientWidth!==w){w=h.clientWidth;ask()}}).observe(h);
 new MutationObserver(ask).observe(h,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden']});ask();if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>{was='';ask()})}
/* Dialogs take the focus when they open, so Escape closes them and Tab stays inside, whichever app made them */
function dialogs(){const can='a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])';
 const top=()=>[...document.querySelectorAll('.mb,.dlgb')].pop();
 new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes)if(n.nodeType===1&&n.matches('.mb,.dlgb')){const d=n.querySelector('[role=dialog]')||n;d.tabIndex=-1;d.style.outline='none';
  setTimeout(()=>{if(n.isConnected&&top()===n&&!n.contains(document.activeElement))d.focus({preventScroll:true})},40)}}).observe(document.body,{childList:true});
 document.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const n=top();if(!n)return;const f=[...n.querySelectorAll(can)].filter(x=>!x.disabled&&x.getClientRects().length);if(!f.length)return;const a=document.activeElement,i=f.indexOf(a);
  if(e.shiftKey?i<=0:i===f.length-1||!n.contains(a)){e.preventDefault();f[e.shiftKey?f.length-1:0].focus()}})}
const pick=(...ids)=>ids.map(i=>document.getElementById(i)).find(Boolean);
function shell(){if(document.getElementById('suite-base'))return;const st=document.createElement('style');st.id='suite-base';st.textContent=BASE+FIT;
 const own=document.querySelector('style');if(own)own.before(st);else document.head.appendChild(st);THEME.mark();fitHeader();dialogs();
 const L=pick('codeb','lpb','leftb','listb'),R=pick('sideb','rpb'),H=pick('helpb')||document.querySelector('header.top [data-act=help]');
 const tip=(b,k)=>{if(b&&!b.title.includes(k))b.title=(b.title||b.getAttribute('aria-label')||'')+` (${k})`};tip(L,'Ctrl+B');tip(R,'Ctrl+Alt+B');tip(H,'?');
 const busy=()=>[...document.querySelectorAll('.mb,.dlgb,.dlg,.suite-pk')].some(n=>n.getClientRects().length);
 document.addEventListener('keydown',e=>{const t=e.target,tag=t&&t.tagName,ed=t&&t.isContentEditable;
  if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.code==='KeyB'){if(ed||busy())return;const b=e.altKey?R:L;if(!b||b.hidden)return;e.preventDefault();e.stopPropagation();b.click();return}
  if(e.key==='?'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!ed&&!/INPUT|TEXTAREA|SELECT/.test(tag||'')&&H&&!busy()){e.preventDefault();H.click()}},true)}

function switcher(cur){shell();if(EMBED||document.getElementById('suite-sw'))return;const st=document.createElement('style');
 st.textContent=`.suite-sw{position:relative}.suite-sw>button{height:34px;width:34px;padding:0;border:1px solid var(--line);background:var(--panel);border-radius:6px;cursor:pointer;display:inline-grid;place-items:center;color:var(--ink)}
.suite-sw>button:hover{background:var(--soft)}.suite-m{position:fixed;z-index:80;background:var(--panel);border:1px solid var(--line);border-radius:8px;box-shadow:0 8px 28px rgba(0,0,0,.16);padding:6px;min-width:260px}
.suite-m a{display:flex;gap:10px;align-items:center;padding:8px 10px;border-radius:6px;color:var(--ink);text-decoration:none}.suite-m a:hover{background:var(--soft)}.suite-m a.cur{background:var(--accent-soft)}
.suite-m b{display:block;font-weight:600;font-size:13.5px}.suite-m small{display:block;color:var(--muted);font-size:12px}.suite-m .suite-logo{flex:none}
.suite-m hr{border:0;border-top:1px solid var(--line);margin:6px 4px}.suite-m p{margin:4px 10px 6px;color:var(--muted);font-size:12px}`;
 document.head.appendChild(st);const top=document.querySelector('header.top');if(!top)return;const w=document.createElement('div');w.className='suite-sw';w.id='suite-sw';
 w.innerHTML=`<button type="button" title="Switch app" aria-label="Switch app" aria-haspopup="true"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><g fill="currentColor"><rect x="1" y="1" width="4" height="4" rx="1"/><rect x="6" y="1" width="4" height="4" rx="1"/><rect x="11" y="1" width="4" height="4" rx="1"/><rect x="1" y="6" width="4" height="4" rx="1"/><rect x="6" y="6" width="4" height="4" rx="1"/><rect x="11" y="6" width="4" height="4" rx="1"/><rect x="1" y="11" width="4" height="4" rx="1"/><rect x="6" y="11" width="4" height="4" rx="1"/><rect x="11" y="11" width="4" height="4" rx="1"/></g></svg></button>`;
 top.insertBefore(w,top.firstChild);const btn=w.firstChild;let m=null;
 const close=()=>{if(m){m.remove();m=null}};
 btn.addEventListener('click',e=>{e.stopPropagation();if(m){close();return}m=document.createElement('div');m.className='suite-m';m.setAttribute('role','menu');const n=list().length;
  m.innerHTML=Object.entries(APPS).map(([k,a])=>`<a role="menuitem" href="${esc(url(k))}" class="${k===cur?'cur':''}">${logo(k,26)}<span><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></span></a>`).join('')+`<hr><p>${n?`${n} solution${n===1?'':'s'} shared between the apps on this device`:'Import a solution in any app to share it with the others'}</p>`;
  document.body.appendChild(m);const r=btn.getBoundingClientRect();m.style.top=(r.bottom+6)+'px';m.style.left=Math.max(8,Math.min(r.left,innerWidth-m.offsetWidth-8))+'px'});
 document.addEventListener('click',e=>{if(m&&!m.contains(e.target))close()});document.addEventListener('keydown',e=>{if(e.key==='Escape')close()})}

/* ---------- peeking at the other app in a pop-up ---------- */
const EMBED=window.parent!==window&&new URLSearchParams(location.search).has('peek');
let here=null,handler=null,pk=null;
function appOf(href){let u;try{u=new URL(href,location.href)}catch(e){return null}if(u.origin!==location.origin)return null;
 for(const k of Object.keys(APPS)){const b=new URL(ROOT+APPS[k].path,location.href);if(u.pathname===b.pathname||u.pathname===b.pathname+'index.html')return k}return null}
function peekStyle(){if(document.getElementById('suite-pk-css'))return;const st=document.createElement('style');st.id='suite-pk-css';
 st.textContent=`.suite-pk{position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.38)}
.suite-pk>div{position:absolute;background:var(--panel);border-radius:10px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 16px 48px rgba(0,0,0,.3)}
.suite-pk header{display:flex;align-items:center;gap:8px;padding:6px 8px 6px 14px;border-bottom:1px solid var(--line);font:600 13.5px var(--ui);color:var(--ink);cursor:move;user-select:none;touch-action:none}
.suite-pk header .suite-logo{flex:none}
.suite-pk header span{flex:1;font-weight:400;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.suite-pk header button{height:30px;padding:0 10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:6px;cursor:pointer;font:13px var(--ui);flex:none}
.suite-pk header button:hover{background:var(--soft)}.suite-pk header button.x,.suite-pk header button.mx{width:30px;padding:0;font-size:18px;line-height:1}.suite-pk header button.mx{font-size:15px}
.suite-pk iframe{flex:1;border:0;width:100%;background:var(--bg)}
.suite-pk.moving iframe{pointer-events:none}
.suite-pk i[data-e]{position:absolute;z-index:2;touch-action:none}
.suite-pk i[data-e=n],.suite-pk i[data-e=s]{left:12px;right:12px;height:7px;cursor:ns-resize}.suite-pk i[data-e=n]{top:0}.suite-pk i[data-e=s]{bottom:0}
.suite-pk i[data-e=e],.suite-pk i[data-e=w]{top:12px;bottom:12px;width:7px;cursor:ew-resize}.suite-pk i[data-e=e]{right:0}.suite-pk i[data-e=w]{left:0}
.suite-pk i[data-e=nw],.suite-pk i[data-e=ne],.suite-pk i[data-e=sw],.suite-pk i[data-e=se]{width:16px;height:16px}
.suite-pk i[data-e=nw]{left:0;top:0;cursor:nwse-resize}.suite-pk i[data-e=se]{right:0;bottom:0;cursor:nwse-resize}
.suite-pk i[data-e=ne]{right:0;top:0;cursor:nesw-resize}.suite-pk i[data-e=sw]{left:0;bottom:0;cursor:nesw-resize}
.suite-pk i[data-e=se]::after{content:'';position:absolute;right:4px;bottom:4px;width:7px;height:7px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);opacity:.55;border-bottom-right-radius:3px}
.suite-pk.max>div{border-radius:0}.suite-pk.max i[data-e]{display:none}.suite-pk.max header{cursor:default}
@media (max-width:700px){.suite-pk>div{inset:0!important;width:auto!important;height:auto!important;border-radius:0}.suite-pk header span{display:none}.suite-pk i[data-e],.suite-pk header .mx{display:none}.suite-pk header{cursor:default}}`;document.head.appendChild(st)}
/* The pop-up is a window you can move and resize. Its box is kept as fractions of the browser window, so it holds its place when
   the window changes size, and the last box is remembered (localStorage forge.peek). It opens at 80% x 85%, centred. */
const PKK='forge.peek',PKD={x:.1,y:.075,w:.8,h:.85},PKMW=360,PKMH=240;
function pkBox(){try{const b=JSON.parse(localStorage.getItem(PKK)||'null');if(b&&['x','y','w','h'].every(k=>typeof b[k]==='number'&&b[k]>=-1&&b[k]<=1))return b}catch(e){}return{...PKD}}
function pkSave(){if(pk)try{localStorage.setItem(PKK,JSON.stringify(pk.box))}catch(e){}}
function pkSet(x,y,w,h){const d=pk.el.firstElementChild;Object.assign(d.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})}
function pkPlace(){if(!pk)return;const W=innerWidth,H=innerHeight,b=pk.box;pk.el.classList.toggle('max',!!b.max);
 const m=pk.el.querySelector('button.mx');if(m){m.textContent=b.max?'❐':'□';m.title=(b.max?'Restore size':'Fill the window')+' (double-click the title bar)';m.setAttribute('aria-label',b.max?'Restore size':'Fill the window')}
 if(b.max)return pkSet(0,0,W,H);
 const w=Math.min(W,Math.max(PKMW,b.w*W)),h=Math.min(H,Math.max(PKMH,b.h*H));pkSet(Math.min(Math.max(120-w,b.x*W),W-120),Math.min(Math.max(0,b.y*H),H-44),w,h)}
function pkMax(){if(!pk)return;pk.box.max=!pk.box.max;pkPlace();pkSave()}
/* drag the title bar to move (edge ''), or an edge/corner handle ('n','se',...) to resize */
function pkDrag(e,edge){if(e.button!==0||!pk)return;e.preventDefault();const t=e.target,W=innerWidth,H=innerHeight,sx=e.clientX,sy=e.clientY;let r=pk.el.firstElementChild.getBoundingClientRect(),moved=false;
 try{t.setPointerCapture(e.pointerId)}catch(_){}
 const mv=ev=>{const dx=ev.clientX-sx,dy=ev.clientY-sy;
  if(!moved){if(Math.abs(dx)+Math.abs(dy)<4)return;moved=true;pk.el.classList.add('moving');
   if(pk.box.max){/* dragging a filled pop-up restores its size under the pointer */pk.box.max=false;const w=Math.max(PKMW,pk.box.w*W),f=(sx-r.left)/r.width;pk.box.x=(sx-w*f)/W;pk.box.y=0;pkPlace();r=pk.el.firstElementChild.getBoundingClientRect()}}
  let x=r.left,y=r.top,w=r.width,h=r.height;
  if(!edge){x=Math.min(Math.max(120-w,x+dx),W-120);y=Math.min(Math.max(0,y+dy),H-44)}
  else{if(edge.includes('e'))w=Math.min(W-x,Math.max(PKMW,r.width+dx));if(edge.includes('s'))h=Math.min(H-y,Math.max(PKMH,r.height+dy));
   if(edge.includes('w')){x=Math.min(Math.max(0,r.left+dx),r.right-PKMW);w=r.right-x}if(edge.includes('n')){y=Math.min(Math.max(0,r.top+dy),r.bottom-PKMH);h=r.bottom-y}}
  pk.box={x:x/W,y:y/H,w:w/W,h:h/H};pkSet(x,y,w,h)};
 const up=()=>{t.removeEventListener('pointermove',mv);t.removeEventListener('pointerup',up);t.removeEventListener('pointercancel',up);if(!pk)return;pk.el.classList.remove('moving');if(moved)pkSave()};
 t.addEventListener('pointermove',mv);t.addEventListener('pointerup',up);t.addEventListener('pointercancel',up)}
function closePeek(){if(pk){pk.el.remove();pk=null;document.removeEventListener('keydown',pkKey,true);removeEventListener('resize',pkPlace)}}
function pkKey(e){if(e.key==='Escape'&&pk){e.stopPropagation();e.preventDefault();closePeek()}}
function peek(app,params){if(EMBED){parent.postMessage({suite:'link',app,params},location.origin);return}
 peekStyle();const src=url(app,{...params,peek:1}),full=url(app,params);
 if(pk&&pk.app===app){pk.full=full;pk.el.querySelector('iframe').src=src;return}closePeek();
 const el=document.createElement('div');el.className='suite-pk';el.innerHTML=`<div role="dialog" aria-modal="true" aria-label="${esc(APPS[app].name)}"><header title="Drag to move. Drag an edge or corner to resize.">${logo(app,22)}${esc(APPS[app].name)}<span>Changes here save as usual</span><button type="button" data-k="tab">Open in new tab</button><button type="button" class="mx" data-k="max"></button><button type="button" class="x" data-k="x" aria-label="Close" title="Close (Esc)">×</button></header><iframe title="${esc(APPS[app].name)}"></iframe>${['n','s','e','w','nw','ne','sw','se'].map(k=>`<i data-e="${k}" aria-hidden="true"></i>`).join('')}</div>`;
 /* close only on a click that starts on the backdrop, so a drag or resize that ends outside the box doesn't close it */
 let downBg=false;el.addEventListener('pointerdown',e=>{downBg=e.target===el});
 el.addEventListener('click',e=>{if(e.target===el){if(downBg)closePeek();return}const b=e.target.closest('button[data-k]');if(!b)return;if(b.dataset.k==='max')return pkMax();if(b.dataset.k==='tab')window.open(pk.full,'_blank');closePeek()});
 const hd=el.querySelector('header'),small=()=>innerWidth<=700;
 hd.addEventListener('pointerdown',e=>{if(!e.target.closest('button')&&!small())pkDrag(e,'')});hd.addEventListener('dblclick',e=>{if(!e.target.closest('button')&&!small())pkMax()});
 el.querySelectorAll('i[data-e]').forEach(h=>h.addEventListener('pointerdown',e=>pkDrag(e,h.dataset.e)));
 document.body.appendChild(el);el.querySelector('iframe').src=src;pk={app,el,full,box:pkBox()};pkPlace();addEventListener('resize',pkPlace);document.addEventListener('keydown',pkKey,true);el.querySelector('button.x').focus()}
/* go: open a link to an app. The app you're in handles it in place; another app opens in a pop-up. */
function go(app,params){if(EMBED){parent.postMessage({suite:'link',app,params},location.origin);return}
 if(app===here&&handler){closePeek();handler(params);return}if(app===here||app==='hub'){location.href=url(app,params);return}peek(app,params)}
function links(cur,fn){here=cur;handler=fn||null;
 document.addEventListener('click',e=>{if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const a=e.target.closest&&e.target.closest('a[href]');if(!a||a.hasAttribute('data-nopeek')||a.target)return;
  const app=appOf(a.href);if(!app||app==='hub')return;const u=new URL(a.href,location.href);if(!u.search)return;const p={};for(const [k,v] of u.searchParams)p[k]=v;e.preventDefault();go(app,p)});
 if(EMBED){document.documentElement.classList.add('suite-embedded');addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('.mb,.dlgb,#dlg:not([hidden]),dialog[open]'))parent.postMessage({suite:'close'},location.origin)})}
 else addEventListener('message',e=>{if(e.origin!==location.origin||!e.data||!e.data.suite)return;if(e.data.suite==='close')closePeek();else if(e.data.suite==='link')go(e.data.app,e.data.params||{})})}

/* ---------- change events (other tabs too) ---------- */
const subs=new Set();function emit(){for(const f of subs)try{f()}catch(e){}}
addEventListener('storage',e=>{if(e.key===LSK)emit()});
const on=f=>{subs.add(f);return()=>subs.delete(f)};

/* ---------- the apps' own saved work (same site, so this page can read it) ---------- */
const DDK='dvdiagram.v1',PCK='pcanvas.v1',AAK='appatlas.v1',PPK='projectplanner.v1',RQK='requirements.v1';
function readLS(k){try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}}
const ownsSol=(s,key)=>!!s&&(s.suite===key||lc(s.uname)===key);
/* Links: a diagram or board belongs to a solution if it was made from it (implicit) or you linked it
   (explicit, kept in this index). Unlinking an implicit one records an exclusion. */
function linkSet(ix,key){ix.links=ix.links||{};const L=ix.links[key]=ix.links[key]||{};for(const k of ['dd','pc','xdd','xpc'])L[k]=L[k]||[];return L}
function isLinked(app,id,key,implicit){const L=(load().links||{})[key]||{};if((L['x'+app]||[]).includes(id))return false;return !!implicit||(L[app]||[]).includes(id)}
function linked(key){const dd=readLS(DDK),pc=readLS(PCK);
 return{diagrams:Object.values((dd&&dd.projects)||{}).filter(p=>!p.training&&!p.sample&&isLinked('dd',p.id,key,p.suite===key)),
  boards:Object.values((pc&&pc.boards)||{}).filter(b=>!b.training&&isLinked('pc',b.id,key,(b.sols||[]).some(s=>ownsSol(s,key))))}}
/* the solutions a diagram or board belongs to; implicit = suite keys it was made from */
function solsFor(app,id,implicit){implicit=implicit||[];return list().filter(s=>isLinked(app,id,s.key,implicit.includes(s.key)))}
function link(key,app,id){const ix=load();if(!ix.sols[key])return;const L=linkSet(ix,key);if(!L[app].includes(id))L[app].push(id);L['x'+app]=L['x'+app].filter(x=>x!==id);save(ix);emit()}
function unlink(key,app,id){const ix=load();const L=linkSet(ix,key);L[app]=L[app].filter(x=>x!==id);if(!L['x'+app].includes(id))L['x'+app].push(id);save(ix);emit()}
/* ---------- projects: a named group of new work ----------
   A project gathers diagrams, boards and solutions that belong together, e.g. a concept data model in
   Dataverse Diagram and the boards that plan it in Process Canvas. Nothing has to be imported first.
   Kept in this index as ix.work[id] = {id,name,note,created,updated,items:[{a:'dd'|'pc'|'sol',id}]} */
const wid=()=>'w'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const WKIND={dd:'diagram',pc:'board',sol:'solution'};
function works(){return Object.values(load().work||{}).sort((a,b)=>(b.updated||0)-(a.updated||0))}
function work(id){return(load().work||{})[id]||null}
function editWork(id,fn){const ix=load();ix.work=ix.work||{};const w=ix.work[id];if(!w)return null;fn(w);w.updated=Date.now();save(ix);emit();return w}
function createWork(name,note,items,extra){const ix=load();ix.work=ix.work||{};const now=Date.now();const w={id:wid(),name:String(name||'').trim()||'New project',note:String(note||'').trim(),created:now,updated:now,items:(items||[]).filter(x=>x&&WKIND[x.a]&&x.id)};if(extra&&extra.sample)w.sample=true;
 ix.work[w.id]=w;if(!save(ix))throw new Error('This browser’s storage is full');emit();return w}
const renameWork=(id,name,note)=>editWork(id,w=>{if(name!=null&&String(name).trim())w.name=String(name).trim();if(note!=null)w.note=String(note).trim()});
function deleteWork(id){const ix=load();if(!ix.work||!ix.work[id])return;delete ix.work[id];save(ix);emit()}
const addToWork=(id,a,item)=>editWork(id,w=>{if(!w.items.some(x=>x.a===a&&x.id===item))w.items.push({a,id:item})});
const removeFromWork=(id,a,item)=>editWork(id,w=>{w.items=w.items.filter(x=>!(x.a===a&&x.id===item))});
const worksFor=(a,item)=>works().filter(w=>w.items.some(x=>x.a===a&&x.id===item));
/* ---------- deleting work from Forge ----------
   Each app keeps its own list (diagrams, boards, plans, requirement sets). Deleting from here takes the item
   out of that list and records it in the app's `deleted` list, the same as deleting inside the app, so the
   app's next sign-in removes it from the account too. Projects that held it forget it. */
const STORES={dd:[DDK,'projects'],pc:[PCK,'boards'],pp:[PPK,'plans'],rq:[RQK,'sets']};
const KIND={dd:'diagram',pc:'board',pp:'plan',rq:'requirement set',sol:'solution'};
function item(a,id){if(a==='sol')return get(id);const S=STORES[a];if(!S)return null;const st=readLS(S[0])||{};return(st[S[1]]||{})[id]||null}
async function deleteItem(a,id){if(a==='sol'){if(!get(id))return false;await remove(id);return true}
 const S=STORES[a];if(!S)return false;const st=readLS(S[0]);if(!st||!st[S[1]]||!st[S[1]][id])return false;
 delete st[S[1]][id];st.deleted=st.deleted||{};st.deleted[id]=Date.now();
 if(st.cur===id){const n=Object.values(st[S[1]]).filter(x=>x&&!x.training).sort((x,y)=>(y.updated||0)-(x.updated||0))[0];if(n)st.cur=n.id;else delete st.cur}
 try{localStorage.setItem(S[0],JSON.stringify(st))}catch(e){return false}
 const ix=load();let ch=false;for(const w of Object.values(ix.work||{})){const n=w.items.length;w.items=w.items.filter(x=>!(x.a===a&&x.id===id));if(w.items.length!==n)ch=true}
 for(const L of Object.values(ix.links||{}))for(const k of [a,'x'+a])if(L[k]&&L[k].includes(id)){L[k]=L[k].filter(x=>x!==id);ch=true}
 if(ch)save(ix);emit();return true}
/* plans and requirement sets name their project themselves (work: <id>); this moves one out of it */
function setOwner(a,id,workId){const S=STORES[a];if(!S||(a!=='pp'&&a!=='rq'))return false;const st=readLS(S[0]);const x=st&&st[S[1]]&&st[S[1]][id];if(!x)return false;
 x.work=workId||null;x.updated=Date.now();try{localStorage.setItem(S[0],JSON.stringify(st))}catch(e){return false}emit();return true}
/* everything a project holds, as [{a,id,name}]; solutions that another project also holds are left out */
function workContents(id){const W=workItems(id);if(!W)return[];const others=works().filter(w=>w.id!==id);
 return[...W.diagrams.map(x=>({a:'dd',id:x.id,name:x.name})),...W.boards.map(x=>({a:'pc',id:x.id,name:x.name})),
  ...plansFor(id).map(x=>({a:'pp',id:x.id,name:x.name||'Plan'})),...reqsFor(id).map(x=>({a:'rq',id:x.id,name:x.name||'Requirements'})),
  ...W.sols.filter(s=>!others.some(w=>w.items.some(x=>x.a==='sol'&&x.id===s.key))).map(s=>({a:'sol',id:s.key,name:s.name}))]}
/* deletes a project; with all, the work in it goes too */
async function deleteWorkAll(id,all){const list=all?workContents(id):[];let n=0;for(const x of list)if(await deleteItem(x.a,x.id))n++;
 if(!all){for(const p of plansFor(id))setOwner('pp',p.id,null);for(const r of reqsFor(id))setOwner('rq',r.id,null)}
 deleteWork(id);return n}
/* ---------- the sample project (Forge/sample.js, loaded the first time it's needed) ---------- */
const SAMPLE_V='2026121705';
let sampleP=null;
function loadSample(){if(window.ForgeSample)return Promise.resolve(window.ForgeSample);if(sampleP)return sampleP;
 return sampleP=new Promise((res,rej)=>{const s=document.createElement('script');s.src=ROOT+'Forge/sample.js?v='+SAMPLE_V;s.onload=()=>window.ForgeSample?res(window.ForgeSample):rej(new Error('The sample didn’t load'));s.onerror=()=>{sampleP=null;rej(new Error('The sample didn’t load'))};document.head.appendChild(s)})}
const sampleWork=()=>works().find(w=>w.sample)||null;
async function createSample(){const S=await loadSample();return S.create(window.Suite)}
/* the diagrams, boards and solutions in a project that are still on this device */
function workItems(id){const w=work(id);if(!w)return null;const dd=(readLS(DDK)||{}).projects||{},pc=(readLS(PCK)||{}).boards||{},ix=load();
 const pick=(a,src)=>w.items.filter(x=>x.a===a&&src[x.id]).map(x=>src[x.id]);
 return{work:w,diagrams:pick('dd',dd),boards:pick('pc',pc),sols:pick('sol',ix.sols)}}
/* plans in Project Planner that belong to a project (each plan records its project as work) */
const plansFor=id=>Object.values((readLS(PPK)||{}).plans||{}).filter(p=>p&&p.work===id).sort((a,b)=>(b.updated||0)-(a.updated||0));
/* requirement sets in Requirements that belong to a project (each set records its project as work) */
const reqsFor=id=>Object.values((readLS(RQK)||{}).sets||{}).filter(p=>p&&p.work===id).sort((a,b)=>(b.updated||0)-(a.updated||0));
const otherItems=app=>{const st=readLS(app==='dd'?DDK:PCK)||{};return Object.values((app==='dd'?st.projects:st.boards)||{}).filter(x=>!x.training&&!x.sample).sort((a,b)=>(b.updated||0)-(a.updated||0))};

/* ---------- the solution chip in each app's header ---------- */
let chipGet=null;
function chip(app,get){chipGet={app,get};const st=document.createElement('style');
 st.textContent=`.suite-ch[hidden]{display:none}.suite-ch{max-width:240px;font-weight:500}.suite-ch span{overflow:hidden;text-overflow:ellipsis}.suite-ch svg{flex:none}.suite-ch.none{color:var(--muted);border-style:dashed;font-weight:400}.suite-ch.none span{display:none}
.suite-m h4{margin:8px 10px 2px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}.suite-m button.suite-it{display:flex;width:100%;gap:8px;align-items:center;padding:7px 10px;border:0;background:none;border-radius:6px;color:var(--ink);font:13.5px var(--ui);text-align:left;cursor:pointer}
.suite-m button.suite-it:hover{background:var(--soft)}.suite-m button.suite-it small{margin-left:auto;color:var(--muted);font-size:12px}.suite-m .sb{max-height:60vh;overflow:auto}
.suite-cm{max-width:340px}.suite-cm [hidden]{display:none!important}.suite-cm button span{overflow:hidden;text-overflow:ellipsis}.suite-cm .hd{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.suite-cm button.cur{background:var(--accent-soft)}
.suite-cm .suite-nw button:hover{background:var(--accent);filter:brightness(1.08)}.suite-nw[hidden]{display:none}.suite-nw{display:flex;gap:6px;padding:4px}.suite-nw input{flex:1;height:30px;border:1px solid var(--line);border-radius:6px;padding:0 8px;background:var(--panel);color:var(--ink);font:13px var(--ui)}.suite-cm .suite-nw button{width:auto;justify-content:center;height:30px;padding:0 12px;border:0;border-radius:6px;background:var(--accent);color:#fff;font:600 13px var(--ui);cursor:pointer}
@media (max-width:700px){.suite-ch span{display:none}}`;document.head.appendChild(st);
 const pb=document.querySelector('header.top .pbtn');if(!pb)return;const b=document.createElement('button');b.type='button';b.className='btn suite-ch';b.id='suite-ch';b.setAttribute('aria-haspopup','true');pb.after(b);
 b.addEventListener('click',e=>{e.stopPropagation();chipMenu(b)});refreshChip();on(refreshChip)}
/* A diagram or board can be in several projects and link to solutions. A plan or requirement set names
   one project in its own code, so its app passes that project's name as c.work and c.set(name) to change it. */
const KIND1={dd:'diagram',pc:'board',pp:'plan',rq:'requirement set'};
const chipWorks=(app,c)=>c.set?works().filter(w=>c.work&&lc(w.name)===lc(c.work)):worksFor(app,c.id);
function refreshChip(){const b=document.getElementById('suite-ch');if(!b||!chipGet)return;const c=chipGet.get();if(!c){b.hidden=true;return}b.hidden=false;
 const ws=chipWorks(chipGet.app,c),ss=c.set?[]:solsFor(chipGet.app,c.id,c.implicit);const me=KIND1[chipGet.app];
 const ico=ws.length?'<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M1.8 4.2c0-.7.5-1.2 1.2-1.2h3l1.4 1.6H13c.7 0 1.2.5 1.2 1.2v6.4c0 .7-.5 1.2-1.2 1.2H3c-.7 0-1.2-.5-1.2-1.2z"/></svg>':'<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M6.5 9.5l3-3M7 4.5l1.2-1.2a2.8 2.8 0 014 4L11 8.5M9 11.5l-1.2 1.2a2.8 2.8 0 01-4-4L5 7.5"/></svg>';
 const names=[...ws.map(w=>w.name),...ss.map(s=>s.name)];
 b.classList.toggle('none',!names.length);b.innerHTML=ico+`<span>${names.length?esc(names[0])+(names.length>1?` +${names.length-1}`:''):'Add to a project'}</span> ▾`;
 b.title=names.length?[ws.length?'In '+ws.map(w=>w.name).join(', '):'',ss.length?'Linked to '+ss.map(s=>s.name).join(', '):''].filter(Boolean).join(' · '):`Group this ${me} with other work in a project, or link it to a solution`}
let chM=null;function closeChip(){if(chM){chM.remove();chM=null}}
document.addEventListener('click',e=>{if(chM&&!chM.contains(e.target))closeChip()});document.addEventListener('keydown',e=>{if(e.key==='Escape')closeChip()});
function chipMenu(btn){if(chM&&chM.isConnected&&!chM.hidden){closeChip();return}closeChip();const app=chipGet.app,c=chipGet.get();if(!c)return;const oth=app==='dd'?'pc':'dd',me=KIND1[app],them=KIND1[oth];
 const ws=chipWorks(app,c),restW=works().filter(w=>!ws.some(x=>x.id===w.id));
 const ss=c.set?[]:solsFor(app,c.id,c.implicit),rest=c.set?[]:list().filter(s=>!ss.some(x=>x.key===s.key));const acts=[];const A=fn=>{acts.push(fn);return acts.length-1};
 const it=(fn,label,meta,cls)=>`<button type="button" data-i="${A(fn)}"${cls?` class="${cls}"`:''}><span>${label}</span>${meta?`<small>${meta}</small>`:''}</button>`;
 const parts=[];
 for(const w of ws){const W=workItems(w.id);let h=`<div class="hd">Project · ${esc(w.name)}</div>`;
  for(const x of W.diagrams)h+=app==='dd'&&x.id===c.id?it(()=>{},esc(x.name),'this diagram','cur'):it(()=>go('dd',{work:w.id,project:x.id}),esc(x.name),'diagram');
  for(const x of W.boards)h+=app==='pc'&&x.id===c.id?it(()=>{},esc(x.name),'this board','cur'):it(()=>go('pc',{work:w.id,board:x.id}),esc(x.name),'board');
  for(const x of plansFor(w.id))h+=app==='pp'&&x.id===c.id?it(()=>{},esc(x.name),'this plan','cur'):it(()=>go('pp',{plan:x.id}),esc(x.name),'plan');
  for(const x of reqsFor(w.id))h+=app==='rq'&&x.id===c.id?it(()=>{},esc(x.name),'this set','cur'):it(()=>go('rq',{set:x.id}),esc(x.name),'requirements');
  for(const x of W.sols)h+=it(()=>{location.href=url('hub',{sol:x.key})},esc(x.name),'solution');
  for(const k of c.set?['dd','pc']:[oth])h+=it(()=>go(k,{work:w.id,new:1}),`New ${KIND1[k]} in this project`);
  h+=it(()=>{location.href=url('hub',{work:w.id})},'Open project in Forge')+it(()=>c.set?c.set(null):removeFromWork(w.id,app,c.id),`Take this ${me} out`);parts.push(h)}
 for(const s of ss){const L=linked(s.key);const cp=oth==='dd'?L.diagrams:L.boards;let h=`<div class="hd">Solution · ${esc(s.name)}</div>`;
  for(const x of cp)h+=it(()=>go(oth,{suite:s.key,[oth==='dd'?'project':'board']:x.id}),esc(x.name),them);
  if(!cp.length)h+=it(()=>go(oth,{suite:s.key,[oth==='dd'?'reimport':'newboard']:1,open:1}),`New ${them} from this solution`);
  h+=it(()=>{location.href=url('hub',{sol:s.key})},'Open in Forge')+(!s.apps||s.apps.length?it(()=>go('aa',{suite:s.key}),'Apps in App Atlas'):'')+it(()=>unlink(s.key,app,c.id),`Unlink this ${me}`);parts.push(h)}
 parts.push(`<div class="hd">${ws.length?(c.set?'Move to another project':'Also add to a project'):'Add this '+me+' to a project'}</div>`+restW.map(w=>it(()=>c.set?c.set(w.name):addToWork(w.id,app,c.id),esc(w.name))).join('')+
  `<button type="button" data-new="1"><span>New project…</span></button><form class="suite-nw" hidden><input aria-label="Project name" placeholder="Project name" maxlength="80"><button type="submit">Create</button></form>`);
 if(rest.length)parts.push(`<div class="hd">${ss.length?'Also link to a solution':'Link to a solution'}</div>`+rest.map(s=>it(()=>link(s.key,app,c.id),esc(s.name))).join(''));
 chM=document.createElement('div');chM.className='menu suite-cm';chM.setAttribute('role','menu');chM.innerHTML=parts.join('<div class="sep"></div>');document.body.appendChild(chM);
 const r=btn.getBoundingClientRect();chM.style.top=(r.bottom+6)+'px';chM.style.left=Math.max(8,Math.min(r.left,innerWidth-chM.offsetWidth-8))+'px';
 const fm=chM.querySelector('.suite-nw');
 fm.addEventListener('submit',e=>{e.preventDefault();const n=fm.querySelector('input').value.trim();if(!n)return;closeChip();try{if(c.set){createWork(n,'');c.set(n)}else createWork(n,'',[{a:app,id:c.id}])}catch(err){console.warn(err)}});
 chM.addEventListener('click',e=>{const nb=e.target.closest('[data-new]');if(nb){nb.hidden=true;fm.hidden=false;const i=fm.querySelector('input');i.value=c.name||'';i.select();return}
  const b=e.target.closest('[data-i]');if(!b)return;const f=acts[+b.dataset.i];closeChip();f()})}

let pcP=null;
function pcdb(){if(pcP)return pcP;return pcP=new Promise((res,rej)=>{try{const r=indexedDB.open('pcanvas',1);r.onupgradeneeded=()=>r.result.createObjectStore('sol');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}})}
async function pcIDB(mode,fn){const d=await pcdb();return new Promise((res,rej)=>{const t=d.transaction('sol',mode);const rq=fn(t.objectStore('sol'));t.oncomplete=()=>res(rq&&rq.result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)})}
function b64(buf){const u=new Uint8Array(buf);let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s)}
function unb64(s){const b=atob(s);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u.buffer}

/* A backup holds the solution zips and index, the diagrams and boards made from them, and the flow
   definitions Process Canvas keeps for mapping. keys = suite keys, or null for everything. */
async function backup(keys,workIds){const all=!keys&&!workIds;const ix=load();
 const W=Object.values(ix.work||{}).filter(w=>all||(workIds||[]).includes(w.id));
 const inW=(a,id)=>W.some(w=>w.items.some(x=>x.a===a&&x.id===id));
 keys=all?Object.keys(ix.sols):[...new Set([...(keys||[]),...W.flatMap(w=>w.items.filter(x=>x.a==='sol').map(x=>x.id))])];
 const dd=readLS(DDK)||{},pc=readLS(PCK)||{};
 const want=(app,id,imp)=>keys.some(k=>isLinked(app,id,k,imp(k)));
 const diagrams=Object.values(dd.projects||{}).filter(p=>!p.training&&!p.sample&&(all||inW('dd',p.id)||want('dd',p.id,k=>p.suite===k)));
 const boards=Object.values(pc.boards||{}).filter(b=>!b.training&&(all||inW('pc',b.id)||want('pc',b.id,k=>(b.sols||[]).some(s=>ownsSol(s,k)))));
 const sols=[];for(const k of keys){const s=ix.sols[k];if(!s)continue;let z=null;try{z=await getZip(k)}catch(e){}sols.push({index:s,zip:z&&z.buf?{name:z.name,data:b64(z.buf)}:null})}
 const flowDefs={};for(const b of boards)for(const s of b.sols||[]){if(!s||!s.key||flowDefs[s.key])continue;try{const d=await pcIDB('readonly',st=>st.get(s.key));if(d)flowDefs[s.key]=d}catch(e){}}
 const links={};for(const k of keys)if(ix.links&&ix.links[k])links[k]=ix.links[k];
 const aa=readLS(AAK)||{};const appReviews={};for(const k of keys)if(aa.reviews&&aa.reviews[k])appReviews[k]=aa.reviews[k];
 const work={};for(const w of W)work[w.id]=w;
 const plans=Object.values((readLS(PPK)||{}).plans||{}).filter(p=>p&&(all||W.some(w=>w.id===p.work)));
 const reqSets=Object.values((readLS(RQK)||{}).sets||{}).filter(p=>p&&(all||W.some(w=>w.id===p.work)));
 return{kind:'forge-suite-backup',v:1,when:Date.now(),sols,diagrams,boards,flowDefs,links,appReviews,work,plans,reqSets}}

/* Merges a backup into this device. A diagram or board that's newer here is kept. One that isn't here
   at all comes back with today's date, so a sign-in doesn't treat it as deleted. */
async function restore(j){if(!j||j.kind!=='forge-suite-backup')throw new Error('That isn’t a suite backup file');
 const out={sols:0,diagrams:0,boards:0,works:0,kept:0};const now=Date.now();
 for(const x of j.sols||[]){if(!x||!x.index)continue;let done=false;
  if(x.zip&&x.zip.data){const buf=unb64(x.zip.data);try{await indexZip(buf,x.zip.name);done=true}catch(e){try{await putZip(x.index.key,{name:x.zip.name,when:x.index.when,buf})}catch(e2){}}}
  if(!done){const ix=load();ix.sols[x.index.key]=x.index;if(!save(ix))throw new Error('This browser’s storage is full');}out.sols++}
 const merge=(k,listKey,items)=>{const st=readLS(k)||{};st[listKey]=st[listKey]||{};st.deleted=st.deleted||{};let first=null;
  for(const it of items||[]){if(!it||!it.id)continue;const l=st[listKey][it.id];
   if(l&&(l.updated||0)>(it.updated||0)){out.kept++;continue}
   st[listKey][it.id]=l?it:{...it,updated:now};delete st.deleted[it.id];first=first||it.id;out[listKey==='projects'?'diagrams':'boards']++}
  if((!st.cur||!st[listKey][st.cur])&&first)st.cur=first;
  try{localStorage.setItem(k,JSON.stringify(st))}catch(e){throw new Error('This browser’s storage is full, so not everything could be restored')}};
 merge(DDK,'projects',j.diagrams);merge(PCK,'boards',j.boards);
 if(j.plans&&j.plans.length){const st=readLS(PPK)||{};st.plans=st.plans||{};for(const p of j.plans){if(!p||!p.id)continue;const l=st.plans[p.id];if(l&&(l.updated||0)>(p.updated||0)){out.kept++;continue}st.plans[p.id]=l?p:{...p,updated:now};if(st.deleted)delete st.deleted[p.id];out.plans=(out.plans||0)+1}if(!st.cur||!st.plans[st.cur])st.cur=Object.keys(st.plans)[0];try{localStorage.setItem(PPK,JSON.stringify(st))}catch(e){}}
 if(j.reqSets&&j.reqSets.length){const st=readLS(RQK)||{};st.sets=st.sets||{};for(const p of j.reqSets){if(!p||!p.id)continue;const l=st.sets[p.id];if(l&&(l.updated||0)>(p.updated||0)){out.kept++;continue}st.sets[p.id]=l?p:{...p,updated:now};if(st.deleted)delete st.deleted[p.id];out.reqSets=(out.reqSets||0)+1}if(!st.cur||!st.sets[st.cur])st.cur=Object.keys(st.sets)[0];try{localStorage.setItem(RQK,JSON.stringify(st))}catch(e){}}
 if(j.appReviews){const aa=readLS(AAK)||{};aa.reviews=aa.reviews||{};for(const [k,r] of Object.entries(j.appReviews)){const l=aa.reviews[k];if(!l||(l.updated||0)<(r.updated||0))aa.reviews[k]=r}try{localStorage.setItem(AAK,JSON.stringify(aa))}catch(e){}}
 {const ix=load();for(const [k,L] of Object.entries(j.links||{})){if(!ix.sols[k])continue;const M=linkSet(ix,k);for(const a of ['dd','pc','xdd','xpc'])for(const id of L[a]||[])if(!M[a].includes(id))M[a].push(id)}
  ix.work=ix.work||{};for(const [id,w] of Object.entries(j.work||{})){if(!w||!Array.isArray(w.items))continue;const l=ix.work[id];if(l&&(l.updated||0)>(w.updated||0)){out.kept++;continue}ix.work[id]=w;out.works=(out.works||0)+1}save(ix)}
 for(const [k,d] of Object.entries(j.flowDefs||{})){try{await pcIDB('readwrite',st=>st.put(d,k))}catch(e){}}
 emit();return out}

/* ---------- images: one way to export pictures in every app ----------
   Each app draws an SVG string; these turn it into a PNG or SVG file, copy it as a picture, or zip many.
   The PNG/SVG choice is shared by all apps (localStorage forge.imgfmt) and shown by a switch in each
   Export menu: put <span class="fx-imgsw"></span> in a menu heading and <small class="fx-ext"></small>
   on each image item (it reads .png or .svg). Ctrl+Shift+C copies the app's current picture. */
const IMGK='forge.imgfmt';
function imgFmt(){try{return localStorage.getItem(IMGK)==='svg'?'svg':'png'}catch(e){return'png'}}
function setImgFmt(f){f=f==='svg'?'svg':'png';try{localStorage.setItem(IMGK,f)}catch(e){}document.documentElement.dataset.fxImg=f}
function svgSize(svg){const tag=(/<svg\b[^>]*>/.exec(svg)||[''])[0],n=k=>{const m=new RegExp('\\s'+k+'="([\\d.]+)').exec(tag);return m?+m[1]:0};
 let w=n('width'),h=n('height');if(!w||!h){const v=/viewBox="[\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)"/.exec(tag);if(v){w=w||+v[1];h=h||+v[2]}}return{w:w||800,h:h||600}}
async function toPng(svg){const {w,h}=svgSize(svg),img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);await img.decode();
 const k=Math.min(2,Math.sqrt(1.4e8/(w*h)),16000/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
 const g=c.getContext('2d');g.scale(k,k);g.drawImage(img,0,0,w,h);return new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(new Error('Couldn’t draw the image')),'image/png'))}
async function imageFile(svg,fmt){return(fmt||imgFmt())==='svg'?new Blob([svg],{type:'image/svg+xml'}):toPng(svg)}
async function copyImage(svg){if(!navigator.clipboard||!window.ClipboardItem)throw new Error('This browser can’t copy pictures. Save the image instead.');
 await navigator.clipboard.write([new ClipboardItem({'image/png':toPng(svg)})])}
/* a small zip writer (stored, no compression); entries are [name, string | Uint8Array | ArrayBuffer | Blob] */
const CRCT=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(u){let c=0xFFFFFFFF;for(const b of u)c=CRCT[(c^b)&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0}
async function writeZip(files){const enc=new TextEncoder(),parts=[],cd=[];let off=0;
 for(const [name,data] of files){const d=data instanceof Uint8Array?data:data instanceof ArrayBuffer?new Uint8Array(data):data instanceof Blob?new Uint8Array(await data.arrayBuffer()):enc.encode(String(data??''));
  const n=enc.encode(name),crc=crc32(d),h=new DataView(new ArrayBuffer(30));
  h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint32(14,crc,true);h.setUint32(18,d.length,true);h.setUint32(22,d.length,true);h.setUint16(26,n.length,true);
  parts.push(h,n,d);const c=new DataView(new ArrayBuffer(46));c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint32(16,crc,true);c.setUint32(20,d.length,true);c.setUint32(24,d.length,true);c.setUint16(28,n.length,true);c.setUint32(42,off,true);cd.push(c,n);off+=30+n.length+d.length}
 const size=cd.reduce((s,x)=>s+x.byteLength,0),e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,size,true);e.setUint32(16,off,true);
 return new Blob([...parts,...cd,e],{type:'application/zip'})}
/* many pictures in one zip: list of {name (no extension), svg}; repeated names get " 2", " 3" */
async function imagesZip(list,fmt){fmt=fmt||imgFmt();const seen={},files=[];
 for(const {name,svg} of list){if(!svg)continue;let n=String(name||'image');seen[n]=(seen[n]||0)+1;if(seen[n]>1)n+=' '+seen[n];files.push([n+'.'+fmt,await imageFile(svg,fmt)])}
 return files.length?writeZip(files):null}
function imgSetup(){if(document.getElementById('fx-img-css'))return;const st=document.createElement('style');st.id='fx-img-css';
 st.textContent=`.fx-imgsw{display:inline-flex;margin-left:auto;border:1px solid var(--line,#e1dfdd);border-radius:6px;overflow:hidden;vertical-align:middle}
.hd:has(.fx-imgsw){display:flex;align-items:center;gap:8px}
.fx-imgsw button{all:unset;box-sizing:border-box;font:600 11px/1 var(--mono,ui-monospace,monospace);padding:4px 8px;cursor:pointer;color:var(--muted,#605e5c)}
.fx-imgsw button:hover{background:var(--soft,#f3f2f1)}
html:not([data-fx-img=svg]) .fx-imgsw [data-imgfmt=png],html[data-fx-img=svg] .fx-imgsw [data-imgfmt=svg]{background:var(--accent,#0f6cbd);color:#fff}
.fx-ext::after{content:".png"}html[data-fx-img=svg] .fx-ext::after{content:".svg"}`;
 document.head.appendChild(st);document.documentElement.dataset.fxImg=imgFmt();
 const fill=()=>document.querySelectorAll('.fx-imgsw:empty').forEach(x=>{x.setAttribute('role','group');x.setAttribute('aria-label','Image format');x.innerHTML='<button type="button" data-imgfmt="png" title="Save pictures as PNG">PNG</button><button type="button" data-imgfmt="svg" title="Save pictures as SVG (vector, sharp at any size)">SVG</button>'});
 fill();document.addEventListener('DOMContentLoaded',fill);
 document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-imgfmt]');if(!b)return;e.preventDefault();e.stopPropagation();setImgFmt(b.dataset.imgfmt)},true)}
/* Ctrl+Shift+C (Cmd on a Mac) outside text boxes: fn() copies the app's current picture */
function imgKey(fn){document.addEventListener('keydown',e=>{if(!(e.ctrlKey||e.metaKey)||!e.shiftKey||e.altKey||e.key.toLowerCase()!=='c')return;const t=e.target;if(t&&(t.isContentEditable||/INPUT|TEXTAREA|SELECT/.test(t.tagName)))return;e.preventDefault();e.stopPropagation();fn()},true)}
const IMG={fmt:imgFmt,setFmt:setImgFmt,toPng,file:imageFile,copy:copyImage,zip:imagesZip,setup:imgSetup,key:imgKey,size:svgSize};
try{imgSetup()}catch(e){}

/* ---------- drawing only what changed ----------
   Suite.patch(el, [[key, html], …]) makes el hold one element per pair, in order, and only touches the ones whose
   html is new, so selecting or typing doesn't rebuild a whole canvas. Works for HTML and SVG containers.
   patch.stale(el, key) after changing an element by hand (dragging it, editing it), so it's drawn again next time.
   patch.set(el, key, html) redraws one now. patch.node(el, key) finds one. patch.html(el, html) is for small layers. */
const PATCH=(()=>{const make=(el,h)=>{const s=el.namespaceURI&&/svg$/.test(el.namespaceURI)?document.createElementNS(el.namespaceURI,'g'):document.createElement('div');s.innerHTML=h;return s.firstChild};
 function patch(el,list){const old=el._pt||new Map(),now=new Map();let same=0;for(const [k,h] of list){const o=old.get(k);if(o&&o.h===h)same++}
  if(el.childNodes.length!==old.size||same<list.length*.4){el.innerHTML=list.map(x=>x[1]).join('');let n=el.firstChild;for(const [k,h] of list){now.set(k,{h,n});n=n&&n.nextSibling}el._pt=now;return}
  let ref=el.firstChild;for(const [k,h] of list){let o=old.get(k);if(o)old.delete(k);if(!o||o.h!==h){const n=make(el,h);if(o){if(ref===o.n)ref=o.n.nextSibling;o.n.remove()}o={h,n}}
   now.set(k,o);if(o.n===ref)ref=ref.nextSibling;else el.insertBefore(o.n,ref)}
  for(const o of old.values())o.n.remove();el._pt=now}
 patch.stale=(el,k)=>{const o=el._pt&&el._pt.get(k);if(o)o.h=null};
 patch.node=(el,k)=>{const o=el._pt&&el._pt.get(k);return o&&o.n&&o.n.parentNode===el?o.n:null};
 patch.set=(el,k,h)=>{const o=el._pt&&el._pt.get(k);if(!o)return;const n=make(el,h);o.n.replaceWith(n);o.n=n;o.h=h};
 patch.html=(el,h)=>{if(el._ph!==h){el.innerHTML=h;el._ph=h}};
 return patch})();
/* Wheel zoom, shared so every canvas zooms the same. A mouse wheel notch (line/page mode, or a
   whole ~100px step with no sideways part) zooms 5%, so the wheel gives fine control; trackpad pinch
   (Ctrl + small deltas) and smooth scrolling stay continuous. Returns the factor to multiply zoom by. */
function wheelZoom(e,el){const u=e.deltaMode===1?100/3:e.deltaMode===2?((el&&el.clientHeight)||800):1,dy=e.deltaY*u;if(!dy)return 1;
 if(e.deltaMode!==0||(Math.abs(e.deltaY)>=50&&!e.deltaX)){const n=Math.max(-3,Math.min(3,dy/100));return Math.pow(1.05,-n)}
 return Math.max(.8,Math.min(1.25,Math.exp(-dy*(e.ctrlKey||e.metaKey?.008:.002))))}

/* Canvas navigation, shared so every canvas answers the mouse, scroll wheel and trackpad the way
   Process Canvas does:
   - wheel / two-finger swipe: "Swipe to Zoom" (default) zooms at the pointer, Shift+scroll or a
     sideways swipe moves; "Swipe to Pan" moves. Ctrl/Cmd+scroll and pinch always zoom.
     The choice is one device setting for every app (localStorage forge.swipe).
   - drag with the middle or right button, or hold Space and drag, moves (a right click that doesn't
     move still reaches the app; the browser's own menu never opens on the canvas).
   - two fingers on a touch screen pinch-zoom, Safari trackpad pinch zooms.
   attach(el,{zoom(f,clientX,clientY), pan(dx,dy), end(), skip(e), cancel(), pinch:true, buttons:true})
   wires an element; apps with their own pointer code can use wheel(), space() and the swipe calls. */
const NAV=(()=>{const K='forge.swipe';let mode='zoom';
 try{mode=localStorage.getItem(K)||localStorage.getItem('pcanvas.swipe')||'zoom'}catch(e){}
 if(mode!=='pan')mode='zoom';
 const subs=new Set();
 const mark=()=>document.querySelectorAll('[data-act=swipe][data-v]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===mode)));
 function setSwipe(v){mode=v==='pan'?'pan':'zoom';try{localStorage.setItem(K,mode)}catch(e){}mark();subs.forEach(f=>{try{f(mode)}catch(e){}})}
 addEventListener('storage',e=>{if(e.key===K&&e.newValue&&e.newValue!==mode){mode=e.newValue==='pan'?'pan':'zoom';mark();subs.forEach(f=>{try{f(mode)}catch(_){}})}});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mark);else setTimeout(mark,0);
 const swipeTip=()=>mode==='zoom'?'Swipe or scroll now zooms. Hold Shift, or swipe sideways, to move.':'Swipe or scroll now moves around. Pinch or hold Ctrl to zoom.';
 /* Space held = hand. Ignored while typing; the class fx-space on <html> shows a grab cursor. */
 let sp=false;const typing=t=>t&&(t.isContentEditable||/INPUT|TEXTAREA|SELECT|BUTTON/.test(t.tagName));
 const setSp=v=>{sp=v;document.documentElement.classList.toggle('fx-space',v)};
 document.addEventListener('keydown',e=>{if(e.key!==' '||e.ctrlKey||e.metaKey||e.altKey||typing(e.target))return;if(!sp)setSp(true);if(document.documentElement.classList.contains('fx-nav'))e.preventDefault()},true);
 document.addEventListener('keyup',e=>{if(e.key===' '&&sp)setSp(false)},true);
 addEventListener('blur',()=>{if(sp)setSp(false)});
 /* One wheel event: o.zoom(factor,clientX,clientY) or o.pan(dx,dy) in screen pixels. */
 function wheel(e,el,o){e.preventDefault();const side=Math.abs(e.deltaX)>Math.abs(e.deltaY);
  if(e.ctrlKey||e.metaKey||(mode==='zoom'&&!e.shiftKey&&!side)){o.zoom(wheelZoom(e,el),e.clientX,e.clientY);return}
  const f=e.deltaMode===1?30:e.deltaMode===2?((el&&el.clientHeight)||800):1;
  o.pan(-(e.shiftKey&&!side?e.deltaY:e.deltaX)*f,-(e.shiftKey&&!side?0:e.deltaY)*f)}
 /* Safari sends trackpad pinch as gesture events, not Ctrl+wheel */
 function gesture(el,zoom){let g=null;el.addEventListener('gesturestart',e=>{e.preventDefault();g={s:1,x:e.clientX,y:e.clientY}});
  el.addEventListener('gesturechange',e=>{if(!g)return;e.preventDefault();const f=e.scale/g.s;g.s=e.scale;if(f>0&&isFinite(f))zoom(f,g.x,g.y)});
  el.addEventListener('gestureend',e=>{e.preventDefault();g=null})}
 function css(){if(document.getElementById('fx-nav-css'))return;const st=document.createElement('style');st.id='fx-nav-css';
  st.textContent='html.fx-space .fx-navel{cursor:grab}.fx-navel.fx-panning,.fx-navel.fx-panning *{cursor:grabbing!important}';(document.head||document.documentElement).appendChild(st)}
 function attach(el,o){document.documentElement.classList.add('fx-nav');el.classList.add('fx-navel');css();const skip=e=>o.skip&&o.skip(e);
  el.addEventListener('wheel',e=>{if(skip(e))return;wheel(e,el,o)},{passive:false});
  gesture(el,(f,x,y)=>o.zoom(f,x,y));
  let d=null,eatMenu=false;const tp=new Map();
  el.addEventListener('pointerdown',e=>{if(skip(e))return;
   if(o.pinch!==false&&e.pointerType==='touch'){tp.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(tp.size===2){const[a,b]=[...tp.values()];o.cancel&&o.cancel();d={pinch:true,dist:Math.hypot(a.x-b.x,a.y-b.y)||1,mx:(a.x+b.x)/2,my:(a.y+b.y)/2};e.stopImmediatePropagation();e.preventDefault();return}}
   if(o.buttons===false||e.pointerType==='touch')return;
   if(e.button===1||e.button===2||(e.button===0&&sp)){e.stopImmediatePropagation();e.preventDefault();o.cancel&&o.cancel();
    d={sx:e.clientX,sy:e.clientY,lx:e.clientX,ly:e.clientY,moved:false,b:e.button};try{el.setPointerCapture(e.pointerId)}catch(_){}el.classList.add('fx-panning')}},true);
  el.addEventListener('pointermove',e=>{if(tp.has(e.pointerId))tp.set(e.pointerId,{x:e.clientX,y:e.clientY});if(!d)return;e.stopImmediatePropagation();
   if(d.pinch){if(tp.size<2)return;const[a,b]=[...tp.values()],dist=Math.hypot(a.x-b.x,a.y-b.y)||1,mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
    o.pan(mx-d.mx,my-d.my);o.zoom(dist/d.dist,mx,my);d.dist=dist;d.mx=mx;d.my=my;return}
   if(!d.moved&&Math.hypot(e.clientX-d.sx,e.clientY-d.sy)<4)return;d.moved=true;o.pan(e.clientX-d.lx,e.clientY-d.ly);d.lx=e.clientX;d.ly=e.clientY},true);
  const up=e=>{tp.delete(e.pointerId);if(!d)return;e.stopImmediatePropagation();if(d.pinch){if(tp.size)return;d=null;o.end&&o.end();return}
   if(d.b===2&&!d.moved&&o.rightClick)o.rightClick(e);d=null;el.classList.remove('fx-panning');o.end&&o.end()};
  el.addEventListener('pointerup',up,true);el.addEventListener('pointercancel',up,true);
  el.addEventListener('contextmenu',e=>{if(!skip(e)&&!e.target.closest('input,textarea,[contenteditable=true]'))e.preventDefault()});
  el.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault()})}
 /* For views that scroll natively (a timeline): middle/right/Space+drag scrolls, Ctrl/Cmd+scroll and
    pinch call o.zoom(factor,clientX,clientY); plain scroll stays the browser's own. */
 function scroller(el,o){document.documentElement.classList.add('fx-nav');el.classList.add('fx-navel');css();const skip=e=>o.skip&&o.skip(e);
  el.addEventListener('wheel',e=>{if(skip(e)||!(e.ctrlKey||e.metaKey))return;e.preventDefault();o.zoom(wheelZoom(e,el),e.clientX,e.clientY)},{passive:false});
  gesture(el,(f,x,y)=>o.zoom(f,x,y));let d=null,eat=false;
  el.addEventListener('pointerdown',e=>{if(skip(e)||e.pointerType==='touch')return;if(!(e.button===1||e.button===2||(e.button===0&&sp)))return;
   e.stopImmediatePropagation();e.preventDefault();d={sx:e.clientX,sy:e.clientY,l:el.scrollLeft,t:el.scrollTop,moved:false};try{el.setPointerCapture(e.pointerId)}catch(_){}el.classList.add('fx-panning')},true);
  el.addEventListener('pointermove',e=>{if(!d)return;e.stopImmediatePropagation();const dx=e.clientX-d.sx,dy=e.clientY-d.sy;if(!d.moved&&Math.hypot(dx,dy)<4)return;d.moved=true;el.scrollLeft=d.l-dx;el.scrollTop=d.t-dy},true);
  const up=e=>{if(!d)return;e.stopImmediatePropagation();eat=d.moved;d=null;el.classList.remove('fx-panning');setTimeout(()=>eat=false,400)};
  el.addEventListener('pointerup',up,true);el.addEventListener('pointercancel',up,true);
  el.addEventListener('contextmenu',e=>{if(eat){e.preventDefault();eat=false}});el.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault()})}
 return{attach,scroller,wheel,gesture,space:()=>sp,swipe:()=>mode,setSwipe,swipeTip,onSwipe:f=>{subs.add(f);return()=>subs.delete(f)}}})();

/* Ctrl+drag alignment, shared by every app with blocks you can drag (like PowerPoint's smart guides).
   Boxes are {x,y,w,h} in the app's own world units. While Ctrl (or Cmd) is held, snap() returns the
   smallest shift (within thr units) that lines one of the moving box's edges or centre up with another
   block's edge or centre; guides() lists what it lines up with, for the app to draw in ALIGN.color.
   to picks which lines of the other blocks count (default edges and centre).
   ex/ey pick which of the moving box's lines may snap (0 left/top, .5 centre, 1 right/bottom):
   all three for a move, just the dragged edge for a resize, [] to lock an axis.
   onKey(fn) calls fn(down) when Ctrl/Cmd is pressed or let go, so a drag in progress can redraw at once. */
const ALIGN={color:'#e3008c',
 key:e=>!!(e&&(e.ctrlKey||e.metaKey)),
 snap(b,cs,{thr=7,ex=[0,.5,1],ey=[0,.5,1],to=[0,.5,1]}={}){
  const best=(ax,fs)=>{let d=null;if(!fs.length)return 0;const lo=b[ax],sz=ax==='x'?b.w:b.h;
   for(const f of fs){const m=lo+f*sz;for(const c of cs){const cl=c[ax],cz=ax==='x'?c.w:c.h;for(const g of to){const v=cl+g*cz-m;if(Math.abs(v)<=thr&&(d===null||Math.abs(v)<Math.abs(d)))d=v}}}return d||0};
  return{dx:best('x',ex),dy:best('y',ey)}},
 guides(b,cs,{ex=[0,.5,1],ey=[0,.5,1],to=[0,.5,1],eps=.6}={}){const V=new Map(),H=new Map();
  for(const c of cs){
   for(const f of ex){const v=b.x+f*b.w;for(const g of to)if(Math.abs(c.x+g*c.w-v)<eps){const r=V.get(v)||[b.y,b.y+b.h];V.set(v,[Math.min(r[0],c.y),Math.max(r[1],c.y+c.h)])}}
   for(const f of ey){const v=b.y+f*b.h;for(const g of to)if(Math.abs(c.y+g*c.h-v)<eps){const r=H.get(v)||[b.x,b.x+b.w];H.set(v,[Math.min(r[0],c.x),Math.max(r[1],c.x+c.w)])}}}
  return{v:[...V].map(([x,[y1,y2]])=>({x,y1,y2})),h:[...H].map(([y,[x1,x2]])=>({y,x1,x2}))}},
 onKey(fn){const h=e=>{if(e.key==='Control'||e.key==='Meta')fn(e.type==='keydown')};document.addEventListener('keydown',h,true);document.addEventListener('keyup',h,true);window.addEventListener('blur',()=>fn(false))}};

/* ---------- dockable panes (Suite.dock) ----------
   Drag a pane by the grip in its header (or the header's empty space) to float it anywhere,
   or drop it near an edge to snap it to the left, right, top or bottom. Click the grip for a menu.
   Suite.dock({app,host,canvas,panes:[{id,el,home,head,label}],hide:[els],shift(dx,dy)})
   - host: the element the panes sit in (it gets position:relative); canvas: the rest of the page.
   - home: where the app puts the pane itself ('left','right' or 'float'). While every pane is home,
     the app's own layout runs untouched; otherwise the panes and canvas are placed here.
   - head: selector of the pane's header (looked up again whenever the pane redraws).
   - hide: the app's own resize grips, hidden while the panes are placed here (they get their own).
   - shift(dx,dy) is called when the canvas moves on screen, so a board can stay where it was.
   Returns {layout(),side(id),reset()}. Saved per app in localStorage forge.dock.<app>. */
const DOCK_MIN=900;
function dockCss(){if(document.getElementById('fx-dk-css'))return;const st=document.createElement('style');st.id='fx-dk-css';
 st.textContent=`.fx-dk-h.fx-dk-h{flex:none;width:22px;min-width:22px;height:26px;align-self:center;border:0;background:none;color:var(--muted,#888);cursor:grab;border-radius:5px;display:inline-grid;place-items:center;padding:0;margin:0 2px 0 0;touch-action:none;opacity:.75;box-shadow:none}
.fx-dk-h:hover,.fx-dk-h:focus-visible{opacity:1;background:var(--soft,rgba(0,0,0,.06));color:var(--ink,inherit)}.fx-dk-h:active{cursor:grabbing}
.fx-dk-h.fb{position:absolute;left:4px;top:4px;z-index:3}
.fx-dk-z{position:absolute;z-index:60;pointer-events:none;background:color-mix(in srgb,var(--accent,#0f6cbd) 14%,transparent);border:2px solid var(--accent,#0f6cbd);border-radius:8px;box-sizing:border-box}
.fx-dk-z[hidden],.fx-dk-g[hidden]{display:none}
.fx-dk-g{position:absolute;z-index:45;touch-action:none;background:transparent}.fx-dk-g:hover,.fx-dk-g.on{background:color-mix(in srgb,var(--accent,#0f6cbd) 35%,transparent)}
.fx-dk-g.v{cursor:col-resize}.fx-dk-g.h{cursor:row-resize}.fx-dk-g.c{cursor:nwse-resize;background:linear-gradient(135deg,transparent 55%,var(--muted,#888) 55%,var(--muted,#888) 62%,transparent 62%,transparent 72%,var(--muted,#888) 72%,var(--muted,#888) 79%,transparent 79%);opacity:.6;z-index:46}
.fx-dk .fx-dk-hide{display:none!important}
[data-fx-dk]{box-sizing:border-box;border:0!important;box-shadow:none!important;margin:0!important;max-height:none!important;max-width:none!important}
[data-fx-dk=left]{border-right:1px solid var(--line,#ddd)!important}[data-fx-dk=right]{border-left:1px solid var(--line,#ddd)!important}
[data-fx-dk=top]{border-bottom:1px solid var(--line,#ddd)!important}[data-fx-dk=bottom]{border-top:1px solid var(--line,#ddd)!important}
[data-fx-dk=left].fx-dk-2,[data-fx-dk=right].fx-dk-2{border-top:1px solid var(--line,#ddd)!important}[data-fx-dk=top].fx-dk-2,[data-fx-dk=bottom].fx-dk-2{border-left:1px solid var(--line,#ddd)!important}
[data-fx-dk=float]{border:1px solid var(--line,#ddd)!important;border-radius:10px;box-shadow:0 14px 40px rgba(0,0,0,.24)!important;overflow:hidden;z-index:40!important}
.fx-dk-drag [data-fx-dk=float].fx-dk-mv{opacity:.92}.fx-dk-drag,.fx-dk-drag *{user-select:none!important}
.fx-dk-m{position:fixed;z-index:400;min-width:190px;background:var(--panel,#fff);color:var(--ink,inherit);border:1px solid var(--line,#ddd);border-radius:8px;box-shadow:0 10px 30px rgba(0,0,0,.18);padding:4px;font-size:13px}
.fx-dk-m .hd{padding:6px 10px 4px;font-size:12px;color:var(--muted,#888);font-weight:600}
.fx-dk-m button{display:flex;align-items:center;gap:10px;width:100%;border:0;background:none;padding:7px 10px;border-radius:6px;cursor:pointer;text-align:left;color:inherit;font:inherit}
.fx-dk-m button:hover,.fx-dk-m button:focus-visible{background:var(--soft,rgba(0,0,0,.06))}.fx-dk-m button.on{font-weight:600}.fx-dk-m button.on::after{content:'✓';margin-left:auto;color:var(--accent,#0f6cbd)}
.fx-dk-m .sep{height:1px;background:var(--line,#ddd);margin:4px 2px}.fx-dk-m svg{flex:none;color:var(--muted,#888)}
@media (max-width:${DOCK_MIN-1}px){.fx-dk-h{display:none}}`;
 document.head.appendChild(st)}
const DK_ICO={grip:'<svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true"><g fill="currentColor"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></g></svg>',
 pos:p=>{const r={left:'<rect x="2" y="2" width="5" height="12" rx="1" fill="currentColor"/>',right:'<rect x="9" y="2" width="5" height="12" rx="1" fill="currentColor"/>',top:'<rect x="2" y="2" width="12" height="5" rx="1" fill="currentColor"/>',bottom:'<rect x="2" y="9" width="12" height="5" rx="1" fill="currentColor"/>',float:'<rect x="5" y="5" width="7" height="6" rx="1" fill="currentColor"/>',home:'<path d="M3 8.5 8 4l5 4.5M5 7.5V13h6V7.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>'}[p];
  return `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">${p==='home'?'':'<rect x="1" y="1" width="14" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.2"/>'}${r}</svg>`}};
const DK_NAME={left:'Left',right:'Right',top:'Top',bottom:'Bottom',float:'Floating'};
function dock(o){dockCss();
 const host=o.host,canvas=o.canvas,panes=o.panes.filter(p=>p.el),KEY='forge.dock.'+o.app;
 let S={};try{S=JSON.parse(localStorage.getItem(KEY)||'{}')||{}}catch(_){}
 for(const p of panes){const s=S[p.id];if(!s||!['left','right','top','bottom','float'].includes(s.pos))S[p.id]={pos:p.home}}
 for(const el of o.hide||[])if(el)el.classList.add('fx-dk-hide');
 const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(_){}};
 const nat={};let drag=null,menu=null,active=false,lastCv=null;
 const zone=document.createElement('div');zone.className='fx-dk-z';zone.hidden=true;
 const grips={};
 const vis=p=>!p.el.hidden&&getComputedStyle(p.el).display!=='none';
 const home=p=>S[p.id].pos===p.home&&!(p.home==='float'&&S[p.id].fx!=null);
 const wantActive=()=>innerWidth>=DOCK_MIN&&(!!drag||panes.some(p=>!home(p)));
 const PROPS=['position','left','top','right','bottom','width','height','z-index','grid-column','grid-row'];
 const clear=el=>{for(const k of PROPS)el.style.removeProperty(k);el.removeAttribute('data-fx-dk');el.classList.remove('fx-dk-2','fx-dk-mv')};
 const place=(el,x,y,w,h)=>{const s=el.style;s.setProperty('position','absolute');s.setProperty('grid-column','auto');s.setProperty('grid-row','auto');s.setProperty('left',Math.round(x)+'px');s.setProperty('top',Math.round(y)+'px');s.setProperty('right','auto');s.setProperty('bottom','auto');s.setProperty('width',Math.max(0,Math.round(w))+'px');s.setProperty('height',Math.max(0,Math.round(h))+'px')};
 const clampN=(v,a,b)=>Math.max(a,Math.min(b,v));
 function grip(id,kind){const k=id+':'+kind;let g=grips[k];if(!g){g=grips[k]=document.createElement('div');g.className='fx-dk-g';g.dataset.k=k;g.setAttribute('role','separator');g.title='Drag to resize. Double-click to reset.';host.appendChild(g);
   g.addEventListener('pointerdown',e=>resizeStart(e,g));g.addEventListener('dblclick',()=>{const s=S[id];if(kind==='c'){delete s.fw;delete s.fh}else if(kind==='v')delete s.w;else delete s.h;for(const p of panes)if(p.id!==id&&S[p.id].pos===s.pos&&s.pos!=='float'){delete S[p.id].w;delete S[p.id].h}save();layout(true)})}
  g.className='fx-dk-g '+(kind==='c'?'c':kind);g.hidden=false;g._used=true;return g}
 function inject(p){const hd=p.head&&p.el.querySelector(p.head);const has=p.el.querySelector(':scope .fx-dk-h');
  if(has&&(!hd||has.parentNode===hd))return;if(has)has.remove();
  const b=document.createElement('button');b.type='button';b.className='fx-dk-h'+(hd?'':' fb');b.innerHTML=DK_ICO.grip;
  b.title=`Move the ${p.label.toLowerCase()} pane: drag to float it or drop it on an edge. Click for options.`;b.setAttribute('aria-label',`Move the ${p.label.toLowerCase()} pane`);b.setAttribute('aria-haspopup','menu');
  b.addEventListener('pointerdown',e=>dragStart(e,p,b));b.addEventListener('click',e=>{e.stopPropagation();if(b._dragged){b._dragged=false;return}openMenu(p,b)});
  if(hd)hd.insertBefore(b,hd.firstChild);else p.el.insertBefore(b,p.el.firstChild)}
 function layout(fire){
  for(const p of panes)inject(p);
  const on=wantActive();
  if(!on){if(active){for(const p of panes)clear(p.el);clear(canvas);host.classList.remove('fx-dk')}active=false;
   for(const g of Object.values(grips))g.hidden=true;
   for(const p of panes)if(vis(p)&&p.el.offsetWidth)nat[p.id]={w:p.el.offsetWidth,h:p.el.offsetHeight};
   afterMove(fire);return}
  if(!active&&getComputedStyle(host).position==='static')host.style.position='relative';
  active=true;host.classList.add('fx-dk');
  const W=host.clientWidth,H=host.clientHeight,G={left:[],right:[],top:[],bottom:[],float:[]};
  for(const p of panes){if(!vis(p)){clear(p.el);continue}G[S[p.id].pos].push(p)}
  for(const g of Object.values(grips))g._used=false;
  const thick=(grp,ax)=>{const s=S[grp[0].id];const d=ax==='w'?(nat[grp[0].id]?.w||360):Math.round(H*.38);const v=s[ax]||d;return ax==='w'?clampN(v,180,Math.max(180,W*.7)):clampN(v,120,Math.max(120,H*.75))};
  let L=0,R=W,T=0,B=H;
  if(G.left.length){const w=thick(G.left,'w');G.left.forEach((p,i,a)=>{place(p.el,0,i*H/a.length,w,H/a.length);p.el.dataset.fxDk='left';p.el.classList.toggle('fx-dk-2',i>0)});L=w;place(grip(G.left[0].id,'v'),w-3,0,6,H)}
  if(G.right.length){const w=Math.min(thick(G.right,'w'),W-L-120);G.right.forEach((p,i,a)=>{place(p.el,W-w,i*H/a.length,w,H/a.length);p.el.dataset.fxDk='right';p.el.classList.toggle('fx-dk-2',i>0)});R=W-w;place(grip(G.right[0].id,'v'),R-3,0,6,H)}
  if(G.top.length){const h=thick(G.top,'h');G.top.forEach((p,i,a)=>{const cw=(R-L)/a.length;place(p.el,L+i*cw,0,cw,h);p.el.dataset.fxDk='top';p.el.classList.toggle('fx-dk-2',i>0)});T=h;place(grip(G.top[0].id,'h'),L,h-3,R-L,6)}
  if(G.bottom.length){const h=Math.min(thick(G.bottom,'h'),H-T-100);G.bottom.forEach((p,i,a)=>{const cw=(R-L)/a.length;place(p.el,L+i*cw,H-h,cw,h);p.el.dataset.fxDk='bottom';p.el.classList.toggle('fx-dk-2',i>0)});B=H-h;place(grip(G.bottom[0].id,'h'),L,B-3,R-L,6)}
  place(canvas,L,T,R-L,B-T);canvas.style.setProperty('z-index','0');
  for(const p of G.float){const s=S[p.id];const n=nat[p.id]||{w:340,h:420};
   const w=clampN(s.fw!=null?s.fw:(n.w||340),220,Math.max(220,W)),h=clampN(s.fh!=null?s.fh:Math.min(n.h||H,H*.7),140,Math.max(140,H));
   const x=clampN(s.fx!=null?s.fx:(p.home==='left'?16:W-w-16),-w+80,W-80),y=clampN(s.fy!=null?s.fy:(p.fy||16),0,Math.max(0,H-36));
   place(p.el,x,y,w,h);p.el.dataset.fxDk='float';p.el.classList.remove('fx-dk-2');
   place(grip(p.id,'c'),x+w-15,y+h-15,14,14)}
  for(const g of Object.values(grips))if(!g._used)g.hidden=true;
  afterMove(fire)}
 function afterMove(fire){const r=canvas.getBoundingClientRect();const was=afterMove.was;afterMove.was=active;if((active||was)&&lastCv&&o.shift&&(r.left!==lastCv.left||r.top!==lastCv.top)&&canvas.offsetWidth)o.shift(lastCv.left-r.left,lastCv.top-r.top);lastCv=canvas.offsetWidth?{left:r.left,top:r.top}:lastCv;
  if(fire){cancelAnimationFrame(afterMove.f);afterMove.f=requestAnimationFrame(()=>dispatchEvent(new Event('resize')))}}
 let raf=0;const soon=()=>{if(drag)return;cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>layout(true))};
 function edgeAt(e){const r=host.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,M=56;
  const d={left:x,right:r.width-x,top:y,bottom:r.height-y};let best=null;for(const k in d)if(d[k]<M&&d[k]>-40&&(best===null||d[k]<d[best]))best=k;return best}
 function showZone(side,p){if(!side){zone.hidden=true;return}if(zone.parentNode!==host)host.appendChild(zone);
  const W=host.clientWidth,H=host.clientHeight,s=S[p.id],n=nat[p.id]||{};
  const w=clampN(s.w||n.w||360,180,W*.7),h=clampN(s.h||Math.round(H*.38),120,H*.75);
  let L=0,R=W;for(const q of panes)if(q!==p&&vis(q)&&q.el.dataset.fxDk){const k=q.el.dataset.fxDk;if(k==='left'&&side!=='left')L=Math.max(L,q.el.offsetWidth);if(k==='right'&&side!=='right')R=Math.min(R,W-q.el.offsetWidth)}
  const r={left:[0,0,w,H],right:[W-w,0,w,H],top:[L,0,R-L,h],bottom:[L,H-h,R-L,h]}[side];place(zone,...r);zone.hidden=false}
 function dragStart(e,p,btn){if(e.button!==0||innerWidth<DOCK_MIN)return;e.preventDefault();const sx=e.clientX,sy=e.clientY;let moved=false,ox=0,oy=0,side=null;
  try{btn.setPointerCapture(e.pointerId)}catch(_){}
  const mv=ev=>{if(!moved){if(Math.hypot(ev.clientX-sx,ev.clientY-sy)<5)return;moved=true;btn._dragged=true;closeMenu();
     const r=p.el.getBoundingClientRect(),hr=host.getBoundingClientRect(),s=S[p.id];
     if(s.pos!=='float'){const n=nat[p.id]||{};const w=clampN(['top','bottom'].includes(s.pos)?(s.fw||n.w||360):r.width,220,host.clientWidth),h=clampN(s.fh||Math.min(r.height,hr.height*.7),160,hr.height);
      ox=clampN(sx-r.left,10,w-10);oy=clampN(sy-r.top,6,40);s.fw=w;s.fh=h}else{ox=sx-r.left;oy=sy-r.top}
     s.prev=s.pos;s.pos='float';drag=p;document.body.classList.add('fx-dk-drag');p.el.classList.add('fx-dk-mv')}
   const hr=host.getBoundingClientRect(),s=S[p.id];s.fx=ev.clientX-hr.left-ox;s.fy=ev.clientY-hr.top-oy;layout(false);side=edgeAt(ev);showZone(side,p)};
  const up=()=>{btn.removeEventListener('pointermove',mv);btn.removeEventListener('pointerup',up);btn.removeEventListener('pointercancel',up);
   if(!moved)return;const s=S[p.id];drag=null;zone.hidden=true;document.body.classList.remove('fx-dk-drag');p.el.classList.remove('fx-dk-mv');delete s.prev;
   if(side){s.pos=side;if(side===p.home)delete s.fx}save();layout(true);setTimeout(()=>{btn._dragged=false},0)};
  btn.addEventListener('pointermove',mv);btn.addEventListener('pointerup',up);btn.addEventListener('pointercancel',up)}
 function resizeStart(e,g){if(e.button!==0)return;e.preventDefault();const [id,kind]=g.dataset.k.split(':'),s=S[id],sx=e.clientX,sy=e.clientY,W=host.clientWidth,H=host.clientHeight;
  const p=panes.find(q=>q.id===id),r=p.el.getBoundingClientRect(),w0=r.width,h0=r.height;g.setPointerCapture(e.pointerId);g.classList.add('on');document.body.classList.add('fx-dk-drag');
  const grp=panes.filter(q=>S[q.id].pos===s.pos&&s.pos!=='float');
  const mv=ev=>{const dx=ev.clientX-sx,dy=ev.clientY-sy;
   if(kind==='c'){s.fw=clampN(w0+dx,220,W);s.fh=clampN(h0+dy,140,H)}
   else if(kind==='v'){const w=clampN(s.pos==='left'?w0+dx:w0-dx,180,W*.7);for(const q of grp)S[q.id].w=w}
   else{const h=clampN(s.pos==='top'?h0+dy:h0-dy,120,H*.75);for(const q of grp)S[q.id].h=h}
   layout(false)};
  const up=()=>{g.removeEventListener('pointermove',mv);g.removeEventListener('pointerup',up);g.classList.remove('on');document.body.classList.remove('fx-dk-drag');save();layout(true)};
  g.addEventListener('pointermove',mv);g.addEventListener('pointerup',up);g.addEventListener('pointercancel',up)}
 function closeMenu(){if(menu){menu.remove();menu=null;document.removeEventListener('pointerdown',menuOut,true);document.removeEventListener('keydown',menuKey,true)}}
 function menuOut(e){if(menu&&!menu.contains(e.target))closeMenu()}
 function menuKey(e){if(e.key==='Escape'){e.stopPropagation();closeMenu()}}
 function openMenu(p,b){if(menu){closeMenu();return}const s=S[p.id];
  menu=document.createElement('div');menu.className='fx-dk-m';menu.setAttribute('role','menu');
  menu.innerHTML=`<div class="hd">${p.label} pane</div>`+['left','right','top','bottom','float'].map(k=>`<button role="menuitem" data-dk="${k}" class="${s.pos===k?'on':''}">${DK_ICO.pos(k)}${k==='float'?'Float':'Dock '+DK_NAME[k].toLowerCase()}</button>`).join('')+
   `<div class="sep"></div><button role="menuitem" data-dk="home"${home(p)?' disabled style="opacity:.5;cursor:default"':''}>${DK_ICO.pos('home')}Put back</button><button role="menuitem" data-dk="all">${DK_ICO.pos('home')}Put every pane back</button>`;
  document.body.appendChild(menu);const r=b.getBoundingClientRect();menu.style.left=clampN(r.left,8,innerWidth-menu.offsetWidth-8)+'px';menu.style.top=clampN(r.bottom+4,8,innerHeight-menu.offsetHeight-8)+'px';
  menu.addEventListener('click',e=>{const t=e.target.closest('[data-dk]');if(!t||t.disabled)return;const k=t.dataset.dk;closeMenu();
   if(k==='all'){for(const q of panes)S[q.id]={pos:q.home}}else if(k==='home')S[p.id]={pos:p.home};
   else if(k==='float'){if(s.pos!=='float'){const hr=host.getBoundingClientRect(),pr=p.el.getBoundingClientRect(),n=nat[p.id]||{};s.fw=clampN(['top','bottom'].includes(s.pos)?(n.w||360):pr.width,220,hr.width);s.fh=clampN(Math.min(pr.height,hr.height*.7),160,hr.height);s.fx=Math.max(16,(hr.width-s.fw)/2);s.fy=Math.max(16,(hr.height-s.fh)/3);s.pos='float'}}
   else{s.pos=k;if(k===p.home)delete s.fx}
   save();layout(true)});
  setTimeout(()=>{document.addEventListener('pointerdown',menuOut,true);document.addEventListener('keydown',menuKey,true)},0);menu.querySelector('button.on,button')?.focus()}
 // drag from the header's empty space too
 for(const p of panes)p.el.addEventListener('pointerdown',e=>{const hd=p.head&&e.target.closest(p.head);if(!hd||e.target!==hd||!p.el.contains(hd))return;const b=hd.querySelector('.fx-dk-h');if(!b)return;
  dragStart(e,p,b)});
 const mo=new MutationObserver(soon);
 for(const p of panes){mo.observe(p.el,{attributes:true,attributeFilter:['hidden','class']});new MutationObserver(()=>inject(p)).observe(p.el,{childList:true,subtree:!!p.head})}
 mo.observe(document.body,{attributes:true,attributeFilter:['class','hidden']});mo.observe(document.documentElement,{attributes:true,attributeFilter:['class','style','data-theme']});
 new ResizeObserver(()=>{if(active||!drag)soon()}).observe(host);
 layout(false);
 return{layout:()=>layout(false),side:id=>{const p=panes.find(q=>q.id===id);return p?(active?S[id].pos:p.home):null},reset:()=>{for(const q of panes)S[q.id]={pos:q.home};save();layout(true)},active:()=>active}}

window.Suite={theme:THEME,sync,newer,editWork,nav:NAV,dock,item,deleteItem,setOwner,workContents,deleteWorkAll,KIND,sampleWork,createSample,logo,wheelZoom,patch:PATCH,img:IMG,zip,align:ALIGN,works,work,workItems,plansFor,reqsFor,worksFor,createWork,renameWork,deleteWork,addToWork,removeFromWork,readZip,loadApps,parseApps,appUsage,refreshApps,chip,refreshChip,link,unlink,isLinked,solsFor,otherItems,peek,go,links,embedded:EMBED,closePeek,backup,restore,linked,indexZip,list,get,zip,remove,usage,flowsUsing,colCounts,relsFor,impact,search,findTable,resolveTable,url,open,params,clearParams,switcher,on,APPS,
 _test:{scanFlow,resolver,idents,exprRefs,normCol}};
})();
