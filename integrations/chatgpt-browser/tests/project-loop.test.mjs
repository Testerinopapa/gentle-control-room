import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync(new URL("../extension/project-loop.js",import.meta.url),"utf8");
function harness(){
 let time=1000,state=null,snapshot={signature:"initial",role:"assistant",hasReply:true,generating:false,approval:false,draft:false,ownUser:false,status:null};
 let serial=0;
 const sent=[];
 const ctx=vm.createContext({
  Date:{now:()=>time},crypto:{randomUUID:()=>("00000000-0000-0000-0000-"+String(++serial).padStart(12,"0"))},
  chatFixUrl:url=>url,chatFixBusy:false,
  chrome:{storage:{session:{get:async key=>({[key]:state}),set:async values=>{state=Object.values(values)[0];}}},
   tabs:{get:async id=>({id,url:"https://chatgpt.com/c/project"})},
   scripting:{executeScript:async ({args})=>{if(args[1]==="send"){sent.push(args);return [{result:{clicked:true}}];}return [{result:snapshot}];}},
   runtime:{getURL:path=>"chrome-extension://test/"+path},
   alarms:{create:async()=>{},onAlarm:{addListener(){}}}}
 });
 vm.runInContext(source,ctx);
 const run=vm.runInContext("({projectLoopTick,handleProjectLoop,projectLoopPrompt})",ctx);
 const panel={url:"chrome-extension://test/sidepanel.html"};
 return {sent,run,panel,advance:ms=>{time+=ms;},setSnapshot:patch=>{snapshot={...snapshot,...patch};},get:()=>state,
  set:s=>{state=s;},seed:(phase="ready",patch={})=>{state={id:"session",tabId:7,url:"https://chatgpt.com/c/project",phase,steps:0,token:null,stable:null,progressAt:time,...patch};}};
}
test("only the extension panel can start or stop the project loop",async()=>{
 const h=harness();
 assert.equal((await h.run.handleProjectLoop({type:"projectLoopStart",tabId:7},{tab:{id:7},url:"https://chatgpt.com/c/project"})).ok,false);
 assert.equal(h.get(),null);
 h.seed();
 assert.equal((await h.run.handleProjectLoop({type:"projectLoopStop"},h.panel)).state.phase,"stopped");
 await h.run.projectLoopTick();
 assert.equal(h.sent.length,0);
});
test("waits for a stable reply, submits once, waits for its own user marker, and continues",async()=>{
 const h=harness();h.seed();
 await h.run.projectLoopTick();assert.equal(h.sent.length,0);
 h.advance(5000);await h.run.projectLoopTick();assert.equal(h.sent.length,1);
 const token=h.get().token;
 assert.equal(h.get().phase,"submitting");
 assert.match(h.sent[0][3],new RegExp("Request ID: "+token));
 h.advance(5000);await h.run.projectLoopTick();assert.equal(h.sent.length,1);
 h.setSnapshot({signature:"own user",role:"user",hasReply:false,ownUser:true,generating:true});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"waiting");
 h.advance(5000);await h.run.projectLoopTick();assert.equal(h.sent.length,1);
 h.setSnapshot({signature:"finished",role:"assistant",hasReply:true,generating:false,status:"CONTINUE"});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,2);assert.notEqual(h.get().token,token);
});
for(const status of ["DONE","HUMAN_TEST","BLOCKED",null]){
 test("stops on "+String(status)+" without sending another prompt",async()=>{
  const h=harness();h.seed("waiting",{token:"token"});
  h.setSnapshot({ownUser:true,status});
  await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
  assert.equal(h.sent.length,0);
  assert.equal(h.get().phase,status==="DONE"?"done":"paused");
 });
}
test("does not retry ambiguous submission or overwrite a draft",async()=>{
 const h=harness();h.seed("submitting",{token:"token",sentAt:1000});h.advance(25000);
 await h.run.projectLoopTick();assert.equal(h.get().phase,"paused");assert.equal(h.sent.length,0);
 h.seed();h.setSnapshot({draft:true});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"paused");assert.equal(h.sent.length,0);
});
test("pauses when the user intervenes or an approval control appears",async()=>{
 const h=harness();h.seed("waiting",{token:"token"});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"paused");
 h.seed();h.setSnapshot({approval:true});await h.run.projectLoopTick();
 assert.equal(h.get().phase,"paused");assert.equal(h.sent.length,0);
});

test("continuation prompt requests plain English without weakening verification or the status protocol",()=>{
 const h=harness(),token="00000000-0000-0000-0000-000000000001";
 const prompt=h.run.projectLoopPrompt(token);
 assert.match(prompt,/nontechnical project owner/);
 assert.match(prompt,/Omit code snippets, file paths, commit IDs/);
 assert.match(prompt,/run available automated checks/);
 assert.match(prompt,/Keep all technical work and checks intact/);
 assert.match(prompt,new RegExp("GCR_LOOP "+token+" STATUS"));
});
