import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {webcrypto,randomUUID} from "node:crypto";
import vm from "node:vm";
const source=readFileSync(new URL("../extension/auto-analyze.js",import.meta.url),"utf8");
const url="https://chatgpt.com/c/approved",sha="a".repeat(40);
function setup(){
 let now=0,currentUrl=url,runs=0,fail=false,ready=true,commit=sha,alarm=false,partial=false,loop=null,history=null;
 const captures=[];let reads=0;
 const values=new Map(),local=new Map();
 const DateMock=class extends Date{static now(){return now;}};
 const storage=map=>({get:async k=>k===null?Object.fromEntries(map):{[k]:map.get(k)},set:async items=>{for(const [k,v] of Object.entries(items))map.set(k,v);},remove:async k=>map.delete(k)});
 const ctx=vm.createContext({Date:DateMock,crypto:{randomUUID,subtle:webcrypto.subtle},TextEncoder,Uint8Array,URL,setTimeout,clearTimeout,REPOSITORY:/^[a-z0-9-]+\/[a-z0-9_.-]+$/i,COMMIT_SHA:/^[a-f0-9]{40}$/i,eligible:u=>u?.startsWith("https://chatgpt.com/"),
 projectLoopRead:async()=>loop,
 chrome:{runtime:{},tabs:{get:async()=>({id:9,url:currentUrl}),query:async()=>[{id:9,url:currentUrl}]},scripting:{executeScript:async arg=>arg.files?[]:(reads++,[{result:history}])},storage:{session:storage(values),local:storage(local)},alarms:{get:async()=>alarm?{}:null,create:async()=>{alarm=true;},onAlarm:{addListener(){}}}},
 probe:()=>ready?{ok:true,messages:[{role:"user",key:"u",text:"Fix"},{role:"assistant",key:"a",text:"Done "+commit,github:{commits:[{repository:"owner/repo",sha:commit}]}}]}:{ok:false,waiting:true},
 perform:async captured=>{runs++;captures.push(captured);if(fail)throw Error("Bridge offline");return {delivery:"accepted",analyzed:partial?[]:["owner/repo@"+commit],observed:["owner/repo@"+commit]};}
 });
 vm.runInContext(source,ctx);
 vm.runInContext("probeAutoTab=async()=>probe();runBackgroundAnalysis=async(...args)=>perform(args[7]);",ctx);
 return {poll:vm.runInContext("pollAutoAnalysis",ctx),disable:vm.runInContext("disableAutoAnalysis",ctx),values,local,runs:()=>runs,advance:ms=>now+=ms,ready:v=>ready=v,fail:v=>fail=v,navigate:v=>currentUrl=v,commit:v=>commit=v,partial:v=>partial=v,loop:v=>loop=v,history:v=>history=v,captures,reads:()=>reads};
}
test("retained polling logic waits for stable reply, deduplicates across session reset and detects new commits",async()=>{
 const h=setup();
 await h.poll();h.advance(59000);await h.poll();assert.equal(h.runs(),0);
 h.advance(1000);await h.poll();assert.equal(h.runs(),1);
 h.values.clear();h.advance(600000);await h.poll();h.advance(60000);await h.poll();assert.equal(h.runs(),1);
 h.commit("b".repeat(40));await h.poll();h.advance(60000);await h.poll();assert.equal(h.runs(),2);
});
test("waits for completion, limits retries across session reset and ignores non-conversation tabs",async()=>{
 const h=setup();h.ready(false);await h.poll();h.advance(120000);await h.poll();assert.equal(h.runs(),0);
 h.ready(true);h.fail(true);await h.poll();h.advance(60000);await h.poll();assert.equal(h.runs(),1);
 h.advance(300000);await h.poll();assert.equal(h.runs(),2);
 h.values.clear();h.advance(600000);await h.poll();h.advance(60000);await h.poll();assert.equal(h.runs(),2);
 h.navigate("https://chatgpt.com/");h.commit("b".repeat(40));await h.poll();h.advance(60000);await h.poll();assert.equal(h.runs(),2);
});

test("observed-only references remain eligible but partial reports obey the retry limit",async()=>{
 const h=setup();h.partial(true);
 await h.poll();h.advance(60000);await h.poll();assert.equal(h.runs(),1);
 const history=()=>[...h.local.values()][0][0];
 assert.equal(history().seen.length,0);
 h.advance(300000);await h.poll();h.advance(60000);await h.poll();assert.equal(h.runs(),2);
 assert.equal(history().seen.length,0);
 h.values.clear();h.advance(600000);await h.poll();h.advance(60000);await h.poll();
 assert.equal(h.runs(),2);
});
test("a previously unavailable patch can be analyzed on a bounded retry",async()=>{
 const h=setup();h.partial(true);
 await h.poll();h.advance(60000);await h.poll();assert.equal(h.runs(),1);
 h.partial(false);h.advance(300000);await h.poll();h.advance(60000);await h.poll();
 assert.equal(h.runs(),2);
 assert.ok([...h.local.values()][0][0].seen.includes("owner/repo@"+sha));
 h.advance(600000);await h.poll();h.advance(60000);await h.poll();assert.equal(h.runs(),2);
});


test("Auto Run analyzes a completed prefix during generation without waiting for a quiet minute",async()=>{
 const h=setup(),token="00000000-0000-0000-0000-000000000001";
 const messages=[{role:"user",key:"u",text:"Original goal"},{role:"assistant",key:"a",text:"Done",github:{commits:[{repository:"owner/repo",sha}]}},{role:"user",key:"u2",text:"Request ID: "+token+"\nContinue"},{role:"assistant",key:"a2",text:"Incomplete streaming reply"}];
 const history={ok:true,truncated:false,messages,coverage:{verifiedComplete:true,retrievedComplete:true,historyMode:"all-visible-text",visibleMessages:messages.length}};
 h.ready(false);h.loop({id:"loop",tabId:9,url,phase:"waiting",seenUser:true,token});
 h.history({...history,messages:messages.slice(0,2),coverage:{...history.coverage,visibleMessages:2}});
 await h.poll();assert.equal(h.runs(),0);
 h.history(history);await h.poll();assert.equal(h.runs(),1);
 assert.equal(h.captures[0].messages.length,2);
 assert.equal(h.captures[0].coverage.visibleMessages,2);
 assert.equal(h.captures[0].messages.at(-1).text,"Done");
 const reads=h.reads();h.advance(60000);await h.poll();assert.equal(h.runs(),1);assert.equal(h.reads(),reads);
 const next="00000000-0000-0000-0000-000000000002",newSha="b".repeat(40);
 h.commit(newSha);h.loop({id:"loop",tabId:9,url,phase:"waiting",seenUser:true,token:next});
 const later=[...messages.slice(0,3),{role:"assistant",key:"a2",text:"Next completed reply",github:{commits:[{repository:"owner/repo",sha:newSha}]}},{role:"user",key:"u3",text:"Request ID: "+next+"\nContinue"}];
 h.history({...history,messages:later,coverage:{...history.coverage,visibleMessages:later.length}});
 await h.poll();assert.equal(h.runs(),2);assert.equal(h.captures[1].messages.length,4);
 assert.equal(h.captures[1].messages.at(-1).text,"Next completed reply");
});
test("a mismatched or incomplete Auto Run history cannot be analyzed",async()=>{
 const h=setup(),token="00000000-0000-0000-0000-000000000001";
 h.ready(false);h.loop({id:"loop",tabId:9,url,phase:"waiting",seenUser:true,token});
 const messages=[{role:"user",key:"u",text:"Original goal"},{role:"assistant",key:"a",text:"Done",github:{commits:[{repository:"owner/repo",sha}]}},{role:"user",key:"u2",text:"Request ID: different"}];
 const history={ok:true,truncated:false,messages,coverage:{verifiedComplete:true,retrievedComplete:true,historyMode:"all-visible-text",visibleMessages:3}};
 h.history(history);await h.poll();assert.equal(h.runs(),0);
 messages[2].text="Request ID: "+token;h.history({...history,truncated:true});await h.poll();assert.equal(h.runs(),0);
});

function historyReviewFixture(){
 const evidenceSource=readFileSync(new URL("../extension/codex-evidence.js",import.meta.url),"utf8");
 const reportSource=readFileSync(new URL("../extension/codex-report.js",import.meta.url),"utf8");
 const key="owner/repo@"+sha,requests=[];
 let denied=false,failAt=0,patchSize=10,extraFiles=0,noPatch=false;
 const ctx=vm.createContext({chrome:{runtime:{}},TextEncoder,REPOSITORY:/^[a-z0-9-]+\/[a-z0-9_.-]+$/i,COMMIT_SHA:/^[a-f0-9]{40}$/i,
 fetchExplicitCommit:async(repository,sha)=>noPatch?{status:"unavailable",files:[]} : ({status:"retrieved",repository,sha,files:Array.from({length:extraFiles+1},(_,i)=>({path:"src/file"+i+".js",patch:"@@ -0,0 +1 @@\n+"+"x".repeat(patchSize)}))}),
 send:async message=>{
   const p=JSON.parse(message.evidence);requests.push(p);
   if(failAt===requests.length)return {ok:false,error:"Bridge failed"};
   return {ok:true,output:JSON.stringify({version:1,summary:"Batch reviewed",limitations:[],findings:[],actions:[],tasks:[]})};
 }});
 vm.runInContext(evidenceSource+"\n"+reportSource+"\n"+source,ctx);
 vm.runInContext("requestNativeCodex=async(message)=>send(message)",ctx);
 const run=vm.runInContext("reviewHistoryBatches",ctx);
 const plan=messages=>ctx.GcrCodexEvidence.planHistoryBatches({ok:true,truncated:false,coverage:{verifiedComplete:true,retrievedComplete:true,historyMode:"all-visible-text",visibleMessages:messages.length},messages});
 const allowed=async()=>{if(denied)throw Error("Consent revoked");};
 const msgs=[{key:"u1",role:"user",text:"Original goal "+"z".repeat(42000)},{key:"a1",role:"assistant",text:"Saved https://github.com/owner/repo/commit/"+sha},{key:"u2",role:"user",text:"New requirement"},{key:"a2",role:"assistant",text:"Finished"}];
 return {run:(p=plan(msgs),progress,checkpoint)=>run(p,{},allowed,progress,checkpoint),plan,requests,msgs,key,deny:()=>{denied=true;},fail:n=>{failAt=n;},size:(n,f)=>{patchSize=n;extraFiles=f;},noPatch:()=>{noPatch=true;}};
}
test("history reviews submit every batch in chronological order including context-only batches",async()=>{
 const h=historyReviewFixture(),result=await h.run();
 assert.ok(result.coverage.completedBatches>1);
 assert.equal(result.coverage.completedBatches,result.coverage.batches);
 assert.deepEqual(Array.from(result.analyzed),[h.key]);
 assert.equal(h.requests[0].historyBatch.index,1);
 const all=h.requests.flatMap(p=>p.historyBatch.records.filter(r=>r.kind==="text"));
 assert.equal(all.filter(r=>r.messageKey==="u1").map(r=>r.text).join(""),h.msgs[0].text);
 assert.ok(all.some(r=>r.text==="Finished"));
});
test("oversized combined history evidence packs multiple files without losing patches",async()=>{
 const h=historyReviewFixture();h.size(22000,7);
 const result=await h.run();
 const files=h.requests.flatMap(p=>Object.values(p.commits).flatMap(c=>c.files.map(f=>f.path)));
 assert.equal(new Set(files).size,8);
 assert.ok(h.requests.length>result.coverage.batches);
 assert.ok(h.requests.some(p=>Object.values(p.commits).some(c=>c.files.length>1)));
 assert.ok(h.requests.length<result.coverage.batches+8);
 assert.equal(result.coverage.completedBatches,result.coverage.batches);
});
test("a failed or revoked batch stops further submissions without returning complete coverage",async()=>{
 const h=historyReviewFixture();h.fail(2);
 await assert.rejects(h.run(),/Bridge failed/);assert.equal(h.requests.length,2);
 const h2=historyReviewFixture();
 await assert.rejects(h2.run(undefined,i=>{if(i===2)h2.deny();}),/Consent revoked/);
 assert.equal(h2.requests.length,1);
});


test("consolidation considers every chronological report through a balanced reduction and preserves citations",async()=>{
 const reportSource=readFileSync(new URL("../extension/codex-report.js",import.meta.url),"utf8");
 const key="owner/repo@"+sha,requests=[];
 const leaf=(i)=>({version:1,summary:"History "+i,limitations:[],tasks:[],actions:[],findings:[{id:"F1",kind:"win",title:"Change "+i,observation:"Observed "+i,hypothesis:"Unknown",impact:"Improved workflow",evidence:[{turn:i},{commit:key,path:"src/file"+i+".js"}]}]});
 const ctx=vm.createContext({chrome:{runtime:{}},TextEncoder,send:async m=>{
   const p=JSON.parse(m.evidence);requests.push(p);
   const children=p.historySynthesis.children;
   const findings=children.flatMap(c=>c.report.findings).map((f,i)=>({...f,id:"F"+(i+1)}));
   return {ok:true,output:JSON.stringify({version:1,summary:children.map(c=>c.report.summary).join(" + "),limitations:[],tasks:[],actions:[],findings})};
 }});
 vm.runInContext(reportSource+"\n"+source,ctx);
 vm.runInContext("requestNativeCodex=async(message)=>send(message)",ctx);
 const consolidate=vm.runInContext("consolidateHistoryReports",ctx);
 const review={reports:[1,2,3,4].map(i=>({batch:i,report:leaf(i)})),coverage:{batches:4,completedBatches:4,submissions:4,messages:8,turns:4},unavailable:["owner/repo@"+"b".repeat(40)]};
 const result=await consolidate(review,{},async()=>{});
 assert.equal(requests.length,3);
 assert.equal(result.summary,"History 1 + History 2 + History 3 + History 4");
 assert.deepEqual(Array.from(result.findings,f=>f.evidence[0].turn),[1,2,3,4]);
 assert.match(result.limitations[0],/8 messages.*4 user requests.*4 chronological batches/);
 assert.match(result.limitations[2],/unavailable for 1/);
 assert.ok(requests.every(p=>Object.values(p.commits).every(c=>c.files.every(f=>!Object.hasOwn(f,"patch")))));
 await assert.rejects(consolidate({...review,coverage:{...review.coverage,completedBatches:3}}, {},async()=>{}),/All history batches/);
 await assert.rejects(consolidate(review,{},async()=>{throw Error("Consent revoked");}),/Consent revoked/);
 assert.equal(requests.length,3);
});
test("synthesis rejects fabricated evidence and does not manufacture raw patch proof",async()=>{
 const reportSource=readFileSync(new URL("../extension/codex-report.js",import.meta.url),"utf8");
 const ctx=vm.createContext({TextEncoder});
 vm.runInContext(reportSource,ctx);
 const key="owner/repo@"+sha;
 const base={version:1,summary:"Review",limitations:[],tasks:[],actions:[],findings:[{id:"F1",kind:"win",title:"Fix",observation:"Observed",hypothesis:"Unknown",impact:"Review",evidence:[{turn:1},{commit:key,path:"src/a.js"}]}]};
 const build=vm.runInContext("historySynthesisPayload",ctx),validate=vm.runInContext("formatActionableReport",ctx);
 const p=build({firstBatch:1,lastBatch:1,report:base},{firstBatch:2,lastBatch:2,report:base});
 assert.equal(p.validatedPatchRefs.size,0);
 const bad={...base,findings:[{...base.findings[0],evidence:[{turn:99}]}]};
 assert.throws(()=>validate(JSON.stringify(bad),p.payload,p.validatedPatchRefs),/failed validation/);
 const badFile={...base,findings:[{...base.findings[0],evidence:[{commit:key,path:"src/invented.js"}]}]};
 assert.throws(()=>validate(JSON.stringify(badFile),p.payload,p.validatedPatchRefs),/failed validation/);
 const assessed={...base,codeAssessment:{version:1,criteria:["correctness","maintainability","simplicity","security","compatibility","fit"].map(d=>({dimension:d,rating:"strong",reason:"Observed source",evidence:[{commit:key,path:"src/a.js"}]}))}};
 assert.equal(validate(JSON.stringify(assessed),p.payload,p.validatedPatchRefs).report.codeAssessment,undefined);
 const supported=build({firstBatch:1,lastBatch:1,report:assessed},{firstBatch:2,lastBatch:2,report:base});
 assert.equal(validate(JSON.stringify(assessed),supported.payload,supported.validatedPatchRefs).report.codeAssessment.criteria.length,6);
});


test("manual Analyze routes complete history through all batches and publishes only after consolidation",async()=>{
 const ev=readFileSync(new URL("../extension/codex-evidence.js",import.meta.url),"utf8"),rp=readFileSync(new URL("../extension/codex-report.js",import.meta.url),"utf8");
 const messages=[{role:"user",key:"u",text:"First requirement "+"z".repeat(42000)},{role:"assistant",key:"a",text:"Saved https://github.com/owner/repo/commit/"+sha},{role:"user",key:"u2",text:"Latest requirement"},{role:"assistant",key:"a2",text:"Latest response"}];
 const history={ok:true,truncated:false,messages,coverage:{verifiedComplete:true,retrievedComplete:true,historyMode:"all-visible-text",visibleMessages:messages.length}};
 const submissions=[],saved=[],calls=[];
 let capable=true,changed=false,advanceOnAnalysis=false;
 const passive={ok:true,messages:[{role:"assistant",key:"a",text:"Saved "+sha,github:{commits:[{repository:"owner/repo",sha}]}}]};
 const ctx=vm.createContext({URL,TextEncoder,Date,REPOSITORY:/^[a-z0-9-]+\/[a-z0-9_.-]+$/i,COMMIT_SHA:/^[a-f0-9]{40}$/i,
 eligible:u=>u===url,chrome:{runtime:{},storage:{session:{get:async k=>({[k]:{token:"fixture-token"}})}},tabs:{get:async()=>({id:9,url})},scripting:{executeScript:async arg=>{calls.push(arg);return arg.files?[]:[{result:history}];}}},
 fetchExplicitCommit:async(repository,sha)=>({status:"retrieved",repository,sha,files:[{path:"src/a.js",patch:"@@ -0,0 +1 @@\n+change"}]}),
 fetchCommitVerification:async()=>null,storeAnalyzedReport:async(raw,silent)=>{saved.push({...JSON.parse(raw),fixtureSilent:silent});return {ok:true,delivery:"accepted"};},
 passive:()=>changed?{...passive,messages:[{...passive.messages[0],text:"Changed reply"}]}:passive,
 send:async m=>{if(m.type==="codex_capabilities")return {ok:true,codexAnalyze:true,protocolVersion:1,actionableReportVersion:1,historyAnalysisVersion:capable?1:0};const p=JSON.parse(m.evidence);submissions.push(p);if(advanceOnAnalysis)changed=true;return {ok:true,output:JSON.stringify({version:1,summary:"Reviewed",limitations:[],tasks:[],findings:[],actions:[]})};}});
 vm.runInContext(ev+"\n"+rp+"\n"+source,ctx);
 vm.runInContext("requestNativeCodex=async m=>send(m);autoAnalysisKey=async()=> 'fixture-key';probeAutoTab=async()=>passive();autoFingerprint=async s=>JSON.stringify(s.messages);",ctx);
 const run=vm.runInContext("runFullHistoryAnalysis",ctx);
 const result=await run(9,url);
 assert.equal(saved.length,1);assert.equal(result.historyCoverage.messages,4);
 assert.ok(result.historyCoverage.completedBatches>1);
 assert.ok(submissions.some(p=>p.historySynthesis));
 assert.ok(saved[0].limitations[0].includes("4 messages"));
 assert.ok(calls[1].func.toString().includes("readHistory"));
 capable=false;await assert.rejects(run(9,url),/Reinstall the updated native host/);
 assert.equal(saved.length,1);assert.equal(calls.length,2);
 capable=true;
 const auto=vm.runInContext("runBackgroundAnalysis",ctx);
 const automatic=await auto(9,url,true,"fixture-token",passive,true);
 assert.equal(automatic.historyCoverage.messages,4);
 assert.equal(saved.length,2);assert.equal(saved[1].fixtureSilent,true);
 assert.ok(saved[1].limitations[0].includes("4 messages"));
 changed=true;
 await assert.rejects(auto(9,url,true,"fixture-token",passive,true),/previous report preserved/);
 assert.equal(saved.length,2);
 await assert.rejects(auto(9,url,true,"fixture-token",passive,true,async()=>false),/permission changed|conversation changed/i);
 assert.equal(saved.length,2);
 // A later reply must not discard a valid captured snapshot.
 changed=false;advanceOnAnalysis=true;
 const advanced=await auto(9,url,true,"fixture-token",passive,true);
 assert.equal(advanced.historyCoverage.messages,4);
 assert.equal(saved.length,3);
 assert.match(saved[2].limitations[1],/snapshot captured at.*subsequent replies are not included/i);
 // Revoked permission still prevents publication after capture.
 changed=false;
 await assert.rejects(auto(9,url,true,"fixture-token",passive,true,async()=>!changed),/permission changed|conversation changed/i);
 assert.equal(saved.length,3);
});

test("full history refuses all Codex evidence when no assistant-linked source patch is retrievable",async()=>{
 const h=historyReviewFixture();h.noPatch();
 await assert.rejects(h.run(),/no retrieved source patch linked to an assistant reply/);
 assert.equal(h.requests.length,0);
});


test("unchanged validated history batches are reused and appended text is reviewed",async()=>{
 const h=historyReviewFixture(),entries=new Map();
 const checkpoint={digest:async(kind,value)=>JSON.stringify([kind,value]),get:id=>entries.get(id),put:async(id,v)=>entries.set(id,v)};
 const first=await h.run(undefined,undefined,checkpoint);
 const initial=h.requests.length;
 const repeat=await h.run(undefined,undefined,checkpoint);
 assert.equal(h.requests.length,initial);
 assert.equal(repeat.coverage.completedBatches,first.coverage.completedBatches);
 assert.deepEqual(Array.from(repeat.analyzed),Array.from(first.analyzed));
 const newPlan=h.plan([...h.msgs,{key:"u3",role:"user",text:"New requirement"},{key:"a3",role:"assistant",text:"New response"}]);
 await h.run(newPlan,undefined,checkpoint);
 assert.ok(h.requests.length>initial);
 assert.ok(h.requests.length<initial+newPlan.batches.length);
 assert.ok(h.requests.slice(initial).some(p=>p.historyBatch.records.some(r=>r.text==="New response")));
});
test("completed batches survive a later bridge failure and resume without repeating old requests",async()=>{
 const h=historyReviewFixture(),entries=new Map();
 const checkpoint={digest:async(kind,value)=>JSON.stringify([kind,value]),get:id=>entries.get(id),put:async(id,v)=>entries.set(id,v)};
 h.fail(2);await assert.rejects(h.run(undefined,undefined,checkpoint),/Bridge failed/);
 assert.equal(entries.size,1);
 h.fail(0);const result=await h.run(undefined,undefined,checkpoint);
 assert.equal(result.coverage.completedBatches,result.coverage.batches);
 assert.equal(h.requests.filter(p=>p.historyBatch.index===1).length,1);
});

test("Pi-style checkpoints survive history synthesis but stay out of exported reports",()=>{
 const ctx=vm.createContext({TextEncoder});
 vm.runInContext(readFileSync(new URL("../extension/codex-report.js",import.meta.url),"utf8"),ctx);
 const {validate,build,exportReport}=vm.runInContext("({validate:formatActionableReport,build:historySynthesisPayload,exportReport:buildCodeAnalyzerReport})",ctx);
 const state={version:1,goal:"Build a library app",constraints:"Local only",done:"Search",inProgress:"Loans",blocked:"",decisions:"Reuse storage",nextSteps:"Verify loans",criticalContext:"No live verification"};
 const input={version:1,summary:"Report",limitations:[],findings:[],actions:[],tasks:[],projectCheckpoint:state};
 const batch={historyBatch:{index:1},commits:{},conversationCorrelation:{requests:[]}};
 const first=validate(JSON.stringify(input),batch).report;
 assert.equal(first.projectCheckpoint.goal,state.goal);
 const synthesis=build({firstBatch:1,lastBatch:1,report:first},{firstBatch:2,lastBatch:2,report:first});
 assert.equal(synthesis.payload.historySynthesis.children[0].report.projectCheckpoint.constraints,"Local only");
 assert.equal(validate(JSON.stringify(input),synthesis.payload).report.projectCheckpoint.nextSteps,"Verify loans");
 assert.equal(JSON.parse(exportReport(first)).projectCheckpoint,undefined);
 assert.equal(validate(JSON.stringify({...input,projectCheckpoint:{...state,goal:"x".repeat(161)}}),batch).report.projectCheckpoint,undefined);
 assert.equal(validate(JSON.stringify(input),{commits:{}}).report.projectCheckpoint,undefined);
});

test("an interrupted split batch resumes only missing exact submissions",async()=>{
 const reference=historyReviewFixture();reference.size(22000,12);
 const full=await reference.run();
 const splitIndex=reference.requests.findIndex(p=>p.historyBatch.records.some(r=>r.kind==="commit-reference")&&Object.keys(p.commits).length===0);
 assert.ok(splitIndex>=0,"fixture must produce a split text-only submission");
 // Fail after the split text and first patch pack succeeded.
 const failingIndex=splitIndex+2;
 assert.ok(failingIndex<reference.requests.length);
 assert.equal(reference.requests[failingIndex].historyBatch.index,reference.requests[splitIndex].historyBatch.index);
 const h=historyReviewFixture();h.size(22000,12);
 const entries=new Map();
 const checkpoint={digest:async(kind,value)=>JSON.stringify([kind,value]),get:id=>entries.get(id),put:async(id,v)=>entries.set(id,v)};
 h.fail(failingIndex+1);
 await assert.rejects(h.run(undefined,undefined,checkpoint),/Bridge failed/);
 const first=h.requests.slice();
 h.fail(0);
 const result=await h.run(undefined,undefined,checkpoint);
 const retried=h.requests.slice(first.length);
 assert.equal(retried.length,reference.requests.length-failingIndex);
 assert.deepEqual(retried.map(p=>JSON.stringify(p)),reference.requests.slice(failingIndex).map(p=>JSON.stringify(p)));
 assert.equal(result.coverage.completedBatches,full.coverage.completedBatches);
 assert.equal(result.coverage.submissions,full.coverage.submissions);
 assert.deepEqual(Array.from(result.analyzed),Array.from(full.analyzed));
 // No extra calls when the same history is analyzed again.
 const count=h.requests.length;
 await h.run(undefined,undefined,checkpoint);
 assert.equal(h.requests.length,count);
});

test("session cache retains validated work across conversations without sharing results or increasing its byte budget",async()=>{
 const storageKey="gcrHistoryCheckpointV1",legacy={version:1,summary:"Legacy",limitations:[],findings:[],actions:[]};
 let data={key:"chat-a",entries:[{id:"same-input",value:legacy}]};
 const ctx=vm.createContext({TextEncoder,chrome:{runtime:{},storage:{session:{
   get:async()=>({[storageKey]:JSON.parse(JSON.stringify(data))}),
   set:async value=>{data=JSON.parse(JSON.stringify(value[storageKey]));}
 }}}});
 vm.runInContext(source,ctx);
 vm.runInContext("autoAnalysisKey=async url=>url;",ctx);
 const cache=vm.runInContext("historyCheckpoint",ctx);
 const allow=async()=>{};
 const a=await cache("chat-a",allow);
 assert.equal(a.get("same-input").summary,"Legacy");
 const b=await cache("chat-b",allow);
 assert.equal(b.get("same-input"),null);
 await b.put("same-input",{...legacy,summary:"Second conversation"});
 assert.equal((await cache("chat-a",allow)).get("same-input").summary,"Legacy");
 assert.equal((await cache("chat-b",allow)).get("same-input").summary,"Second conversation");
 const again=await cache("chat-a",allow);
 await again.put("same-input",{...legacy,summary:"Updated first conversation"});
 assert.equal((await cache("chat-b",allow)).get("same-input").summary,"Second conversation");
 assert.equal((await cache("chat-a",allow)).get("same-input").summary,"Updated first conversation");
 const denied=await cache("chat-a",async()=>{throw Error("Consent revoked");});
 await assert.rejects(denied.put("denied",legacy),/Consent revoked/);
 assert.equal((await cache("chat-a",allow)).get("denied"),null);
 const large="x".repeat(800000);
 await (await cache("chat-a",allow)).put("large-a",{...legacy,summary:large});
 await (await cache("chat-b",allow)).put("large-b",{...legacy,summary:large});
 assert.ok(new TextEncoder().encode(JSON.stringify(data)).length<=1500000);
 assert.equal((await cache("chat-a",allow)).get("large-a"),null);
 assert.equal((await cache("chat-b",allow)).get("large-b").summary.length,800000);
});

test("automatic Codex scheduling stays off on load, installation and startup while unrelated alarms are preserved",async()=>{
 const alarms=new Set(["gcr-auto-analyze-v1","gcrProjectLoopV1"]),listeners=[],startup=[],installed=[],cleared=[];
 let creates=0,calls=0;
 const ctx=vm.createContext({URL,chrome:{runtime:{onStartup:{addListener:f=>startup.push(f)},onInstalled:{addListener:f=>installed.push(f)}},alarms:{clear:async name=>{cleared.push(name);return alarms.delete(name);},create:async()=>{creates++;},onAlarm:{addListener:f=>listeners.push(f)}},tabs:{get:async()=>({url:"https://chatgpt.com/c/approved"})}},eligible:()=>true, pollRepositoryReview:async()=>{calls++;}});
 vm.runInContext(source,ctx);
 vm.runInContext("pollAutoAnalysis=async()=>{throw Error('Unexpected scheduled analysis');};",ctx);
 await Promise.resolve();
 assert.equal(alarms.has("gcr-auto-analyze-v1"),false);
 for(const hook of [...startup,...installed]){
  alarms.add("gcr-auto-analyze-v1");hook();await Promise.resolve();
  assert.equal(alarms.has("gcr-auto-analyze-v1"),false);
 }
 for(const listener of listeners)listener({name:"gcr-auto-analyze-v1"});
 assert.equal(listeners.length,0);assert.equal(creates,0);assert.equal(calls,0);
 assert.ok(alarms.has("gcrProjectLoopV1"));
 assert.ok(cleared.every(name=>name==="gcr-auto-analyze-v1"));
 const result=await vm.runInContext('handleAutoAnalysisMessage({type:"getAutoAnalyze",tabId:1})',ctx);
 assert.equal(result.enabled,false);assert.equal(result.allowed,true);assert.match(result.status,/Automatic analysis off/);
});
