import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync(new URL("../extension/codeanalyzer-sync.js",import.meta.url),"utf8");
const project="owner/repo",url="https://chatgpt.com/c/abc";
const a={dimension:"correctness",rating:"weak",reason:"First",evidence:[{commit:project+"@"+"a".repeat(40),path:"src/a.ts"}]};
const b={...a,dimension:"compatibility",reason:"Second"};
const id=n=>("00000000-0000-0000-0000-"+String(n).padStart(12,"0"));
function harness(){
 const listeners={},attrs={},results=[],submissions=[];
 const origin="https://codeanalyzerboto.lovable.app";
 let state={ok:true,job:null,running:false,reassessment:null};
 const window={addEventListener:(type,fn)=>{listeners[type]=fn;},postMessage:msg=>results.push(msg)};window.top=window;
 const document={querySelector:()=>null,addEventListener:(type,fn)=>{listeners[type]=fn;},documentElement:{setAttribute:(k,v)=>{attrs[k]=v;}}};
 const chrome={runtime:{getManifest:()=>({version:"0.9.64"}),sendMessage:async msg=>{
  if(msg.type==="codeAnalyzerReadFix")return state;
  if(msg.type==="codeAnalyzerStageChatFix"){submissions.push(msg);return {ok:true,status:"delivered",id:msg.requestId,url};}
  throw Error("Unexpected message");
 }}};
 const ctx=vm.createContext({window,document,location:{origin,pathname:"/dashboard"},chrome,URL,setInterval:()=>0});
 vm.runInContext(source,ctx);
 const click=(scope,trusted=true)=>listeners.click({isTrusted:trusted,target:{closest:selector=>selector.includes("auto-start")?{disabled:false,getAttribute:key=>key==="data-codeanalyzer-auto-start"?JSON.stringify(scope):null}:null}});
 const send=async data=>{listeners.message({source:window,origin,data:{type:"CODEANALYZER_FIX_REQUEST_V1",repository:project,...data}});for(let i=0;i<12;i++)await Promise.resolve();return results.filter(r=>r.id===data.id&&r.phase==="complete").at(-1)?.result;};
 return {click,send,submissions,attrs,setState:value=>{state={...state,reassessment:value};}};
}
test("Auto Fix requires a real start click and pins exact evidence and conversation",async()=>{
 const h=harness(),scope={repository:project,criteria:[a,b],targetUrl:url};
 const start={action:"autoStart",id:id(1),...scope};
 h.click(scope,false);
 assert.equal((await h.send(start)).ok,false);
 h.click(scope);
 assert.equal((await h.send(start)).status,"auto-armed");
 const result=await h.send({action:"autoNext",id:id(2),sessionId:id(1),criteria:[a],targetUrl:"https://chatgpt.com/c/other"});
 assert.equal(result.status,"delivered");
 assert.equal(h.submissions[0].targetUrl,url);
 assert.equal(h.submissions[0].direct,true);
 assert.equal(h.submissions[0].auto,true);
 assert.equal((await h.send({action:"autoNext",id:id(3),sessionId:id(1),criteria:[b]})).ok,false);
 assert.equal(h.submissions.length,1);
});
test("Auto Fix advances only after matching review and cannot send after stop",async()=>{
 const h=harness(),scope={repository:project,criteria:[a,b],targetUrl:url};h.click(scope);
 await h.send({action:"autoStart",id:id(1),...scope});
 await h.send({action:"autoNext",id:id(2),sessionId:id(1),criteria:[a]});
 h.setState({id:id(2),status:"reviewed",base:"a".repeat(40),head:"b".repeat(40)});
 assert.equal((await h.send({action:"autoNext",id:id(3),sessionId:id(1),criteria:[b]})).status,"delivered");
 await h.send({action:"autoStop",id:id(4),sessionId:id(1)});
 assert.equal((await h.send({action:"autoNext",id:id(5),sessionId:id(1),criteria:[a]})).ok,false);
 assert.equal(h.submissions.length,2);
});
test("unapproved observations cannot be submitted",async()=>{
 const h=harness(),scope={repository:project,criteria:[a],targetUrl:url};h.click(scope);
 await h.send({action:"autoStart",id:id(1),...scope});
 assert.equal((await h.send({action:"autoNext",id:id(2),sessionId:id(1),criteria:[b]})).ok,false);
 assert.equal(h.submissions.length,0);
});

test("project-only authorization lets existing delivery select the chat once and pins the returned URL",async()=>{
 const h=harness(),scope={repository:project,criteria:[a,b],targetUrl:""};
 h.click(scope);
 assert.equal((await h.send({action:"autoStart",id:id(1),...scope})).status,"auto-armed");
 assert.equal((await h.send({action:"autoNext",id:id(2),sessionId:id(1),criteria:[a]})).status,"delivered");
 assert.equal(h.submissions[0].targetUrl,"");
 h.setState({id:id(2),status:"reviewed",base:"a".repeat(40),head:"b".repeat(40)});
 assert.equal((await h.send({action:"autoNext",id:id(3),sessionId:id(1),criteria:[b]})).status,"delivered");
 assert.equal(h.submissions[1].targetUrl,url);
});
