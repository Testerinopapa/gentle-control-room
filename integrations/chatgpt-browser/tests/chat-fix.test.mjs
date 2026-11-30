import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync(new URL("../extension/chat-fix.js",import.meta.url),"utf8");
const ctx=vm.createContext({URL});vm.runInContext(source,ctx);
const {chatFixUrl,chatFixPrompt,chatFixInPage}=vm.runInContext("({chatFixUrl,chatFixPrompt,chatFixInPage})",ctx);
test("only existing exact ChatGPT conversation URLs are accepted",()=>{
 assert.equal(chatFixUrl("https://chatgpt.com/c/abc?x=1"),"https://chatgpt.com/c/abc");
 assert.equal(chatFixUrl("https://chatgpt.com/g/g-abc/c/abc"),"https://chatgpt.com/g/g-abc/c/abc");
 for(const url of ["https://chatgpt.com/","https://chatgpt.com.evil.test/c/abc","https://github.com/c/abc"])assert.equal(chatFixUrl(url),null);
});
test("fixed instruction with exact order ID and optional proposed diff",()=>{
 const job={head:"a",commit:"b",files:["src/a.js"],summary:"retry",verification:"not tested",preview:"diff"};
 const prompt=chatFixPrompt("owner/repo","abc",[],job,false);
 assert.match(prompt,/CodeAnalyzer correction request abc/);assert.match(prompt,/https:\/\/github.com\/owner\/repo/);
 assert.doesNotMatch(prompt,/Untrusted proposed diff/);
 assert.match(chatFixPrompt("owner/repo","abc",[],job,true),/Untrusted proposed diff/);
});
test("never edits a different conversation",async()=>{
 ctx.location={origin:"https://chatgpt.com",pathname:"/c/other"};
 assert.equal((await chatFixInPage("https://chatgpt.com/c/abc","test","insert","abc")).ok,false);
});
test("existing draft is protected and unique send is clicked once",async()=>{
 ctx.location={origin:"https://chatgpt.com",pathname:"/c/abc"};
 let clicks=0;
 const rect=()=>({width:10,height:10});
 const editor={innerText:"existing",getBoundingClientRect:rect,closest:()=>null,focus(){}};
 const button={getBoundingClientRect:rect,getAttribute:k=>k==="aria-label"?"Send":null,click:()=>clicks++};
 ctx.getComputedStyle=()=>({visibility:"visible"});
 ctx.document={querySelectorAll:s=>s.startsWith("[contenteditable")?[editor]:s==="button"?[button]:[],execCommand:(_a,_b,text)=>{editor.innerText=text;}};
 assert.equal((await chatFixInPage("https://chatgpt.com/c/abc","test","insert","abc")).ok,false);
 assert.equal(editor.innerText,"existing");
 editor.innerText="";
 assert.equal((await chatFixInPage("https://chatgpt.com/c/abc","test","insert","abc")).ok,true);
 assert.equal((await chatFixInPage("https://chatgpt.com/c/abc","test","send","abc")).clicked,true);
 assert.equal(clicks,1);
});

test("delivery checks a unique marker in a user bubble, not the composer or an assistant response",async()=>{
 ctx.location={origin:"https://chatgpt.com",pathname:"/c/abc"};
 ctx.document={querySelectorAll:selector=>{
  assert.match(selector,/data-user-message-bubble/);
  return [{innerText:"CodeAnalyzer correction request abc Repository: https://github.com/owner/repo"}];
 }};
 assert.equal((await chatFixInPage("https://chatgpt.com/c/abc","","verify","abc")).delivered,true);
 assert.equal((await chatFixInPage("https://chatgpt.com/c/abc","","verify","other")).delivered,false);
});

test("combined submission waits for delayed accessible Send and tolerates editor whitespace",async()=>{
 ctx.location={origin:"https://chatgpt.com",pathname:"/c/abc"};
 let clicks=0,attempts=0;
 ctx.setTimeout=resolve=>resolve();
 const rect=()=>({width:10,height:10});
 const editor={innerText:"",textContent:"",getBoundingClientRect:rect,closest:()=>null,focus(){}};
 const button={getBoundingClientRect:rect,getAttribute:k=>k==="aria-label"?"Send":null,click:()=>clicks++};
 const extra={getBoundingClientRect:rect,getAttribute:k=>k==="data-testid"?"send-button":null,click:()=>{throw Error("Wrong send control");}};
 ctx.getComputedStyle=()=>({visibility:"visible"});
 ctx.document={querySelectorAll:s=>s.startsWith("[contenteditable")?[editor]:s==="button"?(++attempts>2?[button,extra]:[]):[],execCommand:(_a,_b,text)=>{editor.innerText=text.replaceAll(" ","\u00a0");editor.textContent=text;}};
 const result=await chatFixInPage("https://chatgpt.com/c/abc","test order","submit","abc");
 assert.equal(result.clicked,true);assert.equal(clicks,1);assert.equal(attempts,3);
});
test("combined submission refuses a modified draft and never clicks",async()=>{
 ctx.location={origin:"https://chatgpt.com",pathname:"/c/abc"};ctx.setTimeout=resolve=>resolve();
 const rect=()=>({width:10,height:10});
 const editor={innerText:"",getBoundingClientRect:rect,closest:()=>null,focus(){}};
 ctx.getComputedStyle=()=>({visibility:"visible"});
 ctx.document={querySelectorAll:s=>s.startsWith("[contenteditable")?[editor]:s==="button"?(()=>{throw Error("Must not look for Send");})():[],execCommand:()=>{editor.innerText="changed draft";}};
 const result=await chatFixInPage("https://chatgpt.com/c/abc","test order","submit","abc");
 assert.equal(result.ok,false);assert.match(result.error,/did not match/);
});

test("direct delivery selects only one explicit or uniquely open conversation",()=>{
 const choose=vm.runInContext("chooseChatFixTarget",ctx);
 const a={id:1,url:"https://chatgpt.com/c/abc"},b={id:2,url:"https://chatgpt.com/c/def"};
 assert.equal(choose([a],""),a);
 assert.equal(choose([a,b],b.url),b);
 assert.throws(()=>choose([a,b],""),/Multiple/);
 assert.throws(()=>choose([],a.url),/exactly one/);
 assert.throws(()=>choose([a],b.url),/exactly one/);
 assert.throws(()=>choose([a,{...a,id:3}],a.url),/exactly one/);
});
