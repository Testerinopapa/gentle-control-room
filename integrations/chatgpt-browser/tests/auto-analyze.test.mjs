import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {webcrypto,randomUUID} from "node:crypto";
import vm from "node:vm";
const source=readFileSync(new URL("../extension/auto-analyze.js",import.meta.url),"utf8");
const url="https://chatgpt.com/c/approved",sha="a".repeat(40);
function setup(){
 let now=0,currentUrl=url,runs=0,fail=false,ready=true,commit=sha;
 const values=new Map(),alarms=[];
 const DateMock=class extends Date{static now(){return now;}};
 const ctx=vm.createContext({Date:DateMock,crypto:{randomUUID,subtle:webcrypto.subtle},TextEncoder,Uint8Array,URL,setTimeout,clearTimeout,REPOSITORY:/^[a-z0-9-]+\/[a-z0-9_.-]+$/i,COMMIT_SHA:/^[a-f0-9]{40}$/i,eligible:u=>u?.startsWith("https://chatgpt.com/"),
 chrome:{tabs:{get:async()=>({url:currentUrl})},storage:{session:{get:async k=>k===null?Object.fromEntries(values):{[k]:values.get(k)},set:async items=>{for(const [k,v] of Object.entries(items))values.set(k,v);},remove:async k=>values.delete(k)}},alarms:{create:async name=>alarms.push(name),clear:async()=>{},onAlarm:{addListener(){}}}},
 probe:()=>ready?{ok:true,messages:[{role:"user",key:"u",text:"Fix"},{role:"assistant",key:"a",text:"Done "+commit,github:{commits:[{repository:"owner/repo",sha:commit}]}}]}:{ok:false,waiting:true},
 perform:async()=>{runs++;if(fail)throw Error("Bridge offline");return {delivery:"accepted",analyzed:[]};}
 });
 vm.runInContext(source,ctx);
 // Stub only DOM probe and the costly analysis, retaining scheduling and consent.
 vm.runInContext("probeAutoTab=async()=>probe();runBackgroundAnalysis=async()=>perform();",ctx);
 const send=vm.runInContext("handleAutoAnalysisMessage",ctx),poll=vm.runInContext("pollAutoAnalysis",ctx),disable=vm.runInContext("disableAutoAnalysis",ctx);
 return {send,poll,disable,values,alarms,runs:()=>runs,advance:ms=>now+=ms,ready:v=>ready=v,fail:v=>fail=v,navigate:v=>currentUrl=v,commit:v=>commit=v};
}
test("opt-in, settle delay, deduplication including unavailable patches, and new commit trigger",async()=>{
 const h=setup();await h.poll();assert.equal(h.runs(),0);
 await h.send({type:"setAutoAnalyze",tabId:9,enabled:true,url});assert.equal(h.alarms.length,1);
 await h.poll();h.advance(59_000);await h.poll();assert.equal(h.runs(),0);
 h.advance(1_000);await h.poll();assert.equal(h.runs(),1);
 h.advance(600_000);await h.poll();assert.equal(h.runs(),1);
 h.commit("b".repeat(40));await h.poll();h.advance(60_000);await h.poll();assert.equal(h.runs(),2);
 await h.disable(9);h.commit("c".repeat(40));h.advance(600_000);await h.poll();assert.equal(h.runs(),2);
});
test("waits for streaming to end, bounds retries and stops on navigation",async()=>{
 const h=setup();await h.send({type:"setAutoAnalyze",tabId:9,enabled:true,url});
 h.ready(false);await h.poll();h.advance(120_000);await h.poll();assert.equal(h.runs(),0);
 h.ready(true);h.fail(true);await h.poll();h.advance(60_000);await h.poll();assert.equal(h.runs(),1);
 h.advance(299_000);await h.poll();assert.equal(h.runs(),1);
 h.advance(1000);await h.poll();assert.equal(h.runs(),2);
 h.advance(600_000);await h.poll();assert.equal(h.runs(),2);
 h.navigate("https://chatgpt.com/c/unapproved");await h.poll();assert.equal(h.values.size,0);
});

test("rejects a stale opt-in for a changed tab",async()=>{const h=setup();h.navigate("https://chatgpt.com/c/other");await assert.rejects(h.send({type:"setAutoAnalyze",tabId:9,enabled:true,url}),/changed/);assert.equal(h.values.size,0);});
