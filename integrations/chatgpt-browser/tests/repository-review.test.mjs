import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync(new URL("../extension/repository-review.js",import.meta.url),"utf8");
const ctx=vm.createContext({TextEncoder,REPOSITORY:/^[a-z0-9-]+\/[a-z0-9_.-]+$/i,COMMIT_SHA:/^[a-f0-9]{40}$/i});
vm.runInContext(source,ctx);
const api=vm.runInContext("({reviewRepositories,reviewWindow,selectReviewPatches,historyReviewTasks})",ctx);
const plain=v=>JSON.parse(JSON.stringify(v));
const hashes=Array.from({length:13},(_,i)=>i.toString(16).repeat(40));
test("baseline enumerates real history, incremental reviews only new commits, and truncated history is explicit",()=>{
 assert.equal(api.reviewWindow(hashes.slice(0,8),null,false).mode,"baseline");
 assert.equal(api.reviewWindow(hashes.slice(0,8),null,false).partial,false);
 assert.deepEqual(plain(api.reviewWindow(hashes,hashes[2],true).shas),hashes.slice(0,2));
 assert.equal(api.reviewWindow(hashes,hashes[2],true).mode,"incremental");
 assert.equal(api.reviewWindow(hashes,null,true).partial,true);
 assert.equal(api.reviewWindow(hashes,"f".repeat(40),true).mode,"window");
 assert.equal(api.reviewWindow(hashes,hashes[0],true),null);
});
test("only repositories with actual full commit references are discovered",()=>{
 const entry={raw:JSON.stringify({tasks:[{evidence:[{commit:"Owner/A@"+hashes[1],path:"a.ts"},{commit:"owner/..@"+hashes[2]},{commit:"owner/b@short"}]}]})};
 assert.deepEqual(plain(api.reviewRepositories([entry])),["owner/a"]);
});
test("round-robin patch budget covers multiple commits and prioritizes cited files in historical tasks",()=>{
 const file=(path)=>({path,patch:"@@ -1 +1 @@\n-old\n+new"});
 const rows=[{sha:hashes[1],message:"First",changedFiles:2,files:[file("a.ts"),file("b.ts")]},{sha:hashes[2],message:"Next",changedFiles:1,files:[file("c.ts")]}];
 const selected=api.selectReviewPatches(rows,110);
 assert.equal(selected.records.length,2);
 assert.equal(selected.partial,true);
 const commit="owner/a@"+hashes[1];
 const tasks=api.historyReviewTasks({[commit]:rows[0]},{criteria:[{evidence:[{commit,path:"b.ts"}]}]});
 assert.equal(tasks[0].evidence[0].path,"b.ts");assert.equal(tasks[0].status,"unknown");
 assert.ok(tasks[0].evidence.every(e=>!Object.hasOwn(e,"turn")));
});

function pollingHarness(initial={},start=1_000_000,watch=null){
 const repo="owner/a",head=hashes[1],nextHead=hashes[2],minute=60_000,key="gcrProjectReviewScheduleV1";
 let now=start,sha=head,fail=true,calls=0,archive=[{raw:JSON.stringify({tasks:[{evidence:[{commit:repo+"@"+head}]}]})}];
 const storage={[key]:{[repo]:initial},gcrReviewRefreshV2:true,gcrCorrectionWatchV1:watch?[watch]:[]},snapshots=[];
 const context=vm.createContext({TextEncoder,REPOSITORY:/^[a-z0-9-]+\/[a-z0-9_.-]+$/i,COMMIT_SHA:/^[a-f0-9]{40}$/i,Date:{now:()=>now},analysisRunning:null,CODEANALYZER_LATEST:"latest",
  chrome:{storage:{local:{get:async k=>({[k]:storage[k]}),set:async value=>{Object.assign(storage,plain(value));if(value[key])snapshots.push(plain(storage[key][repo]));}}}},
  readCodeAnalyzerArchive:async()=>archive,fetchVerificationPage:async()=>({body:[{sha}],more:false}),
  fakeRun:async(_repo,window)=>{calls++;assert.equal(storage[key][repo].failedHead,window.head);assert.ok(storage[key][repo].nextCheck>now);if(fail)throw Error("Temporary bridge failure");archive.unshift({raw:JSON.stringify({projectReview:{repository:repo,head:window.head},tasks:[{evidence:[{commit:repo+"@"+window.head}]}]})});}
 });
 vm.runInContext(source+"\nrunRepositoryReview=fakeRun;",context);
 const poll=vm.runInContext("pollRepositoryReview",context);
 return {poll,minute,head,nextHead,state:()=>storage[key][repo],calls:()=>calls,advance:ms=>{now+=ms;},now:()=>now,recover:()=>{fail=false;},newHead:()=>{sha=nextHead;},snapshots,watch:()=>storage.gcrCorrectionWatchV1[0]};
}
test("same head retries after two failures, respects persisted backoff, recovers and skips reviewed head",async()=>{
 const h=pollingHarness();
 await h.poll();assert.equal(h.calls(),1);assert.equal(h.state().nextCheck-h.now(),30*h.minute);
 h.advance(29*h.minute);await h.poll();assert.equal(h.calls(),1);
 h.advance(h.minute);await h.poll();assert.equal(h.calls(),2);assert.equal(h.state().attempts,2);assert.equal(h.state().nextCheck-h.now(),60*h.minute);
 h.advance(59*h.minute);await h.poll();assert.equal(h.calls(),2);
 h.advance(h.minute);h.recover();await h.poll();assert.equal(h.calls(),3);assert.equal(h.state().attempts,undefined);
 h.advance(15*h.minute);await h.poll();assert.equal(h.calls(),3);
});
test("legacy locked-out schedule becomes eligible, backoff caps, new head resets count",async()=>{
 const h=pollingHarness({failedHead:hashes[1],attempts:2,nextCheck:1_000_000});
 await h.poll();assert.equal(h.calls(),1);assert.equal(h.state().attempts,3);assert.equal(h.state().nextCheck-h.now(),120*h.minute);
 h.advance(120*h.minute);await h.poll();assert.equal(h.state().attempts,4);assert.equal(h.state().nextCheck-h.now(),240*h.minute);
 h.advance(240*h.minute);await h.poll();assert.equal(h.calls(),3);assert.equal(h.state().attempts,4);assert.equal(h.state().nextCheck-h.now(),240*h.minute);
 h.newHead();h.advance(240*h.minute);await h.poll();assert.equal(h.state().failedHead,h.nextHead);assert.equal(h.state().attempts,1);assert.equal(h.state().nextCheck-h.now(),30*h.minute);
});

test("prior observations are included only for relevant changed paths and the same project",()=>{
 const old={dimension:"correctness",rating:"weak",reason:"Duplicate IDs",evidence:[{commit:"owner/a@"+hashes[1],path:"src/storage.ts"}]};
 const entry={raw:JSON.stringify({codeAssessment:{criteria:[old]}})};
 const prior=vm.runInContext("priorReviewObservations",ctx);
 assert.equal(prior([entry],"owner/a",[{sha:hashes[2],files:[{path:"src/storage.ts"}]}],{shas:[hashes[2]],mode:"incremental",previous:hashes[1]}).length,1);
 assert.equal(prior([entry],"owner/b",[{sha:hashes[2],files:[{path:"src/storage.ts"}]}]).length,0);
 assert.equal(prior([entry],"owner/a",[{sha:hashes[1],files:[{path:"src/storage.ts"}]}]).length,0);
 assert.equal(prior([entry],"owner/a",[{sha:hashes[2],files:[{path:"src/storage.ts"}]},{sha:hashes[1],files:[{path:"src/storage.ts"}]}]).length,1);
 assert.equal(prior([entry],"owner/a",[{sha:hashes[1],files:[{path:"src/storage.ts"}]},{sha:hashes[2],files:[{path:"src/storage.ts"}]}]).length,0);
 assert.equal(prior([entry],"owner/a",[{sha:hashes[2],files:[{path:"src/storage.ts"}]}]).length,0);
 assert.equal(prior([entry],"owner/a",[{sha:hashes[2],files:[{path:"src/layout.ts"}]}]).length,0);
});

test("a queued correction checks unchanged head without model work and prioritizes a new head",async()=>{
 const start=1_000_000,repo="owner/a";
 const h=pollingHarness({nextCheck:start+15*60_000},start,{project:repo,id:"order",base:hashes[1],paths:["src/storage.ts"],status:"waiting",nextCheck:start,expires:start+60*60_000});
 await h.poll();assert.equal(h.calls(),0);assert.equal(h.watch().status,"waiting");
 h.newHead();h.advance(h.minute);h.recover();await h.poll();assert.equal(h.calls(),1);
 assert.equal(h.watch().status,"reviewed");assert.equal(h.watch().head,h.nextHead);
});
