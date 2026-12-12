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
