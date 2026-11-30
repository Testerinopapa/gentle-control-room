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
test("never edits a different conversation",()=>{
 ctx.location={origin:"https://chatgpt.com",pathname:"/c/other"};
 assert.equal(chatFixInPage("https://chatgpt.com/c/abc","test","insert","abc").ok,false);
});
test("existing draft is protected and unique send is clicked once",()=>{
 ctx.location={origin:"https://chatgpt.com",pathname:"/c/abc"};
 let clicks=0;
 const rect=()=>({width:10,height:10});
 const editor={innerText:"existing",getBoundingClientRect:rect,closest:()=>null,focus(){}};
 const button={getBoundingClientRect:rect,getAttribute:k=>k==="aria-label"?"Send":null,click:()=>clicks++};
 ctx.getComputedStyle=()=>({visibility:"visible"});
 ctx.document={querySelectorAll:s=>s.startsWith("[contenteditable")?[editor]:s==="button"?[button]:[],execCommand:(_a,_b,text)=>{editor.innerText=text;}};
 assert.equal(chatFixInPage("https://chatgpt.com/c/abc","test","insert","abc").ok,false);
 assert.equal(editor.innerText,"existing");
 editor.innerText="";
 assert.equal(chatFixInPage("https://chatgpt.com/c/abc","test","insert","abc").ok,true);
 assert.equal(chatFixInPage("https://chatgpt.com/c/abc","test","send","abc").clicked,true);
 assert.equal(clicks,1);
});

test("delivery checks a unique marker in a user bubble, not the composer or an assistant response",()=>{
 ctx.location={origin:"https://chatgpt.com",pathname:"/c/abc"};
 ctx.document={querySelectorAll:selector=>{
  assert.match(selector,/data-user-message-bubble/);
  return [{innerText:"CodeAnalyzer correction request abc Repository: https://github.com/owner/repo"}];
 }};
 assert.equal(chatFixInPage("https://chatgpt.com/c/abc","","verify","abc").delivered,true);
 assert.equal(chatFixInPage("https://chatgpt.com/c/abc","","verify","other").delivered,false);
});
