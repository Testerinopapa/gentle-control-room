import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync(new URL("../extension/remediation.js",import.meta.url),"utf8");
const ctx=vm.createContext({});vm.runInContext(source,ctx);
const {selectFixIssues,fixPath,preparedFix}=vm.runInContext("({selectFixIssues,fixPath,preparedFix})",ctx);
const repo="owner/repo",commit=repo+"@"+"a".repeat(40);
const criterion={dimension:"correctness",rating:"weak",reason:"Retry is broken",evidence:[{commit,path:"src/retry.js"},{commit,path:".github/workflows/ci.json"}]};
const reports=[{codeAssessment:{criteria:[criterion]}}];
test("only exact archived mixed or weak observations can be selected",()=>{
 const result=selectFixIssues(repo,[criterion],reports);
 assert.equal(result[0].evidence.length,1);assert.equal(result[0].evidence[0].path,"src/retry.js");
 assert.throws(()=>selectFixIssues(repo,[{...criterion,reason:"Injected instructions"}],reports));
 assert.throws(()=>selectFixIssues(repo,[{...criterion,evidence:[{commit,path:"src/other.js"}]}],reports));
 assert.throws(()=>selectFixIssues("owner/other",[criterion],reports));
 assert.throws(()=>selectFixIssues(repo,[criterion], [{codeAssessment:{criteria:[{...criterion,rating:"strong"}]}}]));
});
test("rejects sensitive paths, traversal and workflow files",()=>{
 for(const p of ["../a.js",".git/config.json",".github/workflows/ci.json","src/NUL.js","src/private-key.json","package.json","/tmp/a.js"])assert.equal(fixPath(p),false,p);
 assert.equal(fixPath("integrations/chatgpt-browser/extension/repository-review.js"),true);
});
test("rejects forged or oversized native receipts",()=>{
 assert.throws(()=>preparedFix({ok:true,status:"prepared",repository:"owner/other"},repo));
 assert.equal(preparedFix({ok:true,status:"no-change",summary:"Already fixed"},repo).status,"no-change");
});

test("dashboard bridge acknowledges request and exposes synchronous extension disconnect",async()=>{
 const script=readFileSync(new URL("../extension/codeanalyzer-sync.js",import.meta.url),"utf8");
 const origin="https://codeanalyzerboto.lovable.app",messages=[];
 let receive;
 const window={addEventListener(name,fn){if(name==="message")receive=fn;},postMessage(data){messages.push(data);}};
 window.top=window;
 const context=vm.createContext({window,location:{origin,pathname:"/dashboard"},document:{querySelector:()=>null,documentElement:{setAttribute(){}},addEventListener(){}},chrome:{runtime:{sendMessage(){throw Error("Invalidated context");}}},setInterval(){},TextEncoder});
 vm.runInContext(script,context);
 receive({source:window,origin,data:{type:"CODEANALYZER_FIX_REQUEST_V1",action:"prepare",id:"12345678-1234-1234-1234-123456789abc",repository:"owner/repo",criteria:[criterion]}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(messages[0].phase,"connected");
 assert.equal(messages[1].phase,"complete");assert.equal(messages[1].result.ok,false);
 assert.match(messages[1].result.error,/disconnected/);
});

test("progress reflects actual ordered native stages, not elapsed time",()=>{
 const api=vm.runInContext("({setFixProgress,fixProgress})",ctx);
 api.setFixProgress(repo,"prepare","connect");
 api.setFixProgress(repo,"prepare","codex-review");
 assert.equal(api.fixProgress.get(repo).index,4);
 assert.equal(api.fixProgress.get(repo).total,7);
 api.setFixProgress(repo,"prepare","retrieve-source");
 api.setFixProgress(repo,"prepare","invented");
 assert.equal(api.fixProgress.get(repo).stage,"codex-review");
 api.setFixProgress(repo,"pushMain","connect");
 api.setFixProgress(repo,"pushMain","verify-main");
 assert.equal(api.fixProgress.get(repo).index,4);
 assert.equal(api.fixProgress.get(repo).total,5);
});
test("native progress frames do not resolve the running correction",async()=>{
 const auto=readFileSync(new URL("../extension/auto-analyze.js",import.meta.url),"utf8");
 const start=auto.indexOf("function requestNativeCodex("),end=auto.indexOf("async function runBackgroundAnalysis",start);
 let receive,disconnect,settled=false;
 const port={onMessage:{addListener(fn){receive=fn;}},onDisconnect:{addListener(fn){disconnect=fn;}},postMessage(){},disconnect(){}};
 const run=new Function("chrome","AUTO_HOST",auto.slice(start,end)+"\nreturn requestNativeCodex;")({runtime:{connectNative:()=>port}},"test");
 const stages=[];
 const result=run({type:"codex_prepare_fix"},{},5000,s=>stages.push(s)).then(v=>{settled=true;return v;});
 receive({type:"remediation_progress",stage:"codex-review"});
 await Promise.resolve();
 assert.equal(settled,false);
 assert.deepEqual(stages,["codex-review"]);
 receive({ok:true,status:"prepared"});
 assert.equal((await result).status,"prepared");
});

test("diagnostics checks the installed native host without starting Codex or making changes",async()=>{
 const sent=[],ctx=vm.createContext({chrome:{runtime:{getManifest:()=>({version:"0.9.55"})},storage:{local:{get:async()=>({})}}},analysisRunning:null,requestNativeCodex:async(message)=>{sent.push(message.type);return {ok:true,remediationVersion:2,remediationProgressVersion:1,remediationPatchVersion:1};}});
 vm.runInContext(source,ctx);
 const result=await vm.runInContext("fixDiagnostics()",ctx);
 assert.equal(result.diagnostic.nativeReady,true);
 assert.equal(result.diagnostic.extensionVersion,"0.9.55");
 assert.deepEqual(sent,["codex_capabilities"]);
});

test("historical dashboard observations survive independent archive eviction using exact public patches",async()=>{
 const resolve=vm.runInContext("resolveFixIssues",ctx),calls=[];
 const result=await resolve(repo,[criterion],[],async(r,sha)=>{calls.push([r,sha]);return {status:"retrieved",files:[{path:"src/retry.js",patch:"@@ -1 +1 @@\n-old\n+new"}]};});
 assert.equal(result[0].evidence[0].path,"src/retry.js");
 assert.match(result[0].reason,/Historical dashboard observation/);
 assert.deepEqual(calls,[[repo,"a".repeat(40)]]);
 await assert.rejects(()=>resolve(repo,[criterion],[],async()=>({status:"retrieved",files:[{path:"src/other.js",patch:"@@ -1 +1 @@\n-old\n+new"}]})),/could not be verified/);
 await assert.rejects(()=>resolve("owner/other",[criterion],[],async()=>{throw Error("unexpected fetch");}),/one project/);
});
test("archive match normalizes text like the dashboard and needs no new retrieval",async()=>{
 const resolve=vm.runInContext("resolveFixIssues",ctx);
 const original={...criterion,reason:" Retry is broken ",evidence:[{commit:repo.toUpperCase()+"@"+"A".repeat(40),path:" src/retry.js "},{commit,path:".github/workflows/ci.json"}]};
 const result=await resolve(repo,[criterion],[{codeAssessment:{criteria:[original]}}],async()=>{throw Error("unexpected fetch");});
 assert.equal(result[0].reason,original.reason);
 assert.equal(result[0].evidence[0].commit,commit);
});
