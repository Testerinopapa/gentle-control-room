"use strict";
// User-started, conversation-pinned continuation loop. No arbitrary instructions
// arrive from the page; the only automatic message is the fixed project prompt.
const PROJECT_LOOP_KEY="gcrProjectLoopV1",PROJECT_LOOP_ALARM="gcrProjectLoopV1";
const PROJECT_LOOP_TIMEOUT=30*60*1000;
let projectLoopBusy=false,projectLoopWrites=Promise.resolve();
const projectLoopActive=s=>s&&["ready","submitting","waiting"].includes(s.phase);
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
function projectLoopPrompt(token){
 return "Continue the current project in this conversation. Work on the next necessary unfinished step within the already authorized scope; inspect current code and evidence, preserve existing functionality, run available automated checks, and report what actually changed. Write the visible reply for a nontechnical project owner: use two to four short sentences in plain English describing what improved, what was verified, and what happens next. Omit code snippets, file paths, commit IDs, implementation details, test logs, technical jargon, tables and routine diagnostic details unless essential for a human action. Be honest about unverified work. If human action is needed, give only the specific steps needed to proceed. Keep all technical work and checks intact; these instructions change the reply style only. Do not expand scope, repeat completed work, assume tests passed, bypass approvals, or perform an action requiring new authorization. If the next step requires human testing, manual input, approval, or an external action you cannot perform, stop and explain exactly what the human needs to do. If the original project goal is complete, stop and summarize verification. Otherwise complete one meaningful actionable step and identify the next. End your reply with exactly one standalone status line (replace STATUS with CONTINUE, DONE, HUMAN_TEST, or BLOCKED): GCR_LOOP "+token+" STATUS. Use CONTINUE only if another concrete authorized action can be performed without human input. Request ID: "+token;
}
function projectLoopTerminal(status){
 return {DONE:"Project reported complete. Review the final verification.",HUMAN_TEST:"Paused: human testing, input or approval is needed. See the conversation.",BLOCKED:"Paused: ChatGPT reported a blocker. See the conversation."}[status]||null;
}
// Isolated-world function. Never reads another conversation or clicks approval
// buttons. Only Send for the exact fixed prompt, with an unchanged turn boundary.
async function projectLoopPage(url,mode,token,prompt,expected){
 const same=()=>location.origin+location.pathname.replace(/\/$/,"")===url;
 if(!same())return {error:"Conversation changed."};
 const visible=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(el).visibility!=="hidden";};
 const read=el=>String(el?.value??el?.innerText??el?.textContent??"").trim();
 const fingerprint=s=>{let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return s.length+":"+(h>>>0);};
 const roleSelectors={
  user:'[data-message-author-role="user"],article[data-turn="user"],[data-content-search-unit-key$=":user"],[data-chatgpt-search-unit-key$=":user"],[data-markdown-text-tone="user-message"],[data-user-message-bubble="true"]',
  assistant:'[data-message-author-role="assistant"],article[data-turn="assistant"],[data-content-search-unit-key$=":assistant"],[data-chatgpt-search-unit-key$=":assistant"],[data-markdown-text-tone="assistant-message"]'
 };
 function snapshot(){
  const all=Object.entries(roleSelectors).flatMap(([role,selector])=>[...document.querySelectorAll(selector)].filter(visible).map(el=>({role,el})));
  const turns=all.filter(n=>!all.some(other=>other!==n&&other.role===n.role&&other.el!==n.el&&n.el.contains(other.el)));
  turns.sort((a,b)=>a.el.compareDocumentPosition(b.el)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
  const last=turns.at(-1),user=turns.filter(t=>t.role==="user").at(-1);
  const userText=read(user?.el),answer=last?.role==="assistant"?read(last.el):"";
  const generating=[...document.querySelectorAll('[data-testid="stop-button"],[data-testid="stop-generating-button"],button[aria-label="Stop generating"],button[aria-label="Stop streaming"],[data-is-streaming="true"]')].some(visible);
  const approval=[...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')].some(visible)||
   [...document.querySelectorAll("button")].some(b=>visible(b)&&!b.disabled&&/^(allow|allow once|approve|confirm|authorize|grant access|always allow)$/i.test((b.getAttribute("aria-label")||read(b)).trim()));
  const editors=[...document.querySelectorAll('[contenteditable="true"],textarea')].filter(el=>visible(el)&&!el.closest('article,pre,[data-message-author-role]')&&!el.disabled&&!el.readOnly);
  const draft=editors.some(el=>read(el));
  const lastLine=answer.split(/\r?\n/).filter(l=>l.trim()).at(-1)?.trim()||"";
  const match=/^GCR_LOOP ([a-f0-9-]{36}) (CONTINUE|DONE|HUMAN_TEST|BLOCKED)$/.exec(lastLine);
  return {signature:fingerprint(userText)+"|"+fingerprint(answer),role:last?.role||null,hasReply:Boolean(answer),ownUser:Boolean(token&&userText.includes("Request ID: "+token)),status:match&&match[1]===token?match[2]:null,generating,approval,draft,editors};
 }
 const state=snapshot();
 const publicState=({editors,...rest})=>rest;
 if(mode==="observe")return publicState(state);
 if(mode!=="send"||state.signature!==expected||state.role!=="assistant"||!state.hasReply||state.generating||state.approval||state.draft||state.editors.length!==1)return {error:"Conversation is not ready or has changed. Nothing sent."};
 const editor=state.editors[0];editor.focus();document.execCommand("insertText",false,prompt);
 const norm=v=>String(v??"").replace(/\u00a0/g," ").replace(/\r\n/g,"\n").trim();
 for(let i=0;i<20;i++){
  await new Promise(r=>setTimeout(r,i===0?800:250));
  if(!same())return {error:"Conversation changed; check the draft."};
  const fresh=snapshot();
  if(fresh.signature!==expected||fresh.generating||fresh.approval||fresh.editors.length!==1)return {error:"Conversation changed; check the draft."};
  const el=fresh.editors[0];
  if(![el.value,el.innerText,el.textContent].some(v=>typeof v==="string"&&norm(v)===norm(prompt)))return {error:"Continuation draft could not be verified. Check the conversation."};
  const buttons=[...document.querySelectorAll("button")].filter(b=>visible(b)&&!b.disabled&&b.getAttribute("aria-disabled")!=="true");
  const named=buttons.filter(b=>/^(send|send message|send prompt|submit prompt)$/i.test(b.getAttribute("aria-label")||b.getAttribute("title")||""));
  const send=named.length?named:buttons.filter(b=>b.getAttribute("data-testid")==="send-button");
  if(send.length===1){send[0].click();return {clicked:true};}
 }
 return {error:"Send was not uniquely available. Check the draft; no automatic retry."};
}
async function projectLoopObserve(s,mode="observe",token=s.token,prompt="",expected=""){
 const tab=await chrome.tabs.get(s.tabId);
 if(chatFixUrl(tab.url)!==s.url)throw Error("The project conversation was closed or changed.");
 const result=await chrome.scripting.executeScript({target:{tabId:s.tabId},func:projectLoopPage,args:[s.url,mode,token,prompt,expected]});
 if(!result[0]?.result)throw Error("Could not inspect the project conversation.");
 return result[0].result;
}
async function projectLoopTick(){
 if(projectLoopBusy)return;
 projectLoopBusy=true;
 let s;
 try{
  s=await projectLoopRead();if(!projectLoopActive(s))return;
  const snap=await projectLoopObserve(s);
  if(snap.error)throw Error(snap.error);
  if(snap.approval){await projectLoopPatch(s.id,{phase:"paused",message:"Human approval is required. Check the conversation."});return;}
  if(Date.now()-s.progressAt>PROJECT_LOOP_TIMEOUT)throw Error("No completed step within 30 minutes. Check the conversation before restarting.");
  if(s.phase==="submitting"){
   // The durable intent precedes the click. Never retry a lost receipt.
   if(snap.ownUser){await projectLoopPatch(s.id,{phase:"waiting",seenUser:true,stable:null,progressAt:Date.now(),message:"Waiting for ChatGPT to finish this step…"});return;}
   if(Date.now()-s.sentAt>20000)throw Error("Submission could not be confirmed. Check the chat before restarting.");
   return;
  }
  if(s.phase==="waiting"&&!snap.ownUser)throw Error("The conversation received a different user message. Auto Run paused.");
  if(snap.generating||!snap.hasReply||snap.role!=="assistant"){if(s.stable)await projectLoopPatch(s.id,{stable:null});return;}
  if(snap.draft)throw Error("There is an unsent draft. Auto Run did not overwrite it.");
  // Require two observations separated in time, not merely absence of Stop.
  if(!s.stable||s.stable.signature!==snap.signature){await projectLoopPatch(s.id,{stable:{signature:snap.signature,at:Date.now()}});return;}
  if(Date.now()-s.stable.at<4000)return;
  if(s.phase==="waiting"){
   const terminal=projectLoopTerminal(snap.status);
   if(terminal){await projectLoopPatch(s.id,{phase:snap.status==="DONE"?"done":"paused",steps:s.steps+1,message:terminal});return;}
   if(snap.status!=="CONTINUE")throw Error("ChatGPT did not return an explicit continuation status. Review the response before restarting.");
  }
  // Keep the existing correction handoff from colliding with this loop.
  if(typeof chatFixBusy!=="undefined"&&chatFixBusy)return;
  const token=crypto.randomUUID(),prompt=projectLoopPrompt(token);
  const intent=await projectLoopPatch(s.id,{phase:"submitting",token,sentAt:Date.now(),stable:null,progressAt:Date.now(),steps:s.steps+(s.phase==="waiting"?1:0),message:"Submitting the next project step…"});
  if(intent?.id!==s.id||intent.phase!=="submitting"||intent.token!==token)return;
  const latest=await projectLoopRead();if(latest?.id!==s.id||latest.phase!=="submitting"||latest.token!==token)return;
  const sent=await projectLoopObserve(intent,"send",token,prompt,snap.signature);
  if(!sent.clicked)throw Error(sent.error||"Unconfirmed submission. Check the conversation.");
  // Wait for the exact user marker on the next tick, never send twice.
  await projectLoopPatch(s.id,{message:"Step submitted. Waiting for the conversation to acknowledge it…"});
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
 const state=await projectLoopUpdate(s=>projectLoopActive(s)?s:{id,tabId:target.id,url,phase:"ready",steps:0,token:null,stable:null,progressAt:Date.now(),message:"Waiting for the open conversation to be ready…"});
 if(state.id!==id)return {ok:false,error:"Auto Run is already active."};
 await chrome.alarms.create(PROJECT_LOOP_ALARM,{delayInMinutes:1,periodInMinutes:1});
 void projectLoopTick();
 return {ok:true,state};
}
if(chrome.alarms?.onAlarm)chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name===PROJECT_LOOP_ALARM)void projectLoopTick();});
