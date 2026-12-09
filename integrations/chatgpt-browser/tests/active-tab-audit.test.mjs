import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {JSDOM} from "jsdom";
const source=readFileSync(new URL("../extension/active-tab-audit.js",import.meta.url),"utf8");
function setup(){
 const url="https://example.com/";
 const tab={id:7,active:true,status:"complete",url};
 const metrics={titleLength:14,descriptionLength:0};
 let capture={url,metrics,checks:[{rule:"missing-description",category:"SEO",severity:"medium",kind:"detected",finding:"Missing meta description",evidence:"No nonempty meta description",recommendation:"Add a description."}]};
 let calls=[],saved={},injections=0,axeResult={status:"completed",checks:[{rule:"axe:button-name",category:"Accessibility",severity:"high",kind:"detected",finding:"Buttons must have discernible text",evidence:"axe-core button-name · 2 affected node(s)",recommendation:"Name the buttons."}],incompleteRules:1,violationRules:1};
 let native=m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1}:{ok:true,output:JSON.stringify({status:"partial",summary:"Limited structural audit.",observations:[]})};
 const context=vm.createContext({URL,Date,JSON,Number,crypto:{randomUUID:()=>"preview-id"},CODEANALYZER_ORIGINS:["https://codeanalyzerboto.lovable.app"],eligible:u=>u.includes("chatgpt.com"),codeAnalyzerSender:s=>s?.dashboard===true,analysisRunning:null,fixBusy:false,
 chrome:{runtime:{getURL:p=>"extension://test/"+p},tabs:{get:async()=>tab},scripting:{executeScript:async options=>{injections++;return [{result:options.files?undefined:options.func.name==="runActiveAxe"?axeResult:capture}]}},storage:{local:{get:async()=>saved,set:async v=>Object.assign(saved,v)}}},
 requestNativeCodex:async m=>{calls.push(m);return native(m);}});
 vm.runInContext(source,context);
 const handle=context.handleActiveTabAudit,side={url:"extension://test/sidepanel.html"};
 return {tab,side,calls,saved,handle,preview:()=>handle({type:"activeAuditPreview",tabId:7,url},side),setCapture:v=>{capture=v;},setAxe:v=>{axeResult=v;},setNative:v=>{native=v;},injections:()=>injections};
}
test("only the extension sidebar can capture; capture alone never sends evidence",async()=>{
 const s=setup();
 assert.equal((await s.handle({type:"activeAuditPreview",tabId:7,url:s.tab.url},{tab:{id:1}})).ok,false);
 assert.equal(s.injections(),0);
 const r=await s.preview();assert.equal(r.ok,true);assert.equal(s.calls.length,0);
 assert.equal((await s.handle({type:"activeAuditAnalyze",id:r.id,approved:false},s.side)).ok,false);
 assert.equal(s.calls.length,0);
});
test("approved snapshot is single-use, saved separately, and available only to extension sidebar",async()=>{
 const s=setup(),r=await s.preview();
 assert.equal((await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side)).ok,true);
 assert.equal(s.calls[1].type,"active_tab_audit");assert.equal(s.calls[1].evidence.metrics.titleLength,14);
 assert.equal((await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side)).ok,false);
 assert.equal((await s.handle({type:"activeAuditReadHistory"},{dashboard:true,tab:{id:7}})).ok,false);
 const result=await s.handle({type:"activeAuditReadHistory"},s.side);
 assert.equal(result.reports[0].mode,"active-tab");assert.equal(result.reports[0].status,"partial");
});
test("restricted content and changed tab cannot send evidence",async()=>{
 const s=setup();s.setCapture({error:"Page restricted."});
 assert.equal((await s.preview()).ok,false);assert.equal(s.calls.length,0);
 s.setCapture({url:s.tab.url,metrics:{titleLength:14}});
 const r=await s.preview();s.tab.url="https://other.example/";
 assert.equal((await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side)).ok,false);
 assert.equal(s.calls.length,0);
});
test("private URLs and credential-bearing query strings are rejected before capture",async()=>{
 const s=setup();
 for(const url of ["https://localhost/","https://example.com/?token=secret","https://127.0.0.1/","https://chatgpt.com/"]){
  s.tab.url=url;
  assert.equal((await s.handle({type:"activeAuditPreview",tabId:7,url},s.side)).ok,false);
 }
 assert.equal(s.injections(),0);assert.equal(s.calls.length,0);
});

test("existing saved audit is recovered and preserved when saving a new one",async()=>{
 const s=setup();const old={id:"old",mode:"active-tab",url:"https://example.com/",summary:"Old report",observations:[]};
 s.saved.gcrActiveTabAuditV1=old;
 assert.equal((await s.handle({type:"activeAuditReadHistory"},s.side)).reports[0].id,"old");
 const r=await s.preview();const result=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side);
 assert.equal(result.ok,true);assert.equal(result.reports.length,2);
 assert.equal(result.reports[1].id,"old");
 assert.equal(s.saved.gcrActiveTabAuditHistoryV1.length,2);
 assert.equal((await s.handle({type:"activeAuditReadHistory"},s.side)).reports.length,2);
});

test("prioritized deterministic findings are saved and raw page checks are not sent to Codex",async()=>{
 const s=setup(),r=await s.preview();
 assert.equal(r.evidence.accessibility.status,"completed");
 assert.equal(r.evidence.checks.length,2);
 const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side);
 assert.equal(a.ok,true);
 const report=a.reports[0];assert.equal(report.source,"local-automated-checks");
 assert.equal(report.observations[0].rule,"axe:button-name");
 assert.equal(report.observations[0].severity,"high");
 assert.equal(report.observations[1].rule,"missing-description");
 assert.equal(report.accessibility.incompleteRules,1);
 assert.deepEqual(Object.keys(s.calls[1].evidence).sort(),["metrics","url"]);
});
test("unavailable axe is not mistaken for zero accessibility issues",async()=>{
 const s=setup();s.setAxe({status:"unavailable"});
 const r=await s.preview();assert.equal(r.evidence.accessibility.status,"unavailable");
 const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side);
 assert.match(a.reports[0].summary,/axe-core was unavailable/);
});

test("axe reports safe positional locators and contextual fix examples",async()=>{
 const dom=new JSDOM('<html><head><meta name="viewport" content="user-scalable=no"></head><body><div id="private-token">A public fixture with enough content to pass the minimum content check for this audit.</div><div id="another-private-token"></div></body></html>',{url:"https://example.com/"});
 try{
 const document=dom.window.document;
 Object.defineProperty(document,"readyState",{value:"complete"});
 Object.defineProperty(document.body,"innerText",{value:document.body.textContent});
 const context=vm.createContext({document,location:dom.window.location,window:dom.window,URL,axe:{version:"4.10.3",run:async()=>({violations:[{id:"meta-viewport",impact:"critical",help:"Zoom",description:"Allow zoom",helpUrl:"https://dequeuniversity.com/rules/axe/4.10/meta-viewport",nodes:[{target:['meta[name="viewport"]']},{target:["#private-token"]},{target:["div"]},{target:[["shadow-host","button"]]}]}],incomplete:[]})}});
 vm.runInContext(source,context);
 const result=await context.runActiveAxe("https://example.com/");
 assert.equal(result.status,"completed");
 const check=result.checks[0];
 assert.equal(check.affectedNodes,4);
 assert.equal(check.locations.length,2);
 assert.equal(document.querySelector(check.locations[0]),document.querySelector("meta"));
 assert.equal(document.querySelector(check.locations[1]),document.getElementById("private-token"));
 assert.ok(!JSON.stringify(result).includes("private-token"));
 assert.match(check.fix.example,/initial-scale=1/);
 }finally{dom.window.close();}
});

test("Codex failure stages are saved without raw error content",async()=>{
 const cases=[
  [()=>({activeTabAuditVersion:0}),"handshake","unsupported-host"],
  [()=>{throw Object.assign(Error("PRIVATE"),{code:"host-not-found"});},"handshake","host-not-found"],
  [m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1}:{ok:false,errorCode:"usage-or-rate-limit",exitCode:1,error:"PRIVATE"},"native-execution","usage-or-rate-limit"],
  [m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1}:{ok:false,error:"Invalid approved structural metrics."},"native-execution","invalid-evidence"],
  [m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1}:{ok:true,output:"PRIVATE not JSON"},"response-parsing","invalid-json"],
  [m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1}:{ok:true,output:'{"unexpected":"PRIVATE"}'},"response-parsing","invalid-schema"],
  [m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1}:{ok:false,errorCode:"PRIVATE",error:"PRIVATE"},"native-execution","native-rejected"]
 ];
 for(const [native,stage,code] of cases){
  const s=setup();s.setNative(native);
  const r=await s.preview();const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side);
  assert.equal(a.ok,true);
  const report=a.reports[0];
  assert.equal(report.codexError.stage,stage);assert.equal(report.codexError.code,code);
  assert.equal(report.codexSummary,null);assert.equal(report.observations.length,2);
  assert.ok(!JSON.stringify(report).includes("PRIVATE"));
  if(code==="usage-or-rate-limit")assert.equal(report.codexError.exitCode,1);
 }
});

test("structured Codex plan uses only safe evidence and preserves local findings",async()=>{
 const s=setup();
 s.setNative(m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1,activeTabAuditReportVersion:1}:{ok:true,output:JSON.stringify({status:"partial",summary:"Prioritize accessibility.",actions:[{rule:"missing-description",impact:"Potential search snippet impact",effort:"low",implementation:"Add accurate metadata.",verification:"Inspect the meta description."},{rule:"axe:button-name",impact:"Screen reader users may not know the action.",effort:"unknown",implementation:"Give the button a meaningful label.",verification:"Rerun axe and check the accessible name."}]})});
 const r=await s.preview();const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side);
 assert.equal(a.ok,true);const report=a.reports[0];
 assert.equal(s.calls[1].version,2);
 assert.deepEqual(Object.keys(s.calls[1].evidence).sort(),["findings","metrics","performance","url"]);
 assert.deepEqual(Object.keys(s.calls[1].evidence.findings[0]).sort(),["affectedNodes","kind","rule","severity"]);
 assert.equal(report.codexStatus,"completed");assert.equal(report.codexPlan.coveredFindings,2);
 assert.equal(report.codexPlan.actions[0].rule,"axe:button-name");
 assert.equal(report.observations[0].severity,"high");assert.equal(report.observations.length,2);
});
test("structured Codex output cannot add, omit or duplicate rule IDs",async()=>{
 const action=rule=>({rule,impact:"Potential impact",effort:"low",implementation:"Review",verification:"Check"});
 for(const actions of [[action("invented-rule"),action("missing-description")],[action("axe:button-name")],[action("axe:button-name"),action("axe:button-name")]]){
  const s=setup();s.setNative(m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1,activeTabAuditReportVersion:1}:{ok:true,output:JSON.stringify({status:"partial",summary:"Summary",actions})});
  const r=await s.preview();const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side);
  assert.equal(a.ok,true);assert.equal(a.reports[0].codexStatus,"invalid-output");assert.equal(a.reports[0].codexPlan,null);
  assert.equal(a.reports[0].observations.length,2);
 }
});
