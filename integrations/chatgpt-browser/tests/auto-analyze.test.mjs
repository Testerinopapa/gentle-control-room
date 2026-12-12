import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {webcrypto,randomUUID} from "node:crypto";
import vm from "node:vm";
const source=readFileSync(new URL("../extension/auto-analyze.js",import.meta.url),"utf8");
const url="https://chatgpt.com/c/approved",sha="a".repeat(40);
function setup(){
 let now=0,currentUrl=url,runs=0,fail=false,ready=true,commit=sha,alarm=false,partial=false;
 const values=new Map(),local=new Map();
 const DateMock=class extends Date{static now(){return now;}};
 const storage=map=>({get:async k=>k===null?Object.fromEntries(map):{[k]:map.get(k)},set:async items=>{for(const [k,v] of Object.entries(items))map.set(k,v);},remove:async k=>map.delete(k)});
 const ctx=vm.createContext({Date:DateMock,crypto:{randomUUID,subtle:webcrypto.subtle},TextEncoder,Uint8Array,URL,setTimeout,clearTimeout,REPOSITORY:/^[a-z0-9-]+\/[a-z0-9_.-]+$/i,COMMIT_SHA:/^[a-f0-9]{40}$/i,eligible:u=>u?.startsWith("https://chatgpt.com/"),
 chrome:{runtime:{},tabs:{get:async()=>({id:9,url:currentUrl}),query:async()=>[{id:9,url:currentUrl}]},storage:{session:storage(values),local:storage(local)},alarms:{get:async()=>alarm?{}:null,create:async()=>{alarm=true;},onAlarm:{addListener(){}}}},
 probe:()=>ready?{ok:true,messages:[{role:"user",key:"u",text:"Fix"},{role:"assistant",key:"a",text:"Done "+commit,github:{commits:[{repository:"owner/repo",sha:commit}]}}]}:{ok:false,waiting:true},
 perform:async()=>{runs++;if(fail)throw Error("Bridge offline");return {delivery:"accepted",analyzed:partial?[]:["owner/repo@"+commit],observed:["owner/repo@"+commit]};}
 });
 vm.runInContext(source,ctx);
 vm.runInContext("probeAutoTab=async()=>probe();runBackgroundAnalysis=async()=>perform();",ctx);
 return {poll:vm.runInContext("pollAutoAnalysis",ctx),disable:vm.runInContext("disableAutoAnalysis",ctx),values,local,runs:()=>runs,advance:ms=>now+=ms,ready:v=>ready=v,fail:v=>fail=v,navigate:v=>currentUrl=v,commit:v=>commit=v,partial:v=>partial=v};
}
test("runs by default, waits for stable reply, deduplicates across session reset and detects new commits",async()=>{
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


function historyReviewFixture(){
 const evidenceSource=readFileSync(new URL("../extension/codex-evidence.js",import.meta.url),"utf8");
 const reportSource=readFileSync(new URL("../extension/codex-report.js",import.meta.url),"utf8");
 const key="owner/repo@"+sha,requests=[];
 let denied=false,failAt=0,patchSize=10,extraFiles=0;
 const ctx=vm.createContext({chrome:{},TextEncoder,REPOSITORY:/^[a-z0-9-]+\/[a-z0-9_.-]+$/i,COMMIT_SHA:/^[a-f0-9]{40}$/i,
 fetchExplicitCommit:async(repository,sha)=>({status:"retrieved",repository,sha,files:Array.from({length:extraFiles+1},(_,i)=>({path:"src/file"+i+".js",patch:"@@ -0,0 +1 @@\n+"+"x".repeat(patchSize)}))}),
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
 return {run:(p=plan(msgs),progress)=>run(p,{},allowed,progress),plan,requests,msgs,key,deny:()=>{denied=true;},fail:n=>{failAt=n;},size:(n,f)=>{patchSize=n;extraFiles=f;}};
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
test("oversized combined history evidence reviews every source file separately",async()=>{
 const h=historyReviewFixture();h.size(22000,7);
 const result=await h.run();
 const files=h.requests.flatMap(p=>Object.values(p.commits).flatMap(c=>c.files.map(f=>f.path)));
 assert.equal(new Set(files).size,8);
 assert.ok(h.requests.length>result.coverage.batches);
 assert.equal(result.coverage.completedBatches,result.coverage.batches);
});
test("a failed or revoked batch stops further submissions without returning complete coverage",async()=>{
 const h=historyReviewFixture();h.fail(2);
 await assert.rejects(h.run(),/Bridge failed/);assert.equal(h.requests.length,2);
 const h2=historyReviewFixture();
 await assert.rejects(h2.run(undefined,i=>{if(i===2)h2.deny();}),/Consent revoked/);
 assert.equal(h2.requests.length,1);
});
