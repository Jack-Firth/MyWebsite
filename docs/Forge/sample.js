/* Forge sample project: "Outage Request", one piece of work seen from every Forge app.
   Suite.createSample() loads this file the first time and calls ForgeSample.create(Suite). It makes:
   - a small solution export (built here as a .zip) with 6 tables, 4 cloud flows, a model-driven app and a
     generative page, imported like any other, so App Atlas, Impact and the solution views have something real
   - a diagram in Dataverse Diagram with the same tables
   - 2 boards in Process Canvas: the to-be process and the workshop notes it came from
   - a plan in Project Planner and a requirement set in Requirements, both linked to the project
   - the Forge project that holds them all, marked sample: true
   Everything stays in this browser. Delete the project (and its work) from Forge to take it all away again. */
(function(){
'use strict';
const NAME='Outage Request';
const SOL={uname:'OutageRequestSample',name:'Outage Request (sample)',ver:'1.0.0.1',prefix:'rdp',file:'OutageRequestSample_1_0_0_1.zip'};
const rid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const xe=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* ---------- the data model: one list feeds the diagram and the solution ----------
   [logical name, display, Dataverse Diagram type, solution type, extra Dataverse Diagram flags] */
const TABLES=[
 {n:'rdp_outagerequest',d:'Outage request',color:'blue',note:'One row per outage a planner asks for',cols:[
  ['rdp_name','Reference','text(100)','nvarchar','primary, required'],
  ['rdp_description','Description','multiline','memo'],
  ['rdp_status','Status','choice(rdp_requeststatus)','picklist','required'],
  ['rdp_start','Start','dateonly','datetime','required'],
  ['rdp_end','End','dateonly','datetime','required'],
  ['rdp_locationid','Location','lookup(rdp_location)','lookup','behaviour: referential'],
  ['rdp_urgent','Urgent','yesno','bit'],
  ['rdp_sapworkorder','SAP work order','text(20)','nvarchar'],
  ['rdp_plannerid','Planner','lookup(systemuser)','lookup']]},
 {n:'rdp_outagesection',d:'Outage section',color:'blue',cols:[
  ['rdp_name','Name','text(100)','nvarchar','primary, required'],
  ['rdp_outagerequestid','Outage request','lookup(rdp_outagerequest)','lookup','required, behaviour: parental'],
  ['rdp_section','Section','int','int'],
  ['rdp_complete','Complete','yesno','bit']]},
 {n:'rdp_approval',d:'Approval',color:'purple',cols:[
  ['rdp_name','Name','text(100)','nvarchar','primary, required'],
  ['rdp_outagerequestid','Outage request','lookup(rdp_outagerequest)','lookup','required, behaviour: parental'],
  ['rdp_stage','Stage','choice(rdp_gate)','picklist','required'],
  ['rdp_outcome','Outcome','choice(rdp_outcome)','picklist'],
  ['rdp_approver','Approver','lookup(systemuser)','lookup'],
  ['rdp_comment','Comment','multiline','memo']]},
 {n:'rdp_location',d:'Location',color:'teal',cols:[
  ['rdp_name','Name','text(100)','nvarchar','primary, required'],
  ['rdp_assetnumber','Asset number','text(40)','nvarchar'],
  ['rdp_site','Site','text(100)','nvarchar']]},
 {n:'rdp_erams',d:'ERAMS assessment',color:'orange',cols:[
  ['rdp_name','Name','text(100)','nvarchar','primary, required'],
  ['rdp_outagerequestid','Outage request','lookup(rdp_outagerequest)','lookup','required, behaviour: parental'],
  ['rdp_risk','Risk score','int','int'],
  ['rdp_environmental','Environmental review','multiline','memo'],
  ['rdp_safety','Safety review','multiline','memo']]},
 {n:'rdp_stakeholder',d:'Stakeholder',color:'teal',cols:[
  ['rdp_name','Name','text(100)','nvarchar','primary, required'],
  ['rdp_outagerequestid','Outage request','lookup(rdp_outagerequest)','lookup','behaviour: referential'],
  ['rdp_email','Email','email','nvarchar'],
  ['rdp_role','Role','text(100)','nvarchar']]}];
const CHOICE_NAMES={rdp_requeststatus:'Request status',rdp_gate:'Gate',rdp_outcome:'Outcome'};
const CHOICES={rdp_requeststatus:['Draft','Submitted','Gate 1 approved','Assessed','Approved','Refused','Started','Closed'],rdp_gate:['Gate 1','HOC'],rdp_outcome:['Approved','Rejected','Sent back']};

function diagramDsl(){let s=`// The data model for the Outage Request sample. The same tables are in the sample solution,\n// so Forge ▸ Impact shows which flows and app parts use each one.\n\nProject "${NAME}" {\n  prefix: rdp\n  optionprefix: 10000\n  note: 'Outage requests, their two approval gates and the assessments between them'\n}\n\n`;
 for(const [k,v] of Object.entries(CHOICES))s+=`Choice ${k} "${CHOICE_NAMES[k]}" {\n${v.map(x=>`  ${x.replace(/[^A-Za-z0-9]/g,'')} "${x}"`).join('\n')}\n}\n\n`;
 for(const t of TABLES)s+=`Table ${t.n} "${t.d}" [ownership: user, color: ${t.color}] {\n${t.cols.map(c=>`  ${c[0]} "${c[1]}" ${c[2]}${c[4]?` [${c[4]}]`:''}`).join('\n')}${t.note?`\n  Note: '${t.note}'`:''}\n}\n\n`;
 s+=`Group "Request" [color: blue] {\n  rdp_outagerequest, rdp_outagesection, rdp_location\n}\n\nGroup "Approve and assess" [color: purple] {\n  rdp_approval, rdp_erams, rdp_stakeholder\n}\n`;
 return s}

/* ---------- the solution export ---------- */
const G={app:'6f1d3a20-5b7c-4e11-9a40-0c1e2d3f4a01',role:'6f1d3a20-5b7c-4e11-9a40-0c1e2d3f4a02',gen:'6f1d3a20-5b7c-4e11-9a40-0c1e2d3f4a03',
 form:'6f1d3a20-5b7c-4e11-9a40-0c1e2d3f4b',view:'6f1d3a20-5b7c-4e11-9a40-0c1e2d3f4c',flow:'6f1d3a20-5b7c-4e11-9a40-0c1e2d3f4d'};
const num=(g,i)=>g+String(i).padStart(2,'0');
const L=d=>`<LocalizedNames><LocalizedName description="${xe(d)}" languagecode="1033" /></LocalizedNames>`;
function entityXml(t,i){const attrs=t.cols.map(c=>`<attribute PhysicalName="${c[0]}"><Type>${c[3]}</Type><LogicalName>${c[0]}</LogicalName><IsCustomField>1</IsCustomField>${c[0]==='rdp_name'?'<DisplayMask>PrimaryName|ValidForAdvancedFind|ValidForForm|ValidForGrid|RequiredForForm</DisplayMask>':''}${/^choices?\(/.test(c[2])?`<OptionSetName>${c[2].replace(/^\w+\((\w+)\)$/,'$1')}</OptionSetName>`:''}<displaynames><displayname description="${xe(c[1])}" languagecode="1033" /></displaynames></attribute>`).join('');
 const fields=t.cols.map(c=>c[0]);const sub=TABLES.filter(x=>x.cols.some(c=>c[2]===`lookup(${t.n})`));
 const form=`<forms type="main"><systemform><formid>{${num(G.form,i)}}</formid>${L('Information')}<FormActivationState>1</FormActivationState><form><tabs><tab name="general"><labels><label description="General" languagecode="1033" /></labels><columns><column width="100%"><sections><section name="details"><rows>${fields.map(f=>`<row><cell><control id="${f}" datafieldname="${f}" /></cell></row>`).join('')}</rows></section>${sub.map(x=>`<section name="${x.n}"><rows><row><cell><control id="grid_${x.n}"><parameters><TargetEntityType>${x.n}</TargetEntityType></parameters></control></cell></row></rows></section>`).join('')}</sections></column></columns></tab></tabs>${t.n==='rdp_outagerequest'?'<formLibraries><Library name="rdp_/scripts/outagerequest.js" /></formLibraries><events><event name="onload"><Handlers><Handler functionName="OutageRequest.onLoad" libraryName="rdp_/scripts/outagerequest.js" enabled="true" /></Handlers></event><event name="onchange" attribute="rdp_start"><Handlers><Handler functionName="OutageRequest.checkWindow" libraryName="rdp_/scripts/outagerequest.js" enabled="true" /></Handlers></event></events>':''}</form></systemform></forms>`;
 const view=`<savedquery><savedqueryid>{${num(G.view,i)}}</savedqueryid>${L('Active '+t.d.toLowerCase()+'s')}<querytype>0</querytype><isdefault>1</isdefault><layoutxml><grid name="resultset"><row name="result">${fields.slice(0,5).map(f=>`<cell name="${f}" width="150" />`).join('')}</row></grid></layoutxml><fetchxml><fetch version="1.0" mapping="logical"><entity name="${t.n}">${fields.slice(0,5).map(f=>`<attribute name="${f}" />`).join('')}<order attribute="rdp_name" descending="false" /><filter type="and"><condition attribute="statecode" operator="eq" value="0" /></filter></entity></fetch></fetchxml></savedquery>`;
 return`<Entity><Name LocalizedName="${xe(t.d)}">${t.n}</Name><EntityInfo><entity Name="${t.n}">${L(t.d)}<EntitySetName>${t.n}s</EntitySetName><attributes>${attrs}</attributes></entity></EntityInfo><FormXml>${form}</FormXml><SavedQueries><savedqueries>${view}</savedqueries></SavedQueries></Entity>`}
const FLOWS=[
 {name:'Outage request: send for gate 1',file:'OutageRequestSendforgate1',def:{
  triggers:{When_a_request_is_submitted:dv('SubscribeWebhookTrigger',{'subscriptionRequest/message':3,'subscriptionRequest/entityname':'rdp_outagerequest','subscriptionRequest/scope':4,'subscriptionRequest/filteringattributes':'rdp_status','subscriptionRequest/filterexpression':'rdp_status eq 100000001'})},
  actions:{Get_the_location:dv('GetItem',{entityName:'rdp_locations',recordId:"@triggerOutputs()?['body/_rdp_locationid_value']",'$select':'rdp_name,rdp_site'},{}),
   Add_the_gate_1_approval:dv('CreateRecord',{entityName:'rdp_approvals','item/rdp_name':"@concat('Gate 1 ', triggerOutputs()?['body/rdp_name'])",'item/rdp_outagerequestid@odata.bind':"@concat('rdp_outagerequests(', triggerOutputs()?['body/rdp_outagerequestid'], ')')",'item/rdp_stage':100000000},{Get_the_location:['Succeeded']}),
   Email_the_approver:o365({To:"@{outputs('Get_the_location')?['body/rdp_site']}-approvers@contoso.com",Subject:"@{triggerOutputs()?['body/rdp_name']} needs gate 1 approval"},{Add_the_gate_1_approval:['Succeeded']})}}},
 {name:'Outage request: notify the planning team',file:'OutageRequestNotifytheplanningteam',def:{
  triggers:{When_a_request_is_added:dv('SubscribeWebhookTrigger',{'subscriptionRequest/message':1,'subscriptionRequest/entityname':'rdp_outagerequest','subscriptionRequest/scope':4})},
  actions:{List_stakeholders:dv('ListRecords',{entityName:'rdp_stakeholders','$select':'rdp_email,rdp_role','$filter':"_rdp_outagerequestid_value eq '@{triggerOutputs()?['body/rdp_outagerequestid']}'"},{}),
   Post_in_the_planning_channel:{type:'OpenApiConnection',inputs:{host:{connectionName:'shared_teams',operationId:'PostMessageToConversation',apiId:'/providers/Microsoft.PowerApps/apis/shared_teams'},parameters:{poster:'Flow bot',location:'Channel','body/messageBody':"New outage request @{triggerOutputs()?['body/rdp_name']} from @{triggerOutputs()?['body/rdp_start']}"}},runAfter:{List_stakeholders:['Succeeded']}}}}},
 {name:'Outage request: book the outage in the calendar',file:'OutageRequestBooktheoutage',def:{
  triggers:{When_HOC_decides:dv('SubscribeWebhookTrigger',{'subscriptionRequest/message':3,'subscriptionRequest/entityname':'rdp_approval','subscriptionRequest/scope':4,'subscriptionRequest/filteringattributes':'rdp_outcome'})},
  actions:{Get_the_request:dv('GetItem',{entityName:'rdp_outagerequests',recordId:"@triggerOutputs()?['body/_rdp_outagerequestid_value']"},{}),
   Approved:{type:'If',expression:{and:[{equals:["@triggerOutputs()?['body/rdp_outcome']",100000000]}]},runAfter:{Get_the_request:['Succeeded']},
    actions:{Mark_the_request_approved:dv('UpdateRecord',{entityName:'rdp_outagerequests',recordId:"@outputs('Get_the_request')?['body/rdp_outagerequestid']",'item/rdp_status':100000004},{}),
     Add_to_the_outage_calendar:{type:'OpenApiConnection',inputs:{host:{connectionName:'shared_office365',operationId:'V4CalendarPostItem',apiId:'/providers/Microsoft.PowerApps/apis/shared_office365'},parameters:{table:'Outages',item:{subject:"@outputs('Get_the_request')?['body/rdp_name']",start:"@outputs('Get_the_request')?['body/rdp_start']",end:"@outputs('Get_the_request')?['body/rdp_end']"}}},runAfter:{Mark_the_request_approved:['Succeeded']}}},
    else:{actions:{Mark_the_request_refused:dv('UpdateRecord',{entityName:'rdp_outagerequests',recordId:"@outputs('Get_the_request')?['body/rdp_outagerequestid']",'item/rdp_status':100000005},{})}}}}}},
 {name:'Outage request: update SAP work orders',file:'OutageRequestUpdateSAP',def:{
  triggers:{When_an_outage_closes:dv('SubscribeWebhookTrigger',{'subscriptionRequest/message':3,'subscriptionRequest/entityname':'rdp_outagerequest','subscriptionRequest/scope':4,'subscriptionRequest/filteringattributes':'rdp_status,rdp_end'})},
  actions:{Send_to_SAP:{type:'Http',inputs:{method:'PATCH',uri:"https://sap.contoso.com/api/workorders/@{triggerOutputs()?['body/rdp_sapworkorder']}",body:{status:'CLOSED',finished:"@triggerOutputs()?['body/rdp_end']"}},runAfter:{}},
   Clear_urgent:dv('UpdateRecord',{entityName:'rdp_outagerequests',recordId:"@triggerOutputs()?['body/rdp_outagerequestid']",'item/rdp_urgent':false},{Send_to_SAP:['Succeeded']})}}}];
function dv(op,parameters,runAfter){const a={type:op==='SubscribeWebhookTrigger'?'OpenApiConnectionWebhook':'OpenApiConnection',inputs:{host:{connectionName:'shared_commondataserviceforapps',operationId:op,apiId:'/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps'},parameters}};if(runAfter)a.runAfter=runAfter;return a}
function o365(p,runAfter){return{type:'OpenApiConnection',inputs:{host:{connectionName:'shared_office365',operationId:'SendEmailV2',apiId:'/providers/Microsoft.PowerApps/apis/shared_office365'},parameters:{'emailMessage/To':p.To,'emailMessage/Subject':p.Subject,'emailMessage/Body':'<p>Open the request in the Outage Request app.</p>'}},runAfter}}
const flowFile=(f,i)=>`Workflows/${f.file}-${num(G.flow,i).toUpperCase()}.json`;
function flowJson(f){return JSON.stringify({properties:{connectionReferences:{shared_commondataserviceforapps:{runtimeSource:'embedded',connection:{connectionReferenceLogicalName:'rdp_dataverse'},api:{name:'shared_commondataserviceforapps'}},shared_office365:{runtimeSource:'embedded',connection:{connectionReferenceLogicalName:'rdp_office365'},api:{name:'shared_office365'}},shared_teams:{runtimeSource:'embedded',connection:{connectionReferenceLogicalName:'rdp_teams'},api:{name:'shared_teams'}}},
 definition:{$schema:'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',contentVersion:'1.0.0.0',parameters:{$connections:{defaultValue:{},type:'Object'},$authentication:{defaultValue:{},type:'SecureObject'}},...f.def}},schemaVersion:'1.0.0.0'},null,2)}
function customizations(){const rels=[];for(const t of TABLES)for(const c of t.cols){const m=/^lookup\((rdp_\w+)\)$/.exec(c[2]);if(m)rels.push(`<EntityRelationship Name="rdp_${m[1].slice(4)}_${t.n.slice(4)}_${c[0].slice(4)}"><EntityRelationshipType>OneToMany</EntityRelationshipType><ReferencingEntityName>${t.n}</ReferencingEntityName><ReferencedEntityName>${m[1]}</ReferencedEntityName><ReferencingAttributeName>${c[0]}</ReferencingAttributeName></EntityRelationship>`)}
 const wf=FLOWS.map((f,i)=>`<Workflow WorkflowId="{${num(G.flow,i)}}" Name="${xe(f.name)}"><JsonFileName>/${flowFile(f,i)}</JsonFileName><Type>1</Type><Category>5</Category><StateCode>1</StateCode><StatusCode>2</StatusCode>${L(f.name)}</Workflow>`).join('');
 const comps=TABLES.map(t=>`<AppModuleComponent type="1" schemaName="${t.n}" />`).join('')+`<AppModuleComponent type="62" schemaName="rdp_outagerequest" />`;
 const sub=(id,t)=>`<SubArea Id="${id}" Entity="${t}"><Titles><Title LCID="1033" Title="${xe(TABLES.find(x=>x.n===t).d)}s" /></Titles></SubArea>`;
 const sitemap=`<AppModuleSiteMap><SiteMapUniqueName>rdp_outagerequest</SiteMapUniqueName><SiteMap><Area Id="outages"><Titles><Title LCID="1033" Title="Outages" /></Titles><Group Id="requests"><Titles><Title LCID="1033" Title="Requests" /></Titles>${sub('sub_requests','rdp_outagerequest')}${sub('sub_approvals','rdp_approval')}<SubArea Id="sub_planner" GenPageId="{${G.gen}}"><Titles><Title LCID="1033" Title="Outage planner" /></Titles></SubArea></Group><Group Id="setup"><Titles><Title LCID="1033" Title="Set-up" /></Titles>${sub('sub_locations','rdp_location')}${sub('sub_stakeholders','rdp_stakeholder')}</Group></Area></SiteMap></AppModuleSiteMap>`;
 const app=`<AppModule><UniqueName>rdp_outagerequest</UniqueName><IntroducedVersion>1.0.0.0</IntroducedVersion><statecode>0</statecode><FormFactor>1</FormFactor><ClientType>4</ClientType>${L(NAME)}<Descriptions><Description description="Raise, approve and run planned outages" languagecode="1033" /></Descriptions><AppModuleComponents>${comps}</AppModuleComponents><AppModuleRoleMaps><Role id="{${G.role}}" /></AppModuleRoleMaps></AppModule>`;
 const role=`<Role id="{${G.role}}" name="Outage planner"><RolePrivileges>${TABLES.map(t=>`<RolePrivilege name="prvRead${t.n}" level="Global" /><RolePrivilege name="prvWrite${t.n}" level="Basic" />`).join('')}</RolePrivileges></Role>`;
 const wr=`<WebResource><Name>rdp_/scripts/outagerequest.js</Name><DisplayName>Outage request form script</DisplayName><WebResourceType>3</WebResourceType><FileName>/WebResources/rdp_/scripts/outagerequest.js</FileName></WebResource>`;
 return`<?xml version="1.0" encoding="utf-8"?><ImportExportXml xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Entities>${TABLES.map(entityXml).join('')}</Entities><optionsets>${Object.entries(CHOICES).map(([k,v])=>`<optionset Name="${k}" localizedName="${xe(CHOICE_NAMES[k])}"><OptionSetType>picklist</OptionSetType><IsGlobal>1</IsGlobal><options>${v.map((x,i)=>`<option value="${100000000+i}"><labels><label description="${xe(x)}" languagecode="1033" /></labels></option>`).join('')}</options></optionset>`).join('')}</optionsets><Roles>${role}</Roles><Workflows>${wf}</Workflows><EntityRelationships>${rels.join('')}</EntityRelationships><connectionreferences><connectionreference connectionreferencelogicalname="rdp_dataverse"><connectorid>/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps</connectorid></connectionreference><connectionreference connectionreferencelogicalname="rdp_office365"><connectorid>/providers/Microsoft.PowerApps/apis/shared_office365</connectorid></connectionreference><connectionreference connectionreferencelogicalname="rdp_teams"><connectorid>/providers/Microsoft.PowerApps/apis/shared_teams</connectorid></connectionreference></connectionreferences><WebResources>${wr}</WebResources><AppModuleSiteMaps>${sitemap}</AppModuleSiteMaps><AppModules>${app}</AppModules><Languages><Language>1033</Language></Languages></ImportExportXml>`}
const SOLXML=`<?xml version="1.0" encoding="utf-8"?><ImportExportXml version="9.2" SolutionPackageVersion="9.2" languagecode="1033"><SolutionManifest><UniqueName>${SOL.uname}</UniqueName>${L(SOL.name)}<Version>${SOL.ver}</Version><Managed>0</Managed><Publisher><UniqueName>forgesample</UniqueName><CustomizationPrefix>${SOL.prefix}</CustomizationPrefix><CustomizationOptionValuePrefix>10000</CustomizationOptionValuePrefix></Publisher></SolutionManifest></ImportExportXml>`;
const FORMJS=`// Outage request main form
var OutageRequest = OutageRequest || {};
OutageRequest.onLoad = function (ctx) {
  var f = ctx.getFormContext();
  f.getControl("rdp_sapworkorder").setDisabled(true);
};
OutageRequest.checkWindow = function (ctx) {
  var f = ctx.getFormContext(), start = f.getAttribute("rdp_start").getValue();
  var weeks = start ? (start - new Date()) / 6048e5 : 99;
  f.getAttribute("rdp_urgent").setValue(weeks < 6);
};
`;
const PAGE=`import * as React from "react";
import type { GeneratedComponentProps } from "./RuntimeTypes";

// Outage planner: a week-by-week board of approved and pending outages, with drag to move dates.
export default function OutagePlanner({ dataApi }: GeneratedComponentProps) {
  const [rows, setRows] = React.useState<any[]>([]);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    dataApi.queryTable("rdp_outagerequest", { select: ["rdp_name", "rdp_start", "rdp_end", "rdp_status", "rdp_locationid"], filter: "rdp_status ne 100000005" })
      .then(r => setRows(r.rows)).catch(e => setError(String(e)));
    dataApi.queryTable("rdp_location", { select: ["rdp_name", "rdp_site"] });
  }, []);
  async function move(id: string, start: string, end: string) {
    try { await dataApi.updateRow("rdp_outagerequest", id, { "rdp_start": start, "rdp_end": end }); }
    catch (e) { setError("Couldn’t move the outage: " + e); }
  }
  return <div className="planner">{error && <p role="alert">{error}</p>}{rows.map(r => <div key={r.rdp_name}>{r.rdp_name}</div>)}</div>;
}
`;
async function solutionZip(Suite){const files=[['[Content_Types].xml','<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/octet-stream" /><Default Extension="json" ContentType="application/octet-stream" /></Types>'],
  ['solution.xml',SOLXML],['customizations.xml',customizations()],['WebResources/rdp_/scripts/outagerequest.js',FORMJS],
  ...FLOWS.map((f,i)=>[flowFile(f,i),flowJson(f)]),
  [`uxagentprojects/${G.gen}/uxagentproject.xml`,`<uxagentproject><name>Outage planner</name></uxagentproject>`],
  [`uxagentprojects/${G.gen}/filecontent/config.json`,JSON.stringify({model:'sample',dataSources:['rdp_outagerequest','rdp_location']})],
  [`uxagentprojects/${G.gen}/filecontent/firstPrompt.json`,JSON.stringify({userMessage:'A planner board of outages by week, coloured by status, where I can drag an outage to new dates.'})],
  [`uxagentprojects/${G.gen}/filecontent/page.tsx`,PAGE]];
 return(await Suite.zip(files)).arrayBuffer()}

/* ---------- Process Canvas boards (the same processes Project Planner and Requirements point at) ---------- */
function boards(now){const step={manual:t=>`-> ${t} {"type": "manual"}`,form:t=>`-> ${t} {"type": "user"}`,flow:t=>`-> ${t} {"type": "service"}`,review:t=>`-> ${t} {"type": "review"}`,integration:t=>`-> ${t} {"type": "integration"}`};
 const P=(pid,name,extra,body)=>({id:rid('p'),code:`Process ${pid} {\n\tname: "${name}"\n${extra}}\n\n${body.join('\n')}\n`});
 const lanes=l=>'\tlanes {\n'+Object.entries(l).map(([k,v])=>`\t\t${k}: "${v}"`).join('\n')+'\n\t}\n';
 const b1={id:rid('b'),name:'Outage Request To Be',updated:now,items:[],sols:[],procs:[
  P('initiation','Initiation','\tgroup: Request\n'+lanes({I:'Initiator',S:'System'}),['\\> Outage needed [I]',step.manual('Agree scope with the asset owner [I]'),'-> Raise the outage request [I] {"type": "user", "form": "Asset, dates, reason"}','G> Inside the planning window? [I]','\tY> |Yes|','\t\t-> Add section 1 details [I] {"type": "user"}','\tN> |No|','\t\t/> Raise as an urgent request [I]',step.flow('Send for gate 1 [S]'),step.form('Attach supporting documents [I]'),step.flow('Notify the outage planning team [S]'),'/> Request submitted [S]']),
  P('gate_1','Gate 1 approval','\tgroup: Approve and assess\n\tgate: "Gate 1"\n'+lanes({A:'Approver',S:'System'}),['\\> Request submitted [S]',step.review('Review the request [A]'),'G> Approve? [A]','\tY> |Approved|','\t\t-> Notify the initiator [S] {"type": "service"}','\t\t/> Gate 1 passed [S]','\tN> |Rejected|','\t\t/> Returned to the initiator [A]']),
  P('section_2','Section 2 assessment','\tgroup: Approve and assess\n\tgate: "Gate 2"\n'+lanes({S:'System',E:'Environmental',H:'Safety',N:'Network'}),['\\> Gate 1 passed [S]',step.integration('Pull asset data from SAP [S]'),step.review('Environmental review [E]'),step.review('Safety review [H]'),step.review('Network impact review [N]'),'/> Assessment complete [N]']),
  P('hoc','HOC approval','\tgroup: Approve and assess\n\tgate: "Approval"\n'+lanes({H:'Head of control',S:'System'}),['\\> Assessment complete [S]',step.review('Head of control review [H]'),step.flow('Book the outage in the calendar [S]'),'G> Approve the outage? [H]','\tY> |Approved|','\t\t/> Outage approved [H]','\tN> |Rejected|','\t\t/> Outage refused [H]']),
  P('start_end','Outage start and end','\tgroup: Run\n'+lanes({F:'Field team',S:'System'}),['\\> Outage day [F]',step.form('Confirm the outage has started [F]'),step.form('Confirm the outage has ended [F]'),step.integration('Update SAP work orders [S]'),'/> Outage closed [S]'])]};
 const b2={id:rid('b'),name:'Hydro workshop notes',updated:now,items:[],sols:[],procs:[
  P('as_is','As-is outage request (email and spreadsheet)','\ttags: work product, as-is\n',['\\> Outage needed',step.manual('Email the planner'),step.manual('Copy into the outage spreadsheet'),step.manual('Chase approvers by email'),step.manual('Update the spreadsheet'),step.manual('Phone the control room'),step.manual('File the emails'),'/> Outage booked']),
  P('pain_points','Pain points and ideas','\ttags: work product, workshop\n',['\\> Workshop',step.manual('No single view of requests'),step.manual('Approvals lost in email'),step.manual('SAP keyed twice'),step.manual('No audit trail'),'/> Ideas captured']),
  P('bulk_upload','Bulk upload of planned work','',['\\> Quarterly plan ready',step.form('Upload the planned work spreadsheet'),step.integration('Validate against SAP'),step.review('Planner checks the import'),'/> Requests created'])]};
 return[b1,b2]}

/* ---------- Project Planner and Requirements ---------- */
const PPML=`// Project Planner: write the plan here, see it on the right.
// Give a stream an estimate (~6w) and split it by % or ~days.
// Press Syntax for the full list. Dragging bars on the timeline edits this code.

Plan "Outage Request" {
	start: 2027-01-04
	forge: "Outage Request"
	holidays: england-wales, scotland
	week: Mon-Fri
	weekends: no
	sprint: 2w
}

People {
	JF: "Jack" [Solution architect]
	PR: "Priya" [Power Platform developer]
	TM: "Tom" [Power Platform developer, scotland]
	AN: "Ana" [Tester, 60%]
	PT: "Outage planning team" [external]
	EN: "Environmental team" [external]
	SAP: "SAP team" [external]
	IT: "IT service desk" [external]
}

Off {
	2027-01-25..2027-01-26 JF "Training"
	2027-02-15..2027-02-19 TM "Half term"
	2027-04-05..2027-04-09 PR "Annual leave"
}

Stream #mobilise "Mobilise" ~1w [A: JF, I: PT] {
	-> Kick-off and backlog walk-through ~1d [R: JF, C: PT] done
	-> Dev, test and prod environments ~2d [R: JF, C: IT] after @capacity done
	!> #capacity Dataverse capacity approval until 2027-01-08 [IT] done
}

Stream #data "Data model" ~1.5w [R: PR, A: JF] after @mobilise {
	-> #tables Outage request and sections 40% done {"from": "dd:rdp_outagerequest, rdp_outagesection"}
	-> Approval, location, stakeholder 30% [R: TM] with @tables doing 70% {"from": "dd:rdp_approval, rdp_location, rdp_stakeholder"}
	-> ERAMS assessment 30% done {"from": "dd:rdp_erams", "cols": 15}
}

Stream #build "Build the app" ~6w ±25% [R: PR, A: JF, C: PT, I: EN] after @data {
	-> #init Initiation and Section 1 forms 25% doing 60% {"from": "pc:Initiation", "steps": 5}
	-> #g1 Gate 1 approval flow 15% [R: TM] with @init {"from": "pc:Gate 1 approval"}
	M> Gate 1 ready to test
	-> #s2 Section 2 assessment 25% after @init @sapspec {"from": "pc:Section 2 assessment"}
	!> #sapspec SAP interface spec until 2027-02-05 [SAP]
	-> #hoc HOC approval 20% [R: TM, C: EN] after @g1 {"from": "pc:HOC approval"}
	-> #sync Outage start, end and calendar sync 15% [R: TM] with @s2
	M> Gate 2 ready to test after @sync @hoc
		+> Section 2 and HOC built @s2 @hoc
		+> UAT scripts written [AN]
		+> ERAMS data owner signed off done
}

Stream #test "Test and release" ~3-5w [R: AN, A: JF, C: PT] after @build {
	-> System test 25%
	-> User acceptance testing 50% [R: PT, C: AN]
	-> Prod deployment ~1d [R: JF]
	M> Go live
}

Stream #care "Hypercare" ~2w [R: PR, A: JF, I: PT] after @test

RAID {
	R #r_sap SAP spec may slip past early February [JF] affects @s2 @sync high
	R #r_uat Planning team busy with winter outages during UAT [PT] affects @user_acceptance_testing medium
	A Environmental team reviews in the app, not by email
	I #i_data No ERAMS test data yet [AN] affects @erams_assessment
	D 2027-01-06 Dataverse tables, not SharePoint lists, for outage data [JF]
}
Baseline "Agreed at kick-off" 2026-12-14 {
	kick_off_and_backlog_walk_through: 2027-01-04..2027-01-04
	dev_test_and_prod_environments: 2027-01-11..2027-01-12
	tables: 2027-01-15..2027-01-19
	approval_location_stakeholder: 2027-01-15..2027-01-19
	erams_assessment: 2027-01-20..2027-01-22
	init: 2027-01-25..2027-02-03
	g1: 2027-01-25..2027-01-29
	gate_1_ready_to_test: 2027-02-01
	s2: 2027-02-03..2027-02-12
	hoc: 2027-02-01..2027-02-08
	sync: 2027-02-15..2027-02-19
	gate_2_ready_to_test: 2027-02-22
	system_test: 2027-02-23..2027-03-05
	user_acceptance_testing: 2027-03-08..2027-03-19
	prod_deployment: 2027-03-22..2027-03-22
	go_live: 2027-03-23
	care: 2027-04-05..2027-04-16
}
`;
const RQML=`// Requirements: write them here, see them on the right.
// R> requirement, U> user story, N> non-functional, ?> question, A> assumption, D> decision.
// After the text: priority (must, should, could, wont), status, [who raised it, owner: who owns it],
// from @source, needs @ID, and traces to the Forge project: pc:"Process", dd:table, pp:#task, aa:"App".
// Press Syntax for the full list. Changing status on the board or in Details edits this code.

Requirements "Outage Request" {
	forge: "Outage Request"
	prefix: OR
	owner: JF
}

People {
	JF: "Jack" [Solution architect]
	PT: "Outage planning team" [Business]
	EN: "Environmental team" [Business]
	HOC: "Head of operations" [Approver]
	IT: "IT service desk" [IT]
}

Sources {
	#ws1 "Hydro workshop: emergent work" 2026-11-20 [PT, JF]
	#ws2 "Hydro workshop: bulk upload" 2026-11-27 [PT]
	#tobe "Outage Request To Be" 2026-12-01 [JF]
}

Epic "Raise a request" {
	R> OR-001 Planners raise an outage request from one form instead of email and a spreadsheet [PT, owner: JF] must building from @ws1 pc:"Initiation" dd:rdp_outagerequest pp:#init
		AC> Every mandatory Section 1 field is checked before the request can be submitted pass
		AC> A submitted request gets a reference number pass
		AC> The planner sees the request in My requests straight away
		note: Replaces the outage request email and the shared spreadsheet
	U> OR-002 As a planner I want to pick assets and isolation points from a list so that I don't type equipment numbers [PT] must agreed from @ws1 pc:"Initiation/Raise the outage request" dd:rdp_location
		AC> Assets come from SAP and can be searched by name or number
		AC> More than one isolation point can be picked
	R> OR-003 "Bulk upload of planned outages from the annual plan" [PT] should review from @ws2 needs @OR-001 pc:"Bulk upload of planned work"
	R> OR-004 The outage planning team is told when a request is submitted should agreed [PT] pc:"Initiation/Notify the outage planning team"
		AC> An email and a Teams message go to the team's shared mailbox and channel
	?> Q-1 Can a planner withdraw a request after Gate 1? [PT] open from @ws1
}

Epic "Approve and assess" {
	R> OR-010 Gate 1 approval routes to the right approver for the site [HOC, owner: JF] must agreed from @tobe pc:"Gate 1 approval" dd:rdp_approval pp:#g1
		AC> The approver for the request's site gets the approval
		AC> Approve, reject or send back, with a comment
	R> OR-011 Section 2 pulls asset data from SAP [IT] must draft pc:"Section 2 assessment/Pull asset data from SAP" needs @Q-2
	R> OR-012 The environmental team reviews every Section 2 [EN] should agreed pc:"Section 2 assessment/Environmental review"
		AC> The review is a required step before HOC approval
	R> OR-013 "HOC approves or rejects from Teams" [HOC] could review pc:"HOC approval" pp:#hoc
	?> Q-2 Is the SAP interface an API or a nightly file? [IT] open
	A> A-1 Every approver has a Power Apps licence [IT] open
	D> D-1 Requests are kept in Dataverse, not SharePoint 2026-12-01 [JF]
}

Epic "Run the outage" {
	R> OR-020 Record the actual start and end of an outage [PT] should draft pc:"Outage start and end" dd:rdp_outagerequest
	R> OR-021 The outage calendar updates when dates change [PT] could draft pc:"HOC approval/Book the outage in the calendar" pp:#sync
	R> OR-022 Print a paper permit wont rejected [PT]
		note: Agreed at the workshop that permits stay in the permit system
}

Epic "Quality" {
	N> OR-030 Forms open in under 3 seconds on site Wi-Fi [IT] should agreed #performance
		AC> Measured on the site network with 50 open requests
	N> OR-031 Only planners and approvers can see requests [IT] must agreed #security dd:rdp_outagerequest
		AC> Read access is limited by security role and business unit
}
`;
const intro=(s,what)=>s.replace(/^(\/\/[^\n]*\n)+/,`// The ${what} of the Forge sample project “${NAME}”. It links to the project with forge: below,\n// so its processes, tables and tasks open the other apps. Delete the project in Forge to remove the sample.\n`);
function rqml(){return intro(RQML,'requirements').replace('pp:#init\n','pp:#init aa:"Outage Request"\n').replace('pc:"Outage start and end" dd:rdp_outagerequest','pc:"Outage start and end" dd:rdp_outagerequest aa:"Outage planner"')}

/* ---------- putting it together ---------- */
function put(key,list,obj){let st;try{st=JSON.parse(localStorage.getItem(key)||'null')}catch(e){}st=st&&typeof st==='object'?st:{};st[list]=st[list]||{};st.deleted=st.deleted||{};
 st[list][obj.id]=obj;delete st.deleted[obj.id];if(!st.cur||!st[list][st.cur])st.cur=obj.id;
 try{localStorage.setItem(key,JSON.stringify(st))}catch(e){throw new Error('This browser’s storage is full, so the sample couldn’t be added')}}
async function create(Suite){const now=Date.now();
 const sol=await Suite.indexZip(await solutionZip(Suite),SOL.file);
 const [b1,b2]=boards(now);put('pcanvas.v1','boards',b1);put('pcanvas.v1','boards',b2);
 const dg={id:rid('p'),name:'Outage data model',dsl:diagramDsl(),layout:{t:{},n:{},c:{}},views:[],view:'all',s:{names:'logical',types:true,system:false,keys:false,labels:true,snap:true,arrange:'lr',spacing:'normal'},updated:now};
 put('dvdiagram.v1','projects',dg);
 const w=Suite.createWork(NAME,'Sample project: one piece of work in every Forge app. The solution is made up, so nothing here touches a real environment. Delete the project, with its work, to remove it all.',[{a:'pc',id:b1.id},{a:'pc',id:b2.id},{a:'dd',id:dg.id},{a:'sol',id:sol.key}],{sample:true});
 const pp={id:rid('pl'),name:NAME,src:intro(PPML,'plan'),work:w.id,created:now,updated:now};put('projectplanner.v1','plans',pp);
 const rq={id:rid('rq'),name:NAME,src:rqml(),work:w.id,created:now,updated:now};put('requirements.v1','sets',rq);
 Suite.link(sol.key,'dd',dg.id);Suite.link(sol.key,'pc',b1.id);
  return{work:Suite.work(w.id),sol,boards:[b1,b2],diagram:dg,plan:pp,reqs:rq}}

window.ForgeSample={create,NAME,SOL};
})();
