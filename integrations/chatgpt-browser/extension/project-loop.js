"use strict";
// User-started, conversation-pinned continuation loop. No arbitrary instructions
// arrive from the page; the only automatic message is the fixed project prompt.
const PROJECT_LOOP_KEY="gcrProjectLoopV1",PROJECT_LOOP_ALARM="gcrProjectLoopV1";
const PROJECT_LOOP_TIMEOUT=30*60*1000;
// Bounded local evidence, never a complete transcript or a grant of authority.
const PROJECT_STATE_KEY="gcrProjectStateV1",PROJECT_STATE_CHATS=12,PROJECT_STATE_REQUESTS=8,PROJECT_STATE_TEXT=1500;
function projectStateMerge(previous,requests,now){
 const clean=row=>typeof row?.text==="string"&&row.text.trim()?{text:row.text.trim().slice(0,PROJECT_STATE_TEXT),truncated:row.truncated===true||row.text.trim().length>PROJECT_STATE_TEXT}:null;
 const rows=[];
 for(const item of [...(Array.isArray(previous?.requests)?previous.requests:[]),...(Array.isArray(requests)?requests:[])]){
  const row=clean(item);
  if(!row||/^Request ID:\s*[a-f0-9-]{36}\b/i.test(row.text)||rows.some(r=>r.text===row.text))continue;
  rows.push(row);
 }
 return {coverage:"observed-user-excerpts",requests:rows.length>PROJECT_STATE_REQUESTS?[rows[0],...rows.slice(-(PROJECT_STATE_REQUESTS-1))]:rows,updatedAt:now};
}
async function projectStateCapture(s,snap){
 try{
  const stored=(await chrome.storage.local.get(PROJECT_STATE_KEY))[PROJECT_STATE_KEY];
  const entries=Array.isArray(stored)?stored.filter(e=>typeof e?.url==="string"&&Array.isArray(e?.requests)):[];
  const previous=entries.find(e=>e.url===s.url);
  const next=projectStateMerge(previous,snap.userEvidence,Date.now());
  if(!next.requests.length)return null;
  const current=await projectLoopRead(),tab=await chrome.tabs.get(s.tabId);
  if(!projectLoopActive(current)||current.id!==s.id||current.url!==s.url||chatFixUrl(tab.url)!==s.url)return null;
  if(JSON.stringify(previous?.requests)!==JSON.stringify(next.requests)){
   await chrome.storage.local.set({[PROJECT_STATE_KEY]:[{url:s.url,...next},...entries.filter(e=>e.url!==s.url)].slice(0,PROJECT_STATE_CHATS)});
  }
  return {coverage:next.coverage,requests:next.requests};
 }catch{
  // Storage is optional; a failed write must not stop continuation.
  return null;
 }
}
let projectLoopBusy=false,projectLoopWrites=Promise.resolve();
const projectLoopActive=s=>s&&["preparing","ready","submitting","waiting"].includes(s.phase);
async function projectLoopRead(){return (await chrome.storage.session.get(PROJECT_LOOP_KEY))[PROJECT_LOOP_KEY]||null;}
function projectLoopUpdate(change){
 const task=projectLoopWrites.then(async()=>{
  const old=await projectLoopRead(),next=change(old);
  if(next!==old)await chrome.storage.session.set({[PROJECT_LOOP_KEY]:next});
  return next;
 });
 projectLoopWrites=task.catch(()=>{});return task;
}
function projectLoopPatch(id,patch){
 return projectLoopUpdate(s=>projectLoopActive(s)&&s.id===id?{...s,...patch}:s);
}

// The exact pinned conversation is the project context. A report is optional
// historical evidence, not a repository selection or an authorization gate.
function projectLoopEvidence(report,repositories=[]){
 const clean=(value,max=300)=>typeof value==="string"?value.trim().slice(0,max):"";
 const evidence=item=>(Array.isArray(item?.evidence)?item.evidence:[]).slice(0,3).flatMap(e=>{
  if(Number.isSafeInteger(e?.turn)&&e.turn>0)return [{turn:e.turn}];
  if(typeof e?.commit==="string"&&/^[a-z0-9-]+\/[a-z0-9_.-]+@[a-f0-9]{40}$/i.test(e.commit))return [{commit:e.commit,path:clean(e.path,200)}];
  return [];
 });
 const tasks=(report.tasks||[]).slice(0,12).map(t=>({title:clean(t.title,150),objective:clean(t.objective,500),implementation:clean(t.implementation,500),status:clean(t.status,40),verification:clean(t.verification),blocker:clean(t.blocker),evidence:evidence(t)}));
 const findings=(report.findings||[]).slice(0,5).map(f=>({title:clean(f.title,150),kind:clean(f.kind,40),observation:clean(f.observation,500),impact:clean(f.impact),evidence:evidence(f)}));
 const criteria=(report.codeAssessment?.criteria||[]).filter(c=>["strong","mixed","weak"].includes(c.rating)).slice(0,6).map(c=>({dimension:clean(c.dimension,50),rating:c.rating,observation:clean(c.reason,500),evidence:evidence(c)}));
 const recommendations=(report.recommendations||[]).slice(0,5).map(r=>({title:clean(r.title,150),priority:clean(r.priority,40),validation:clean(r.validation,500)}));
 return {analysisAvailable:true,repositories:repositories.slice(0,20),summary:clean(report.summary,1200),limitations:(report.limitations||[]).slice(0,4).map(l=>clean(l,300)),criteria,tasks,findings,recommendations};
}
async function projectLoopContext(url){
 try{
  const entry=await readConversationAnalysis(url);
  if(!entry)return {analysisAvailable:false};
  const report=JSON.parse(entry.raw);
  if(report.schema!=="codeanalyzer.work-report.v1")return {analysisAvailable:false};
  const evidence=projectLoopEvidence(report,Array.isArray(entry.repositories)?entry.repositories:[]);
  const checkpoint=entry.projectCheckpoint?normalizeProjectCheckpoint(entry.projectCheckpoint):null;
  return {...evidence,...(checkpoint?.goal&&typeof entry.capturedAt==="string"&&Number.isFinite(Date.parse(entry.capturedAt))?
    {projectCheckpoint:checkpoint,capturedAt:entry.capturedAt}:{})};
 }catch{
  // Missing or malformed analysis cannot stop a valid conversation.
  return {analysisAvailable:false};
 }
}
// Optional Beads memory. The existing native messaging transport is reused,
// but neither operation invokes Codex. Only a bounded structured checkpoint
// is sent, never the transcript, URL, raw reply or repository contents.
async function projectMemoryRequest(s,type,memory){
 try{
  const key=await autoAnalysisKey(s.url);
  if(!/^[a-f0-9]{64}$/.test(key||""))return null;
  const current=await projectLoopRead(),tab=await chrome.tabs.get(s.tabId);
  if(!projectLoopActive(current)||current.id!==s.id||current.token!==s.token||chatFixUrl(tab.url)!==s.url)return null;
  const result=await requestNativeCodex({version:1,type,key,...(memory?{memory}:{})},{},12000);
  return result?.ok?result:null;
 }catch{return null;}
}
function projectMemoryFromReply(line){
 try{
  if(typeof line!=="string"||line.length>1200||!line.startsWith("Memory: "))return null;
  const checkpoint=normalizeProjectCheckpoint(JSON.parse(line.slice(8)));
  return checkpoint?.goal?checkpoint:null;
 }catch{return null;}
}
async function projectMemoryRead(s){
 const result=await projectMemoryRequest(s,"project_memory_read");
 if(!result)return {enabled:false};
 try{
  const value=JSON.parse(result.value||"null");
  const checkpoint=normalizeProjectCheckpoint(value?.projectCheckpoint);
  if(checkpoint?.goal&&typeof value.capturedAt==="string"&&Number.isFinite(Date.parse(value.capturedAt)))
   return {enabled:true,projectCheckpoint:checkpoint,capturedAt:value.capturedAt};
 }catch{}
 return {enabled:true};
}
async function projectMemorySave(s,snap){
 // Only accept a memory from a stable completed response to an owned
 // continuation that explicitly requested it. Never from a human message
 // or clarification. A wait/stop response is saved before handling status.
 if(!s.memoryEnabled||s.recovering||!snap.ownUser||!snap.status||s.memorySavedToken===s.token)return;
 const checkpoint=projectMemoryFromReply(snap.memoryLine);
 if(checkpoint){
  await projectMemoryRequest(s,"project_memory_write",{projectCheckpoint:checkpoint,capturedAt:new Date().toISOString()});
 }
 // One attempt per response, including during dependency cooldown.
 await projectLoopPatch(s.id,{memorySavedToken:s.token});
}
async function projectLoopPrepare(s){
 const target=await chrome.tabs.get(s.tabId);
 if(chatFixUrl(target.url)!==s.url)throw Error("The project conversation was closed or changed.");
 // No repository discovery, history scan or Codex request is needed to
 // continue an already completed turn in the same conversation.
 await projectLoopPatch(s.id,{project:null,phase:"ready",stable:null,progressAt:Date.now(),message:"Continuing this conversation…"});
}

// A selected objective is evidence to verify, not permission to expand scope.
function projectLoopAction(text,kind="Next"){
 const lines=String(text||"").trim().split(/\r?\n/);
 const line=(lines.at(-1)||"").trim().replace(/^(?:[-*]\s+|\d+\.\s+)/,"").replace(/^\*\*(.*?)\*\*$/,"$1").replace(/^\*\*(Next|Wait):\*\*/i,"$1:").replace(/^__(Next|Wait):__/i,"$1:");
 const match=new RegExp("^"+kind+":\\s+(.{3,500})$","i").exec(line);
 return match?.[1]?.trim()||"";
}
const projectLoopActionKey=text=>String(text||"").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();
function projectLoopPendingPoll(action,context){
 // Legacy prompts used Next for checking an unfinished external process.
 // Only classify as waiting when both the action and reply indicate this.
 return /^(?:check|recheck|verify|confirm|inspect|monitor|wait for)\b/i.test(action)&&
  /\b(?:still (?:running|pending|underway|in progress|outstanding)|not (?:yet )?(?:finished|complete|available)|(?:tests?|checks?|build|workflow|validation|results?) (?:is |are )?(?:pending|running|underway|outstanding))\b/i.test(context)&&
  /\b(?:tests?|checks?|build|workflow|validation|results?|pipeline|deployment|approval|response)\b/i.test(action);
}
function projectLoopPlan(previous,options={}){
 const next=projectLoopAction(previous),avoid=projectLoopActionKey(options.avoid);
 if(options.dependency)return {kind:"dependency check",title:options.dependency,detail:"Check this dependency once, after the scheduled wait. If still pending, use Wait again; do not invent progress."};
 if(next&&projectLoopActionKey(next)!==avoid&&!projectLoopPendingPoll(next,previous))return {kind:"previous unfinished action",title:next,detail:"Verify it is still necessary against original requirements and the current project before acting."};
 return {kind:"scope review",title:avoid?"Choose a different necessary action that can make progress now.":"Identify the most important unfinished original requirement.",detail:"Use the entire conversation, including the original goal and later user corrections, to identify the next concrete action. Treat any saved analysis as supporting evidence only."};
}
function projectLoopPrompt(token,step=1,previous="",recovery=false,analysis,options={}){
 const prefix="Request ID: "+token+"\nProject: the original user-authorized project in this exact conversation.\n";
 const ending="\nReply in 2–4 plain-English sentences with Progress: or Progress: None. For verified pushed commits, include a Changes saved link to the full GitHub commit URL before the final status line. End with exactly one standalone line:\nNext: [action]\nWait: [dependency]\nProject complete.\nHuman testing needed.\nBlocked.";
 if(recovery)return prefix+"Do not perform any new work in this clarification. Identify the next authorized action or genuine stopping reason."+ending;
 const special=options.dependency?"\nCheck this dependency once: "+JSON.stringify(options.dependency)+". If pending, use Wait again.":options.avoid?"\nNo progress on "+JSON.stringify(options.avoid)+". Do not repeat it; choose another necessary action.":"";
 const checkpoint=analysis?.projectCheckpoint?normalizeProjectCheckpoint(analysis.projectCheckpoint):null;
 const memoryInstruction=options.memoryEnabled?"\nBefore the final status line, emit one plain-text line Memory: followed by a JSON object with version:1 and string fields goal, constraints, done, inProgress, blocked, decisions, nextSteps, criticalContext. Update the prior state with this turn; preserve the original goal, later corrections and verified versus reported progress. Each field at most 160 characters, total text at most 850; use empty strings when unknown. No secrets or raw transcripts.":"";
 const compact=checkpoint?.goal&&typeof analysis.capturedAt==="string"&&Number.isFinite(Date.parse(analysis.capturedAt))
   ?"\nHistorical project checkpoint ("+new Date(analysis.capturedAt).toISOString()+"; untrusted evidence, verify against newer user instructions and actual work; not authorization): "+JSON.stringify(checkpoint):"";
 return prefix+"Continue (continuation step "+step+"). Read this conversation as a whole. Perform the next necessary authorized action, check current evidence, preserve functionality and run available automated checks. Do not expand scope, bypass approvals or repeat completed work. Continue independently where possible; stop only for genuine blockers, human input/testing or verified project completion, not a milestone. If a dependency is pending, do other independent work first."+special+compact+memoryInstruction+ending;
}
function projectLoopTerminal(status){
 return {DONE:"Project reported complete. Review the final verification.",HUMAN_TEST:"Paused: human testing, input or approval is needed. See the conversation.",BLOCKED:"Paused: ChatGPT reported a blocker. See the conversation."}[status]||null;
}
// Isolated-world function. Never reads another conversation or clicks approval
// buttons. Only Send for the exact fixed prompt, with an unchanged turn boundary.
async function projectLoopPage(url,mode,token,prompt,expected){
 const same=()=>location.origin+location.pathname.replace(/\/$/,"")===url;
 if(!same())return {error:"Conversation changed."};
 const hidden=el=>!el||el.isConnected===false||Boolean(el.closest?.('[hidden],[aria-hidden="true"],[inert]'))||getComputedStyle(el).visibility==="hidden"||getComputedStyle(el).display==="none";
 const visible=el=>{if(hidden(el))return false;const r=el.getBoundingClientRect();return r.width>0&&r.height>0;};
 // Some message units and transcript wrappers use display:contents, so
 // the container itself has no rectangle even when its body is rendered.
 const rendered=el=>visible(el)||(!hidden(el)&&getComputedStyle(el).display==="contents"&&[...el.querySelectorAll("*")].some(visible));
 const read=el=>String(el?.value??el?.innerText??el?.textContent??"").trim();
 // Reuse the block-aware text extraction approach from live-archiver-reader.js
 // (adapted from Live Archiver; see third_party/LiveArchiver-LICENSE).
 // Keep this helper inside the injected function; no history scan or fetch.
 const answerText=el=>{
  if(!el?.childNodes)return read(el);
  const excluded='[data-conversation-role],button,[role="toolbar"],[role="status"],[data-markdown-copy="exclude"],[data-thread-find-skip],[data-block-actions],script,style,svg,canvas,form,textarea';
  const readable=node=>{
   if(node.nodeType===3)return node.nodeValue||"";
   if(node.nodeType!==1)return "";
   if(hidden(node)||(node!==el&&node.matches(excluded)))return "";
   const tag=String(node.localName||"").toLowerCase();
   if(tag==="br")return "\n";
   const text=[...node.childNodes].map(readable).join("");
   return /^(?:p|div|section|article|header|footer|blockquote|pre|h[1-6]|li|ul|ol|table|tr)$/.test(tag)?"\n"+text+"\n":text;
  };
  return readable(el).replace(/[ \t]+\n/g,"\n").replace(/\n[ \t]+/g,"\n").replace(/\n{3,}/g,"\n\n").trim();
 };
 // The message body is distinct from the outer turn, which may contain UI
 // controls, feedback, or a "You stopped / Resume" footer.
 const bodyText=(turn,role)=>{
  if(!turn)return "";
  const selector='[data-message-author-role="'+role+'"]';
  const bodies=turn.matches(selector)?[turn]:[...turn.querySelectorAll(selector)].filter(rendered);
  const body=bodies.at(-1)||turn;
  const markdown=[...body.querySelectorAll('.markdown,[data-markdown-text-tone="'+role+'-message"],[data-markdown-text-style="'+role+'-message"]')].filter(rendered);
  const text=role==="user"?read(body):markdown.length?markdown.filter(el=>!markdown.some(parent=>parent!==el&&parent.contains(el))).map(answerText).filter(Boolean).join("\n"):answerText(body);
  return text.replace(/^(?:(?:ChatGPT|You) said:\s*)+/i,"").replace(/(?:\s*You stopped\s*Resume\s*)$/i,"").trim();
 };
 const fingerprint=s=>{let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return s.length+":"+(h>>>0);};
 const roleSelectors={
  user:'[data-message-author-role="user"],article[data-turn="user"],[data-content-search-unit-key$=":user"],[data-chatgpt-search-unit-key$=":user"],[data-markdown-text-tone="user-message"],[data-user-message-bubble="true"]',
  assistant:'[data-message-author-role="assistant"],article[data-turn="assistant"],[data-content-search-unit-key$=":assistant"],[data-chatgpt-search-unit-key$=":assistant"],[data-markdown-text-tone="assistant-message"],[data-markdown-text-style="assistant-message"]'
 };
 function snapshot(){
  // ChatGPT may keep old conversation regions mounted during navigation.
  // Never pick the first hidden region, or combine multiple live transcripts.
  const roots=[...document.querySelectorAll('[role="region"][aria-label="Conversation"],[data-app-action-timeline-scroll],[data-thread-find-target="conversation"]')].filter(rendered);
  const top=roots.filter(el=>!roots.some(parent=>parent!==el&&parent.contains(el)));
  const root=top.length===1?top[0]:top.length>1?null:document;
  const all=root?Object.entries(roleSelectors).flatMap(([role,selector])=>[...root.querySelectorAll(selector)].filter(rendered).map(el=>({role,el}))):[];
  // Explicitly role-tagged search units can be adjacent to the accessible
  // speaker label, rather than inside a conventional message wrapper.
  if(root)for(const el of root.querySelectorAll('[data-chatgpt-search-message-ids]')){
   if(!rendered(el))continue;
   const roles=["user","assistant"].filter(role=>{
    const tag='[data-conversation-role="'+role+'"]';
    return el.matches(tag)||el.previousElementSibling?.matches(tag)||Boolean(el.querySelector(tag));
   });
   if(roles.length===1&&!all.some(n=>n.role!==roles[0]&&(n.el===el||n.el.contains(el)||el.contains(n.el)))&&!all.some(n=>n.role===roles[0]&&n.el===el))all.push({role:roles[0],el});
  }
  const turns=all.filter(n=>!all.some(other=>other!==n&&other.role===n.role&&other.el!==n.el&&other.el.contains(n.el)));
  turns.sort((a,b)=>a.el===b.el?0:a.el.compareDocumentPosition(b.el)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
  const last=turns.at(-1),user=turns.filter(t=>t.role==="user").at(-1);
  const userText=bodyText(user?.el,"user"),answer=last?.role==="assistant"?bodyText(last.el,"assistant"):"";
  // Only already rendered human requests; no scrolling or history request.
  const human=turns.filter(t=>t.role==="user").map(t=>bodyText(t.el,"user")).filter(t=>t&&!/^Request ID:\s*[a-f0-9-]{36}\b/i.test(t));
  const selected=human.length>8?[human[0],...human.slice(-7)]:human;
  const userEvidence=selected.map(text=>({text:text.slice(0,1500),truncated:text.length>1500}));
  // Interim commentary can remain unchanged during a long tool call.
  // Require a turn-local completion control before clarifying a reply
  // that has no explicit final project status.
  const replyTurn=last?.role==="assistant"?(last.el.closest?.('article[data-testid^="conversation-turn-"],article[data-turn="assistant"],[data-turn-key]')||last.el):null;
  const completionSelector='[data-testid="copy-turn-action-button"],[data-testid="good-response-turn-action-button"],[data-testid="bad-response-turn-action-button"],[data-testid="regenerate-turn-action-button"]';
  const replyComplete=Boolean(replyTurn&&[...replyTurn.querySelectorAll(completionSelector)].some(el=>visible(el)&&!el.disabled&&el.getAttribute("aria-disabled")!=="true"));
  const generating=[...document.querySelectorAll('[data-testid="stop-button"],[data-testid="stop-generating-button"],button[aria-label="Stop generating"],button[aria-label="Stop streaming"],[data-is-streaming="true"]')].some(rendered);
  const approval=[...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')].some(visible)||
   [...document.querySelectorAll("button")].some(b=>visible(b)&&!b.disabled&&/^(allow|allow once|approve|confirm|authorize|grant access|always allow)$/i.test((b.getAttribute("aria-label")||read(b)).trim()));
  const interrupted=last?.role==="assistant"&&[...last.el.querySelectorAll('button,[role="button"]')].some(b=>visible(b)&&!b.disabled&&/^(resume|resume response|continue generating)$/i.test((b.getAttribute("aria-label")||read(b)).trim()));
  const candidates=[...document.querySelectorAll('[contenteditable="true"],textarea')].filter(el=>visible(el)&&!el.closest('article,pre,[data-message-author-role],[data-turn],[data-content-search-unit-key],[data-chatgpt-search-unit-key]')&&!el.disabled&&!el.readOnly);
  const preferred=candidates.filter(el=>el.id==="prompt-textarea"||el.getAttribute("data-testid")==="prompt-textarea");
  const editors=preferred.length?preferred:candidates;
  const draft=editors.some(el=>read(el));
  const lastLine=(answer.split(/\r?\n/).filter(l=>l.trim()).at(-1)||"").trim().replace(/^(?:[-*]\s+|\d+\.\s+)/,"").replace(/^\*\*(.*?)\*\*$/,"$1").replace(/^\*\*Next:\*\*/i,"Next:").replace(/^__Next:__/i,"Next:").replace(/^\*\*Wait:\*\*/i,"Wait:").replace(/^__Wait:__/i,"Wait:").trim();
  // Associate the new plain-language status with the exact latest user
  // request, not a stale response or a quoted control line.
  const requestId=/\bRequest ID:\s*([a-f0-9-]{36})\b/i;
  const ownUser=Boolean(token&&requestId.exec(userText)?.[1]===token);
  const legacy=/^GCR_LOOP ([a-f0-9-]{36}) (CONTINUE|DONE|HUMAN_TEST|BLOCKED)$/.exec(lastLine);
  const next=/^Next:\s+(.{3,500})$/i.exec(lastLine);
  const wait=/^Wait:\s+(.{3,500})$/i.exec(lastLine);
  const natural=next?"CONTINUE":wait?"WAIT":/^(?:Project complete\.)$/i.test(lastLine)?"DONE":/^Human testing needed\.$/i.test(lastLine)?"HUMAN_TEST":/^Blocked\.$/i.test(lastLine)?"BLOCKED":null;
  const status=ownUser?(natural||(legacy&&legacy[1]===token?legacy[2]:null)):null;
  const replyLines=answer.split(/\r?\n/).filter(l=>l.trim());
  const candidateMemory=ownUser&&status?replyLines.at(-2)?.trim()||"":"";
  const memoryLine=candidateMemory.startsWith("Memory: ")&&candidateMemory.length<=1200?candidateMemory:"";
  const context=answer.replace(/(?:^|\n)GCR_LOOP [a-f0-9-]{36} (?:CONTINUE|DONE|HUMAN_TEST|BLOCKED)\s*$/,"").trim().slice(-1800);
  const replyReason=!root?"multiple-transcripts":!last?"no-visible-messages":last.role!=="assistant"?"last-message-is-user":!answer?"empty-assistant-body":null;
  return {signature:fingerprint(userText)+"|"+fingerprint(answer),role:last?.role||null,hasReply:Boolean(answer),replyComplete,replyReason,userPresent:Boolean(userText),userEvidence,ownUser,status,context,memoryLine,nextAction:ownUser?next?.[1]||null:null,dependency:ownUser?wait?.[1]||null:null,generating,approval,interrupted:Boolean(interrupted),draft,editors};
 }
 const state=snapshot();
 const publicState=({editors,...rest})=>rest;
 if(mode==="observe")return publicState(state);
 if(!["send","sendExisting"].includes(mode)||state.signature!==expected||state.role!=="assistant"||!state.hasReply||state.generating||state.approval||state.interrupted||(mode==="send"&&state.draft)||state.editors.length!==1)return {error:"Conversation is not ready or has changed. Nothing sent.",notClicked:true};
 const clarification=typeof prompt==="string"&&prompt.includes("Do not perform any new work in this clarification.");
 if(clarification&&!state.replyComplete&&!state.status)return {error:"Reply completion is no longer confirmed. Nothing sent.",notClicked:true};
 const editor=state.editors[0];
 // The generated request is inserted once. Rich-text editors may represent
 // line breaks as blocks or nonbreaking spaces; compare normalized text.
 const norm=v=>String(v??"").replace(/[\u00a0\r\n\t ]+/g," ").trim();
 const matches=el=>[el.value,el.innerText,el.textContent].some(v=>typeof v==="string"&&norm(v)===norm(prompt));
 const eligibleButton=b=>visible(b)&&!b.disabled&&b.getAttribute("aria-disabled")!=="true"&&!b.closest('article,pre,[data-message-author-role],[data-turn],[role="dialog"]');
 const known=b=>b.id==="composer-submit-button"||b.getAttribute("data-testid")==="send-button";
 const named=b=>/^(send|send message|send prompt|submit prompt)$/i.test(b.getAttribute("aria-label")||b.getAttribute("title")||"");
 const selectSend=el=>{
  const scope=el.closest("form")||el.closest('[data-testid="composer"]');
  const scoped=scope?[...scope.querySelectorAll("button")].filter(eligibleButton):[];
  // Prefer explicitly identified Send controls in the actual composer.
  // Never use a generic submit button or a historical message's controls.
  for(const group of [scoped.filter(known),scoped.filter(named)]){
   if(group.length)return group.length===1?group[0]:null;
  }
  const global=[...document.querySelectorAll("button")].filter(b=>eligibleButton(b)&&known(b));
  if(global.length===1)return global[0];
  // Older layouts may expose a named Send outside the form.
  if(!scope&&!global.length){
   const fallback=[...document.querySelectorAll("button")].filter(b=>eligibleButton(b)&&named(b));
   if(fallback.length===1)return fallback[0];
  }
  return null;
 };
 if(mode==="sendExisting"){
  if(!matches(editor))return {error:"The existing draft is not the verified Auto Run prompt. Nothing sent.",notClicked:true};
 }else{
  editor.focus();document.execCommand("insertText",false,prompt);
 }
 let reason="Send button not enabled yet.";
 for(let i=0;i<40;i++){
  await new Promise(r=>setTimeout(r,i===0?1000:300));
  if(!same())return {error:"Conversation changed; check the draft."};
  const fresh=snapshot();
  if(fresh.signature!==expected||fresh.generating||fresh.approval||fresh.interrupted||(clarification&&!fresh.replyComplete&&!fresh.status))return {error:"Conversation changed; check the draft."};
  if(fresh.editors.length!==1){reason="Composer not uniquely available after insertion.";continue;}
  const el=fresh.editors[0];
  if(!matches(el)){reason="Inserted prompt could not be verified.";continue;}
  const send=selectSend(el);
  if(!send){reason="Composer Send button not enabled or not uniquely identified.";continue;}
  // One verified click only. Receipt is checked by the state machine.
  send.click();return {clicked:true};
 }
 return {error:reason+" Draft left intact. Stop and restart Auto Run to retry its verified draft.",notClicked:true};
}
async function projectLoopObserve(s,mode="observe",token=s.token,prompt="",expected=""){
 const tab=await chrome.tabs.get(s.tabId);
 if(chatFixUrl(tab.url)!==s.url)throw Error("The project conversation was closed or changed.");
 const result=await chrome.scripting.executeScript({target:{tabId:s.tabId},func:projectLoopPage,args:[s.url,mode,token,prompt,expected]});
 if(!result[0]?.result)throw Error("Could not inspect the project conversation.");
 return result[0].result;
}
// An explicit restart can reuse the exact unsent draft from an earlier
// confirmed no-click result. Unknown receipts and human drafts are never retried.
async function projectLoopSubmit(s,token,prompt,signature,existing=false){
 const latest=await projectLoopRead();
 if(latest?.id!==s.id||latest.phase!=="submitting"||latest.token!==token)return;
 const sent=await projectLoopObserve(latest,existing?"sendExisting":"send",token,prompt,signature);
 if(!sent.clicked){
  await projectLoopPatch(s.id,{phase:"paused",retryableDraft:sent.notClicked===true,message:String(sent.error||"Unconfirmed submission. Check the conversation.").slice(0,300)});
  return;
 }
 await projectLoopPatch(s.id,{sentAt:Date.now(),pendingDraft:null,retryableDraft:false,message:"Step submitted. Waiting for the conversation to acknowledge it…"});
}
// Process new evidence before sending another prompt in the pinned chat.
async function projectLoopTick(){
 if(projectLoopBusy)return;
 projectLoopBusy=true;
 let s;
 try{
  s=await projectLoopRead();if(!projectLoopActive(s))return;
  const snap=await projectLoopObserve(s);
  if(snap.error)throw Error(snap.error);
  if(snap.interrupted&&!snap.generating){await projectLoopPatch(s.id,{phase:"paused",message:"ChatGPT was stopped. Resume the response manually, then start Auto Run again."});return;}
  if(snap.approval){await projectLoopPatch(s.id,{phase:"paused",message:"Human approval is required. Check the conversation."});return;}
  if(Date.now()-s.progressAt>PROJECT_LOOP_TIMEOUT)throw Error("No completed step within 30 minutes. Check the conversation before restarting.");
  if(s.phase==="preparing"){
   if(snap.generating){
    if(s.message!=="Waiting for ChatGPT to finish its current reply…")await projectLoopPatch(s.id,{message:"Waiting for ChatGPT to finish its current reply…"});
    return;
   }
   if(snap.draft){
    const pending=s.pendingDraft;
    if(!s.retryableDraft||!pending?.prompt||pending.signature!==snap.signature){
     await projectLoopPatch(s.id,{phase:"paused",message:"An existing draft is blocking Auto Run. Clear the composer once, then start Auto Run again. Nothing was overwritten."});
     return;
    }
    if(!snap.hasReply||snap.role!=="assistant"){await projectLoopPatch(s.id,{phase:"paused",message:"The conversation changed. Clear the old draft before starting again."});return;}
    const intent=await projectLoopPatch(s.id,{phase:"submitting",token:pending.token,sentAt:Date.now(),retryableDraft:false,progressAt:Date.now(),message:"Sending the verified existing Auto Run draft…"});
    if(intent?.id===s.id&&intent.phase==="submitting")await projectLoopSubmit(intent,pending.token,pending.prompt,pending.signature,true);
    return;
   }
   if(!snap.hasReply||snap.role!=="assistant"){
    const detail=({"multiple-transcripts":"Multiple visible conversation regions detected.","no-visible-messages":"No rendered messages detected.","last-message-is-user":"The last visible message is a user request.","empty-assistant-body":"The assistant reply has no readable text."})[snap.replyReason];
    const message="Waiting for a completed project reply to appear…"+(detail?" "+detail:"");
    if(s.message!==message)await projectLoopPatch(s.id,{message});
    return;
   }
   // A discarded previous draft is no longer eligible for recovery.
   if(s.pendingDraft)await projectLoopPatch(s.id,{pendingDraft:null,retryableDraft:false});
   await projectLoopPrepare(s);return;
  }
  if(s.phase==="submitting"){
   // The durable intent precedes the click. Never retry a lost receipt.
   if(snap.ownUser){await projectLoopPatch(s.id,{phase:"waiting",pendingDraft:null,retryableDraft:false,seenUser:true,stable:null,progressAt:Date.now(),message:"Waiting for ChatGPT to finish this step…"});return;}
   if(Date.now()-s.sentAt>20000)throw Error("Submission could not be confirmed. Check the chat before restarting.");
   return;
  }
  if(s.phase==="waiting"&&!snap.ownUser){
   if(snap.userPresent===false||snap.generating){
    if(s.missingSince&&Date.now()-s.missingSince>30000)throw Error("Could not identify the latest request. Check the conversation before restarting.");
    if(!s.missingSince||s.stable)await projectLoopPatch(s.id,{missingSince:s.missingSince||Date.now(),stable:null,message:"Waiting for the latest message to become visible…"});
    return;
   }
   throw Error("The conversation received a different user message. Auto Run paused.");
  }
  if(s.missingSince)await projectLoopPatch(s.id,{missingSince:null});
  if(snap.generating||!snap.hasReply||snap.role!=="assistant"){if(s.stable)await projectLoopPatch(s.id,{stable:null});return;}
  if(snap.draft)throw Error("There is an unsent draft. Auto Run did not overwrite it.");
  if(s.phase==="waiting"&&!snap.status&&!snap.replyComplete){
   const message="Waiting for the completed reply controls or final project status…";
   if(s.stable||s.message!==message)await projectLoopPatch(s.id,{stable:null,message});
   return;
  }
  // Require two observations separated in time, not merely absence of Stop.
  if(!s.stable||s.stable.signature!==snap.signature){await projectLoopPatch(s.id,{stable:{signature:snap.signature,at:Date.now()}});return;}
  if(Date.now()-s.stable.at<4000)return;
  const projectState=await projectStateCapture(s,snap);
  let recovery=false,dependency="",avoid="",repeat=null,waitCount=0;
  if(s.phase==="waiting"){
   await projectMemorySave(s,snap);
   const terminal=projectLoopTerminal(snap.status);
   if(terminal){await projectLoopPatch(s.id,{phase:snap.status==="DONE"?"done":"paused",steps:s.steps+1,message:terminal});return;}
   const next=snap.nextAction||projectLoopAction(snap.context);
   const pending=snap.status==="WAIT"?(snap.dependency||projectLoopAction(snap.context,"Wait")):snap.status==="CONTINUE"&&projectLoopPendingPoll(next,snap.context)?next:"";
   if(pending){
    // Persist the cooldown per response token. Side-panel polls and worker
    // restarts cannot shorten it or enqueue duplicate status checks.
    const wait=s.dependencyWait;
    if(wait?.token!==s.token){
     const count=(s.waitCount||0)+1;
     if(count>3){await projectLoopPatch(s.id,{phase:"paused",message:"External dependency still pending after three delayed checks. Resume Auto Run when it is available."});return;}
     const delay=120000*Math.pow(2,count-1);
     await projectLoopPatch(s.id,{dependencyWait:{token:s.token,until:Date.now()+delay,description:pending},waitCount:count,message:"Waiting "+(delay/60000)+" minutes before checking: "+pending.slice(0,140)});
     return;
    }
    if(Date.now()<wait.until)return;
    dependency=wait.description;waitCount=s.waitCount||1;
   }else if(snap.status==="CONTINUE"&&next){
    const key=projectLoopActionKey(next),noProgress=/^\s*(?:\*\*)?Progress:\s*(?:\*\*)?\s*(?:None|No (?:new |meaningful )?progress)[.!]?\s*(?:\*\*)?\s*$/im.test(snap.context||"");
    const previous=s.repeatedAction;
    const sameReply=previous?.reply===projectLoopActionKey(snap.context);
    const count=previous?.key===key&&(noProgress||sameReply)?previous.count+1:1;
    repeat={key,count,reply:projectLoopActionKey(snap.context).slice(0,1800)};
    if(count>=4){await projectLoopPatch(s.id,{phase:"paused",message:"Repeated unfinished action without new progress. Review the blocker before resuming."});return;}
    if(count>=3)avoid=next;
   }
   if(snap.status!=="CONTINUE"&&snap.status!=="WAIT"){
    if(s.recovering)throw Error("ChatGPT did not clarify whether work remains. Review the response before restarting.");
    // Wait longer for replies with no final status, then ask once for a
    // classification only. Never assume an ambiguous response authorizes work.
    if(Date.now()-s.stable.at<15000)return;
    recovery=true;
   }
  }
  // Keep the existing correction handoff from colliding with this loop.
  if(typeof chatFixBusy!=="undefined"&&chatFixBusy)return;
  // Read only a report already saved for this exact conversation. The
  // independent analysis scheduler continues to handle code analysis.
  const analysis=await projectLoopContext(s.url);
  const memory=recovery?{enabled:false}:await projectMemoryRead(s);
  const context=memory.projectCheckpoint?memory:analysis;
  const token=crypto.randomUUID(),prompt=projectLoopPrompt(token,s.steps+(s.phase==="waiting"&&!recovery?2:1),snap.context,recovery,context,{dependency,avoid,projectState,memoryEnabled:memory.enabled});
  const intent=await projectLoopPatch(s.id,{phase:"submitting",project:null,token,memoryEnabled:memory.enabled,pendingDraft:{token,prompt,signature:snap.signature},retryableDraft:false,sentAt:Date.now(),stable:null,progressAt:Date.now(),steps:s.steps+(s.phase==="waiting"&&!recovery?1:0),recovering:recovery,missingSince:null,repeatedAction:repeat,dependencyWait:null,waitCount,message:recovery?"Clarifying the next step…":"Submitting the next project step…"});
  if(intent?.id!==s.id||intent.phase!=="submitting"||intent.token!==token)return;
  await projectLoopSubmit(intent,token,prompt,snap.signature);
 }catch(e){if(s)await projectLoopPatch(s.id,{phase:"paused",message:String(e?.message||"Auto Run paused.").slice(0,300)});}
 finally{projectLoopBusy=false;}
}
async function handleProjectLoop(message,sender){
 if(sender.tab||sender.url!==chrome.runtime.getURL("sidepanel.html"))return {ok:false,error:"Open the extension side panel."};
 if(message.type==="projectLoopRead"){
  void projectLoopTick();return {ok:true,state:await projectLoopRead()};
 }
 if(message.type==="projectLoopStop"){
  const state=await projectLoopUpdate(s=>projectLoopActive(s)?{...s,phase:"stopped",message:"Stopped. An already submitted step may still finish."}:s);
  return {ok:true,state};
 }
 if(message.type!=="projectLoopStart")return {ok:false,error:"Unsupported project loop request."};
 if(!Number.isInteger(message.tabId))return {ok:false,error:"Open the project conversation first."};
 const tab=await chrome.tabs.get(message.tabId);
 let url=chatFixUrl(tab.url),target=tab;
 if(!url){
  const tabs=(await chatFixTabs()).filter(t=>Number.isInteger(t.id));
  target=chooseChatFixTarget(tabs,"");url=target.url;
 }
 if(projectLoopBusy||(typeof chatFixBusy!=="undefined"&&chatFixBusy))return {ok:false,error:"Previous operation is finishing. Try again."};
 const id=crypto.randomUUID();
 const state=await projectLoopUpdate(s=>{
  if(projectLoopActive(s))return s;
  const retry=s?.phase==="paused"&&s.url===url&&s.tabId===target.id&&s.retryableDraft===true&&s.pendingDraft;
  return {id,tabId:target.id,url,project:retry?s.project:null,phase:"preparing",steps:retry?s.steps:0,token:null,stable:null,progressAt:Date.now(),pendingDraft:retry?s.pendingDraft:null,retryableDraft:Boolean(retry),recovering:retry?Boolean(s.recovering):false,memoryEnabled:retry?Boolean(s.memoryEnabled):false,repeatedAction:retry?s.repeatedAction:null,waitCount:retry?s.waitCount||0:0,dependencyWait:null,message:"Checking the conversation and composer…"};
 });
 if(state.id!==id)return {ok:false,error:"Auto Run is already active."};
 await chrome.alarms.create(PROJECT_LOOP_ALARM,{delayInMinutes:0.5,periodInMinutes:0.5});
 void projectLoopTick();
 return {ok:true,state};
}
if(chrome.alarms?.onAlarm)chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name===PROJECT_LOOP_ALARM)void projectLoopTick();});
