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
 let retireResult={status:"unavailable",matches:[]};
 let calls=[],saved={},injections=0,axeResult={status:"completed",checks:[{rule:"axe:button-name",category:"Accessibility",severity:"high",kind:"detected",finding:"Buttons must have discernible text",evidence:"axe-core button-name · 2 affected node(s)",recommendation:"Name the buttons."}],incompleteRules:1,violationRules:1};
 let native=m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1}:{ok:true,output:JSON.stringify({status:"partial",summary:"Limited structural audit.",observations:[]})};
 const context=vm.createContext({URL,Date,JSON,Number,crypto:{randomUUID:()=>"preview-id"},CODEANALYZER_ORIGINS:["https://codeanalyzerboto.lovable.app"],eligible:u=>u.includes("chatgpt.com"),codeAnalyzerSender:s=>s?.dashboard===true,analysisRunning:null,fixBusy:false,
 chrome:{runtime:{getURL:p=>"extension://test/"+p},tabs:{get:async()=>tab},scripting:{executeScript:async options=>{injections++;return [{result:options.files?undefined:options.func.name==="runActiveAxe"?axeResult:options.func.name==="runActiveRetire"?retireResult:capture}]}},storage:{local:{get:async()=>saved,set:async v=>Object.assign(saved,v)}}},
 requestNativeCodex:async m=>{calls.push(m);return native(m);}});
 vm.runInContext(source,context);
 const handle=context.handleActiveTabAudit,side={url:"extension://test/sidepanel.html"};
 return {tab,side,calls,saved,handle,preview:()=>handle({type:"activeAuditPreview",tabId:7,url},side),setCapture:v=>{capture=v;},setAxe:v=>{axeResult=v;},setRetire:v=>{retireResult=v;},setNative:v=>{native=v;},injections:()=>injections};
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

test("Retire.js uses upstream matching against existing script timing entries without exporting URLs",()=>{
 const dom=new JSDOM('<html><head><title>Fixture</title></head><body>A public fixture with enough content to pass the minimum content check for this audit.</body></html>',{url:"https://example.com/"});
 try{
  const document=dom.window.document;
  Object.defineProperty(document,"readyState",{value:"complete"});
  Object.defineProperty(document.body,"innerText",{value:document.body.textContent});
  const ctx=vm.createContext({URL,document,location:dom.window.location,window:dom.window,performance:{getEntriesByType:()=>[{initiatorType:"script",name:"https://cdn.example.com/jquery-1.8.0.min.js?private-secret=1"},{initiatorType:"script",name:"https://cdn.example.com/jquery-1.8.0.min.js?private-secret=2"},{initiatorType:"fetch",name:"https://cdn.example.com/jquery-1.8.0.min.js"}]}});
  for(const file of ["retire.js","retire-repository.js"])vm.runInContext(readFileSync(new URL("../extension/vendor/"+file,import.meta.url),"utf8"),ctx);
  vm.runInContext(source,ctx);
  const r=ctx.runActiveRetire("https://example.com/");
  assert.equal(r.status,"completed");assert.equal(r.scannedScriptUrls,1);
  assert.ok(r.matches.some(m=>m.component==="jquery"&&m.version==="1.8.0"&&m.advisoryCount>0));
  assert.ok(!JSON.stringify(r).includes("private-secret"));assert.ok(!JSON.stringify(r).includes("cdn.example.com"));
  assert.equal(ctx.runActiveRetire("https://other.example/").error,"Page changed or is still loading.");
 }finally{dom.window.close();}
});
test("dependency hints are review signals, local evidence is preserved, and only an aggregate rule reaches Codex",async()=>{
 const s=setup();
 s.setRetire({status:"completed",matchedComponents:1,matches:[{component:"jquery",version:"1.8.0",severity:"medium",advisoryCount:1,advisoryIds:["CVE-2011-4969"],confidence:"version-hint"}]});
 s.setNative(m=>m.type==="codex_capabilities"?{activeTabAuditVersion:1,activeTabAuditReportVersion:1,activeTabSecurityVersion:1}:{ok:true,output:JSON.stringify({status:"partial",summary:"Review dependency hints.",actions:m.evidence.findings.map(f=>({rule:f.rule,impact:"Potential risk.",effort:"unknown",implementation:"Verify.",verification:"Review."}))})});
 const r=await s.preview();const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side);
 assert.equal(a.ok,true);const report=a.reports[0];
 assert.equal(report.observations[0].rule,"retire:dependency-review");assert.equal(report.observations[0].kind,"review");
 assert.equal(report.security.matches[0].component,"jquery");assert.equal(report.codexStatus,"completed");
 assert.ok(!JSON.stringify(s.calls[1].evidence).includes("CVE-"));assert.ok(!JSON.stringify(s.calls[1].evidence).includes("jquery"));
});

test("response header adaptation reports only categorical evidence",async()=>{
 const ctx=vm.createContext({URL,chrome:{},Date,JSON});
 vm.runInContext(readFileSync(new URL("../extension/security-headers.js",import.meta.url),"utf8"),ctx);
 const r=ctx.classifySecurityHeaders([{name:"Strict-Transport-Security",value:"max-age=31536000"},{name:"X-Content-Type-Options",value:"nosniff"},{name:"Content-Security-Policy",value:"frame-ancestors 'none'; script-src 'nonce-private-secret'"},{name:"Set-Cookie",value:"private-cookie=secret"}]);
 assert.equal(r.status,"completed");assert.equal(r.results.hsts,"observed");assert.equal(r.results.framing,"csp-directive-present-not-evaluated");
 assert.equal(r.results["referrer-policy"],"browser-default-not-verified");assert.equal(r.checks.length,0);
 assert.ok(!JSON.stringify(r).includes("private"));
 const missing=ctx.classifySecurityHeaders([{name:"Content-Type",value:"text/html"}]);
 assert.equal(missing.checks.length,4);assert.ok(missing.checks.every(x=>x.kind==="review"&&x.category==="Security"));
 assert.equal(ctx.classifySecurityHeaders(undefined).status,"unavailable");
});
test("one-shot header capture is bound to armed tab and matching document",async()=>{
 const data={};
 const ctx=vm.createContext({URL,Date,JSON,activeAuditUrl:u=>u,approvedActiveAuditTab:async()=>true,chrome:{webRequest:{onCompleted:{addListener(){}}},storage:{session:{get:async k=>({[k]:data[k]}),set:async x=>Object.assign(data,x),remove:async k=>delete data[k]}}}});
 vm.runInContext(readFileSync(new URL("../extension/security-headers.js",import.meta.url),"utf8"),ctx);
 const event={tabId:7,type:"main_frame",frameId:0,statusCode:200,method:"GET",url:"https://example.com/",documentId:"doc-1",timeStamp:Date.now()+10,responseHeaders:[{name:"Content-Type",value:"text/html"},{name:"Set-Cookie",value:"private-secret"}]};
 await ctx.observeSecurityHeaders(event);assert.equal(Object.keys(data).length,0);
 assert.equal((await ctx.armSecurityHeaders(7,event.url)).ok,true);
 await ctx.observeSecurityHeaders({...event,tabId:8});assert.equal((await ctx.takeSecurityHeaders(8,event.url,"doc-1")).status,"not-captured");
 await ctx.observeSecurityHeaders(event);assert.ok(!JSON.stringify(data).includes("private-secret"));
 assert.equal((await ctx.takeSecurityHeaders(7,event.url,"wrong-doc")).status,"not-captured");
 assert.equal((await ctx.takeSecurityHeaders(7,event.url,"doc-1")).status,"not-captured");
 await ctx.armSecurityHeaders(7,event.url);await ctx.observeSecurityHeaders({...event,timeStamp:Date.now()+10});
 assert.equal((await ctx.takeSecurityHeaders(7,event.url,"doc-1")).status,"completed");
 assert.equal((await ctx.takeSecurityHeaders(7,event.url,"doc-1")).status,"not-captured");
});
test("security scope excludes existing nonsecurity findings and skips unnecessary Codex runs",async()=>{
 const s=setup();
 const r=await s.handle({type:"activeAuditPreview",tabId:7,url:s.tab.url,scope:"security"},s.side);
 const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side);
 assert.equal(a.ok,true);assert.equal(a.reports[0].scope,"security");assert.equal(a.reports[0].observations.length,0);
 assert.equal(a.reports[0].codexStatus,"not-needed");assert.equal(s.calls.length,0);
 const coverage=Object.fromEntries(a.reports[0].engineCoverage.map(e=>[e.id,e.status]));
 assert.equal(coverage.retire,"unavailable");assert.equal(coverage.headers,"unavailable");assert.equal(coverage.csp,"insufficient-evidence");assert.equal(coverage["zap-cookies"],"unavailable");assert.equal(coverage.codex,"not-assessed");
});

test("single audit header workflow performs at most one normal reload and binds the new response",async()=>{
 const data={},reloads=[];
 const url="https://example.com/";
 const ctx=vm.createContext({URL,Date,JSON,setTimeout,activeAuditUrl:u=>u,approvedActiveAuditTab:async()=>true,chrome:{webRequest:{onCompleted:{addListener(){}}},tabs:{get:async()=>({active:true,status:"complete",url}),reload:async(id,options)=>{
  reloads.push({id,options});
  await ctx.observeSecurityHeaders({tabId:id,type:"main_frame",frameId:0,statusCode:200,method:"GET",url,documentId:"new-doc",timeStamp:Date.now(),responseHeaders:[{name:"Content-Type",value:"text/html"}]});
 }},storage:{session:{get:async k=>({[k]:data[k]}),set:async x=>Object.assign(data,x),remove:async k=>delete data[k]}}}});
 vm.runInContext(readFileSync(new URL("../extension/security-headers.js",import.meta.url),"utf8"),ctx);
 assert.equal((await ctx.reloadForSecurityHeaders(7,url,null)).code,"preflight-document-id-missing");assert.equal(reloads.length,0);
 assert.equal((await ctx.reloadForSecurityHeaders(7,url,"old-doc")).code,"captured");
 assert.equal(reloads.length,1);assert.equal(reloads[0].id,7);assert.equal(reloads[0].options.bypassCache,false);
 assert.equal((await ctx.takeSecurityHeaders(7,url,"new-doc")).status,"completed");
 assert.equal((await ctx.takeSecurityHeaders(7,url,"new-doc")).status,"not-captured");
});
test("unified button passes explicit reload intent and removes separate header UI",()=>{
 const panel=readFileSync(new URL("../extension/sidepanel.js",import.meta.url),"utf8");
 const html=readFileSync(new URL("../extension/sidepanel.html",import.meta.url),"utf8");
 assert.ok(panel.includes('scope:"security",reloadForHeaders:true'));
 assert.ok(!html.includes('id="active-audit-headers"'));
 assert.ok(!panel.includes('activeAuditArmHeaders'));
 assert.ok(html.includes("The page normally reloads once for response headers."));
 assert.ok(html.includes("Clicking Audit current page approves all checks and optional Codex analysis."));
 assert.ok(!html.includes('id="active-audit-send"'));
});

test("early response headers correlate to a completed matching request and omit raw values",async()=>{
 const data={};
 const ctx=vm.createContext({URL,Date,JSON,activeAuditUrl:u=>u,approvedActiveAuditTab:async()=>true,chrome:{webRequest:{onHeadersReceived:{addListener(){}},onCompleted:{addListener(){}}},storage:{session:{get:async k=>({[k]:data[k]}),set:async x=>Object.assign(data,x),remove:async k=>delete data[k]}}}});
 vm.runInContext(readFileSync(new URL("../extension/security-headers.js",import.meta.url),"utf8"),ctx);
 const url="https://example.com/",event={tabId:7,type:"main_frame",frameId:0,statusCode:200,method:"GET",url,requestId:"internal-request",timeStamp:Date.now()+20};
 await ctx.armSecurityHeaders(7,url,"old-doc");
 await ctx.observeSecurityHeaders({...event,responseHeaders:[{name:"Content-Type",value:"text/html"},{name:"Content-Security-Policy",value:"script-src 'nonce-private-secret'"}]},"headers-received");
 await ctx.observeSecurityHeaders({...event,documentId:"new-doc",fromCache:true},"completed");
 const r=await ctx.takeSecurityHeaders(7,url,"new-doc");
 assert.equal(r.status,"completed");assert.equal(r.diagnostic.headersReceived,true);assert.equal(r.diagnostic.completed,true);assert.equal(r.diagnostic.fromCache,true);
 assert.ok(!JSON.stringify(r).includes("private-secret"));assert.ok(!JSON.stringify(r).includes("internal-request"));
 await ctx.armSecurityHeaders(7,url,"old-doc");
 await ctx.observeSecurityHeaders({...event,timeStamp:Date.now()+20,statusCode:304,documentId:"new-doc"},"headers-received");
 assert.equal((await ctx.takeSecurityHeaders(7,url,"new-doc")).diagnostic.code,"cache-revalidation");
 await ctx.armSecurityHeaders(7,url,"old-doc");
 await ctx.observeSecurityHeaders({...event,timeStamp:Date.now()+20,responseHeaders:[{name:"Content-Type",value:"text/html"}]},"headers-received");
 assert.equal((await ctx.takeSecurityHeaders(7,url,"new-doc")).diagnostic.code,"document-id-missing");
 await ctx.armSecurityHeaders(7,url,"old-doc");
 assert.equal((await ctx.takeSecurityHeaders(7,url,"new-doc",{code:"timeout"})).diagnostic.code,"no-response-event-timeout");
});

test("documentless response requires one correlated reload and a new injected document",async()=>{
 const data={};
 const ctx=vm.createContext({URL,Date,JSON,activeAuditUrl:u=>u,approvedActiveAuditTab:async()=>true,chrome:{webRequest:{onBeforeRequest:{addListener(){}},onHeadersReceived:{addListener(){}},onCompleted:{addListener(){}}},storage:{session:{get:async k=>({[k]:data[k]}),set:async x=>Object.assign(data,x),remove:async k=>delete data[k]}}}});
 vm.runInContext(readFileSync(new URL("../extension/security-headers.js",import.meta.url),"utf8"),ctx);
 const url="https://example.com/";
 async function capture({skipStart=false,mismatch=false,redirect=false,oldId=false}={}){
  await ctx.armSecurityHeaders(7,url,"old-doc");
  const timeOrigin=Date.now()+10;
  const event={tabId:7,type:"main_frame",frameId:0,method:"GET",url,requestId:"one",timeStamp:timeOrigin};
  if(!skipStart)await ctx.observeSecurityHeaders(event,"before-request");
  if(redirect)await ctx.observeSecurityHeaders({...event,statusCode:302},"headers-received");
  await ctx.observeSecurityHeaders({...event,statusCode:200,responseHeaders:[{name:"Content-Type",value:"text/html"}]},"headers-received");
  await ctx.observeSecurityHeaders({...event,statusCode:200,requestId:mismatch?"two":"one",...(oldId?{documentId:"old-doc"}:{})},"completed");
  return {type:"reload",timeOrigin};
 }
 const attempt={code:"document-id-missing"};
 let nav=await capture();
 const ok=await ctx.takeSecurityHeaders(7,url,"new-doc",attempt,nav);
 assert.equal(ok.status,"completed");assert.equal(ok.diagnostic.correlation,"reload-request-and-new-document");
 assert.ok(!JSON.stringify(ok).includes(JSON.stringify("new-doc")));assert.ok(!JSON.stringify(ok).includes("timeOrigin"));
 for(const opts of [{skipStart:true},{mismatch:true},{redirect:true},{oldId:true}]){
  nav=await capture(opts);
  assert.equal((await ctx.takeSecurityHeaders(7,url,"new-doc",attempt,nav)).status,"not-captured");
 }
 nav=await capture();assert.equal((await ctx.takeSecurityHeaders(7,url,"old-doc",attempt,nav)).status,"not-captured");
 nav=await capture();assert.equal((await ctx.takeSecurityHeaders(7,url,"new-doc",attempt,{...nav,type:"navigate"})).status,"not-captured");
 nav=await capture();assert.equal((await ctx.takeSecurityHeaders(7,url,"new-doc",attempt,{...nav,timeOrigin:nav.timeOrigin-60000})).status,"not-captured");
 nav=await capture();assert.equal((await ctx.takeSecurityHeaders(7,url,"new-doc",null,nav)).status,"not-captured");
});

test("selected upstream CSP checks run offline and redact policy values",()=>{
 const ctx=vm.createContext({URL,Date,JSON,chrome:{}});
 for(const path of ["vendor/csp-evaluator.js","csp-policy-review.js","security-headers.js"])vm.runInContext(readFileSync(new URL("../extension/"+path,import.meta.url),"utf8"),ctx);
 const r=ctx.classifySecurityHeaders([{name:"Content-Type",value:"text/html"},{name:"Content-Security-Policy",value:"default-src 'self'; script-src https://example.invalid; frame-ancestors 'none'; made-up-directive private-secret"},{name:"Content-Security-Policy-Report-Only",value:"script-src 'nonce-private-report'"}]);
 assert.equal(r.cspEvaluation.status,"completed");
 assert.equal(r.cspEvaluation.enforcedPolicies,1);
 assert.equal(r.cspEvaluation.reportOnlyPolicies,1);
 assert.ok(r.cspEvaluation.checks.some(c=>c.category==="Policy syntax"));
 assert.ok(r.cspEvaluation.checks.some(c=>c.category==="Trusted Types hardening"));
 assert.ok(r.checks.some(c=>c.rule==="headers:csp-trusted-types"));assert.ok(r.checks.some(c=>c.rule==="headers:csp-syntax"));assert.equal(r.checks.filter(c=>c.rule==="headers:csp").length,0);
 assert.ok(!JSON.stringify(r).includes("private-secret"));
 assert.ok(!JSON.stringify(r).includes("private-report"));
 assert.ok(!JSON.stringify(r).includes("example.invalid"));
 const strict=ctx.reviewObservedCsp(["script-src 'nonce-YWJjZGVmZ2hpamtsbW5vcA==' 'strict-dynamic'; require-trusted-types-for 'script'"],[]);
 assert.equal(strict.status,"completed");
 assert.equal(strict.checks.length,0);
 const multiple=ctx.reviewObservedCsp(["script-src 'none', default-src 'none'"],[]);
 assert.equal(multiple.enforcedPolicies,2);
 assert.match(multiple.limitations,/independently/);
 assert.equal(ctx.reviewObservedCsp([],["default-src 'none'"]).status,"report-only");
 assert.equal(ctx.reviewObservedCsp(Array(13).fill("default-src 'none'"),[]).status,"limited");
});

test("ZAP-derived passive checks report counts only and do not access cookies",()=>{
 const dom=new JSDOM('<!doctype html><img src="http://example.invalid/private-resource"><script src="https://example.invalid/safe"></script><a href="http://example.invalid/ordinary-link">Link</a>',{url:"https://example.com/",runScripts:"outside-only"});
 const context=dom.getInternalVMContext();
 vm.runInContext(readFileSync(new URL("../extension/zap-passive.js",import.meta.url),"utf8"),context);
 Object.defineProperty(dom.window.document,"readyState",{value:"complete"});
 const mixed=context.reviewZapMixedContent("https://example.com/");
 assert.equal(mixed.status,"completed");assert.equal(mixed.examined,2);assert.equal(mixed.httpReferences,1);
 assert.equal(mixed.checks[0].rule,"zap:mixed-content");
 assert.ok(!JSON.stringify(mixed).includes("private-resource"));assert.ok(!JSON.stringify(mixed).includes("example.invalid"));
 assert.equal(context.reviewZapMixedContent("https://other.example/").status,"unavailable");
 assert.equal(context.reviewZapContentType([{name:"Content-Type",value:"text/html"}]).status,"observed");
 assert.equal(context.reviewZapContentType([{name:"Set-Cookie",value:"private-cookie=secret"}]).checks[0].rule,"zap:content-type");
 assert.ok(!JSON.stringify(context.reviewZapContentType([{name:"Set-Cookie",value:"private-cookie=secret"}])).includes("private-cookie"));
 assert.equal(context.reviewZapContentType([]).status,"unavailable");
 dom.window.close();
});


test("engine coverage distinguishes completed, partial, failed and absent evidence without exporting raw values",()=>{
 const ctx=vm.createContext({});
 vm.runInContext(source,ctx);
 const evidence={securityFocus:true,security:{status:"partial",scannedScriptUrls:3,failedScriptUrls:3},headers:{status:"completed",cspEvaluation:{status:"report-only",raw:"PRIVATE"}},zap:{mixedContent:{status:"partial"},contentType:{status:"review"}}};
 const coverage=()=>Object.fromEntries(ctx.buildAuditEngineCoverage(evidence,"invalid-output").map(e=>[e.id,e.status]));
 assert.equal(coverage().retire,"failed");
 assert.equal(coverage().headers,"completed");
 assert.equal(coverage().csp,"insufficient-evidence");
 assert.equal(coverage()["zap-mixed-content"],"partial");
 assert.equal(coverage()["zap-content-type"],"completed");
 assert.equal(coverage()["zap-cookies"],"not-assessed");
 assert.equal(coverage().codex,"failed");
 assert.ok(!JSON.stringify(ctx.buildAuditEngineCoverage(evidence,"failed")).includes("PRIVATE"));
 evidence.security={status:"no-script-evidence"};assert.equal(coverage().retire,"insufficient-evidence");
 evidence.security={status:"completed"};assert.equal(coverage().retire,"completed");
 evidence.headers.cspEvaluation={status:"failed"};assert.equal(coverage().csp,"failed");
 evidence.zap.mixedContent={status:"failed"};assert.equal(coverage()["zap-mixed-content"],"failed");
});


// Pinned upstream cases, adapted only to the current response-only outputs.
for(const fixture of JSON.parse(readFileSync(new URL("./upstream/observatory-cases.json",import.meta.url),"utf8")).cases){
 test("Observatory upstream: "+fixture.source+" / "+fixture.case+" / "+fixture.headers.map(h=>h.value).join("; "),()=>{
  const ctx=vm.createContext({URL,Date,JSON,chrome:{}});
  vm.runInContext(readFileSync(new URL("../extension/security-headers.js",import.meta.url),"utf8"),ctx);
  // An observed response must contain at least one header even when the tested header is absent.
  const result=ctx.classifySecurityHeaders([{name:"Content-Type",value:"text/html"},...fixture.headers]);
  assert.equal(result.status,"completed");
  assert.equal(result.results[fixture.rule],fixture.expected);
  assert.equal(result.checks.some(c=>c.rule==="headers:"+fixture.rule),fixture.expected==="review");
 });
}
for(const fixture of JSON.parse(readFileSync(new URL("./upstream/csp-evaluator-cases.json",import.meta.url),"utf8")).cases){
 test("CSP Evaluator upstream: "+fixture.case,()=>{
  const ctx=vm.createContext({URL,Date,JSON,chrome:{}});
  for(const path of ["vendor/csp-evaluator.js","csp-policy-review.js","security-headers.js"])vm.runInContext(readFileSync(new URL("../extension/"+path,import.meta.url),"utf8"),ctx);
  const result=ctx.classifySecurityHeaders([{name:"Content-Type",value:"text/html"},{name:"Content-Security-Policy",value:fixture.policy}]);
  assert.equal(result.status,"completed");
  assert.equal(result.cspEvaluation.status,"completed");
  assert.equal(result.cspEvaluation.checks.find(c=>c.rule===fixture.rule)?.count??0,fixture.count);
  assert.equal(result.checks.some(c=>c.rule===fixture.rule),fixture.count>0);
 });
}


// Retire.js fixtures: exact upstream synthetic database for range expectations;
// actual bundled database for hash and version recognition. No external requests.
const retireUpstream=JSON.parse(readFileSync(new URL("./upstream/retire-cases.json",import.meta.url),"utf8"));
const retireTestRepo=JSON.parse(readFileSync(new URL("./upstream/retire-test-repository.json",import.meta.url),"utf8"));
for(const fixture of retireUpstream.cases){
 test("Retire.js upstream: "+fixture.case+" / "+fixture.input,()=>{
  const url="https://example.com/";
  const dom=new JSDOM('<html><head><title>Fixture</title></head><body>A public fixture with enough content to pass the minimum content check for this audit.</body></html>',{url});
  try{
   const document=dom.window.document;
   Object.defineProperty(document,"readyState",{value:"complete"});
   Object.defineProperty(document.body,"innerText",{value:document.body.textContent});
   const resource=fixture.mode==="uri"?fixture.input:new URL(fixture.input,url).href;
   const ctx=vm.createContext({URL,document,location:dom.window.location,window:dom.window,performance:{getEntriesByType:()=>[{initiatorType:"script",name:resource}]}});
   for(const file of ["retire.js","retire-repository.js"])vm.runInContext(readFileSync(new URL("../extension/vendor/"+file,import.meta.url),"utf8"),ctx);
   vm.runInContext(source,ctx);
   if(fixture.database==="synthetic")ctx.GcrRetireRepository=retireTestRepo;
   const engine=ctx.GcrRetire,catalog=ctx.GcrRetireRepository;
   const recognized=fixture.mode==="uri"?engine.scanUri(fixture.input,catalog):engine.scanFileName(fixture.input,catalog,fixture.database==="bundled");
   const result=ctx.runActiveRetire(url);
   assert.equal(result.status,"completed");
   assert.equal(result.scannedScriptUrls,1);
   assert.equal(result.failedScriptUrls,0);
   if(fixture.database==="synthetic"){
    assert.equal(recognized.some(r=>r.vulnerabilities?.length>0),fixture.vulnerable);
    assert.equal(result.matches.length>0,fixture.vulnerable);
   }else{
    assert.deepEqual(Array.from(recognized,r=>r.component+"@"+r.version),fixture.versions);
    // The upstream recognition test does not assert advisory presence.
    // Compare the wrapper against the recognized vulnerable components, not
    // against the mere presence of a version or a fabricated CVE expectation.
    if(fixture.versions.length===0)assert.equal(result.matches.length,0);
    else for(const match of recognized.filter(r=>r.vulnerabilities?.length>0)){
     assert.ok(result.matches.some(r=>r.component===match.component&&r.version===match.version));
    }
   }
   assert.ok(!JSON.stringify(result).includes(resource));
  }finally{dom.window.close();}
 });
}
for(const fixture of JSON.parse(readFileSync(new URL("./upstream/zap-cases.json",import.meta.url),"utf8")).cases){
 test("ZAP upstream: "+fixture.case,()=>{
  if(fixture.mode==="content-type"){
   const ctx=vm.createContext({});
   vm.runInContext(readFileSync(new URL("../extension/zap-passive.js",import.meta.url),"utf8"),ctx);
   const result=ctx.reviewZapContentType(fixture.headers);
   assert.equal(result.status,fixture.alerts?"review":"observed");
   assert.equal(result.checks.length,fixture.alerts);
   if(fixture.alerts)assert.equal(result.checks[0].rule,"zap:content-type");
  }else{
   const dom=new JSDOM(fixture.html,{url:fixture.url,runScripts:"outside-only"});
   try{
    const ctx=dom.getInternalVMContext();
    vm.runInContext(readFileSync(new URL("../extension/zap-passive.js",import.meta.url),"utf8"),ctx);
    Object.defineProperty(dom.window.document,"readyState",{value:"complete"});
    const result=ctx.reviewZapMixedContent(fixture.url);
    assert.equal(result.status,"completed");
    assert.equal(result.httpReferences,fixture.references);
    assert.equal(result.checks.length,fixture.alerts);
    if(fixture.alerts)assert.equal(result.checks[0].rule,"zap:mixed-content");
    assert.ok(!JSON.stringify(result).includes("http://example.com/"));
   }finally{dom.window.close();}
  }
 });
}


test("ZAP cookie attribute cases remain categorical and skip expired declarations",()=>{
 const ctx=vm.createContext({Date});
 vm.runInContext(readFileSync(new URL("../extension/zap-passive.js",import.meta.url),"utf8"),ctx);
 const review=(...values)=>ctx.reviewZapCookies([{name:"Content-Type",value:"text/html"},...values.map(value=>({name:"Set-Cookie",value}))],true);
 // Pinned ZAP CookieSecureFlagScanRuleUnitTest / CookieHttpOnlyScanRuleUnitTest /
 // CookieSameSiteScanRuleUnitTest: httpsNoSecureFlag, noHttpOnlyAttribute,
 // shouldAlertWhenNoSameSiteAttribute, shouldNotAlertOnDelete, future delete.
 const r=review("test=123; Path=/;");
 assert.equal(r.missingSecure,1);assert.equal(r.missingHttpOnly,1);assert.equal(r.missingSameSite,1);
 assert.equal(r.checks.length,3);
 const safe=review("test=123; Path=/; Secure; HttpOnly; SameSite=Lax");
 assert.equal(safe.status,"completed");assert.equal(safe.checks.length,0);
 const none=review("test=123; Path=/; SameSite=None");
 assert.equal(none.sameSiteNone,1);
 const invalid=review("test=123; Path=/; SameSite=");
 assert.equal(invalid.invalidSameSite,1);
 const deletion=review('test=""; Max-Age=0; Path=/');
 assert.equal(deletion.skippedExpired,1);assert.equal(deletion.checks.length,0);
 const future=review('test=""; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=3600; Path=/');
 assert.equal(future.assessed,1);
 const privateResult=review("private-cookie=private-secret; Path=/private-path; Domain=private-domain.example");
 for(const raw of ["private-cookie","private-secret","private-path","private-domain"])assert.ok(!JSON.stringify(privateResult).includes(raw));
 assert.equal(review().status,"no-cookie-evidence");
 assert.equal(ctx.reviewZapCookies([{name:"Set-Cookie",value:"test=123"}],false).status,"unavailable");
 assert.equal(review("test=123, second=456").status,"partial");
});

test("early cookie classification is scoped to the matching response and survives redacted completion",async()=>{
 const data={};
 const ctx=vm.createContext({URL,Date,JSON,activeAuditUrl:u=>u,approvedActiveAuditTab:async()=>true,chrome:{webRequest:{onHeadersReceived:{addListener(){}},onCompleted:{addListener(){}}},storage:{session:{get:async k=>({[k]:data[k]}),set:async x=>Object.assign(data,x),remove:async k=>delete data[k]}}}});
 for(const path of ["zap-passive.js","security-headers.js"])vm.runInContext(readFileSync(new URL("../extension/"+path,import.meta.url),"utf8"),ctx);
 const url="https://example.com/",event={tabId:7,type:"main_frame",frameId:0,statusCode:200,method:"GET",url,requestId:"cookie-request",timeStamp:Date.now()+20};
 await ctx.armSecurityHeaders(7,url,"old");
 await ctx.observeSecurityHeaders({...event,tabId:9,responseHeaders:[{name:"Set-Cookie",value:"unrelated=private"}]},"headers-received",true);
 await ctx.observeSecurityHeaders({...event,responseHeaders:[{name:"Content-Type",value:"text/html"},{name:"Set-Cookie",value:"secret-name=secret-value; Secure"}]},"headers-received",true);
 assert.ok(!JSON.stringify(data).includes("secret-name"));assert.ok(!JSON.stringify(data).includes("secret-value"));assert.ok(!JSON.stringify(data).includes("unrelated"));
 await ctx.observeSecurityHeaders({...event,documentId:"new",responseHeaders:[{name:"Content-Type",value:"text/html"}]},"completed");
 const result=await ctx.takeSecurityHeaders(7,url,"new");
 assert.equal(result.status,"completed");assert.equal(result.zapCookies.assessed,1);assert.equal(result.zapCookies.missingSecure,0);assert.equal(result.zapCookies.missingHttpOnly,1);
});


test("secondary cookie evidence accepts natural same-origin POSTs, rejects unrelated documents and deduplicates",async()=>{
 const data={};
 const ctx=vm.createContext({URL,Date,JSON,activeAuditUrl:u=>u,approvedActiveAuditTab:async()=>true,chrome:{webRequest:{onHeadersReceived:{addListener(){}},onBeforeRequest:{addListener(){}},onCompleted:{addListener(){}}},storage:{session:{get:async k=>({[k]:data[k]}),set:async x=>Object.assign(data,x),remove:async k=>delete data[k]}}}});
 for(const path of ["zap-passive.js","security-headers.js"])vm.runInContext(readFileSync(new URL("../extension/"+path,import.meta.url),"utf8"),ctx);
 const url="https://example.com/",t=Date.now()+20;
 const main={tabId:7,type:"main_frame",frameId:0,statusCode:200,method:"GET",url,requestId:"main",timeStamp:t,responseHeaders:[{name:"Content-Type",value:"text/html"}]};
 const secondary={...main,type:"xmlhttprequest",method:"POST",documentId:"new",initiator:"https://example.com",url:url+"api?private-query=1",requestId:"post",timeStamp:t+10,responseHeaders:[{name:"Set-Cookie",value:"secret-name=secret-value; Secure; HttpOnly; SameSite=None"}]};
 await ctx.armSecurityHeaders(7,url,"old");
 await ctx.observeSecondaryCookies(secondary); // no correlated reload yet
 await ctx.observeSecurityHeaders(main,"before-request");
 await ctx.observeSecurityHeaders(main,"headers-received",true);
 for(const [i,overrides] of [{tabId:8},{documentId:"old"},{documentId:undefined},{frameId:1},{url:"https://other.example/api"},{initiator:"https://other.example"},{method:"PUT"},{timeStamp:t-1},{documentLifecycle:"prerender"}].entries()){
  await ctx.observeSecondaryCookies({...secondary,...overrides,requestId:"reject-"+i});
 }
 await ctx.observeSecondaryCookies({...secondary,documentId:"unrelated",requestId:"unrelated"});
 await ctx.observeSecondaryCookies(secondary);
 await ctx.observeSecondaryCookies(secondary);
 await ctx.observeSecurityHeaders({...main,documentId:"new"},"completed");
 const result=await ctx.takeSecurityHeaders(7,url,"new");
 assert.equal(result.status,"completed");assert.equal(result.zapCookies.status,"completed");
 assert.equal(result.zapCookies.mainResponses,1);assert.equal(result.zapCookies.secondaryResponses,1);
 assert.equal(result.zapCookies.observed,1);assert.equal(result.zapCookies.assessed,1);
 assert.equal(result.zapCookies.missingSecure,0);assert.equal(result.zapCookies.missingHttpOnly,0);
 assert.equal(result.zapCookies.sameSiteNone,1);assert.equal(result.zapCookies.checks.length,1);
 assert.equal(result.zapCookies.checks[0].rule,"zap:cookie-samesite");
 for(const privateValue of ["secret-name","secret-value","private-query","requestIds","documentId","unrelated"])assert.ok(!JSON.stringify(result.zapCookies).includes(privateValue));
 assert.equal((await ctx.takeSecurityHeaders(7,url,"new")).status,"not-captured");
 await ctx.observeSecondaryCookies(secondary);
 assert.equal(Object.keys(data).length,0);
});


for(const fixture of JSON.parse(readFileSync(new URL("./upstream/zap-disclosure-cases.json",import.meta.url),"utf8")).cases){
 test("ZAP disclosure upstream: "+fixture.source+" / "+fixture.case,()=>{
  const ctx=vm.createContext({URL,Date,JSON,chrome:{}});
  for(const path of ["zap-passive.js","security-headers.js"])vm.runInContext(readFileSync(new URL("../extension/"+path,import.meta.url),"utf8"),ctx);
  const result=ctx.classifySecurityHeaders([{name:"Content-Type",value:"text/html"},...fixture.headers]);
  assert.equal(result.status,"completed");assert.equal(result.zapDisclosure.status,"completed");
  assert.equal(result.zapDisclosure.checks.filter(c=>c.rule===fixture.rule).length,fixture.count);
 });
}
test("disclosure classification retains counts only, with bounded and missing evidence states",()=>{
 const ctx=vm.createContext({});
 vm.runInContext(readFileSync(new URL("../extension/zap-passive.js",import.meta.url),"utf8"),ctx);
 const result=ctx.reviewZapDisclosure([{name:"Server",value:"private-product/1.2.3"},{name:"X-Powered-By",value:"private-framework"},{name:"x-aspnet-version",value:"9.8.7"},{name:"x-aspnetmvc-version",value:"6.5.4"},{name:"X-Backend-Server",value:"private-host.example"},{name:"Set-Cookie",value:"private-secret"}]);
 assert.equal(result.status,"completed");assert.equal(result.checks.length,4);
 assert.equal(result.aspNetVersionHeaders+result.aspNetMvcVersionHeaders,2);
 for(const raw of ["private-product","1.2.3","private-framework","9.8.7","6.5.4","private-host","private-secret"])assert.ok(!JSON.stringify(result).includes(raw));
 assert.equal(ctx.reviewZapDisclosure([]).status,"unavailable");
 assert.equal(ctx.reviewZapDisclosure([{name:"Server",value:"x".repeat(8193)}]).status,"partial");
 assert.equal(ctx.reviewZapDisclosure(Array(513).fill({name:"Server",value:"Apache"})).status,"partial");
});

test("saved website coverage deduplicates exact URLs and review rules, excludes other origins and legacy reports",()=>{
 const context=vm.createContext({URL});vm.runInContext(source,context);
 const make=(url,id,rules,extra={})=>({url,id,scope:"security",mode:"active-tab",source:"local-automated-checks",observations:rules.map(rule=>({rule,finding:rule,category:"Security",kind:"review"})),...extra});
 const current=make("https://example.com/a","a",["r","r"]);
 const history=[make(current.url,"old",["obsolete"]),make("https://example.com/b","b",["r","s"]),make("https://other.example/c","c",["foreign"]),make("https://example.com/d","d",["legacy"],{scope:"legacy"})];
 const result=context.buildSiteAuditCoverage(current,history);
 assert.equal(result.pageCount,2);assert.equal(result.uniqueReviewRules,2);
 assert.equal(result.pages[0].reviewSignals,1);assert.equal(result.reviewRules[0].affectedPages,2);
 assert.ok(!JSON.stringify(result).includes("obsolete"));assert.ok(!JSON.stringify(result).includes("foreign"));assert.ok(!JSON.stringify(result).includes("legacy"));
 const clean=context.buildSiteAuditCoverage(make(current.url,"new",[]),[current,...history]);
 assert.equal(clean.pages[0].reviewSignals,0);assert.equal(clean.reviewRules[0].affectedPages,1);
 assert.equal(context.buildSiteAuditCoverage({...current,scope:"legacy"},history),null);
 const many=Array.from({length:25},(_,i)=>make("https://example.com/p"+i,"p"+i,[]));
 assert.equal(context.buildSiteAuditCoverage(current,many).pageCount,20);
});

test("local-only approved capture saves without invoking the native bridge",async()=>{
 const s=setup();const r=await s.preview();
 assert.equal(r.ok,true);
 const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true,localOnly:true},s.side);
 assert.equal(a.ok,true);assert.equal(s.calls.length,0);
 assert.equal(a.reports[0].codexStatus,"skipped");assert.equal(a.reports[0].codexError,null);
 assert.equal(a.reports[0].engineCoverage.find(x=>x.id==="codex").status,"not-assessed");
 assert.equal(a.reports[0].observations.length,2);
 assert.equal((await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true,localOnly:true},s.side)).ok,false);
});

test("printable audit export preserves passive scope, exact JSON integrity and escapes saved report text",async()=>{
 const {createHash,webcrypto}=await import("node:crypto");
 const context=vm.createContext({TextEncoder,crypto:webcrypto});
 vm.runInContext(readFileSync(new URL("../extension/audit-report-export.js",import.meta.url),"utf8"),context);
 const node=(tag,...children)=>({nodeType:1,tagName:tag,childNodes:children.map(x=>typeof x==="string"?{nodeType:3,textContent:x}:x)});
 const report={id:"test-id",url:"https://example.test/",createdAt:"2026-12-17T00:00:00Z",scope:"security",summary:"<script>unsafe()</script>",observations:[{category:"Security",kind:"review",severity:"low"},{category:"Security",kind:"review",severity:"high"},{category:"Security",kind:"detected",severity:"critical"},{category:"SEO",kind:"detected",severity:"medium"}]};
 const view=node("article",node("details",node("summary","Evidence"),node("p","<img src=x onerror=bad()>")),node("script","bad()"));
 const html=await context.buildPrintableAuditHtml(report,view);
 assert.match(html,/<details open>/);
 assert.match(html,/&lt;img src=x onerror=bad\(\)&gt;/);
 assert.doesNotMatch(html,/<script>|<img\b/);
 assert.match(html,/&lt;script&gt;unsafe\(\)&lt;\/script&gt;/);
 assert.match(html,/2 current-page security review signal/);
 assert.match(html,/<strong>0<\/strong><span>critical/);
 assert.match(html,/<strong>1<\/strong><span>high/);
 assert.match(html,/No overall exposure grade is assigned/);
 assert.match(html,/not assessed/);
 assert.ok(html.includes(createHash("sha256").update(JSON.stringify(report,null,2),"utf8").digest("hex")));
 const legacy=await context.buildPrintableAuditHtml({...report,scope:"legacy"},view);
 assert.match(legacy,/4 current-page automated observation/);
 assert.match(legacy,/Legacy structural audit/);
});

test("checkdmarc import maps documented categorical results without retaining original records",()=>{
 const context=vm.createContext({URL});vm.runInContext(source,context);
 const fixture={domain:"EXAMPLE.TEST.",base_domain:"example.test",dnssec:false,
  spf:{record:"PRIVATE SPF VALUE",valid:true,warnings:["PRIVATE WARNING"]},
  dmarc:{valid:true,record:"PRIVATE DMARC RECORD",tags:{p:{value:"quarantine"},rua:{value:["mailto:private@example.test"]}},warnings:[]},
  mx:{hosts:[{hostname:"PRIVATE MX IDENTIFIER",addresses:["192.0.2.1"]}],warnings:[]},
  mta_sts:{valid:false,error:"PRIVATE ERROR"},smtp_tls_reporting:{valid:true,warnings:[]},
  ns:{hostnames:["PRIVATE NS"]},bimi:{valid:true}};
 const evidence=context.normalizeCheckdmarcEvidence(JSON.stringify([fixture,{domain:"other.test",dnssec:true}]),"https://example.test/page");
 assert.equal(evidence.domain,"example.test");
 assert.equal(evidence.dnssec,"reported-not-validated");
 assert.equal(evidence.checks.spf.status,"reported-valid");
 assert.equal(evidence.checks.spf.warningCount,1);
 assert.equal(evidence.reportedDmarcPolicy,"quarantine");
 assert.equal(evidence.checks.mtaSts.status,"reported-error");
 assert.equal(evidence.mx.recordCount,1);
 assert.equal(evidence.checks.smtpTlsReporting.status,"reported-valid");
 for(const secret of ["PRIVATE","private@example.test","192.0.2.1","other.test"])assert.ok(!JSON.stringify(evidence).includes(secret));
 assert.equal(context.normalizeCheckdmarcEvidence(JSON.stringify(fixture),"https://sub.example.test/"),null);
 assert.equal(context.normalizeCheckdmarcEvidence(JSON.stringify([fixture,fixture]),"https://example.test/"),null);
 assert.equal(context.normalizeCheckdmarcEvidence("not json","https://example.test/"),null);
 assert.equal(context.normalizeCheckdmarcEvidence(JSON.stringify({domain:"example.test",spf:{}}),"https://example.test/"),null);
 assert.equal(context.normalizeCheckdmarcEvidence(" ".repeat(512001),"https://example.test/"),null);
 const partial=context.normalizeCheckdmarcEvidence(JSON.stringify({domain:"example.test",dnssec:true}),"https://example.test/");
 assert.equal(partial.checks.spf.status,"not-reported");assert.equal(partial.checks.spf.warningCount,null);
 assert.equal(partial.mx.status,"not-reported");
});
test("authorized mail import attaches a redacted supplement only to the selected saved browser audit",async()=>{
 const s=setup();
 const r=await s.handle({type:"activeAuditPreview",tabId:7,url:s.tab.url,scope:"security"},s.side);
 assert.equal(r.ok,true);
 const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true,localOnly:true},s.side);
 assert.equal(a.ok,true);
 const original=JSON.parse(JSON.stringify(a.reports[0]));
 const json=JSON.stringify({domain:"example.com",dnssec:true,spf:{valid:true,record:"PRIVATE RECORD",warnings:[]}});
 const message={type:"activeAuditImportMailEvidence",reportId:original.id,authorized:true,json};
 assert.equal((await s.handle(message,{tab:{id:1}})).ok,false);
 assert.equal((await s.handle({...message,authorized:false},s.side)).ok,false);
 assert.equal((await s.handle({...message,json:JSON.stringify({domain:"wrong.example",dnssec:true})},s.side)).ok,false);
 const attached=await s.handle(message,s.side);
 assert.equal(attached.ok,true);
 assert.equal(attached.reports[0].domainMailEvidence.domain,"example.com");
 assert.equal(attached.reports[0].domainMailEvidence.dnssec,"reported-validated");
 const updated=JSON.parse(JSON.stringify(attached.reports[0]));delete updated.domainMailEvidence;
 assert.deepEqual(updated,original);
 assert.equal(s.calls.length,0);
 assert.ok(!JSON.stringify(s.saved).includes("PRIVATE RECORD"));
 const history=await s.handle({type:"activeAuditReadHistory"},s.side);
 assert.equal(history.reports[0].domainMailEvidence.dnssec,"reported-validated");
 const replacement=await s.handle({...message,json:JSON.stringify({domain:"example.com",dnssec:false})},s.side);
 assert.equal(replacement.ok,true);assert.equal(replacement.reports[0].domainMailEvidence.dnssec,"reported-not-validated");
 assert.equal(replacement.reports.length,1);
});

test("one approved security audit records the optional isolated OpenHack phase separately",async()=>{
 const s=setup();s.setNative(m=>m.type==="codex_capabilities"?{openhackBenchmarkVersion:1}:m.type==="openhack_benchmark"?
  {scope:"isolated-source-benchmark",expert:"broken-access-control",phase:"router",nextPhase:"experts",status:"partial",
    routingUnits:1,scenarios:1,reviewed:0,candidates:0,triaged:0,findings:0,validated:false}:{status:"unavailable"});
 const r=await s.handle({type:"activeAuditPreview",tabId:7,url:s.tab.url,scope:"security"},s.side);
 const result=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true,localOnly:true,openhackPhase:"router"},s.side);
 assert.equal(result.ok,true);
 assert.equal(result.reports[0].openhackBenchmark.nextPhase,"experts");
 assert.equal(result.reports[0].engineCoverage.find(x=>x.id==="openhack").status,"partial");
 assert.equal(result.reports[0].observations.length,0);
 const request=s.calls.find(x=>x.type==="openhack_benchmark");
 assert.deepEqual(JSON.parse(JSON.stringify(request)),{type:"openhack_benchmark",version:1,approved:true,phase:"router"});
});
