import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const vendor=readFileSync(new URL("../extension/third_party/clarinet.js",import.meta.url),"utf8");
const source=readFileSync(new URL("../extension/structured-conversation-reader.js",import.meta.url),"utf8");
const id="12345678-abcd-1234-abcd-123456789abc",url="https://chatgpt.com/c/"+id;
const link="https://github.com/owner/repo/commit/"+"a".repeat(40);
const msg=(id,role,text,extra={})=>({id,author:{role},recipient:"all",content:{content_type:"text",parts:[text]},...extra});
const flat=(messages,has_previous_page=false,start_cursor="older")=>({conversation_id:id,messages,page_info:{has_previous_page,start_cursor}});
function setup(pages){
 const calls=[];const location={href:url};
 const context=vm.createContext({URL,Date,AbortController,TextDecoder,setTimeout,clearTimeout,location,fetch:async(path,options)=>{
  calls.push({path,options});
  if(path==="/api/auth/session")return {ok:true,status:200,text:async()=>JSON.stringify({accessToken:"fixture-only-token"})};
  const page=pages.shift();if(!page)throw Error("Unexpected request");
  if(typeof page==="function")return page(location);
  return {ok:!page.status||page.status===200,status:page.status||200,text:async()=>JSON.stringify(page)};
 }});
 context.self=context;
 vm.runInContext(vendor,context);
 vm.runInContext(source,context);
 return {read:expected=>context.GcrStructuredConversationReader.read(expected||url),readHistory:expected=>context.GcrStructuredConversationReader.readHistory(expected||url),readLatest:expected=>context.GcrStructuredConversationReader.readLatest(expected||url),calls,location};
}
test("retrieves all pages without scrolling and filters hidden messages",async()=>{
 const h=setup([flat([msg("u2","user","Proceed"),msg("a2","assistant","Done")],true),
  flat([msg("u1","user","Fix"),msg("hidden","assistant","NEVER_EXPOSE",{metadata:{is_visually_hidden_from_conversation:true}}),msg("tool","tool","NEVER_EXPOSE"),msg("thought","assistant","NEVER_EXPOSE",{channel:"analysis"}),msg("a1","assistant","[Changes saved]("+link+")")])]);
 const r=await h.read();
 assert.equal(r.ok,true);assert.equal(r.coverage.pages,2);assert.equal(r.coverage.retrievedComplete,true);
 assert.deepEqual(Array.from(r.messages,m=>m.key),["user:u1","assistant:a1","user:u2","assistant:a2"]);
 assert.equal(r.messages[1].github.commits[0].url,link);
 assert.equal(JSON.stringify(r).includes("NEVER_EXPOSE"),false);assert.equal(JSON.stringify(r).includes("fixture-only-token"),false);
 assert.equal(h.calls[0].options.headers.Authorization,undefined);
 assert.ok(h.calls.slice(1).every(c=>c.path.startsWith("/backend-api/")&&c.options.redirect==="error"));
 assert.ok(h.calls[2].path.endsWith("&before=older"));
});
test("legacy mapping walks only the selected branch",async()=>{
 const h=setup([{status:404},{conversation_id:id,current_node:"a",mapping:{
  root:{parent:null,message:null},u:{parent:"root",message:msg("u","user","Fix")},
  a:{parent:"u",message:msg("a","assistant",link)},discard:{parent:"u",message:msg("discard","assistant","ABANDONED")}
 }}]);const r=await h.read();assert.equal(r.ok,true);assert.equal(r.coverage.shape,"mapping");
 assert.equal(r.messages.length,2);assert.equal(JSON.stringify(r).includes("ABANDONED"),false);
});
test("incomplete pagination and wrong conversation fail closed",async()=>{
 for(const pages of [[flat([msg("u","user","Fix")],true),flat([msg("u","user","Fix")],true)],
  [{...flat([msg("u","user","Fix")]),conversation_id:"other"}],
  [{...flat([msg("u","user","Fix")]),page_info:{has_previous_page:true}}]]){
  const r=await setup(pages).read();assert.equal(r.ok,false);assert.equal(r.messages,undefined);
 }
});
test("old commit-linked request remains available beyond recent 160 messages",async()=>{
 const recent=Array.from({length:100},(_,i)=>[msg("u"+i,"user","Question "+i),msg("a"+i,"assistant","Answer "+i)]).flat();
 const h=setup([flat(recent,true),flat([msg("old-u","user","Original implementation request"),msg("old-a","assistant",link)])]);
 const r=await h.read();assert.equal(r.ok,true);assert.equal(r.coverage.visibleMessages,202);assert.equal(r.truncated,true);
 assert.ok(r.messages.length<=160);assert.equal(r.messages[0].key,"user:old-u");assert.equal(r.messages[1].github.commits[0].url,link);
 assert.equal(r.messages.at(-1).key,"assistant:a99");
});
test("navigation during fetch prevents returning a different conversation",async()=>{
 const h=setup([loc=>{loc.href="https://chatgpt.com/c/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";return {ok:true,status:200,text:async()=>JSON.stringify(flat([msg("u","user","Fix"),msg("a","assistant",link)]))};}]);
 assert.equal((await h.read()).reason,"conversation-changed");
});
test("rate limit returns a safe fallback reason without retries",async()=>{
 const h=setup([{status:429}]);const r=await h.read();assert.equal(r.reason,"http-429");assert.equal(h.calls.length,2);
});

test("old assistant evidence survives later user-only commit lists",async()=>{
 const recent=Array.from({length:35},(_,i)=>[msg("u"+i,"user","Historical reference https://github.com/owner/repo/commit/"+i.toString(16).padStart(40,"0")),msg("a"+i,"assistant","No new change")]).flat();
 const h=setup([flat(recent,true),flat([msg("original-user","user","Implement"),msg("original-assistant","assistant",link)])]);
 const r=await h.read();assert.equal(r.ok,true);assert.ok(r.messages.some(m=>m.key==="assistant:original-assistant"&&m.github.commits[0].url===link));
});

const oversized=()=>({ok:true,status:200,body:{getReader:()=>({read:async()=>({done:false,value:{byteLength:128*1024*1024+1}}),cancel:async()=>{},releaseLock(){}})}});
test("oversized initial response retries smaller pages and still reads the complete conversation",async()=>{
 const h=setup([oversized,flat([msg("u2","user","Proceed"),msg("a2","assistant","Done")],true,"cursor-1"),
 flat([msg("u1","user","Fix"),msg("a1","assistant",link)])]);
 const r=await h.read();
 assert.equal(r.ok,true);assert.equal(r.coverage.pages,2);assert.equal(r.coverage.pageSize,10);assert.equal(r.coverage.sizeReductions,1);
 assert.equal(r.coverage.retrievedComplete,true);
 assert.ok(h.calls[1].path.includes("num_turns=25"));
 assert.ok(h.calls[2].path.includes("num_turns=10"));
 assert.ok(h.calls[3].path.endsWith("num_turns=10&before=cursor-1"));
 assert.deepEqual(Array.from(r.messages,m=>m.key),["user:u1","assistant:a1","user:u2","assistant:a2"]);
});
test("oversized older page retries exactly the same cursor without losing earlier results",async()=>{
 const h=setup([flat([msg("u2","user","Proceed"),msg("a2","assistant","Done")],true,"cursor-2"),oversized,oversized,
 flat([msg("u1","user","Fix"),msg("a1","assistant",link)])]);
 const r=await h.read();
 assert.equal(r.ok,true);assert.equal(r.coverage.pages,2);assert.equal(r.coverage.pageSize,5);assert.equal(r.coverage.sizeReductions,2);
 assert.ok(h.calls[2].path.endsWith("num_turns=25&before=cursor-2"));
 assert.ok(h.calls[3].path.endsWith("num_turns=10&before=cursor-2"));
 assert.ok(h.calls[4].path.endsWith("num_turns=5&before=cursor-2"));
 assert.equal(r.messages[1].github.commits[0].url,link);
});
test("minimum page size remains bounded and does not claim complete retrieval",async()=>{
 const h=setup([oversized,oversized,oversized,oversized]);
 const r=await h.read();assert.equal(r.ok,false);assert.equal(r.reason,"response-too-large-at-minimum-page-size");assert.equal(h.calls.length,5);
 assert.equal(r.messages,undefined);
});
test("oversized non-paginated legacy response reports its distinct limitation",async()=>{
 const h=setup([{status:404},oversized]);
 const r=await h.read();assert.equal(r.reason,"legacy-response-too-large");assert.equal(h.calls.length,3);
});
test("rate limiting after a size reduction is not retried",async()=>{
 const h=setup([oversized,{status:429}]);const r=await h.read();assert.equal(r.reason,"http-429");assert.equal(h.calls.length,3);
});

test("large streamed tool data is discarded while real visible commits survive",async()=>{
 const giant="z".repeat(17000000);
 const fixture=JSON.stringify(flat([msg("u","user","Fix"),msg("tool","tool",giant),msg("a","assistant",link)]));
 const bytes=new TextEncoder().encode(fixture);
 let offset=0;
 const h=setup([()=>({ok:true,status:200,body:{getReader:()=>({
 read:async()=>offset>=bytes.length?{done:true}:{done:false,value:bytes.subarray(offset,offset+=65536)},
 cancel:async()=>{},releaseLock(){}
 })}})]);
 const r=await h.read();assert.equal(r.ok,true);assert.equal(r.messages.length,2);
 assert.equal(r.messages[1].github.commits[0].url,link);assert.equal(r.coverage.sizeReductions,0);
 assert.equal(JSON.stringify(r).includes("zzzzzzzzzz"),false);
});
test("malformed or incomplete large response never returns partial evidence",async()=>{
 const h=setup([()=>({ok:true,status:200,text:async()=>JSON.stringify(flat([msg("u","user","Fix"),msg("a","assistant",link)])).slice(0,-1)})]);
 const r=await h.read();assert.equal(r.ok,false);assert.equal(r.messages,undefined);
});

test("full history retains every chronological request and reply beyond the old selection window",async()=>{
 const older=Array.from({length:60},(_,i)=>[msg("u"+i,"user","Question "+i),msg("a"+i,"assistant","Answer "+i)]).flat();
 const recent=Array.from({length:61},(_,i)=>[msg("u"+(i+60),"user","Question "+(i+60)),msg("a"+(i+60),"assistant","Answer "+(i+60))]).flat();
 const h=setup([flat(recent,true),flat(older)]);
 const r=await h.readHistory();
 assert.equal(r.ok,true);assert.equal(r.truncated,false);
 assert.equal(r.coverage.historyMode,"all-visible-text");assert.equal(r.coverage.visibleMessages,242);
 assert.equal(r.coverage.selectedMessages,242);assert.equal(r.coverage.verifiedComplete,true);
 assert.deepEqual(Array.from(r.messages,m=>m.key),[...older,...recent].map(m=>m.author.role+":"+m.id));
});
test("full history preserves long visible text and all explicit references, not private tool content",async()=>{
 const links=Array.from({length:19},(_,i)=>"https://github.com/owner/repo/commit/"+i.toString(16).padStart(40,"0"));
 const answer="x".repeat(9000)+"\n"+links.join("\n")+"\nTAIL";
 const h=setup([flat([msg("u","user","Original project requirements"),msg("tool","tool","NEVER_EXPOSE"),msg("thought","assistant","NEVER_EXPOSE",{channel:"analysis"}),msg("a","assistant",answer)])]);
 const r=await h.readHistory();
 assert.equal(r.ok,true);assert.equal(r.messages.length,2);assert.equal(r.messages[1].text,answer);
 assert.equal(r.messages[1].github.commits.length,19);assert.equal(r.truncated,false);
 assert.equal(JSON.stringify(r).includes("NEVER_EXPOSE"),false);
 assert.equal(JSON.stringify(r).includes("fixture-only-token"),false);
});
test("full history never returns sampled results on incomplete pagination",async()=>{
 const h=setup([flat([msg("u","user","Fix"),msg("a","assistant",link)],true),{status:429}]);
 const r=await h.readHistory();assert.equal(r.ok,false);assert.equal(r.reason,"http-429");assert.equal(r.messages,undefined);
});

test("latest completion probe reads only one newest page and requires a finished final assistant turn",async()=>{
 const u=msg("u","user","Proceed"),a=msg("a","assistant","The validation is fixed.",{channel:"final",status:"finished_successfully",end_turn:true});
 const h=setup([flat([u,a],true)]);
 const r=await h.readLatest();
 assert.equal(r.ok,true);assert.equal(r.user.key,"user:u");assert.equal(r.assistant.key,"assistant:a");
 assert.equal(h.calls.length,2);assert.match(h.calls[1].path,/num_turns=5$/);
 for(const rows of [[u,{...a,status:"in_progress"}],[u,{...a,end_turn:false}],[u,{...a,channel:"commentary"}],[u,a,msg("new","user","Different request")],[u,a,msg("tool","tool","Hidden")]]){
  assert.equal((await setup([flat(rows)]).readLatest()).ok,false);
 }
});

test("latest completion supports the existing selected-branch fallback",async()=>{
 const u=msg("u","user","Proceed"),a=msg("a","assistant","Next: Review validation.",{channel:"final",status:"finished_successfully",end_turn:true});
 const h=setup([{status:404},{conversation_id:id,current_node:"a",mapping:{root:{parent:null,message:null},u:{parent:"root",message:u},a:{parent:"u",message:a}}}]);
 assert.equal((await h.readLatest()).assistant.key,"assistant:a");
});
