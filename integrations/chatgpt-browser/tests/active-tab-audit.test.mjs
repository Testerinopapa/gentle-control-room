import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../extension/active-tab-audit.js",import.meta.url),"utf8");
function setup(){
 const url="https://example.com/";
 const tab={id:7,active:true,status:"complete",url};
 const metrics={titleLength:14,descriptionLength:0};
 let capture={url,metrics};
 let calls=[],saved={},injections=0;
 const context=vm.createContext({URL,Date,JSON,Number,crypto:{randomUUID:()=>"preview-id"},CODEANALYZER_ORIGINS:["https://codeanalyzerboto.lovable.app"],eligible:u=>u.includes("chatgpt.com"),codeAnalyzerSender:s=>s?.dashboard===true,analysisRunning:null,fixBusy:false,
 chrome:{runtime:{getURL:p=>"extension://test/"+p},tabs:{get:async()=>tab},scripting:{executeScript:async()=>{injections++;return [{result:capture}]}},storage:{local:{get:async()=>saved,set:async v=>Object.assign(saved,v)}}},
 requestNativeCodex:async m=>{calls.push(m);return m.type==="codex_capabilities"?{activeTabAuditVersion:1}:{ok:true,output:JSON.stringify({status:"partial",summary:"Limited structural audit.",observations:[]})};}});
 vm.runInContext(source,context);
 const handle=context.handleActiveTabAudit,side={url:"extension://test/sidepanel.html"};
 return {tab,side,calls,saved,handle,preview:()=>handle({type:"activeAuditPreview",tabId:7,url},side),setCapture:v=>{capture=v;},injections:()=>injections};
}
test("only the extension sidebar can capture; capture alone never sends evidence",async()=>{
 const s=setup();
 assert.equal((await s.handle({type:"activeAuditPreview",tabId:7,url:s.tab.url},{tab:{id:1}})).ok,false);
 assert.equal(s.injections(),0);
 const r=await s.preview();assert.equal(r.ok,true);assert.equal(s.calls.length,0);
 assert.equal((await s.handle({type:"activeAuditAnalyze",id:r.id,approved:false},s.side)).ok,false);
 assert.equal(s.calls.length,0);
});
test("approved snapshot is single-use, saved separately, and available only to dashboard",async()=>{
 const s=setup(),r=await s.preview();
 assert.equal((await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side)).ok,true);
 assert.equal(s.calls[1].type,"active_tab_audit");assert.equal(s.calls[1].evidence.metrics.titleLength,14);
 assert.equal((await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side)).ok,false);
 assert.equal((await s.handle({type:"codeAnalyzerReadActiveAudit"},s.side)).ok,false);
 const result=await s.handle({type:"codeAnalyzerReadActiveAudit"},{dashboard:true});
 assert.equal(result.report.mode,"active-tab");assert.equal(result.report.status,"partial");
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

test("saved audit recovery is restricted to the extension sidebar",async()=>{
 const s=setup(),r=await s.preview();
 await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true},s.side);
 assert.equal((await s.handle({type:"activeAuditReadSaved"},{tab:{id:7},url:s.tab.url})).ok,false);
 assert.equal((await s.handle({type:"activeAuditReadSaved"},s.side)).report.mode,"active-tab");
 const before=s.injections();
 assert.equal((await s.handle({type:"activeAuditSyncSaved",tabId:7},s.side)).ok,false);
 assert.equal(s.injections(),before);
 s.tab.url="https://codeanalyzerboto.lovable.app/dashboard";
 s.setCapture(true);
 assert.equal((await s.handle({type:"activeAuditSyncSaved",tabId:7},s.side)).status,"sent");
 assert.equal(s.injections(),before+1);
});
