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
 const selected=api.selectReviewPatches(rows,180);
 assert.equal(selected.records.length,2);
 assert.equal(selected.partial,true);
 const commit="owner/a@"+hashes[1];
 const tasks=api.historyReviewTasks({[commit]:rows[0]},{criteria:[{evidence:[{commit,path:"b.ts"}]}]});
 assert.equal(tasks[0].evidence[0].path,"b.ts");assert.equal(tasks[0].status,"unknown");
 assert.ok(tasks[0].evidence.every(e=>!Object.hasOwn(e,"turn")));
});
