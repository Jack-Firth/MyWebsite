/* Forge Works: reads the apps in a Power Platform solution export and reviews them.
   Used by App Atlas (the full model) and by the Forge index (a small summary of which tables and
   columns each app uses). Model-driven apps, canvas apps, custom pages, component libraries and
   generative pages are read straight from the zip. Nothing here is sent anywhere. */
(function(){
'use strict';
const lc=s=>String(s==null?'':s).toLowerCase();
const kids=(el,n)=>el?[...el.children].filter(c=>lc(c.localName)===lc(n)):[];
const kid=(el,n)=>kids(el,n)[0]||null;
const txt=(el,n)=>{const c=kid(el,n);return c?c.textContent.trim():''};
const tags=(el,n)=>el?[...el.getElementsByTagName(n)]:[];
const guid=s=>lc(s).replace(/[{}]/g,'');
const attr=(el,n)=>el?(el.getAttribute(n)||''):'';
function lname(el){const ls=kids(kid(el,'LocalizedNames'),'LocalizedName');const p=ls.find(l=>attr(l,'languagecode')==='1033')||ls[0];return p?attr(p,'description').trim():''}
function title(el){const ts=kids(kid(el,'Titles'),'Title');const p=ts.find(t=>attr(t,'LCID')==='1033')||ts[0];return p?attr(p,'Title'):''}
function label(el,wrap,item){const ls=kids(kid(el,wrap),item);const p=ls.find(l=>attr(l,'languagecode')==='1033')||ls[0];return p?attr(p,'description').trim():''}
const xmlDoc=s=>{const d=new DOMParser().parseFromString(s,'application/xml');return d.getElementsByTagName('parsererror').length?null:d};
const J=s=>{try{return JSON.parse(String(s||'').replace(/^\uFEFF/,''))}catch(e){return null}};
const uniq=a=>[...new Set(a)];

const LEVEL={error:0,warn:1,tip:2};
const FORMTYPE={main:'Main form',quick:'Quick view form',quickCreate:'Quick create form',card:'Card form',mobile:'Mobile form',appointmentBook:'Appointment book',dialog:'Main form dialog'};
const APPTYPE={mda:'Model-driven app',canvas:'Canvas app',page:'Custom page',lib:'Component library',gen:'Generative page'};

/* ---------------- solution-level parts ---------------- */
/* prog(text, fraction or null) reports progress; it may be left out */
const tick=()=>new Promise(r=>setTimeout(r,0));
async function readSolution(z,readZip,prog){prog=prog||(()=>{});prog('Reading the solution',null);await tick();
 const M={sol:{name:'',uname:'',ver:'',prefix:''},tables:{},roles:{},webres:{},flows:{},rules:[],formulas:{},connrefs:[],apps:[]};
 const sx=z.find('solution.xml');if(sx){const d=xmlDoc(await z.text(sx));const m=d&&d.getElementsByTagName('SolutionManifest')[0];
  if(m){M.sol.uname=txt(m,'UniqueName');M.sol.name=lname(m)||M.sol.uname;M.sol.ver=txt(m,'Version');const p=kid(m,'Publisher');if(p)M.sol.prefix=lc(txt(p,'CustomizationPrefix'))}}
 const cx=z.find('customizations.xml');const d=cx?xmlDoc(await z.text(cx)):null;
 if(d){const root=d.documentElement;
  for(const E of kids(kid(root,'Entities'),'Entity'))readEntity(E,M);
  for(const R of kids(kid(root,'Roles'),'Role')){const privs={};for(const p of tags(R,'RolePrivilege'))privs[lc(attr(p,'name'))]=attr(p,'level');M.roles[guid(attr(R,'id'))]={id:guid(attr(R,'id')),name:attr(R,'name'),privs}}
  for(const W of kids(kid(root,'WebResources'),'WebResource')){const name=txt(W,'Name');const fn=txt(W,'FileName').replace(/^\//,'');const ty=+txt(W,'WebResourceType');
   let text=null;if([1,2,3,4,11,12].includes(ty)){const f=z.find(fn);if(f)try{text=await z.text(f)}catch(e){}}
   M.webres[lc(name)]={name,display:txt(W,'DisplayName')||name,type:ty,text}}
  for(const W of kids(kid(root,'Workflows'),'Workflow')){const id=guid(attr(W,'WorkflowId'));const cat=txt(W,'Category');const name=attr(W,'Name')||lname(W)||id;
   if(cat==='5')M.flows[id]={id,name,on:txt(W,'StateCode')!=='0'};
   else if(cat==='2')M.rules.push({id,name,table:lc(txt(W,'PrimaryEntity')),on:txt(W,'StateCode')==='1'})}
  for(const c of tags(root,'connectionreference'))M.connrefs.push({name:attr(c,'connectionreferencelogicalname'),api:lc(txt(c,'connectorid')).split('/').pop()});
  const sitemaps={};for(const S of tags(root,'AppModuleSiteMap'))sitemaps[lc(txt(S,'SiteMapUniqueName'))]=S;
  for(const A of tags(root,'AppModule'))M.apps.push(readModelApp(A,sitemaps,M));
  for(const C of tags(root,'CanvasApp')){try{const app=await readCanvasApp(C,z,readZip,M,prog);if(app)M.apps.push(app)}catch(e){console.warn('Canvas app',e)}}}
 for(const n of z.names){const m=/^formulas\/(.+)-formuladefinitions\.yaml$/i.exec(n);if(m){const t=lc(m[1]);M.formulas[t]=readFormulaYaml(await z.text(n))}}
 const gp={};for(const n of z.names){const m=/^uxagentprojects\/([^/]+)\/(.+)$/i.exec(n);if(m)(gp[lc(m[1])]=gp[lc(m[1])]||[]).push(n)}
 for(const [id,files] of Object.entries(gp)){try{const app=await readGenPage(id,files,z,M);if(app)M.apps.push(app)}catch(e){console.warn('Generative page',e)}}
 // generative pages and custom pages that a model-driven app's site map points to
 for(const a of M.apps)if(a.type==='mda')for(const n of a.nodes)if(n.kind==='sub'){
  if(n.props.genpage){const g=M.apps.find(x=>x.type==='gen'&&x.id===n.props.genpage);if(g){n.link=g.key;g.usedBy=(g.usedBy||[]).concat(a.key)}}
  if(n.props.page){const g=M.apps.find(x=>x.type==='page'&&lc(x.id)===lc(n.props.page));if(g){n.link=g.key;g.usedBy=(g.usedBy||[]).concat(a.key)}}}
 prog('Checking the apps',null);await tick();for(const a of M.apps)check(a,M);
 M.apps.sort((a,b)=>['mda','canvas','page','gen','lib'].indexOf(a.type)-['mda','canvas','page','gen','lib'].indexOf(b.type)||a.name.localeCompare(b.name));
 return M}

function readEntity(E,M){const info=kid(kid(E,'EntityInfo'),'entity');const schema=attr(info,'Name')||txt(E,'Name');if(!schema)return;const ln=lc(schema);
 const t={name:ln,schema,display:(info&&label(info,'LocalizedNames','LocalizedName'))||attr(kid(E,'Name'),'LocalizedName')||schema,cols:{},forms:[],views:[],ribbon:0};
 for(const A of kids(kid(info,'attributes'),'attribute')){const c=lc(txt(A,'LogicalName')||attr(A,'PhysicalName'));if(c)t.cols[c]={d:label(A,'displaynames','displayname')||c,t:lc(txt(A,'Type'))}}
 for(const F of kids(kid(E,'FormXml'),'forms')){const ty=attr(F,'type');for(const S of kids(F,'systemform')){const id=guid(txt(S,'formid'));const form=kid(S,'form');
  const fields=uniq(tags(form,'control').map(c=>lc(attr(c,'datafieldname'))).filter(Boolean));
  const libs=tags(kid(form,'formLibraries'),'Library').map(l=>lc(attr(l,'name')));
  const handlers=[];for(const ev of tags(form,'event')){for(const h of tags(ev,'Handler'))handlers.push({ev:attr(ev,'name')+(attr(ev,'attribute')?' · '+attr(ev,'attribute'):''),fn:attr(h,'functionName'),lib:lc(attr(h,'libraryName')),on:attr(h,'enabled')!=='false'})}
  const subgrids=uniq(tags(form,'TargetEntityType').map(x=>lc(x.textContent.trim())).filter(Boolean));
  t.forms.push({id,table:ln,type:ty,name:lname(S)||FORMTYPE[ty]||'Form',on:txt(S,'FormActivationState')!=='0',tabs:tags(form,'tab').length,sections:tags(form,'section').length,fields,libs,handlers,subgrids,xml:form?new XMLSerializer().serializeToString(form):''})}}
 const sq=kid(kid(E,'SavedQueries'),'savedqueries');for(const Q of kids(sq,'savedquery')){const id=guid(txt(Q,'savedqueryid'));const lay=kid(Q,'layoutxml'),fx=kid(Q,'fetchxml');
  t.views.push({id,table:ln,name:lname(Q)||'View',qt:+txt(Q,'querytype'),def:txt(Q,'isdefault')==='1',cols:tags(lay,'cell').map(c=>lc(attr(c,'name'))).filter(Boolean),widths:tags(lay,'cell').filter(c=>attr(c,'name')).map(c=>+attr(c,'width')||100),
   filter:uniq(tags(fx,'condition').map(c=>lc(attr(c,'attribute'))).filter(Boolean)),fetch:fx&&fx.firstElementChild?new XMLSerializer().serializeToString(fx.firstElementChild):''})}
 const rd=kid(E,'RibbonDiffXml');t.ribbon=rd?tags(rd,'CustomAction').length:0;
 M.tables[ln]=t}

function readFormulaYaml(s){const out={};let cur=null;for(const line of String(s||'').split(/\r?\n/)){const m=/^([A-Za-z_][\w]*):\s*(\|[-+]?)?\s*(.*)$/.exec(line);if(m&&!/^\s/.test(line)){cur=lc(m[1]);out[cur]=m[3]||'';continue}if(cur)out[cur]+=(out[cur]?'\n':'')+line.replace(/^ {4}/,'')}
 for(const k in out)out[k]=out[k].trim();return out}

/* ---------------- model-driven apps ---------------- */
function readModelApp(A,sitemaps,M){const uname=txt(A,'UniqueName');const app={key:'mda:'+lc(uname),id:lc(uname),type:'mda',name:lname(A)||uname,desc:label(A,'Descriptions','Description'),nodes:[],edges:[],findings:[],meta:{}};
 const comps=kids(kid(A,'AppModuleComponents'),'AppModuleComponent').map(c=>({type:+attr(c,'type'),schema:lc(attr(c,'schemaName')),id:guid(attr(c,'id'))}));
 const roleIds=kids(kid(A,'AppModuleRoleMaps'),'Role').map(r=>guid(attr(r,'id')));
 app.meta={formFactor:txt(A,'FormFactor'),clientType:txt(A,'ClientType'),roles:roleIds,state:txt(A,'statecode')==='0'?'Active':'Inactive',version:txt(A,'IntroducedVersion')};
 const tablesIn=comps.filter(c=>c.type===1).map(c=>c.schema);const formIds=new Set(comps.filter(c=>c.type===60).map(c=>c.id));const viewIds=new Set(comps.filter(c=>c.type===26).map(c=>c.id));
 const N=(n)=>{n.props=n.props||{};n.code=n.code||[];n.uses=n.uses||[];app.nodes.push(n);return n};
 N({id:'app',kind:'app',name:app.name,props:{Type:'Model-driven app','Unique name':uname,Roles:roleIds.map(r=>M.roles[r]?M.roles[r].name:'Not in this solution ('+r.slice(0,8)+'…)').join(', ')||'None',Tables:tablesIn.length}});
 // site map
 const S=sitemaps[lc(uname)]||sitemaps[(comps.find(c=>c.type===62)||{}).schema];const sm=S&&kid(S,'SiteMap');const navTables=new Set();
 if(sm){for(const Ar of kids(sm,'Area')){const an=N({id:'area:'+attr(Ar,'Id'),kind:'area',name:title(Ar)||attr(Ar,'Id'),parent:'app'});
  for(const G of kids(Ar,'Group')){const gn=N({id:'group:'+attr(G,'Id'),kind:'group',name:title(G)||attr(G,'Id'),parent:an.id});
   for(const Sa of kids(G,'SubArea')){const ent=lc(attr(Sa,'Entity')),url=attr(Sa,'Url'),gen=guid(attr(Sa,'GenPageId')),dash=guid(attr(Sa,'DefaultDashboard'));
    const page=(/[?&]name=([^&]+)/.exec(url)&&/pagetype=custom/i.test(url))?decodeURIComponent(/[?&]name=([^&]+)/.exec(url)[1]):'';
    const what=ent?'Table':gen?'Generative page':page?'Custom page':dash?'Dashboard':/^\$webresource:/i.test(url)?'Web resource':url?'Link':'Empty';
    const sn=N({id:'sub:'+attr(Sa,'Id'),kind:'sub',name:title(Sa)||(ent&&M.tables[ent]?M.tables[ent].display:'')||attr(Sa,'Id'),parent:gn.id,props:{Opens:what,Table:ent||'',URL:url||'',['Page id']:gen||page||''}});
    sn.props.entity=ent;sn.props.genpage=gen;sn.props.page=page;sn.props.webres=/^\$webresource:/i.test(url)?lc(url.replace(/^\$webresource:/i,'')):'';
    if(ent){navTables.add(ent);app.edges.push({a:sn.id,b:'table:'+ent,kind:'opens'})}}}}}
 app.meta.navTables=[...navTables];
 // tables with the forms and views the app includes
 for(const tn of uniq([...tablesIn,...navTables])){const t=M.tables[tn];const inApp=tablesIn.includes(tn);
  const tnode=N({id:'table:'+tn,kind:'table',name:t?t.display:tn,parent:'app',props:{'Logical name':tn,'In the app':inApp?'Yes':'No, only in the site map'}});tnode.uses.push({t:tn,c:[]});tnode.table=tn;
  if(!t)continue;
  const own=t.forms.filter(f=>formIds.has(f.id));const forms=own.length?own:t.forms.filter(f=>f.on&&['main','quickCreate','quick'].includes(f.type));
  const ownV=t.views.filter(v=>viewIds.has(v.id));const views=ownV.length?ownV:t.views.filter(v=>v.qt===0);
  tnode.props.Forms=`${forms.length}${own.length?' chosen':' (all)'}`;tnode.props.Views=`${views.length}${ownV.length?' chosen':' (all public)'}`;tnode.meta={allForms:!own.length,allViews:!ownV.length,mainForms:t.forms.filter(f=>f.type==='main'&&f.on).length};
  if(t.ribbon)tnode.props['Command bar changes']=t.ribbon;
  for(const f of forms){const fn=N({id:'form:'+f.id,kind:'form',name:f.name,parent:tnode.id,props:{Type:FORMTYPE[f.type]||f.type,Tabs:f.tabs,Sections:f.sections,Fields:f.fields.length,Scripts:f.libs.join(', ')||'None',Active:f.on?'Yes':'No'}});
   fn.uses.push({t:tn,c:f.fields});for(const sg of f.subgrids)fn.uses.push({t:sg,c:[]});fn.form=f;
   fn.code.push({title:'Form summary',lang:'text',text:formSummary(f,t,M)});if(f.xml)fn.code.push({title:'Form XML',lang:'xml',text:prettyXml(f.xml)});
   for(const l of f.libs){const w=M.webres[l];const wid='wr:'+l;if(!app.nodes.some(n=>n.id===wid)){const wn=N({id:wid,kind:'webres',name:w?w.display:l,parent:'app',props:{Name:l,'In this solution':w?'Yes':'No'}});if(w&&w.text)wn.code.push({title:l,lang:'js',text:w.text});wn.webres=w||null;wn.wrName=l}
    app.edges.push({a:fn.id,b:wid,kind:'script'})}}
  for(const v of views){const vn=N({id:'view:'+v.id,kind:'view',name:v.name,parent:tnode.id,props:{Type:v.qt===0?'Public view':v.qt===4?'Quick find':v.qt===2?'Associated view':v.qt===64?'Lookup view':'View',Default:v.def?'Yes':'No',Columns:v.cols.length,Filters:v.filter.join(', ')||'None'}});
   vn.uses.push({t:tn,c:uniq([...v.cols,...v.filter])});if(v.fetch)vn.code.push({title:'FetchXML',lang:'xml',text:prettyXml(v.fetch)});vn.view=v}
  for(const r of M.rules.filter(r=>r.table===tn)){N({id:'rule:'+r.id,kind:'rule',name:r.name,parent:tnode.id,props:{Type:'Business rule',Active:r.on?'Yes':'No'}})}
  if(M.formulas[tn])for(const [c,f] of Object.entries(M.formulas[tn])){const fn=N({id:'fx:'+tn+'.'+c,kind:'formula',name:(t.cols[c]&&t.cols[c].d)||c,parent:tnode.id,props:{Type:'Formula column',Column:c}});fn.code.push({title:tn+'.'+c,lang:'fx',text:f});fn.uses.push({t:tn,c:[c,...pfxCols(f,t)]})}}
 app.code=[{title:'App summary',lang:'text',text:`${app.name}\n${app.desc||''}\n\nTables: ${tablesIn.join(', ')}\nRoles: ${roleIds.map(r=>M.roles[r]?M.roles[r].name:r).join(', ')||'none'}`}];
 return app}
function pfxCols(f,t){const o=[];for(const m of String(f).matchAll(/\b([a-z]+_[a-z0-9_]+)\b/gi))if(t.cols[lc(m[1])])o.push(lc(m[1]));return uniq(o)}
function formSummary(f,t,M){const L=[`${f.name} (${FORMTYPE[f.type]||f.type}) on ${t.display}`,`${f.tabs} tabs, ${f.sections} sections, ${f.fields.length} fields`,''];
 L.push('Fields');for(const c of f.fields)L.push(`  ${c}${t.cols[c]?'  "'+t.cols[c].d+'"':''}`);
 if(f.subgrids.length){L.push('','Sub-grids');for(const s of f.subgrids)L.push('  '+s)}
 if(f.libs.length){L.push('','Script libraries');for(const l of f.libs)L.push(`  ${l}${M.webres[l]?'':'  (not in this solution)'}`)}
 if(f.handlers.length){L.push('','Event handlers');for(const h of f.handlers)L.push(`  ${h.ev}: ${h.fn} in ${h.lib}${h.on?'':'  (off)'}`)}
 return L.join('\n')}
function prettyXml(s){let d=0;return String(s).replace(/>\s*</g,'>\n<').split('\n').map(l=>{if(/^<\//.test(l))d=Math.max(0,d-1);const o='  '.repeat(d)+l;if(/^<[^!?/][^>]*[^/]>$/.test(l)&&!/<\/[^>]+>$/.test(l))d++;return o}).join('\n')}

/* ---------------- canvas apps, custom pages, component libraries ---------------- */
const DEFNAME=/^(Button|Label|Gallery|Icon|Rectangle|Image|TextInput|Text|TextCanvas|Screen|Container|Form|EditForm|ViewForm|DataCard|DataCardValue|DataCardKey|ErrorMessage|StarVisible|Dropdown|DropDown|ComboBox|Toggle|Checkbox|DatePicker|HtmlText|Timer|Slider|Rating|Circle|Title|Subtitle|Body|Separator|NextArrow|Header|Badge|Spinner|ProgressBar|TabList|InfoButton|Link|Avatar|Table|DataTable|Video|Audio|Camera|PenInput|ListBox|RadioGroup|Radio|Shape|Arrow|Triangle|Star|Pentagon|Hexagon|Octagon|Chart|PieChart|LineChart|ColumnChart|Legend|Attachments|AddMediaButton|UploadedImage|Barcode|BarcodeScanner|Map|AddressInput|Card|Container|HorizontalContainer|VerticalContainer|GroupContainer|Group|Canvas)\d+$/;
const MODERN=/^(modern|fluent)|^(ModernText|ModernButton)/i;
const CLASSIC=new Set(['label','button','text','dropdown','combobox','datepicker','toggleswitch','checkbox','slider','rating','htmltext','listbox','radio','richtexteditor','pentext']);
const NONDEL=/\b(Len|Left|Mid|Right|Lower|Upper|Proper|Trim|TrimEnds|Text|Value|Year|Month|Day|Hour|Minute|Weekday|DateDiff|DateAdd|DateValue|Concatenate|Concat|Find|EndsWith|Substitute|Replace|IsMatch|Match|MatchAll|If|Switch|CountRows|CountIf|LookUp|Filter|First|Last|Coalesce|Abs|Round|RoundUp|RoundDown|Mod|Split|Char|Index)\s*\(/i;
const GUIDRX=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,MAILRX=/[\w.+-]+@[\w-]+\.[\w.-]+/,URLRX=/https?:\/\/[\w.-]+\.(dynamics\.com|crm\d*\.dynamics\.com|sharepoint\.com|powerapps\.com)[^\s"']*/i;

function strings(s){const out=[];String(s).replace(/"((?:[^"]|"")*)"/g,(m,a)=>{out.push(a);return m});return out}
const noStr=s=>String(s).replace(/"(?:[^"]|"")*"/g,'""').replace(/\/\/[^\n]*/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
/* the text inside the brackets of a call that starts at i (i = index of the opening bracket) */
function argsAt(s,i){let d=0;for(let j=i;j<s.length;j++){const c=s[j];if(c==='(')d++;else if(c===')'){d--;if(!d)return s.slice(i+1,j)}}return s.slice(i+1)}
function splitTop(s){const out=[];let d=0,cur='';for(const c of s){if(c==='('||c==='{'||c==='[')d++;else if(c===')'||c==='}'||c===']')d--;if(c===','&&!d){out.push(cur);cur=''}else cur+=c}out.push(cur);return out.map(x=>x.trim())}
const idRx=n=>new RegExp(`(^|[^\\w'.])('${n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/'/g,"''")}'|${/^[A-Za-z_]\w*$/.test(n)?n:'\\u0000'})(?![\\w'])`);

async function readCanvasApp(C,z,readZip,M,prog){prog=prog||(()=>{});const name=txt(C,'Name'),display=txt(C,'DisplayName')||name;const ty=+txt(C,'CanvasAppType');
 const type=ty===2?'page':ty===1?'lib':'canvas';
 const app={key:type+':'+lc(name),id:lc(name),type,name:display,desc:txt(C,'Description'),nodes:[],edges:[],findings:[],meta:{version:txt(C,'AppVersion'),status:txt(C,'Status')}};
 const N=(n)=>{n.props=n.props||{};n.code=n.code||[];n.uses=n.uses||[];app.nodes.push(n);return n};
 const docUri=txt(C,'DocumentUri').replace(/^\//,'');const f=docUri&&z.find(docUri)||z.names.find(n=>lc(n).startsWith('canvasapps/'+lc(name))&&/\.msapp$/i.test(n));
 const conns=J(txt(C,'ConnectionReferences'))||{};app.meta.connections=Object.values(conns).map(c=>({api:lc(c.id||c.apiId||'').split('/').pop(),name:c.displayName||c.connectionReferenceLogicalName||''}));
 N({id:'app',kind:'app',name:display,props:{Type:APPTYPE[type],Name:name,'Last saved':app.meta.version}});
 if(!f){app.findings.push({level:'warn',rule:'no-msapp',node:'app',msg:'The app file (.msapp) isn’t in the export, so its screens can’t be read.',fix:'Export the solution again from Power Apps.'});return app}
 prog(`Unpacking ${display}`,0);await tick();const mz=await readZip(await z.bytes(f));
 const props=J(await mz.text(mz.find('Properties.json')))||{};const header=J(await mz.text(mz.find('Header.json')))||{};
 app.meta.flags=props.AppPreviewFlagsMap||{};app.meta.saved=header.LastSavedDateTimeUTC||'';app.meta.docVersion=header.DocVersion||'';
 // data sources
 const dsj=(J(await mz.text(mz.find('References/DataSources.json')))||{}).DataSources||[];const ds=[];
 for(const x of dsj){if(x.Type==='OptionSetInfo'||x.Type==='ViewInfo'||x.Type==='StaticDataSourceInfo')continue;
  const d={name:x.Name,type:x.Type,table:lc(x.LogicalName||''),api:lc(x.ApiId||'').split('/').pop(),cols:{}};
  if(x.TableDefinition){const td=J(x.TableDefinition);const em=td&&J(td.EntityMetadata);if(em&&em.Attributes)for(const a of em.Attributes){const dl=a.DisplayName&&a.DisplayName.UserLocalizedLabel&&a.DisplayName.UserLocalizedLabel.Label;d.cols[lc(a.LogicalName)]=dl||a.LogicalName}}
  if(d.table&&M.tables[d.table])for(const [c,v] of Object.entries(M.tables[d.table].cols))if(!d.cols[c])d.cols[c]=v.d;
  d.flow=/flow/i.test(x.Type)||!!(x.FlowNameId||x.WorkflowEntityId);d.flowId=guid(x.WorkflowEntityId||'');ds.push(d)}
 // controls
 const tops=[];const cf=mz.names.filter(n=>/^controls\/\d+\.json$/i.test(n));let ci=0;for(const n of cf){ci++;prog(`Reading ${display}: screen ${ci} of ${cf.length}`,ci/(cf.length+2));await tick();const j=J(await mz.text(n));if(j&&j.TopParent)tops.push(j.TopParent)}
 // component definitions: newer .msapp files keep them in Components/, older ones with the screens
 const seenTop=new Set(tops.map(t=>t.Name));for(const n of mz.names.filter(n=>/^components\/\d+\.json$/i.test(n))){const j=J(await mz.text(n));if(j&&j.TopParent&&!seenTop.has(j.TopParent.Name)){seenTop.add(j.TopParent.Name);tops.push(j.TopParent)}}
 prog(`Checking ${display}`,(cf.length+1)/(cf.length+2));await tick();
 tops.sort((a,b)=>(a.Index||0)-(b.Index||0));
 const yaml={};for(const n of mz.names){const m=/^src\/(?:components\/)?(.+)\.pa\.yaml$/i.exec(n);if(m&&!/^_/.test(m[1]))yaml[m[1]]=await mz.text(n)}
 const ctrl=[];const walk=(c,screen,parent,depth)=>{const rules={};for(const r of c.Rules||[])if(r.InvariantScript!=null&&r.InvariantScript!=='')rules[r.Property]=String(r.InvariantScript);
  const T=c.Template||{};const comp=/appmagic\/Component$/i.test(T.Id||'')&&!T.IsComponentDefinition&&T.ComponentDefinitionInfo?T.ComponentDefinitionInfo.Name:'';
  const tpl=comp||T.Name||'';const o={name:c.Name,tpl,comp,variant:c.VariantName||'',rules,screen,parent,depth,kids:(c.Children||[]).map(k=>k.Name)};
  // layout settings a parent container gives its children (FillPortions, AlignInContainer, LayoutMinWidth…), for screen previews
  for(const d of c.DynamicProperties||[]){const r=d&&d.Rule;if(r&&r.InvariantScript!=null&&r.InvariantScript!=='')(o.dyn=o.dyn||{})[d.PropertyName||r.Property]=String(r.InvariantScript)}ctrl.push(o);for(const k of c.Children||[])walk(k,screen,c.Name,depth+1);return o};
 const appInfo=tops.find(t=>(t.Template&&t.Template.Name)==='appinfo');const screens=tops.filter(t=>(t.Template&&t.Template.Name)==='screen');const comps=tops.filter(t=>t!==appInfo&&!screens.includes(t));
 const appCtl=appInfo?walk(appInfo,'App',null,0):null;
 for(const s of screens)walk(s,s.Name,null,0);for(const c of comps)walk(c,c.Name,null,0);
 const byName=new Map(ctrl.map(c=>[c.name,c]));
 const all=ctrl.flatMap(c=>Object.entries(c.rules).map(([p,s])=>({c,p,s,ns:noStr(s)})));
 // start screen
 let start=screens[0]&&screens[0].Name;if(appCtl&&appCtl.rules.StartScreen){const m=/^\s*'?([^']+?)'?\s*$/.exec(noStr(appCtl.rules.StartScreen));if(m&&byName.has(m[1]))start=m[1]}
 app.meta.start=start;app.meta.screens=screens.length;app.meta.controls=ctrl.length;
 if(appCtl){const an=app.nodes[0];an.code.push({title:'App',lang:'fx',text:fxText(appCtl)});if(yaml.App)an.code.push({title:'App.pa.yaml',lang:'yaml',text:yaml.App});an.ctl=appCtl}
 for(const s of [...screens,...comps]){const isScr=screens.includes(s);const n=N({id:'scr:'+s.Name,kind:isScr?'screen':'comp',name:s.Name,parent:'app',props:{}});n.ctl=byName.get(s.Name);
  const own=ctrl.filter(c=>c.screen===s.Name);n.props[isScr?'Controls':'Parts']=own.length-1;if(isScr&&s.Name===start)n.props['Start screen']='Yes';
  if(yaml[s.Name])n.code.push({title:s.Name+'.pa.yaml',lang:'yaml',text:yaml[s.Name]});else n.code.push({title:s.Name,lang:'fx',text:own.map(fxText).join('\n\n')});
  for(const c of own.slice(1)){const cn=N({id:'ctl:'+c.name,kind:'control',name:c.name,parent:c.parent===s.Name?n.id:'ctl:'+c.parent,props:{Control:c.tpl+(c.variant?' · '+c.variant:''),Formulas:Object.keys(c.rules).length}});cn.ctl=c;cn.code.push({title:c.name,lang:'fx',text:fxText(c)})}}
 // what each formula touches
 const dsRx=ds.map(d=>({d,rx:idRx(d.name),cols:Object.entries(d.cols).map(([c,dl])=>({c,q:dl?`'${dl}'`:'',rx:/^\w+$/.test(c)?null:new RegExp(`(^|[^\\w])${c.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?![\\w])`,'i')}))}));
 const byId=new Map();for(const n of app.nodes)if(!byId.has(n.id))byId.set(n.id,n);const nodeOf=c=>byId.get(c.screen==='App'?'app':c.name===c.screen?'scr:'+c.name:'ctl:'+c.name);
 let lap=performance.now();
 const sets={},ctx={},cols={},reads={};
 for(const r of all){if(performance.now()-lap>40){await tick();lap=performance.now()}/* let the page breathe on big apps */
  const node=nodeOf(r.c);if(!node)continue;const scrNode=r.c.screen==='App'?node:byId.get('scr:'+r.c.screen);let words=null;
  for(const m of r.ns.matchAll(/\bNavigate\s*\(\s*('([^']+)'|[A-Za-z_]\w*)/g)){const tgt=m[2]||m[1];if(byName.has(tgt)&&scrNode&&scrNode.kind!=='comp'&&scrNode.id!=='scr:'+tgt)app.edges.push({a:scrNode.id,b:'scr:'+tgt,kind:'nav',from:node.id,prop:r.p})}
  for(const {d,rx,cols} of dsRx)if(rx.test(r.ns)){const cs=[];if(d.table){words=words||new Set(r.ns.toLowerCase().match(/\w+/g)||[]);for(const k of cols)if((k.rx?k.rx.test(r.ns):words.has(k.c))||k.q&&r.ns.includes(k.q))cs.push(k.c);node.uses.push({t:d.table,c:cs,ds:d.name,p:r.p})}
   if(scrNode&&scrNode!==node)scrNode.dsUse=(scrNode.dsUse||new Set()).add(d.name);node.dsUse=(node.dsUse||new Set()).add(d.name)}
  for(const m of r.ns.matchAll(/\b(Set)\s*\(\s*([A-Za-z_]\w*)(?![\w(])(?!\s*\()/g))(sets[m[2]]=sets[m[2]]||[]).push(node.id);
  for(const m of r.ns.matchAll(/\b(ClearCollect|Collect)\s*\(\s*([A-Za-z_]\w*)(?![\w(])(?!\s*\()/g))(cols[m[2]]=cols[m[2]]||[]).push(node.id);
  for(const m of r.ns.matchAll(/\bUpdateContext\s*\(\s*\{/g)){const inner=argsAt(r.ns,r.ns.indexOf('(',m.index));for(const k of splitTop(inner.trim().replace(/^\{|\}$/g,'')))
   {const km=/^\s*([A-Za-z_]\w*)\s*:/.exec(k);if(km)(ctx[r.c.screen+'|'+km[1]]=ctx[r.c.screen+'|'+km[1]]||[]).push(node.id)}}
  for(const m of r.ns.matchAll(/\b([A-Za-z_]\w*)\s*\.\s*Run\s*\(/g)){const fname=m[1];const d=ds.find(x=>x.name===fname);
   const fl=d&&d.flowId&&M.flows[d.flowId]||Object.values(M.flows).find(f=>lc(f.name).replace(/[^a-z0-9]/g,'')===lc(fname).replace(/[^a-z0-9]/g,''));
   node.calls=(node.calls||[]).concat({name:fname,flow:fl?fl.id:null});if(scrNode&&scrNode!==node)scrNode.calls=(scrNode.calls||[]).concat({name:fname,flow:fl?fl.id:null})}}
 navLinks(app,{all,ctrl,byName,screens:screens.map(s=>s.Name),appCtl,comps:comps.map(c=>c.Name)});
 // reads: count where each variable or collection name appears outside its own Set/Collect target
 const allText=all.map(r=>r.ns).join('\n');
 const count=n=>(allText.match(new RegExp(`(^|[^\\w.'])${n}(?![\\w])`,'g'))||[]).length;
 app.meta.vars=Object.keys(sets);app.meta.collections=Object.keys(cols);app.meta.ctx=uniq(Object.keys(ctx).map(k=>k.split('|')[1]));
 for(const [v,ns] of Object.entries(sets))reads[v]=count(v)-ns.length;
 for(const [v,ns] of Object.entries(cols))reads['c:'+v]=count(v)-ns.length;
 for(const [k,ns] of Object.entries(ctx)){const [scr,v]=k.split('|');const t=all.filter(r=>r.c.screen===scr).map(r=>r.ns).join('\n');const u=(t.match(new RegExp(`(^|[^\\w.'])${v}(?![\\w])`,'g'))||[]).length;
  // UpdateContext({v: …}) contributes one "v" per call
  reads['x:'+k]=u-ns.length}
 // data source and flow nodes for the map
 for(const d of ds){if(d.flow)continue;const n=N({id:'ds:'+d.name,kind:'ds',name:d.name,parent:'app',props:{Type:d.table?'Dataverse table':d.type.replace(/Info$/,'').replace(/([a-z])([A-Z])/g,'$1 $2'),Table:d.table||'',Connector:d.api||''}});n.ds=d;if(d.table){n.table=d.table;n.uses.push({t:d.table,c:[]})}
  for(const s of app.nodes)if(s.dsUse&&s.dsUse.has(d.name)&&(s.kind==='screen'||s.kind==='comp'||s.kind==='app'))app.edges.push({a:s.id,b:n.id,kind:'data'})}
 const flowCalls=new Map();for(const s of app.nodes)if((s.kind==='screen'||s.kind==='comp'||s.kind==='app')&&s.calls)for(const c of s.calls){const id='flow:'+(c.flow||c.name);if(!flowCalls.has(id))flowCalls.set(id,c);app.edges.push({a:s.id,b:id,kind:'calls'})}
 for(const [id,c] of flowCalls){const f=c.flow&&M.flows[c.flow];const n=N({id,kind:'flow',name:f?f.name:c.name,parent:'app',props:{Type:'Cloud flow','In this solution':f?'Yes':'No'}});n.flow=c.flow}
 app.edges=dedupeEdges(app.edges);
 // App Checker results saved in the .msapp
 const sarif=J(await mz.text(mz.find('AppCheckerResult.sarif')));
 if(sarif&&sarif.runs)for(const run of sarif.runs){const rules=(run.tool&&run.tool.driver&&run.tool.driver.rules)||[];
  for(const r of run.results||[]){const rule=rules[r.ruleIndex]||rules.find(x=>x.id===r.ruleId)||{};const p=rule.properties||{};
   const args=(r.message&&r.message.arguments)||[];const msg=((rule.messageStrings&&r.message&&rule.messageStrings[r.message.id]&&rule.messageStrings[r.message.id].text)||(r.message&&r.message.text)||r.ruleId).replace(/\{(\d+)\}/g,(x,i)=>args[i]!=null?args[i]:x);
   const loc=r.locations&&r.locations[0];const fq=(loc&&((loc.logicalLocations&&loc.logicalLocations[0]&&loc.logicalLocations[0].fullyQualifiedName)||(loc.physicalLocation&&loc.physicalLocation.address&&loc.physicalLocation.address.fullyQualifiedName)))||'';
   const parts=fq.split('.');let node='app';for(let i=parts.length-1;i>=0;i--){if(byName.has(parts[i])){const c=byName.get(parts[i]);node=c.screen==='App'?'app':c.name===c.screen?'scr:'+c.name:'ctl:'+c.name;break}}
   const lv=lc((r.properties&&r.properties.level)||p.level||'');
   app.findings.push({level:lv==='high'||lv==='error'?'error':lv==='medium'||lv==='warning'?'warn':'tip',rule:'ac:'+r.ruleId,src:'App Checker',cat:p.primaryCategory||'',node,prop:parts.length>1&&!byName.has(parts[parts.length-1])?parts[parts.length-1]:'',
    msg:msg+(fq?` (${fq})`:''),fix:[].concat(p.howToFix||[]).join(' ').replace(/\s+/g,' ').trim()+(p.whyFix?' Why: '+p.whyFix.trim():'')})}}
 app.meta.appChecker=!!sarif;
 // for screen previews (Forge/screens.js): the design size and the app's own images
 const media={};let mbytes=0;const res=(J(await mz.text(mz.find('References/Resources.json')))||{}).Resources||[];
 for(const r of res){if(r.Content!=='Image'||r.ResourceKind!=='LocalFile'||!r.Path)continue;const p=mz.find(String(r.Path).replace(/\\/g,'/'));if(!p)continue;
  try{const b=await mz.bytes(p);if(!b||mbytes+b.byteLength>24e6)continue;mbytes+=b.byteLength;const ext=lc(p.split('.').pop());
   media[r.Name]=URL.createObjectURL(new Blob([b],{type:ext==='svg'?'image/svg+xml':ext==='jpg'||ext==='jpeg'?'image/jpeg':'image/'+ext}))}catch(e){}}
 const doc={w:+props.DocumentLayoutWidth||(type==='page'?1366:640),h:+props.DocumentLayoutHeight||(type==='page'?768:1136)};
 app.cx={all,ds,sets,cols,ctx,reads,byName,screens:screens.map(s=>s.Name),comps:comps.map(c=>c.Name),start,appCtl,ctrl,doc,media};
 return app}
/* Navigation people take: Navigate() inside a component counts for every screen the component sits on,
   and Navigate() to a screen held in a value (a menu gallery's ThisItem.Page, a variable, a named formula
   table of pages) is followed back to the screens that value can hold. */
function navLinks(app,X){const scr=new Set(X.screens),compSet=new Set(X.comps);const scrId=n=>'scr:'+n;
 const nf={};if(X.appCtl&&X.appCtl.rules.Formulas){const m=noStr(X.appCtl.rules.Formulas);let d=0,st=0;
  for(let i=0;i<=m.length;i++){const c=m[i];if(c==='('||c==='{'||c==='[')d++;else if(c===')'||c==='}'||c===']')d--;else if((c===';'||i===m.length)&&!d){const seg=m.slice(st,i);const mm=/^\s*([A-Za-z_]\w*)\s*=([\s\S]*)$/.exec(seg);if(mm)nf[mm[1]]=mm[2];st=i+1}}}
 const setv={};for(const r of X.all)for(const m of r.ns.matchAll(/\b(Set|UpdateContext)\s*\(/g)){const inner=argsAt(r.ns,r.ns.indexOf('(',m.index));
  if(m[1]==='Set'){const a=splitTop(inner);if(a.length>1&&/^[A-Za-z_]\w*$/.test(a[0]))(setv[a[0]]=setv[a[0]]||[]).push(a.slice(1).join(','))}
  else for(const k of splitTop(inner.trim().replace(/^\{|\}$/g,''))){const km=/^\s*([A-Za-z_]\w*)\s*:([\s\S]*)$/.exec(k);if(km)(setv[km[1]]=setv[km[1]]||[]).push(km[2])}}
 const screensIn=(text,seen,out)=>{for(const m of String(text).matchAll(/(?<![\w.'])('([^']+)'|[A-Za-z_]\w*)(?![\w'])/g)){const nm=m[2]||m[1];
   if(scr.has(nm))out.add(nm);else if(!seen.has(nm)&&(nf[nm]!=null||setv[nm])){seen.add(nm);if(nf[nm]!=null)screensIn(nf[nm],seen,out);for(const v of setv[nm]||[])screensIn(v,seen,out)}}return out};
 const instances=name=>X.ctrl.filter(c=>c.comp===name);
 const edges=[];const add=(from,to,node,prop,via)=>{if(from&&to&&from!==to)edges.push({a:scrId(from),b:scrId(to),kind:'nav',from:node,prop,via})};
 const nodeId=c=>c.screen==='App'?'app':c.name===c.screen?(compSet.has(c.name)?'scr:'+c.name:scrId(c.name)):'ctl:'+c.name;
 for(const r of X.all)for(const m of r.ns.matchAll(/\bNavigate\s*\(/g)){const arg=(splitTop(argsAt(r.ns,r.ns.indexOf('(',m.index)))[0]||'').trim().replace(/^\((.*)\)$/s,'$1').trim();
  const lit=(/^'([^']+)'$|^([A-Za-z_]\w*)$/.exec(arg)||[]);const name=lit[1]||lit[2];const inComp=compSet.has(r.c.screen);
  let targets;if(name&&scr.has(name))targets=new Set([name]);
  else{// where the value comes from: the expression itself, and the Items of the galleries around the control
   const src=[arg];for(let c=r.c;c;c=c.parent?X.byName.get(c.parent):null)if(c.rules.Items)src.push(noStr(c.rules.Items));
   targets=new Set();screensIn(src.join('\n'),new Set(),targets);
   if(inComp)for(const i of instances(r.c.screen)){const t=new Set();screensIn(Object.values(i.rules).map(noStr).join('\n'),new Set(),t);for(const s of t)add(i.screen,s,'ctl:'+i.name,r.p,r.c.screen)}}
  if(inComp){const is=instances(r.c.screen);if(is.length){for(const i of is)for(const t of targets)add(i.screen,t,'ctl:'+i.name,r.p,r.c.screen)}else for(const t of targets)edges.push({a:'scr:'+r.c.screen,b:scrId(t),kind:'nav',from:nodeId(r.c),prop:r.p})}
  else if(r.c.screen!=='App'&&!(name&&scr.has(name)))for(const t of targets)add(r.c.screen,t,nodeId(r.c),r.p,'value')}
 app.edges.push(...edges)}
function fxText(c){return Object.entries(c.rules).map(([p,s])=>`${p}: =${/\n/.test(s)?'\n'+s.replace(/^/gm,'    '):s}`).join('\n').replace(/^/,`// ${c.name} (${c.tpl})\n`)}
function dedupeEdges(es){const seen=new Set();return es.filter(e=>{const k=e.a+'>'+e.b+'>'+e.kind;if(seen.has(k))return false;seen.add(k);return true})}

/* ---------------- generative pages ---------------- */
async function readGenPage(id,files,z,M){const px=files.find(n=>/uxagentproject\.xml$/i.test(n)&&n.split('/').length===3);let name=id;
 if(px){const d=xmlDoc(await z.text(px));const p=d&&d.documentElement;if(p)name=txt(p,'name')||id}
 const app={key:'gen:'+id,id,type:'gen',name,desc:'',nodes:[],edges:[],findings:[],meta:{}};
 const N=(n)=>{n.props=n.props||{};n.code=n.code||[];n.uses=n.uses||[];app.nodes.push(n);return n};
 const get=async re=>{const n=files.find(x=>re.test(x));return n?await z.text(n):null};
 const cfg=J(await get(/filecontent\/config\.json$/i))||{};const fp=J(await get(/filecontent\/firstPrompt\.json$/i))||{};const tsx=await get(/filecontent\/page\.tsx$/i)||'';
 app.desc=fp.userMessage||'';app.meta.model=cfg.model||'';app.meta.dataSources=(cfg.dataSources||[]).map(lc);
 const an=N({id:'app',kind:'app',name,props:{Type:'Generative page',Model:cfg.model||'',Prompt:fp.userMessage||'','Tables it can use':(cfg.dataSources||[]).join(', ')}});
 if(tsx)an.code.push({title:'page.tsx',lang:'js',text:tsx});if(fp.userMessage)an.code.push({title:'First prompt',lang:'text',text:fp.userMessage});
 const ops={};for(const m of tsx.matchAll(/dataApi\s*\.\s*(\w+)\s*\(\s*["'`]([\w]+)["'`]/g)){const t=lc(m[2]);(ops[t]=ops[t]||new Set()).add(m[1])}
 for(const t of uniq([...app.meta.dataSources,...Object.keys(ops)])){const o=ops[t]?[...ops[t]]:[];const n=N({id:'table:'+t,kind:'table',name:M.tables[t]?M.tables[t].display:t,parent:'app',props:{'Logical name':t,Uses:o.join(', ')||'Listed, not used'}});n.table=t;
  const cs=[];if(M.tables[t])for(const c of Object.keys(M.tables[t].cols))if(new RegExp(`["'.]${c}["']?\\b`).test(tsx))cs.push(c);n.uses.push({t,c:cs});n.ops=o;app.edges.push({a:'app',b:n.id,kind:'data'})}
 app.cx={tsx,ops};return app}

/* ---------------- checks ---------------- */
function check(app,M){const F=app.findings;const add=(level,rule,node,msg,fix,extra)=>F.push({level,rule,node,msg,fix,...(extra||{})});
 const P=M.sol.prefix;const roleNames=r=>M.roles[r]?M.roles[r].name:null;
 if(app.type==='mda'){const m=app.meta;const inApp=new Set(app.nodes.filter(n=>n.kind==='table'&&n.props['In the app']==='Yes').map(n=>n.table));
  if(!m.roles.length)add('warn','mda-no-roles','app','No security roles are linked to this app, so only admins can open it.','Share the app with the roles that should use it.');
  const missing=m.roles.filter(r=>!M.roles[r]);if(missing.length)add('warn','mda-roles-missing','app',`${missing.length} of the app’s ${m.roles.length} security role${m.roles.length>1?'s are':' is'} not in this solution, so the app may open for nobody after import.`,'Add the roles to the solution, or check that the target environment already has them.');
  for(const n of app.nodes){
   if(n.kind==='sub'){const e=n.props.entity;if(e&&!inApp.has(e))add('error','mda-nav-table-missing',n.id,`“${n.name}” opens ${e}, which isn’t one of the app’s tables, so the link fails.`,'Add the table to the app in the app designer.');
    if(n.props.genpage&&!n.link)add('warn','mda-genpage-missing',n.id,`“${n.name}” opens a generative page that isn’t in this solution.`,'Add the page to the solution, or remove the navigation item.');
    if(n.props.webres&&!M.webres[n.props.webres])add('tip','mda-webres-missing',n.id,`“${n.name}” opens the web resource ${n.props.webres}, which isn’t in this solution.`,'Add it to the solution so the link works after import.');
    if(P&&n.props.entity&&!n.props.entity.startsWith(P+'_')&&M.tables[n.props.entity])add('tip','prefix',n.id,`${n.props.entity} doesn’t use the publisher prefix “${P}”.`,'Keep custom tables on your own publisher prefix.')}
   if(n.kind==='table'&&n.props['In the app']==='Yes'){const t=M.tables[n.table];
    if(!m.navTables.includes(n.table))add('tip','mda-table-not-in-nav',n.id,`${n.name} isn’t in the navigation, so people only reach it through related records.`,'Fine for child tables. Add a navigation item if people need to browse it.');
    if(n.meta&&n.meta.allForms&&n.meta.mainForms>1)add('tip','mda-all-forms',n.id,`The app includes all ${n.meta.mainForms} main forms of ${n.name}, so people can switch between them.`,'Pick only the forms this app needs in the app designer.');
    if(t&&t.ribbon)add('tip','mda-ribbon',n.id,`${n.name} has ${t.ribbon} classic command bar change${t.ribbon>1?'s':''} (RibbonDiffXml).`,'Modern commanding with Power Fx is easier to maintain and test.');
    const known=m.roles.filter(r=>M.roles[r]);if(known.length){const can=known.some(r=>{const p=M.roles[r].privs;return p['prvread'+n.table]||p['prvread'+lc(t?t.schema:n.table)]});
     if(!can)add('warn','mda-role-no-read',n.id,`None of the app’s roles in this solution can read ${n.name}.`,'Give at least one of the app’s roles Read access to the table.')}}
   if(n.kind==='form'){const f=n.form;if(f.fields.length>75||f.tabs>10)add('tip','mda-big-form',n.id,`${n.name} has ${f.fields.length} fields on ${f.tabs} tabs, which is slow to load.`,'Split it into tabs that load on demand or a second form.');
    for(const l of f.libs)if(!M.webres[l])add('warn','mda-lib-missing',n.id,`${n.name} loads the script ${l}, which isn’t in this solution.`,'Add the web resource to the solution so the form works after import.');
    if(!f.on)add('tip','mda-form-off',n.id,`${n.name} is inactive but still part of the app.`,'Remove it from the app or activate it.')}
   if(n.kind==='webres'&&n.webres&&n.webres.text){const s=n.webres.text;
    if(/\bXrm\.Page\b/.test(s))add('warn','js-xrm-page',n.id,`${n.wrName} uses Xrm.Page, which is deprecated.`,'Use the executionContext passed to the handler: formContext = executionContext.getFormContext().');
    if(/\.open\s*\([^)]*,\s*false\s*\)/.test(s)||/async\s*:\s*false/.test(s))add('warn','js-sync',n.id,`${n.wrName} makes a synchronous web request, which freezes the form.`,'Use Xrm.WebApi or fetch with await.');
    if(/(^|[^\w.])alert\s*\(/.test(s))add('tip','js-alert',n.id,`${n.wrName} calls alert().`,'Use Xrm.Navigation.openAlertDialog or a form notification.');
    if(/getServerUrl\s*\(|parent\.Xrm|window\.parent/.test(s))add('warn','js-unsupported',n.id,`${n.wrName} uses an unsupported call (getServerUrl, parent.Xrm or window.parent).`,'Use Xrm.Utility.getGlobalContext() and the formContext instead.');
    if(GUIDRX.test(s.replace(/\/\/[^\n]*/g,'')))add('tip','hardcoded-id',n.id,`${n.wrName} contains a hard-coded ID.`,'Read it from an environment variable so it works in every environment.')}}}
 if(app.type==='canvas'||app.type==='page'||app.type==='lib'){const X=app.cx;if(!X)return;const scrN=s=>'scr:'+s;const nodeId=c=>c.screen==='App'?'app':c.name===c.screen?scrN(c.name):'ctl:'+c.name;
  // delegation
  for(const r of X.all){for(const m of r.ns.matchAll(/\b(Filter|LookUp|Search|SortByColumns|Sort|CountIf|Distinct|AddColumns|GroupBy|ForAll|Last|Sum|Average|Max|Min)\s*\(/g)){const inner=argsAt(r.ns,r.ns.indexOf('(',m.index));const a=splitTop(inner);const src=a[0]||'';
    const d=X.ds.find(d=>d.table&&(src===d.name||src===`'${d.name}'`));if(!d)continue;const fn=m[1];
    const bad=['Distinct','AddColumns','GroupBy','ForAll','Last'].includes(fn)?fn:(fn==='Filter'||fn==='LookUp'||fn==='CountIf')&&a.slice(1).some(x=>NONDEL.test(x))?a.slice(1).find(x=>NONDEL.test(x)).match(NONDEL)[1]:fn==='Sort'&&a[1]&&NONDEL.test(a[1])?a[1].match(NONDEL)[1]:null;
    if(bad)add('warn','fx-delegation',nodeId(r.c),`${r.c.name}.${r.p} uses ${bad} on ${d.name}, which may not be delegated to Dataverse, so only the first 500 rows (2,000 at most) are seen.`,'Rewrite the condition with delegable operators (=, <>, <, >, StartsWith, And, Or), or filter on a column Dataverse can index.',{prop:r.p})}}
  // OnStart
  if(X.appCtl&&X.appCtl.rules.OnStart){const s=X.appCtl.rules.OnStart;const n=(s.match(/\b(ClearCollect|Collect|Set|Refresh|Concurrent)\s*\(/g)||[]).length;
   if(n>=6||s.length>2000)add('warn','fx-onstart','app',`App.OnStart runs ${n} data or variable steps before the first screen shows.`,'Move values into App.Formulas (named formulas) and load screen data in that screen’s OnVisible.',{prop:'OnStart'})}
  // unreachable screens
  if(app.type==='canvas'&&X.screens.length>1){const seen=new Set([X.start]);const q=[X.start];while(q.length){const s=q.shift();for(const e of app.edges)if(e.kind==='nav'&&e.a===scrN(s)){const t=e.b.slice(4);if(!seen.has(t)){seen.add(t);q.push(t)}}}
   for(const s of X.screens)if(!seen.has(s))add('warn','fx-unreachable',scrN(s),`No Navigate() leads to ${s}, so people can’t reach it.`,'Add a way in, or remove the screen if it isn’t used.')}
  // variables
  const acUnused=new Set(F.filter(f=>f.rule==='ac:app-UnusedVariables').map(f=>(/\.([A-Za-z_]\w*)\)?$/.exec(f.msg.replace(/\)$/,''))||[])[1]).filter(Boolean));
  for(const [v,ns] of Object.entries(X.sets))if(X.reads[v]<=0&&!acUnused.has(v))add('warn','fx-unused-var',ns[0],`Global variable ${v} is set but never read.`,'Remove the Set() call, or use the variable.');
  for(const [v,ns] of Object.entries(X.cols))if(X.reads['c:'+v]<=0&&!acUnused.has(v))add('warn','fx-unused-col',ns[0],`Collection ${v} is filled but never read.`,'Remove the Collect() call, or use the collection.');
  for(const [k,ns] of Object.entries(X.ctx))if(X.reads['x:'+k]<=0&&!acUnused.has(k.split('|')[1])){const [s,v]=k.split('|');add('tip','fx-unused-ctx',ns[0],`Context variable ${v} on ${s} is set but never read.`,'Remove it from UpdateContext(), or use it.')}
  // hard-coded values, error handling
  for(const r of X.all){const ss=strings(r.s).join(' ');const id=nodeId(r.c);
   if(GUIDRX.test(ss))add('tip','hardcoded-id',id,`${r.c.name}.${r.p} contains a hard-coded ID.`,'Use an environment variable so it works after deployment.',{prop:r.p});
   else if(URLRX.test(ss))add('tip','hardcoded-url',id,`${r.c.name}.${r.p} contains an environment URL.`,'Use an environment variable so it works after deployment.',{prop:r.p});
   else if(MAILRX.test(ss))add('tip','hardcoded-mail',id,`${r.c.name}.${r.p} contains a hard-coded email address.`,'Look it up or use an environment variable.',{prop:r.p});
   if(/\bPatch\s*\(/.test(r.ns)&&!/\b(IfError|Errors|IsError)\s*\(/.test(r.ns))add('tip','fx-patch-errors',id,`${r.c.name}.${r.p} calls Patch() without checking for errors.`,'Wrap it in IfError() and tell the user what went wrong.',{prop:r.p});
   for(const m of r.ns.matchAll(/\bSubmitForm\s*\(\s*([A-Za-z_]\w*)/g)){const f=X.byName.get(m[1]);if(f&&!f.rules.OnFailure)add('tip','fx-form-errors','ctl:'+f.name,`${f.name} is submitted with SubmitForm() but has no OnFailure.`,'Set OnFailure to Notify the user with the error.')}}
  for(const n of app.nodes)if(n.calls)for(const c of n.calls)if(!c.flow&&(n.kind==='screen'||n.kind==='app'||n.kind==='comp'))add('error','fx-flow-missing',n.id,`${n.name} calls the flow ${c.name}, which isn’t in this solution.`,'Add the flow to the solution so the app works after import.');
  // names, size, control mix
  for(const s of X.screens){const own=X.ctrl.filter(c=>c.screen===s);const def=own.filter(c=>c.name!==s&&DEFNAME.test(c.name));
   if(DEFNAME.test(s))add('tip','fx-default-screen',scrN(s),`Screen ${s} keeps its default name.`,'Name screens for what they show, e.g. TaskListScreen. Screen readers announce the name.');
   if(def.length)add('tip','fx-default-names',scrN(s),`${def.length} control${def.length>1?'s on '+s+' keep their':' on '+s+' keeps its'} default name (${def.slice(0,4).map(c=>c.name).join(', ')}${def.length>4?'…':''}).`,'Rename them, e.g. btnSave or galTasks, so formulas are easier to read.');
   if(own.length>300)add('tip','fx-big-screen',scrN(s),`${s} has ${own.length} controls, which slows it down.`,'Split it into components or more screens.');
   const mod=own.some(c=>MODERN.test(c.tpl)),cla=own.some(c=>CLASSIC.has(lc(c.tpl)));if(mod&&cla)add('tip','fx-mixed-controls',scrN(s),`${s} mixes modern and classic controls.`,'Use one set of controls per screen so they look and behave alike.')}
  if(X.screens.length>30)add('tip','fx-many-screens','app',`The app has ${X.screens.length} screens.`,'Large apps load faster when split into smaller apps or custom pages.');
  // connections
  for(const d of X.ds)if(!d.table&&d.api&&!/commondataservice/.test(d.api)&&!M.connrefs.some(c=>c.api===d.api))add('warn','conn-ref',('ds:'+d.name),`${d.name} uses the ${d.api.replace(/^shared_/,'')} connector without a connection reference in this solution.`,'Add a connection reference so the connection can be set on import.');
  for(const d of X.ds)if(d.table&&!M.tables[d.table]&&!/^(systemuser|team|businessunit|account|contact|activitypointer|annotation|email|task)$/.test(d.table))add('tip','ds-table-outside','ds:'+d.name,`${d.name} uses the table ${d.table}, which isn’t in this solution.`,'Fine if the table comes from another solution that’s installed first.')}
 if(app.type==='gen'){for(const n of app.nodes)if(n.kind==='table'){if(!M.tables[n.table]&&!/^(systemuser|team|businessunit)$/.test(n.table))add('tip','ds-table-outside',n.id,`The page uses ${n.table}, which isn’t in this solution.`,'Fine if the table comes from another solution that’s installed first.');
   if(!n.ops.length)add('tip','gen-unused-table',n.id,`${n.name} is listed as a data source but the page never queries it.`,'Remove it from the page’s data sources.')}
  if(app.cx.tsx&&/console\.log\s*\(/.test(app.cx.tsx))add('tip','gen-console',app.nodes[0].id,'page.tsx still writes to console.log.','Remove debugging output before release.');
  const writes=Object.entries(app.cx.ops).filter(([t,o])=>[...o].some(x=>/create|update|delete/i.test(x)));if(writes.length&&!/\bcatch\s*\(/.test(app.cx.tsx))add('warn','gen-no-catch','app','The page changes rows but never catches errors.','Wrap createRow, updateRow and deleteRow in try and catch and show the error.')
  if(!app.usedBy)add('tip','gen-not-in-app','app','No model-driven app in this solution opens this page.','Add it to an app’s navigation, or remove it.')}
 // stable keys, so a decision on a finding carries over to later versions
 const seen={};for(const f of F){let k=f.rule+'|'+f.node+(f.prop?'|'+f.prop:'');if(seen[k]!=null){seen[k]++;k+='#'+seen[k]}else seen[k]=0;f.key=k}
 F.sort((a,b)=>LEVEL[a.level]-LEVEL[b.level])}

/* ---------------- summary for the Forge index ---------------- */
function summary(M){return M.apps.map(a=>{const uses=[];for(const n of a.nodes)for(const u of n.uses||[])if(u.t)uses.push({t:u.t,c:uniq(u.c||[]),n:n.name,k:n.kind,id:n.id});
 const calls=uniq(a.nodes.flatMap(n=>(n.calls||[]).map(c=>c.flow).filter(Boolean)));
 return{key:a.key,name:a.name,type:a.type,uses,calls,n:{error:a.findings.filter(f=>f.level==='error').length,warn:a.findings.filter(f=>f.level==='warn').length,tip:a.findings.filter(f=>f.level==='tip').length}}})}

/* ---------------- comparing two versions ---------------- */
function sig(n){const p={...n.props};return JSON.stringify([n.kind,n.name,n.parent,p,(n.code||[]).map(c=>c.text)])}
function diff(oldM,newM){const out={apps:{}};const oa=new Map(oldM.apps.map(a=>[a.key,a])),na=new Map(newM.apps.map(a=>[a.key,a]));
 for(const k of new Set([...oa.keys(),...na.keys()])){const a=oa.get(k),b=na.get(k);const D={state:!a?'added':!b?'removed':'same',nodes:{},changes:[]};
  if(a&&b){const on=new Map(a.nodes.map(n=>[n.id,n])),nn=new Map(b.nodes.map(n=>[n.id,n]));
   for(const id of new Set([...on.keys(),...nn.keys()])){const x=on.get(id),y=nn.get(id);
    if(!x){D.nodes[id]='added';D.changes.push({id,kind:y.kind,name:y.name,state:'added'})}
    else if(!y){D.nodes[id]='removed';D.changes.push({id,kind:x.kind,name:x.name,state:'removed',node:x})}
    else if(sig(x)!==sig(y)){D.nodes[id]='changed';D.changes.push({id,kind:y.kind,name:y.name,state:'changed',detail:nodeDiff(x,y)})}}
   const of=new Set(a.findings.map(f=>f.key)),nf=new Set(b.findings.map(f=>f.key));D.fixed=a.findings.filter(f=>!nf.has(f.key));D.newFindings=b.findings.filter(f=>!of.has(f.key));
   if(D.changes.length)D.state='changed'}
  else if(b){for(const n of b.nodes)D.nodes[n.id]='added'}
  out.apps[k]=D}
 return out}
function nodeDiff(x,y){const d=[];const ks=uniq([...Object.keys(x.props),...Object.keys(y.props)]);for(const k of ks){if(/^(entity|genpage|page|webres)$/.test(k))continue;const a=x.props[k],b=y.props[k];if(String(a??'')!==String(b??''))d.push({what:k,a:a??'',b:b??''})}
 const xr=x.ctl?x.ctl.rules:null,yr=y.ctl?y.ctl.rules:null;
 if(xr&&yr){for(const p of uniq([...Object.keys(xr),...Object.keys(yr)]))if((xr[p]||'')!==(yr[p]||''))d.push({what:p,a:xr[p]||'',b:yr[p]||'',fx:true})}
 else{const xc=(x.code||[]).map(c=>c.text).join('\n'),yc=(y.code||[]).map(c=>c.text).join('\n');if(xc!==yc)d.push({what:'Source',a:xc,b:yc,fx:true})}
 return d}
/* line diff for the before/after view: returns [{t:' '|'-'|'+', s}] */
function lineDiff(a,b){const A=String(a).split('\n'),B=String(b).split('\n');const n=A.length,m=B.length;if(n*m>4e6)return[...A.map(s=>({t:'-',s})),...B.map(s=>({t:'+',s}))];
 const L=Array.from({length:n+1},()=>new Uint16Array(m+1));for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=A[i]===B[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
 const out=[];let i=0,j=0;while(i<n&&j<m){if(A[i]===B[j]){out.push({t:' ',s:A[i]});i++;j++}else if(L[i+1][j]>=L[i][j+1])out.push({t:'-',s:A[i++]});else out.push({t:'+',s:B[j++]})}
 while(i<n)out.push({t:'-',s:A[i++]});while(j<m)out.push({t:'+',s:B[j++]});return out}


/* ---------------- trace: where each data source, collection, variable, named formula, flow and control is set and read ---------------- */
/* blank out strings and comments without moving anything, so positions still match the source */
function maskFx(s){s=String(s);let o='';for(let i=0;i<s.length;){const c=s[i];
  if(c==='"'){let j=i+1;while(j<s.length){if(s[j]==='"'){if(s[j+1]==='"'){j+=2;continue}break}j++}o+='"'+s.slice(i+1,j).replace(/[^\n]/g,' ')+(j<s.length?'"':'');i=j+1;continue}
  if(c==='/'&&s[i+1]==='/'){let j=s.indexOf('\n',i);if(j<0)j=s.length;o+=' '.repeat(j-i);i=j;continue}
  if(c==='/'&&s[i+1]==='*'){let j=s.indexOf('*/',i+2);j=j<0?s.length:j+2;o+=s.slice(i,j).replace(/[^\n]/g,' ');i=j;continue}
  o+=c;i++}return o}
const rxEsc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const symRx=n=>new RegExp(`(?<![\\w'.@])(?:'${rxEsc(n).replace(/'/g,"''")}'${/^[A-Za-z_]\w*$/.test(n)?'|'+n:''})(?![\\w'])`,'g');
/* the call a position sits in: function name, argument number, and whether it is a record key */
function callAt(t,p,len){let d=0,arg=0;const after=t.slice(p+len);const isKey=/^\s*:(?!:)/.test(after);
 for(let i=p-1;i>=0;i--){const c=t[i];if(c===')'||c===']'||c==='}')d++;else if(c==='('||c==='['||c==='{'){if(d){d--;continue}
   if(c==='{'){if(!isKey)return{fn:null,arg,rec:true};// a record: find the call that holds it
    let j=i-1;while(j>=0&&/\s/.test(t[j]))j--;const outer=callAt(t,i,1);return{fn:outer.fn,arg:outer.arg,key:true,rec:true}}
   if(c==='['){return{fn:null,arg}}
   let j=i-1;while(j>=0&&/\s/.test(t[j]))j--;let k=j;while(k>=0&&/[\w]/.test(t[k]))k--;return{fn:t.slice(k+1,j+1),arg,open:i}}
  else if(c===','&&!d)arg++;else if(c===';'&&!d)return{fn:null,arg:0}}
 return{fn:null,arg:0}}
const ROLE_FN={Set:'set',ClearCollect:'set',Collect:'add',Clear:'clear',Patch:'change',Remove:'change',RemoveIf:'change',UpdateIf:'change',Update:'change',Refresh:'refresh',
 Reset:'action',SubmitForm:'action',ResetForm:'action',NewForm:'action',EditForm:'action',ViewForm:'action',Select:'action',SetFocus:'action'};
const ROLE_WRITES=new Set(['set','add','clear','change','def']);
function lineOf(s,p){const st=s.lastIndexOf('\n',p-1)+1,en=s.indexOf('\n',p);return{line:s.slice(0,p).split('\n').length,text:s.slice(st,en<0?undefined:en),col:p-st}}

function trace(app){if(!app.cx)return null;if(app.cx._trace)return app.cx._trace;const T={syms:[],byId:new Map()};app.cx._trace=T;
 const add=(o)=>{o.refs=[];o.issues=[];T.syms.push(o);T.byId.set(o.id,o);return o};
 if(app.type==='gen')return traceGen(app,T,add);
 const X=app.cx;if(!X.all)return T;
 const nodeId=c=>c.screen==='App'?'app':c.name===c.screen?'scr:'+c.name:'ctl:'+c.name;
 const order=new Map();X.ctrl.forEach((c,i)=>order.set(c.name,i));
 const R=X.all.map(r=>({...r,m:maskFx(r.s)}));
 // every name in every formula, found once: name -> [{r, at, len}]
 const occ=new Map();for(const r of R)for(const m of r.m.matchAll(/(?<![\w'.@])('(?:[^'\n]|'')+'|[A-Za-z_]\w*)(?![\w'])/g)){const nm=m[1][0]==="'"?m[1].slice(1,-1).replace(/''/g,"'"):m[1];let L=occ.get(nm);if(!L)occ.set(nm,L=[]);L.push({r,at:m.index,len:m[1].length})}
 const occOf=n=>occ.get(n)||[];
 const isScreen=n=>X.screens.includes(n);
 // named formulas
 const nf=[];if(X.appCtl&&X.appCtl.rules.Formulas){const s=X.appCtl.rules.Formulas,m=maskFx(s);let d=0,st=0;
  for(let i=0;i<=m.length;i++){const c=m[i];if(c==='('||c==='{'||c==='[')d++;else if(c===')'||c==='}'||c===']')d--;else if((c===';'||i===m.length)&&!d){const seg=m.slice(st,i);const mm=/^\s*([A-Za-z_]\w*)\s*(\([^)]*\)\s*:\s*\w+\s*)?=/.exec(seg);if(mm)nf.push({name:mm[1],udf:!!mm[2],pos:st+seg.indexOf(mm[1])});st=i+1}}}
 // the symbols
 for(const d of X.ds)add({id:(d.flow?'flow:':'ds:')+d.name,kind:d.flow?'flow':'ds',name:d.name,table:d.table||'',info:d.flow?'Cloud flow':d.table?'Dataverse table':String(d.type||'').replace(/Info$/,'').replace(/([a-z])([A-Z])/g,'$1 $2')});
 for(const v of Object.keys(X.cols))add({id:'coll:'+v,kind:'coll',name:v,info:'Collection'});
 for(const v of Object.keys(X.sets))add({id:'var:'+v,kind:'var',name:v,info:'Global variable'});
 for(const n of nf)add({id:'nf:'+n.name,kind:'nf',name:n.name,info:n.udf?'User-defined function':'Named formula'});
 const ctxKeys=new Set(Object.keys(X.ctx));
 for(const r of R)for(const m of r.m.matchAll(/\bNavigate\s*\(/g)){const inner=argsAt(r.m,r.m.indexOf('(',m.index));const parts=splitTop(inner);if(parts.length<3)continue;
  const tgt=(/^'?([^']+?)'?$/.exec(parts[0].trim())||[])[1];if(!tgt||!isScreen(tgt))continue;for(const k of splitTop(parts[2].trim().replace(/^\{|\}$/g,''))){const km=/^\s*([A-Za-z_]\w*)\s*:/.exec(k);if(km)ctxKeys.add(tgt+'|'+km[1])}}
 for(const k of ctxKeys){const [s,v]=k.split('|');add({id:'ctx:'+k,kind:'ctx',name:v,screen:s,info:'Context variable on '+s})}
 // controls other formulas point at
 const ctlNames=X.ctrl.filter(c=>c.screen!=='App'&&!isScreen(c.name)).map(c=>c.name);
 const ref=(sym,r,p,len,role,op)=>{const L=lineOf(r.s,p);sym.refs.push({node:nodeId(r.c),ctl:r.c.name,screen:r.c.screen,prop:r.p,role,op:op||'',line:L.line,text:L.text,col:L.col,len,ord:order.get(r.c.name)||0,event:/^On[A-Z]/.test(r.p)})};
 for(const sym of T.syms){
  for(const o of occOf(sym.name)){const r=o.r;const m={index:o.at,0:{length:o.len}};
   if(sym.kind==='nf'&&r.c===X.appCtl&&r.p==='Formulas'){const own=nf.find(n=>n.name===sym.name&&n.pos===m.index);ref(sym,r,m.index,o.len,own?'def':'read');continue}
   {const at=callAt(r.m,m.index,o.len);let role='read',op='';
    if(sym.kind==='ctx'){if(at.key){if(at.fn==='UpdateContext'&&r.c.screen===sym.screen){role='set';op='UpdateContext'}
       else if(at.fn==='Navigate'&&at.arg===2){const inner=argsAt(r.m,callAt(r.m,r.m.lastIndexOf('{',m.index),1).open);const tgt=(/^\s*'?([^',]+?)'?\s*,/.exec(inner)||[])[1];if(tgt!==sym.screen)continue;role='set';op='Navigate'}else continue}
      else if(r.c.screen!==sym.screen)continue}
    else{if(at.key)continue;if(at.fn&&ROLE_FN[at.fn]&&at.arg===0){role=ROLE_FN[at.fn];op=at.fn;if(role==='action')role='read'}
     if(sym.kind==='flow'&&/^\s*\.\s*Run\s*\(/.test(r.m.slice(m.index+o.len,m.index+o.len+40))){role='run';op='Run'}}
    ref(sym,r,m.index,o.len,role,op)}}}
 for(const name of ctlNames){const sym={id:'ctl:'+name,kind:'ctl',name,screen:(X.byName.get(name)||{}).screen,info:((X.byName.get(name)||{}).tpl||'Control')};sym.refs=[];sym.issues=[];
  for(const o of occOf(name)){const r=o.r;if(r.c.name===name)continue;const pm=/^\s*\.\s*([A-Za-z_]\w*)/.exec(r.m.slice(o.at+o.len,o.at+o.len+60));const at=callAt(r.m,o.at,o.len);if(at.key)continue;
   let role='read',op=pm?pm[1]:'';if(at.fn&&ROLE_FN[at.fn]==='action'&&at.arg===0){role='action';op=at.fn}else if(!pm)continue;ref(sym,r,o.at,o.len+(pm?pm[0].length:0),role,op)}
  if(sym.refs.length){T.syms.push(sym);T.byId.set(sym.id,sym)}}
 // sort refs: App first, then screens in order, writes before reads
 const sIx=s=>s==='App'?-1:X.screens.includes(s)?X.screens.indexOf(s):999;
 for(const s of T.syms){s.refs.sort((a,b)=>sIx(a.screen)-sIx(b.screen)||a.ord-b.ord||(ROLE_WRITES.has(b.role)-ROLE_WRITES.has(a.role))||a.line-b.line);
  const w=s.refs.filter(r=>ROLE_WRITES.has(r.role)&&r.role!=='def'),rd=s.refs.filter(r=>r.role==='read'||r.role==='run');s.writes=w.length;s.reads=rd.length;s.screens=uniq(s.refs.map(r=>r.screen));
  if((s.kind==='var'||s.kind==='coll'||s.kind==='ctx')&&w.length&&!rd.length)s.issues.push('Set but never read.');
  if((s.kind==='ctx')&&!w.length&&rd.length)s.issues.push('Read but never set on this screen, so it is always blank.');
  if(s.kind==='coll'&&w.some(r=>r.role==='add')&&!w.some(r=>r.role==='set'||r.role==='clear'))s.issues.push('Only Collect() adds to it and nothing clears it, so rows build up each time.');
  if(s.kind==='var'||s.kind==='coll'){const early=w.some(r=>r.screen==='App'||((r.screen===X.start)&&(r.prop==='OnVisible'||!r.event)));const firstRead=rd.find(r=>r.screen===X.start&&!r.event);
   if(w.length&&!early&&firstRead)s.issues.push(`Read on the first screen (${firstRead.ctl}.${firstRead.prop}) but only set by actions, so it starts blank.`)}
  if(s.kind==='ds'&&!s.refs.length)s.issues.push('Added to the app but not used in any formula.');
  if(s.kind==='var'&&w.length>4)s.issues.push(`Set in ${w.length} places, which makes its value hard to follow.`)}
 // by node, for the details pane
 T.byNode=new Map();for(const s of T.syms)for(const r of s.refs){let m=T.byNode.get(r.node);if(!m)T.byNode.set(r.node,m=new Map());const o=m.get(s.id)||{sym:s,roles:new Set()};o.roles.add(r.role);m.set(s.id,o)}
 return T}

function traceGen(app,T,add){const tsx=app.cx.tsx||'';if(!tsx)return T;const m=tsx.replace(/\/\/[^\n]*/g,x=>' '.repeat(x.length)).replace(/\/\*[\s\S]*?\*\//g,x=>x.replace(/[^\n]/g,' '));
 const ref=(sym,p,len,role,op)=>{const L=lineOf(tsx,p);sym.refs.push({node:'app',ctl:compAt(p),screen:'page.tsx',prop:'',role,op:op||'',line:L.line,text:L.text,col:L.col,len,code:'page.tsx'})};
 // the component (function) each position sits in
 const comps=[];for(const x of m.matchAll(/(?:^|\n)\s*(?:export\s+(?:default\s+)?)?(?:function\s+([A-Z]\w*)\s*\(|const\s+([A-Z]\w*)\s*(?::[^=]+)?=\s*(?:React\.)?(?:memo\()?\s*(?:\([^)]*\)|\w+)\s*=>)/g))comps.push({name:x[1]||x[2],at:x.index});
 const compAt=p=>{let c='';for(const x of comps)if(x.at<=p)c=x.name;return c||'page'};
 for(const [t,ops] of Object.entries(app.cx.ops||{})){const sym=add({id:'tbl:'+t,kind:'ds',name:t,table:t,info:'Dataverse table'});
  for(const x of m.matchAll(new RegExp(`dataApi\\s*\\.\\s*(\\w+)\\s*\\(\\s*["'\`]${rxEsc(t)}["'\`]`,'gi'))){const op=x[1];ref(sym,x.index,x[0].length,/create|update|delete/i.test(op)?'change':'read',op)}}
 for(const x of m.matchAll(/const\s*\[\s*([A-Za-z_$][\w$]*)\s*,\s*([A-Za-z_$][\w$]*)\s*\]\s*=\s*(?:React\.)?useState\b/g)){const [v,setter]=[x[1],x[2]];const sym=add({id:'state:'+compAt(x.index)+'.'+v,kind:'state',name:v,screen:compAt(x.index),info:'State in '+compAt(x.index)});
  const owner=compAt(x.index);ref(sym,x.index+x[0].indexOf(v),v.length,'def','useState');
  for(const y of m.matchAll(new RegExp(`(?<![\\w$.])(${rxEsc(v)}|${rxEsc(setter)})(?![\\w$])`,'g'))){if(y.index>=x.index&&y.index<x.index+x[0].length)continue;if(compAt(y.index)!==owner&&y[1]===v)continue;
   ref(sym,y.index,y[0].length,y[1]===setter?'set':'read',y[1]===setter?setter:'')}}
 for(const s of T.syms){s.gen=true;s.refs.sort((a,b)=>a.line-b.line);s.writes=s.refs.filter(r=>ROLE_WRITES.has(r.role)&&r.role!=='def').length;s.reads=s.refs.filter(r=>r.role==='read').length;s.screens=uniq(s.refs.map(r=>r.ctl));
  if(s.kind==='state'&&!s.refs.some(r=>r.role==='read'))s.issues.push('Set but never read.');if(s.kind==='state'&&!s.refs.some(r=>r.role==='set'))s.issues.push('Never changed, so it could be a constant.')}
 T.byNode=new Map();return T}

window.ForgeApps={trace,maskFx,parse:readSolution,summary,diff,lineDiff,APPTYPE,FORMTYPE,LEVEL};
})();
