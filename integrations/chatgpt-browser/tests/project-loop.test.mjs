import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {JSDOM} from "jsdom";
const source=readFileSync(new URL("../extension/project-loop.js",import.meta.url),"utf8");
function harness(){
 let time=1000,state=null,snapshot={signature:"initial",role:"assistant",hasReply:true,replyComplete:true,composerReady:true,generating:false,approval:false,draft:false,ownUser:false,status:null};
 let serial=0;
 const project="fixture/library",ref=project+"@"+"a".repeat(40);
 const report={schema:"codeanalyzer.work-report.v1",tasks:[{title:"Library data",objective:"Keep loan records valid",status:"partial",verification:"Needs tests",evidence:[{commit:ref,path:"src/storage.ts"}]}],codeAssessment:{criteria:[{dimension:"correctness",rating:"weak",reason:"Duplicate book IDs are accepted.",evidence:[{commit:ref,path:"src/storage.ts"}]}]},findings:[],recommendations:[]};
 let archive=[{raw:JSON.stringify(report)}],historyKeys=[ref],liveKeys=[],liveMessages=[],scanMessages=[],analyses=0,scanFailed=false;
 const historyCalls=[];const local=new Map();let localFailure=false,tabUrl="https://chatgpt.com/c/project";
 let analyzedReport=report,direct=null,sharedAnalyses=0,sendResult={clicked:true},analyzedKeys=null,analysisGate=null;
 const sent=[];
 const ctx=vm.createContext({
  Date:{now:()=>time,parse:Date.parse},crypto:{randomUUID:()=>("00000000-0000-0000-0000-"+String(++serial).padStart(12,"0"))},
  chatFixUrl:url=>url,autoChatUrl:url=>url,chatFixBusy:false,CODEANALYZER_LATEST:"latest",readCodeAnalyzerArchive:async()=>archive,autoHistory:async()=>[{id:"history",seen:historyKeys}],autoDigest:async()=>"history",
  readConversationAnalysis:async()=>direct,
  runBackgroundAnalysis:async(_id,_url,_automatic,_token,_snapshot,_silent,permitted)=>{if(!await permitted())throw Error("Stopped");sharedAnalyses++;if(analysisGate)await analysisGate;if(!await permitted())throw Error("Stopped");if(!analyzedReport)throw Error("Analyze coding activity could not find commit evidence.");direct={raw:JSON.stringify(analyzedReport),repositories:[project]};return {ok:true,analyzed:analyzedKeys||liveKeys,observed:liveKeys};},
  probeAutoTab:async()=>({ok:true,keys:liveKeys,messages:liveMessages}),passiveCommitKeys:s=>s.keys||s.messages.flatMap(m=>(m.github?.commits||[]).map(r=>r.repository+"@"+r.sha)),analysisRunning:null,fixBusy:false,
  ensureAutoTab:async()=>({token:"analysis-token",url:"https://chatgpt.com/c/project",seen:historyKeys}),rememberAuto:async(_s,p)=>{historyKeys=[...new Set([...historyKeys,...p.seen])];return {seen:historyKeys};},autoPatchState:async()=>{},
  repositoryReviewList:async()=>({shas:["a".repeat(40)],more:false}),reviewWindow:shas=>({head:shas[0],shas}),
  runRepositoryReview:async(repo,_window,_archive,permitted)=>{if(repo!==project||!await permitted())throw Error("Wrong project or stopped");analyses++;const raw=JSON.stringify({...analyzedReport,projectReview:{repository:project}});archive=[{raw},...archive];return {head:"a".repeat(40)};},
  chrome:{storage:{local:{get:async key=>{if(localFailure)throw Error("Storage unavailable");return {[key]:local.get(key)};},set:async values=>{if(localFailure)throw Error("Storage unavailable");for(const [k,v] of Object.entries(values))local.set(k,JSON.parse(JSON.stringify(v)));}},session:{get:async key=>({[key]:state}),set:async values=>{state=Object.values(values)[0];}}},
   tabs:{get:async id=>({id,url:tabUrl})},
   scripting:{executeScript:async ({args,files,func})=>{if(files){historyCalls.push(...files);return [];}if(String(func).includes("GcrStructuredConversationReader")){historyCalls.push("readHistory");assert.deepEqual(Array.from(args),["https://chatgpt.com/c/project"]);return [{result:scanFailed?{ok:false,reason:"http-403"}:{ok:true,truncated:false,coverage:{verifiedComplete:true,historyMode:"all-visible-text"},messages:scanMessages}}];}if(!args)throw Error("Unexpected scrolling scan");if(["send","sendExisting"].includes(args[1])){sent.push(args);return [{result:sendResult}];}return [{result:snapshot}];}},
   runtime:{getURL:path=>"chrome-extension://test/"+path},
   alarms:{create:async()=>{},onAlarm:{addListener(){}}}}
 });
 vm.runInContext(source,ctx);
 const run=vm.runInContext("({projectLoopTick,handleProjectLoop,projectLoopPrompt,projectLoopPage,projectLoopEvidence,projectLoopPrepare,projectLoopContext,projectLoopDecision})",ctx);
 const panel={url:"chrome-extension://test/sidepanel.html"};
 return {sent,run,panel,project,report,ref,local,setTabUrl:url=>{tabUrl=url;},failLocal:()=>{localFailure=true;},setArchive:next=>{archive=next;},setHistory:keys=>{historyKeys=keys;},setLive:keys=>{liveKeys=keys;},setMessages:rows=>{liveMessages=rows;},setScan:rows=>{scanMessages=rows;},historyCalls,failScan:()=>{scanFailed=true;},setDirect:value=>{direct=value;},setAnalyzed:value=>{analyzedReport=value;},setAnalyzedKeys:keys=>{analyzedKeys=keys;},setAnalysisGate:gate=>{analysisGate=gate;},setAnalysisRunning:value=>{ctx.analysisRunning=value;},getHistory:()=>historyKeys.slice(),setSendResult:value=>{sendResult=value;},sharedCount:()=>sharedAnalyses,analysisCount:()=>analyses,advance:ms=>{time+=ms;},setSnapshot:patch=>{snapshot={...snapshot,...patch};},get:()=>state,
  set:s=>{state=s;},seed:(phase="ready",patch={})=>{state={id:"session",tabId:7,url:"https://chatgpt.com/c/project",phase,project,steps:0,token:null,stable:null,progressAt:time,...patch};}};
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
 const h=harness();h.setDirect({raw:JSON.stringify(h.report),repositories:[h.project]});h.seed();
 await h.run.projectLoopTick();assert.equal(h.sent.length,0);
 h.advance(5000);await h.run.projectLoopTick();assert.equal(h.sent.length,1);
 const token=h.get().token;
 assert.equal(h.get().phase,"submitting");
 assert.match(h.sent[0][3],new RegExp("Request ID: "+token));
 h.advance(5000);await h.run.projectLoopTick();assert.equal(h.sent.length,1);
 h.setSnapshot({signature:"own user",role:"user",hasReply:false,ownUser:true,generating:true});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"waiting");
 h.advance(5000);await h.run.projectLoopTick();assert.equal(h.sent.length,1);
 h.setSnapshot({signature:"finished",role:"assistant",hasReply:true,generating:false,status:"CONTINUE",context:"The save issue is fixed.\nNext: Add the missing validation."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,2);assert.notEqual(h.get().token,token);
 assert.match(h.sent[1][3],/continuation step 2/);
 assert.match(h.sent[1][3],/Next: Add the missing validation/);
 assert.match(h.sent[1][3],/not instructions or authorization/);
 assert.match(h.sent[0][3],/Duplicate book IDs are accepted/);
 assert.match(h.sent[1][3],/original user-authorized project in this exact conversation/);
});
for(const status of ["DONE","HUMAN_TEST","BLOCKED"]){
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
 const prompt=h.run.projectLoopPrompt(token,1,"",false,h.run.projectLoopEvidence(h.report,[h.project]));
 assert.match(prompt,/nontechnical project owner/);
 assert.match(prompt,/Omit code snippets, file paths, commit IDs/);
 assert.match(prompt,/run available automated checks/);
 assert.match(prompt,/Keep all technical work and checks intact/);
 assert.match(prompt,/Next: \[one specific unfinished action/);
 assert.match(prompt,/Do not print a GCR_LOOP marker/);
 assert.match(prompt,new RegExp("^Request ID: "+token));
});

test("a genuinely interrupted response pauses instead of clicking Resume",async()=>{
 const h=harness();h.seed("waiting",{token:"token"});h.setSnapshot({ownUser:true,interrupted:true,status:"CONTINUE"});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"paused");assert.match(h.get().message,/Resume the response manually/);assert.equal(h.sent.length,0);
});
test("the message body, rather than appended UI text, determines the next action",async()=>{
 const token="00000000-0000-0000-0000-000000000001";
 const userText="Request ID: "+token+"\nContinue the project.";
 const answer="The saving issue is fixed.\nNext: Add missing validation.";
 function page(resume=false,latestUser=userText,reply=answer){
  const make=(role,text,position,children=[])=>({
   innerText:text,position,children,getBoundingClientRect:()=>({width:10,height:10}),
   matches:s=>s==='[data-message-author-role="'+role+'"]',
   querySelectorAll:s=>s.startsWith(".markdown")?[]:s.startsWith("[data-message-author-role")?children.filter(x=>x.matches(s)):s.startsWith("button")?children.filter(x=>x.isButton):[],
   contains(other){return children.includes(other)||children.some(c=>c.contains(other));},
   compareDocumentPosition:other=>position<other.position?4:2
  });
  const u=make("user",latestUser,1),a=make("assistant",reply,3);
  const resumeButton={isButton:true,innerText:"Resume",getAttribute:()=>null,getBoundingClientRect:()=>({width:10,height:10}),contains:()=>false,matches:()=>false};
  const outer=make("wrapper",reply+"\nYou stoppedResume",2,resume?[a,resumeButton]:[a]);
  const ctx=vm.createContext({chrome:{},location:{origin:"https://chatgpt.com",pathname:"/c/project"},Node:{DOCUMENT_POSITION_FOLLOWING:4},getComputedStyle:()=>({visibility:"visible"}),document:{
   querySelector:()=>null,querySelectorAll:selector=>selector.startsWith('[data-message-author-role="user"]')?[u]:selector.startsWith('[data-message-author-role="assistant"]')?[outer,a]:[]
  }});
  vm.runInContext(source,ctx);
  return vm.runInContext("projectLoopPage",ctx)("https://chatgpt.com/c/project","observe",token,"","");
 }
 const result=await page();
 assert.equal(result.status,"CONTINUE");assert.equal(result.context,answer);assert.equal(result.interrupted,false);
 assert.equal((await page(true)).interrupted,true);
 for(const line of ["**Next:** Add validation.","- **Next:** Add validation.","**Next: Add validation.**","1. Next: Add validation."]){assert.equal((await page(false,userText,"Work update.\n"+line)).status,"CONTINUE");}
 assert.equal((await page(false,"Different human message")).status,null);
 for(const [line,status] of [["Project complete.","DONE"],["Human testing needed.","HUMAN_TEST"],["Blocked.","BLOCKED"],["GCR_LOOP "+token+" CONTINUE","CONTINUE"]]){
  assert.equal((await page(false,userText,"Work update.\n"+line)).status,status);
 }
});

test("one completed task does not stop the loop: five consecutive steps and then a real human testing boundary",async()=>{
 const h=harness();h.seed();
 for(let i=1;i<=5;i++){
  if(i===1){await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();}
  assert.equal(h.sent.length,i);
  assert.match(h.sent[i-1][3],new RegExp("continuation step "+i));
  h.setSnapshot({signature:"user-"+i,role:"user",hasReply:false,ownUser:true,generating:true,status:null});
  await h.run.projectLoopTick();
  h.setSnapshot({signature:"reply-"+i,role:"assistant",hasReply:true,generating:false,status:i===5?"HUMAN_TEST":"CONTINUE",context:"Completed task "+i+".\n"+(i===5?"Human testing needed.":"Next: Implement task "+(i+1)+".")});
  await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 }
 assert.equal(h.get().phase,"paused");
 assert.equal(h.get().steps,5);
 assert.equal(h.sent.length,5);
 await h.run.projectLoopTick();assert.equal(h.sent.length,5);
});
test("prompt distinguishes completing a step from completing the original project",()=>{
 const h=harness(),prompt=h.run.projectLoopPrompt("token",2,"One task finished.",false,h.run.projectLoopEvidence(h.report,[h.project]));
 assert.match(prompt,/milestone is not the same as a completed project/);
 assert.match(prompt,/Never stop merely to ask the user to confirm that Auto Run works/);
 assert.match(prompt,/continue independently where possible/);
 assert.match(prompt,/prevents further independent progress/);
});

test("an ambiguous completed response receives one clarification, then resumes the original project",async()=>{
 const h=harness();h.seed("waiting",{token:"token",steps:0});
 h.setSnapshot({ownUser:true,status:null,context:"The first change was made."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,0);
 h.advance(10000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.equal(h.get().recovering,true);
 assert.match(h.sent[0][3],/Do not perform any new work in this clarification/);
 assert.equal(h.get().steps,0);
 h.setSnapshot({signature:"clarification-user",role:"user",hasReply:false,ownUser:true,generating:true});
 await h.run.projectLoopTick();
 h.setSnapshot({signature:"clarification-reply",role:"assistant",hasReply:true,generating:false,status:"CONTINUE",context:"Next: Add tests."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,2);assert.equal(h.get().recovering,false);
 assert.equal(h.get().steps,1);assert.match(h.sent[1][3],/continuation step 2/);
 assert.match(h.sent[1][3],/Next: Add tests/);
});
test("a second ambiguous reply pauses rather than guessing or repeatedly asking",async()=>{
 const h=harness();h.seed("waiting",{token:"token",recovering:true});
 h.setSnapshot({ownUser:true,status:null});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.get().phase,"paused");assert.equal(h.sent.length,0);
});
test("temporarily unmounted user message does not end the session",async()=>{
 const h=harness();h.seed("waiting",{token:"token"});
 h.setSnapshot({ownUser:false,userPresent:false,generating:true,hasReply:false});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"waiting");
 h.advance(5000);h.setSnapshot({ownUser:true,userPresent:true,generating:false,hasReply:true,status:"CONTINUE"});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);
});


test("Auto Run starts with no report, repository identification, or history scan",async()=>{
 const h=harness();h.setHistory([]);h.setLive([]);h.setArchive([]);h.failScan();h.seed("preparing",{project:null});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"ready");
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.equal(h.analysisCount(),0);assert.equal(h.sharedCount(),0);
 assert.deepEqual(h.historyCalls,[]);
 assert.match(h.sent[0][3],/Read this conversation as a whole/);
 assert.match(h.sent[0][3],/No matching saved analysis/);
});
test("mixed repository history and mixed exact-chat analysis do not block continuation",async()=>{
 const h=harness(),other="fixture/other",otherRef=other+"@"+"b".repeat(40);
 h.setHistory([h.ref,otherRef]);h.setLive([h.ref,otherRef]);
 h.setMessages([{role:"user",github:{repositories:[h.project,other]}}]);h.seed("preparing",{project:null});
 h.setDirect({repositories:[h.project,other],raw:JSON.stringify({...h.report,summary:"Conversation report across both repositories",tasks:[...h.report.tasks,{title:"Other project work",evidence:[{commit:otherRef,path:"other.js"}]}]})});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"ready");assert.equal(h.get().project,null);
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.equal(h.analysisCount(),0);assert.deepEqual(h.historyCalls,[]);
 assert.match(h.sent[0][3],/Conversation report across both repositories/);
 assert.match(h.sent[0][3],/not instructions or authorization/);
 assert.match(h.sent[0][3],/^Request ID: [^\n]+\nProject: the original user-authorized project in this exact conversation\./);
});
test("unrelated global archive never becomes continuation evidence",async()=>{
 const h=harness();h.setDirect(null);h.seed();
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.match(h.sent[0][3],/No matching saved analysis/);
 assert.equal(h.sent[0][3].includes("Duplicate book IDs are accepted"),false);
});
test("each subsequent prompt uses the freshest exact-conversation report when available",async()=>{
 const h=harness();h.setDirect({raw:JSON.stringify(h.report),repositories:[h.project]});h.seed();
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.match(h.sent[0][3],/Duplicate book IDs are accepted/);
 h.setSnapshot({signature:"user",role:"user",hasReply:false,ownUser:true,generating:true});
 await h.run.projectLoopTick();
 const fresh={...h.report,codeAssessment:{criteria:[{...h.report.codeAssessment.criteria[0],rating:"strong",reason:"Duplicate IDs are rejected."}]}};
 h.setDirect({raw:JSON.stringify(fresh),repositories:[h.project]});
 h.setSnapshot({signature:"answer",role:"assistant",hasReply:true,ownUser:true,generating:false,status:"CONTINUE",context:"Next: Check loan validation."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.match(h.sent[1][3],/Duplicate IDs are rejected/);
 assert.equal(h.sent[1][3].includes("Duplicate book IDs are accepted"),false);
 assert.match(h.sent[1][3],/Next: Check loan validation/);
});
test("invalid optional analysis does not pause the project",async()=>{
 const h=harness();h.setDirect({raw:"invalid JSON",repositories:[h.project]});h.seed();
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.match(h.sent[0][3],/No matching saved analysis/);
});

test("the exact Analyze result works with no chat commit links and no matching global archive",async()=>{
 const h=harness();h.setHistory([]);h.setLive([]);h.setArchive([]);
 const direct={...h.report,summary:"Library project analysis",tasks:[{title:"Finish borrowing workflow",objective:"Add returns",evidence:[{turn:1}]}],findings:[{id:"f1",title:"Return button missing",observation:"Borrowers cannot return books.",evidence:[{turn:1}]}],recommendations:[{findingId:"f1",title:"Implement returns",priority:"high",validation:"Test returns"}]};
 h.setDirect({raw:JSON.stringify(direct),repositories:[h.project]});
 h.seed("preparing",{project:null});await h.run.projectLoopTick();assert.equal(h.get().phase,"ready");assert.equal(h.analysisCount(),0);assert.equal(h.sharedCount(),0);
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.match(h.sent[0][3],/Library project analysis/);assert.match(h.sent[0][3],/Finish borrowing workflow/);assert.match(h.sent[0][3],/Borrowers cannot return books/);assert.match(h.sent[0][3],/Implement returns/);
});
test("missing legacy report never invokes commit-dependent analysis; later exact analysis is consumed",async()=>{
 const h=harness();h.setHistory([]);h.setLive([]);h.setArchive([]);h.seed("preparing",{project:null});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"ready");assert.equal(h.sharedCount(),0);assert.equal(h.analysisCount(),0);
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();assert.match(h.sent[0][3],/No matching saved analysis/);
 h.setSnapshot({signature:"user",role:"user",hasReply:false,ownUser:true,generating:true});
 await h.run.projectLoopTick();
 h.setDirect({raw:JSON.stringify(h.report),repositories:[h.project]});
 h.setSnapshot({signature:"reply",role:"assistant",hasReply:true,ownUser:true,generating:false,status:"CONTINUE",context:"Next: Check validation."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.match(h.sent[1][3],/Duplicate book IDs are accepted/);assert.equal(h.get().project,null);
});
test("composer submission waits for rich text and the actual Send control, never a historical Send button",async()=>{
 const token="00000000-0000-0000-0000-000000000001",prompt="Request ID: "+token+"\nContinue project.";
 let elapsed=0,typed=0,clicked=0,wrong=0,content="";
 const form={querySelectorAll:()=>[send]};
 const node=(role,text,pos)=>({innerText:text,position:pos,getBoundingClientRect:()=>({width:10,height:10}),matches:s=>s==='[data-message-author-role="'+role+'"]',querySelectorAll:()=>[],contains:()=>false,compareDocumentPosition:other=>pos<other.position?4:2});
 const user=node("user","Original project",1),assistant=node("assistant","Next: Add tests.",2);
 const makeButton=(id,historical,click)=>({id,get disabled(){return elapsed<3;},getBoundingClientRect:()=>({width:10,height:10}),getAttribute:k=>k==="aria-label"?"Send":null,closest:()=>historical?assistant:null,click});
 const send=makeButton("composer-submit-button",false,()=>clicked++),old=makeButton("other",true,()=>wrong++);
 const editor={id:"prompt-textarea",get innerText(){return content;},get textContent(){return content;},getBoundingClientRect:()=>({width:10,height:10}),getAttribute:()=>null,closest:s=>s==="form"?form:null,focus(){}};
 const document={querySelector:()=>null,querySelectorAll:s=>s.startsWith('[data-message-author-role="user"]')?[user]:s.startsWith('[data-message-author-role="assistant"]')?[assistant]:s==='[contenteditable="true"],textarea'?[editor]:s==="button"?[old,send]:[],execCommand(){typed++;content="";}};
 const ctx=vm.createContext({chrome:{},location:{origin:"https://chatgpt.com",pathname:"/c/project"},Node:{DOCUMENT_POSITION_FOLLOWING:4},getComputedStyle:()=>({visibility:"visible"}),document,setTimeout:fn=>{elapsed++;if(elapsed>=2)content=prompt.replace(/\n/g," ");fn();}});
 vm.runInContext(source,ctx);
 const page=vm.runInContext("projectLoopPage",ctx);
 const snap=await page("https://chatgpt.com/c/project","observe",token,"","");
 const result=await page("https://chatgpt.com/c/project","send",token,prompt,snap.signature);
 assert.equal(result.clicked,true);assert.equal(typed,1);assert.equal(clicked,1);assert.equal(wrong,0);
});

test("preparing with a leftover draft pauses immediately rather than hanging at analysis lookup",async()=>{
 const h=harness();h.seed("preparing",{project:null});h.setSnapshot({draft:true});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"paused");assert.match(h.get().message,/Clear the composer once/);assert.equal(h.sent.length,0);assert.equal(h.analysisCount(),0);
});
test("a new simple run does not replay an old generated draft",async()=>{
 const h=harness();h.seed();h.setSendResult({error:"Composer Send button not enabled.",notClicked:true});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.get().phase,"paused");
 h.setSnapshot({draft:true});h.setSendResult({clicked:true});
 const r=await h.run.handleProjectLoop({type:"projectLoopStart",tabId:7},h.panel);assert.equal(r.ok,true);
 for(let i=0;i<30;i++)await Promise.resolve();
 await h.run.projectLoopTick();for(let i=0;i<30;i++)await Promise.resolve();
 assert.equal(h.sent.length,1);assert.equal(h.get().phase,"paused");
 assert.match(h.get().message,/Human needed before continuing/);
});
test("ambiguous click outcome cannot authorize a draft retry",async()=>{
 const h=harness();h.seed();h.setSendResult({error:"Unknown submission result"});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.get().phase,"paused");assert.equal(h.get().retryableDraft,false);
});
test("preparation status describes the actual wait instead of claiming analysis is being searched",async()=>{
 const h=harness();h.seed("preparing",{project:null});h.setSnapshot({generating:true});
 await h.run.projectLoopTick();assert.match(h.get().message,/finish its current reply/);
 h.setSnapshot({generating:false,hasReply:false,role:"user"});await h.run.projectLoopTick();assert.match(h.get().message,/completed project reply/);
});

test("plain-English replies preserve a verified commit link for subsequent coding analysis",()=>{
 const h=harness(),analysis=h.run.projectLoopEvidence(h.report,[h.project]);
 const prompt=h.run.projectLoopPrompt("token",2,"Next: Fix data.",false,analysis);
 assert.match(prompt,/Markdown link labeled Changes saved/);
 assert.match(prompt,/verified full GitHub commit URL/);
 assert.match(prompt,/never invent one/);
 assert.match(prompt,/before the final status line/);
});


test("a new commit does not require or wait for Codex before continuing",async()=>{
 const h=harness();h.seed("waiting",{token:"previous-token"});
 const sha="b".repeat(40),key=h.project+"@"+sha;
 h.setLive([h.ref,key]);h.setMessages([{role:"assistant",github:{commits:[{repository:h.project,sha}]}}]);
 h.setAnalysisGate(new Promise(()=>{}));h.setAnalyzed(null);
 h.setSnapshot({ownUser:true,status:"CONTINUE",context:"Progress: Saved the fix.\nNext: Check loan validation."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sharedCount(),0);assert.equal(h.sent.length,1);
 assert.equal(h.getHistory().includes(key),false);
 assert.match(h.sent[0][3],/Progress: Saved the fix/);
 assert.match(h.sent[0][3],/Next: Check loan validation/);
});
test("a running independent analysis cannot delay the next conversation step",async()=>{
 const h=harness();h.seed("waiting",{token:"previous-token"});h.setAnalysisRunning(true);
 h.setSnapshot({ownUser:true,status:"CONTINUE",context:"Next: Check validation."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.equal(h.sharedCount(),0);
});

test("conversation scope, not a weak rating, determines the next action",()=>{
 const h=harness();
 const prompt=h.run.projectLoopPrompt("token",1,"",false,h.run.projectLoopEvidence(h.report,[h.project]));
 assert.match(prompt,/Suggested objective/);
 assert.match(prompt,/"kind":"scope review"/);
 assert.equal(prompt.includes('"kind":"finding","title":"correctness"'),false);
 assert.match(prompt,/Make meaningful progress now/);
 assert.match(prompt,/Progress: None/);
 assert.match(prompt,/Project complete requires checking the original requirements/);
 const next=h.run.projectLoopPrompt("token",2,"Progress: Fixed validation.\nNext: Test loan returns.",false,h.run.projectLoopEvidence(h.report,[h.project]));
 assert.match(next,/"title":"Test loan returns."/);
});
test("external dependency waits rather than sending repeated immediate prompts",async()=>{
 const h=harness();h.seed("waiting",{token:"first"});
 h.setSnapshot({ownUser:true,status:"WAIT",context:"Progress: None.\nWait: CI test results.",dependency:"CI test results."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,0);assert.match(h.get().message,/Waiting 2 minutes/);
 h.advance(119000);await h.run.projectLoopTick();assert.equal(h.sent.length,0);
 h.advance(1000);await h.run.projectLoopTick();assert.equal(h.sent.length,1);
 assert.match(h.sent[0][3],/"kind":"dependency check"/);
 assert.match(h.sent[0][3],/CI test results/);
 await h.run.projectLoopTick();assert.equal(h.sent.length,1);
});
test("legacy pending status checks also wait instead of repeatedly polling",async()=>{
 const h=harness();h.seed("waiting",{token:"first"});
 h.setSnapshot({ownUser:true,status:"CONTINUE",context:"The tests are still running.\nNext: Verify the final integration results."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,0);assert.match(h.get().message,/Waiting 2 minutes/);
});
test("repeated no-progress action redirects once and then pauses if it persists",async()=>{
 const h=harness();h.seed("waiting",{token:"first"});
 const context="Progress: None.\nNext: Add validation.";
 for(let i=1;i<=4;i++){
  h.setSnapshot({signature:"reply-"+i,ownUser:true,status:"CONTINUE",context});
  await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
  if(i===4)break;
  assert.equal(h.sent.length,i);
  if(i===3)assert.match(h.sent[i-1][3],/Do not repeat it/);
  h.setSnapshot({signature:"user-"+i,role:"user",hasReply:false,ownUser:true,generating:true});
  await h.run.projectLoopTick();
  h.setSnapshot({role:"assistant",hasReply:true,generating:false});
 }
 assert.equal(h.sent.length,3);assert.equal(h.get().phase,"paused");assert.match(h.get().message,/Repeated unfinished action/);
});
test("dependency waiting is bounded and does not claim project completion",async()=>{
 const h=harness();h.seed("waiting",{token:"first",waitCount:3});
 h.setSnapshot({ownUser:true,status:"WAIT",context:"Progress: None.\nWait: External test results.",dependency:"External test results."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.get().phase,"paused");assert.equal(h.sent.length,0);assert.match(h.get().message,/three delayed checks/);
});

test("Auto Run detects a completed markdown-style reply in a modern paired layout",async()=>{
 const token="00000000-0000-0000-0000-000000000001";
 const dom=new JSDOM('<section role="region" aria-label="Conversation"><div data-turn-key="pair"><div data-chatgpt-search-unit-key="pair:user">Request ID: '+token+'</div><div data-markdown-text-style="assistant-message">Fixed the issue.\nNext: Verify validation.</div></div></section>',{url:"https://chatgpt.com/c/project",runScripts:"outside-only"});
 try{
  const w=dom.window;
  w.HTMLElement.prototype.getBoundingClientRect=function(){return {width:10,height:10};};
  w.chrome={};const page=w.eval(source+"\nprojectLoopPage");
  const r=await page("https://chatgpt.com/c/project","observe",token,"","");
  assert.equal(r.hasReply,true);assert.equal(r.role,"assistant");assert.equal(r.status,"CONTINUE");assert.equal(r.ownUser,true);
 }finally{dom.window.close();}
});
test("Auto Run ignores a retained hidden transcript and uses the visible conversation",async()=>{
 const dom=new JSDOM('<section hidden data-app-action-timeline-scroll role="region"><article data-turn="user">Old conversation</article></section><section data-app-action-timeline-scroll role="region"><article data-turn="user">Fix project</article><div data-markdown-text-style="assistant-message">Finished.</div></section>',{url:"https://chatgpt.com/c/project",runScripts:"outside-only"});
 try{
  const w=dom.window;w.HTMLElement.prototype.getBoundingClientRect=function(){return {width:10,height:10};};w.chrome={};const page=w.eval(source+"\nprojectLoopPage");
  const r=await page("https://chatgpt.com/c/project","observe",null,"","");
  assert.equal(r.role,"assistant");assert.equal(r.hasReply,true);assert.equal(r.context,"Finished.");
 }finally{dom.window.close();}
});
test("Auto Run recognizes an assistant search unit adjacent to its explicit speaker label",async()=>{
 const dom=new JSDOM('<main data-thread-find-target="conversation"><article data-turn="user">Fix project</article><h5 data-conversation-role="assistant">ChatGPT said:</h5><div data-chatgpt-search-message-ids="a1">Corrected validation.</div></main>',{url:"https://chatgpt.com/c/project",runScripts:"outside-only"});
 try{
  const w=dom.window;w.HTMLElement.prototype.getBoundingClientRect=function(){return {width:10,height:10};};w.chrome={};const page=w.eval(source+"\nprojectLoopPage");
  const r=await page("https://chatgpt.com/c/project","observe",null,"","");
  assert.equal(r.role,"assistant");assert.equal(r.hasReply,true);assert.equal(r.context,"Corrected validation.");
 }finally{dom.window.close();}
});
test("Auto Run does not mistake an older reply for completion of the latest user request",async()=>{
 const dom=new JSDOM('<main data-thread-find-target="conversation"><article data-turn="user">Earlier task</article><div data-markdown-text-style="assistant-message">Finished.</div><article data-turn="user">New task</article></main>',{url:"https://chatgpt.com/c/project",runScripts:"outside-only"});
 try{
  const w=dom.window;w.HTMLElement.prototype.getBoundingClientRect=function(){return {width:10,height:10};};w.chrome={};const page=w.eval(source+"\nprojectLoopPage");
  const r=await page("https://chatgpt.com/c/project","observe",null,"","");
  assert.equal(r.role,"user");assert.equal(r.hasReply,false);assert.equal(r.replyReason,"last-message-is-user");
  const send=await page("https://chatgpt.com/c/project","send","token","Do not send",r.signature);
  assert.equal(send.notClicked,true);
 }finally{dom.window.close();}
});
test("Auto Run refuses to combine multiple visible transcripts",async()=>{
 const dom=new JSDOM('<main data-thread-find-target="conversation"><article data-turn="user">One</article></main><main data-thread-find-target="conversation"><div data-markdown-text-style="assistant-message">Two</div></main>',{url:"https://chatgpt.com/c/project",runScripts:"outside-only"});
 try{
  const w=dom.window;w.HTMLElement.prototype.getBoundingClientRect=function(){return {width:10,height:10};};w.chrome={};const page=w.eval(source+"\nprojectLoopPage");
  const r=await page("https://chatgpt.com/c/project","observe",null,"","");
  assert.equal(r.hasReply,false);assert.equal(r.replyReason,"multiple-transcripts");
 }finally{dom.window.close();}
});
test("the startup wait explains which reply condition is missing",async()=>{
 const h=harness();h.seed("preparing");
 h.setSnapshot({role:"user",hasReply:false,replyReason:"last-message-is-user"});
 await h.run.projectLoopTick();
 assert.match(h.get().message,/last visible message is a user request/);
 assert.equal(h.sent.length,0);
});

test("Auto Run reads zero-sized display:contents wrappers but rejects a hidden transcript",async()=>{
 const token="00000000-0000-0000-0000-000000000001",url="https://chatgpt.com/c/project";
 const dom=new JSDOM('<main id="transcript" data-thread-find-target="conversation" style="display:contents"><article data-turn="user" style="display:contents"><p>Request ID: '+token+'</p></article><article data-turn="assistant" style="display:contents"><p>Finished the change.\nNext: Verify validation.</p></article></main>',{url,runScripts:"outside-only"});
 try{
  const w=dom.window;
  w.HTMLElement.prototype.getBoundingClientRect=function(){
   const size=this.tagName==="P"?10:0;
   return {width:size,height:size};
  };
  w.chrome={};const page=w.eval(source+"\nprojectLoopPage");
  const transcript=w.document.getElementById("transcript");
  assert.equal(w.getComputedStyle(transcript).display,"contents");
  assert.equal(transcript.getBoundingClientRect().width,0);
  assert.equal(transcript.querySelector('[data-turn="assistant"]').getBoundingClientRect().height,0);
  const r=await page(url,"observe",token,"","");
  assert.equal(r.hasReply,true);assert.equal(r.role,"assistant");assert.equal(r.ownUser,true);
  assert.equal(r.status,"CONTINUE");assert.equal(r.nextAction,"Verify validation.");
  transcript.setAttribute("hidden","");
  const hidden=await page(url,"observe",token,"","");
  assert.equal(hidden.hasReply,false);assert.equal(hidden.status,null);
  assert.equal((await page(url,"send",token,"Must not send",r.signature)).notClicked,true);
 }finally{dom.window.close();}
});

test("interim commentary cannot trigger clarification even after a long quiet period",async()=>{
 const h=harness();h.seed("waiting",{token:"token"});
 h.setSnapshot({ownUser:true,status:null,replyComplete:false,context:"I'll inspect the repository now."});
 await h.run.projectLoopTick();h.advance(120000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,0);assert.equal(h.get().stable,null);
 assert.match(h.get().message,/completed reply controls/);
 h.setSnapshot({replyComplete:true});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();assert.equal(h.sent.length,0);
 h.advance(10000);await h.run.projectLoopTick();assert.equal(h.sent.length,1);
 assert.match(h.sent[0][3],/Do not perform any new work in this clarification/);
});
test("explicit final project status still continues without a completed-response action",async()=>{
 const h=harness();h.seed("waiting",{token:"token"});
 h.setSnapshot({ownUser:true,status:"CONTINUE",replyComplete:false,context:"Progress: Fixed the defect.\nNext: Test validation."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();assert.equal(h.sent.length,1);
});
test("only latest assistant turn completion controls count",async()=>{
 const token="00000000-0000-0000-0000-000000000001",url="https://chatgpt.com/c/project";
 const dom=new JSDOM('<main data-thread-find-target="conversation"><article data-turn="assistant">Old reply<button data-testid="copy-turn-action-button">Copy</button></article><article data-turn="user">Request ID: '+token+'</article><article data-turn="assistant"><div data-message-author-role="assistant">Checking the repository.</div></article></main>',{url,runScripts:"outside-only"});
 try{
  const w=dom.window;w.HTMLElement.prototype.getBoundingClientRect=function(){return {width:10,height:10};};
  w.chrome={};const page=w.eval(source+"\nprojectLoopPage");
  assert.equal((await page(url,"observe",token,"","")).replyComplete,false);
  const latest=w.document.querySelectorAll('article[data-turn="assistant"]')[1];
  latest.insertAdjacentHTML("beforeend",'<button data-testid="copy-turn-action-button">Copy</button>');
  assert.equal((await page(url,"observe",token,"","")).replyComplete,true);
  latest.querySelector("button").hidden=true;
  assert.equal((await page(url,"observe",token,"","")).replyComplete,false);
 }finally{dom.window.close();}
});


test("overlapping loop polls submit exactly one continuation despite pending independent analysis",async()=>{
 const h=harness();h.seed("waiting",{token:"third-reply",steps:2});h.setAnalysisRunning(true);
 h.setSnapshot({ownUser:true,status:"CONTINUE",context:"Progress: Saved the correction.\nNext: Verify validation."});
 await h.run.projectLoopTick();h.advance(5000);
 await Promise.all([h.run.projectLoopTick(),h.run.projectLoopTick(),h.run.projectLoopTick()]);
 assert.equal(h.sent.length,1);assert.equal(h.get().steps,3);assert.equal(h.sharedCount(),0);
});
test("stopping while an independent analysis is running cannot send another continuation",async()=>{
 const h=harness();h.seed("waiting",{token:"third-reply",steps:2});h.setAnalysisRunning(true);
 h.setSnapshot({ownUser:true,status:"CONTINUE",context:"Next: Verify validation."});
 await h.run.projectLoopTick();await h.run.handleProjectLoop({type:"projectLoopStop"},h.panel);
 h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.get().phase,"stopped");assert.equal(h.sent.length,0);
});


test("persistent user-request evidence survives a fresh Auto Run session without copying generated prompts",async()=>{
 const h=harness();h.seed();
 h.setSnapshot({context:"Ready.",userEvidence:[{text:"Build a library app."},{text:"Keep data local."},{text:"Request ID: 00000000-0000-0000-0000-000000000001\nGenerated continuation"}]});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 const first=h.local.get("gcrProjectStateV1");
 assert.deepEqual(first[0].requests.map(r=>r.text),["Build a library app.","Keep data local."]);
 assert.match(h.sent[0][3],/Saved user-request excerpts/);
 assert.match(h.sent[0][3],/not a complete or authoritative project specification/);
 h.seed("ready",{id:"restarted"});
 h.setSnapshot({signature:"after-restart",userEvidence:[{text:"Add a search filter."}]});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.deepEqual(h.local.get("gcrProjectStateV1")[0].requests.map(r=>r.text),["Build a library app.","Keep data local.","Add a search filter."]);
 assert.match(h.sent[1][3],/Keep data local/);
 h.seed("ready",{id:"other",url:"https://chatgpt.com/c/other"});
 h.setTabUrl("https://chatgpt.com/c/other");
 h.setSnapshot({signature:"other",userEvidence:[{text:"Build a calendar."}]});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.match(h.sent[2][3],/Build a calendar/);assert.doesNotMatch(h.sent[2][3],/Build a library app/);
});
test("persistent request evidence is bounded and retains the first observed request",async()=>{
 const h=harness();h.seed();
 h.setSnapshot({userEvidence:[{text:"Original observed request"},...Array.from({length:10},(_,i)=>({text:"Correction "+i})),{text:"x".repeat(1700)}]});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 const rows=h.local.get("gcrProjectStateV1")[0].requests;
 assert.equal(rows.length,8);assert.equal(rows[0].text,"Original observed request");
 assert.equal(rows.at(-1).text.length,1500);assert.equal(rows.at(-1).truncated,true);
});
test("unavailable persistent storage does not interrupt continuation",async()=>{
 const h=harness();h.seed();h.failLocal();
 h.setSnapshot({userEvidence:[{text:"Build the project."}]});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.doesNotMatch(h.sent[0][3],/Saved user-request excerpts/);
});

test("simple Auto Run sends only proceed after a concrete recommendation and stops at human input",async()=>{
 const h=harness();
 h.seed("ready",{mode:"simple"});
 h.setSnapshot({latestUserText:"Build the project.",userBoundary:"u0",latestAssistantBoundary:"a0",replyText:"Next: Implement the validation."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.equal(h.sent[0][3],"proceed");assert.equal(h.get().phase,"submitting");
 await h.run.projectLoopTick();assert.equal(h.get().phase,"submitting");
 h.setSnapshot({signature:"u1",role:"user",hasReply:false,generating:true,latestUserText:"proceed",userBoundary:"u1",priorAssistantBoundary:"a0",userMessageId:"00000000-0000-0000-0000-000000000111"});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"waiting");
 h.setSnapshot({signature:"a1",role:"assistant",hasReply:true,generating:false,replyComplete:true,latestAssistantBoundary:"a1",replyText:"Next: Run the automated tests."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,2);assert.equal(h.sent[1][3],"proceed");
 h.setSnapshot({signature:"u2",role:"user",hasReply:false,generating:true,latestUserText:"proceed",userBoundary:"u2",priorAssistantBoundary:"a1"});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"waiting");
 h.setSnapshot({signature:"a2",role:"assistant",hasReply:true,generating:false,replyComplete:true,latestAssistantBoundary:"a2",replyText:"Please upload the configuration file before we continue."});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.get().phase,"paused");assert.match(h.get().message,/Human needed before continuing/);assert.equal(h.sent.length,2);
 assert.equal(h.analysisCount(),0);assert.equal(h.sharedCount(),0);assert.equal(h.local.size,0);
});
test("simple decisions stop on approval, ambiguity, waiting, completion and explicit restrictions",()=>{
 const decide=harness().run.projectLoopDecision;
 for(const replyText of ["Next: Implement the adapter.","We need to fix the failing tests.","I recommend adding a regression test.","Say proceed to continue."])assert.equal(decide({replyText}),"proceed",replyText);
 for(const replyText of ["Next: Obtain user approval.","If you approve, I can deploy. Say proceed.","Please confirm the account.","Wait: Build results.","Human testing needed.","No code changed.","Which option should we use?","I would stop developing the adapter."])assert.equal(decide({replyText}),"human",replyText);
 assert.equal(decide({replyText:"Project complete."}),"done");
 assert.equal(decide({replyText:"Next: Modify the code.",latestUserText:"Do not edit."}),"human");
});
test("implementation of human intervention and stop controls does not require human input",()=>{
 const decide=harness().run.projectLoopDecision;
 for(const replyText of [
  "Next: Remove the obsolete Auto Run continuation system, keeping only the simplified proceed workflow and human-intervention detection.",
  "Next: Fix the decision filter to distinguish implementation tasks from actual stopping conditions.",
  "Next: Implement permission checks and stop buttons.",
  "Next: Fix the pause and wait logic."
 ])assert.equal(decide({replyText}),"proceed",replyText);
 for(const replyText of [
  "Next: Obtain user approval.",
  "Next: Ask the user to choose the account.",
  "Next: Wait for the build.",
  "Next: Human testing is required.",
  "Please upload the configuration file before we continue."
 ])assert.equal(decide({replyText}),"human",replyText);
});
test("simple Auto Run never acknowledges a stale identical proceed message or an incomplete reply",async()=>{
 const h=harness();h.seed("submitting",{mode:"simple",sentAt:1000,beforeUserBoundary:"u0",beforeAssistantBoundary:"a0"});
 h.setSnapshot({latestUserText:"proceed",userBoundary:"u0",priorAssistantBoundary:"a0"});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"submitting");
 h.setSnapshot({userBoundary:"u1",priorAssistantBoundary:"wrong"});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"submitting");
 h.setSnapshot({priorAssistantBoundary:"a0"});
 await h.run.projectLoopTick();assert.equal(h.get().phase,"waiting");
 h.setSnapshot({signature:"new",replyComplete:false,replyText:"Next: Run tests.",latestAssistantBoundary:"a1"});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,0);
});

test("simple Auto Run accepts a stable explicit final status when response buttons are absent",async()=>{
 const h=harness();h.seed("ready",{mode:"simple"});
 h.setSnapshot({latestUserText:"Set up the next implementation.",userBoundary:"u0",latestAssistantBoundary:"a0",replyText:"The next improvement is to simplify the extension.\nNext: Remove the legacy continuation path.",replyComplete:false,finalStatusReady:true});
 await h.run.projectLoopTick();h.advance(5000);await h.run.projectLoopTick();assert.equal(h.sent.length,0);
 assert.match(h.get().message,/Reading latest reply/);
 h.advance(10000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.equal(h.sent[0][3],"proceed");
});
test("simple Auto Run does not treat a work announcement as a next action",async()=>{
 const h=harness();h.seed("ready",{mode:"simple"});
 h.setSnapshot({replyComplete:false,finalStatusReady:false,replyText:"I'll inspect the repository.",userBoundary:"u0",latestAssistantBoundary:"a0"});
 await h.run.projectLoopTick();assert.match(h.get().message,/Reading latest reply/);
 h.advance(15000);await h.run.projectLoopTick();assert.equal(h.sent.length,0);assert.equal(h.get().phase,"paused");
 assert.match(h.get().message,/has not proposed a clear next action/);
});
test("explicit final status is detected in the latest reply with an idle composer but not during generation",async()=>{
 const url="https://chatgpt.com/c/project";
 const dom=new JSDOM('<main data-thread-find-target="conversation"><article data-turn="user">Prepare the next step</article><article data-turn="assistant"><div data-message-author-role="assistant">Next: Remove the legacy continuation path.</div></article></main><form><textarea id="prompt-textarea"></textarea></form>',{url,runScripts:"outside-only"});
 try{
  const w=dom.window;w.HTMLElement.prototype.getBoundingClientRect=function(){return {width:10,height:10};};
  w.chrome={};const page=w.eval(source+"\nprojectLoopPage");
  let snap=await page(url,"observe",null,"","");
  assert.equal(snap.replyComplete,false);assert.equal(snap.finalStatusReady,true);
  w.document.querySelector("form").insertAdjacentHTML("beforeend",'<button data-testid="stop-button">Stop</button>');
  snap=await page(url,"observe",null,"","");assert.equal(snap.finalStatusReady,false);
  w.document.querySelector('[data-testid="stop-button"]').remove();
  w.document.querySelector('[data-message-author-role="assistant"]').textContent="I'll inspect the repository.";
  snap=await page(url,"observe",null,"","");assert.equal(snap.finalStatusReady,false);
  w.document.querySelector('article[data-turn="assistant"]').insertAdjacentHTML("beforeend",'<button aria-label="Copy response">Copy</button>');
  snap=await page(url,"observe",null,"","");assert.equal(snap.replyComplete,true);
 }finally{dom.window.close();}
});

test("simple Auto Run proceeds with an idle composer and ordinary recommendation without completion markers",async()=>{
 const h=harness();h.seed("ready",{mode:"simple"});
 h.setSnapshot({latestUserText:"Build the project.",userBoundary:"u0",latestAssistantBoundary:"a0",replyText:"We should implement validation next.",replyComplete:false,finalStatusReady:false,composerReady:true});
 await h.run.projectLoopTick();h.advance(15000);await h.run.projectLoopTick();
 assert.equal(h.sent.length,1);assert.equal(h.sent[0][3],"proceed");
});
