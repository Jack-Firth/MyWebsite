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
function findList(name,mapId){const raw=String(name||'').trim();if(!raw)return null;const n=norm(raw),g=(GUID.exec(raw)||[])[1];
 const url=/\/lists\/([^/?#]+)/i.exec(raw);const un=url?norm(decodeURIComponent(url[1])):'';
 const all=maps();if(mapId)all.sort((a,b)=>(b.id===mapId)-(a.id===mapId));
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

window.ForgeMigrate={KEY,load,put,drop,get,maps,entitySet,SYS,findList,col,choiceValue,DVT,toFile,fromFile,forSkill,norm};
})();
