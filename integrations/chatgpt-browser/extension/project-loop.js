"use strict";
// User-started, conversation-pinned continuation loop. The only automatic
// message is "proceed". Old sessions pause rather than submit legacy prompts.
const PROJECT_LOOP_KEY="gcrProjectLoopV1",PROJECT_LOOP_ALARM="gcrProjectLoopV1";
const PROJECT_LOOP_TIMEOUT=30*60*1000;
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

function projectLoopAction(text,kind="Next"){
 const lines=String(text||"").trim().split(/\r?\n/);
 const line=(lines.at(-1)||"").trim().replace(/^(?:[-*]\s+|\d+\.\s+)/,"").replace(/^\*\*(.*?)\*\*$/,"$1").replace(/^\*\*(Next|Wait):\*\*/i,"$1:").replace(/^__(Next|Wait):__/i,"$1:");
 const match=new RegExp("^"+kind+":\\s+(.{3,500})$","i").exec(line);
 return match?.[1]?.trim()||"";
}
const projectLoopActionKey=text=>String(text||"").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();
// Simple Auto Run makes a conservative decision on the latest finished reply.
// It never invents an action, asks the model to classify itself, or grants
// approval on the user's behalf. Unclear recommendations stop the run.
function projectLoopDecision(snap){
 const text=String(snap.replyText||snap.context||"").trim();
 const last=(text.split(/\r?\n/).filter(l=>l.trim()).at(-1)||"").replace(/[*_]/g,"").trim();
 if(/^(?:Project complete\.?|All (?:requested )?(?:work|tasks) (?:is|are) complete\.?)$/i.test(last))return "done";
 if(!text||snap.replyTruncated||snap.userTextTruncated||snap.approval||snap.interrupted||
    /^(?:[-*]\s*)?(?:Human (?:testing|input|approval|intervention) needed|Human needed before continuing|Blocked|Wait:)/im.test(text.replace(/[*_]/g,""))||
    /\b(?:do not|don't|must not)\s+(?:edit|change|proceed|continue|modify|deploy|commit|push)\b/i.test(String(snap.latestUserText||""))||
    /\b(?:before (?:we|I|you) (?:can )?(?:continue|proceed)|requires? (?:your|human|user|manual|explicit) (?:approval|confirmation|input|testing|action|permission)|(?:need|await|waiting for|obtain|request) (?:your|user|human|explicit) (?:approval|confirmation|permission|input)|(?:you (?:need to|must)|please) (?:approve|confirm|authorize|provide|upload|enter|sign in|log in|test|run|install|reload|restart|choose|select|click)|(?:cannot|can't|unable to) (?:continue|proceed)|(?:pending|awaiting) (?:approval|confirmation)|(?:which|what) .{0,100}\b(?:should|do) (?:we|I) (?:use|choose|select))\b/i.test(text))return "human";
 // A concrete next action or explicit invitation to continue is enough;
 // generic status reports and unresolved questions are not.
 if(/\b(?:if you approve|if you authorize|your approval|your permission|approval is (?:required|needed)|confirm (?:that )?you (?:approve|authorize)|select (?:one|an option)|choose (?:one|an option)|which option)\b/i.test(text))return "human";
 if(/\b(?:say|type|reply(?: with)?)\s+["“']?proceed\b/i.test(text))return "proceed";
 if(/\?\s*$/.test(last)&&!/\b(?:shall|should|can|would you like me to|do you want me to)\s+(?:I\s+)?(?:proceed|continue)\b/i.test(last))return "human";
 const next=projectLoopAction(text)||(/^(?:[-*]\s*)?(?:next(?: step)?|(?:the )?next (?:step|action|implementation|improvement) (?:is|would be)|we (?:need|have) to|we should|I recommend|I would)\s*:?\s*(.+)$/im.exec(text.replace(/[*_]/g,""))?.[1]||"");
 // A task may implement permission checks, human-intervention detection,
 // stop buttons, or wait behavior. These nouns are not requests for input.
 // Stop on actions that actually delegate a decision or task to the user.
 if(next&&/^(?:please\s+)?(?:approve\b|authorize\b|wait\b|stop\b|pause\b|obtain\s+(?:(?:user|human|your|explicit)\s+)?(?:approval|permission|confirmation)\b|(?:ask|have|request)\s+(?:the\s+)?user\b|(?:human|manual)\s+(?:testing|input|action|approval)\b|no\s+(?:further|additional)\s+(?:work|action)\b)/i.test(next.trim()))return "human";
 if(next||/\b(?:shall I|should I|can I|would you like me to|do you want me to)\s+(?:proceed|continue)\b/i.test(last))return "proceed";
 return "human";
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
 // The message body is distinct from the outer turn, which may contain UI
 // controls, feedback, or a "You stopped / Resume" footer.
 const bodyText=(turn,role)=>{
  if(!turn)return "";
  const selector='[data-message-author-role="'+role+'"]';
  const bodies=turn.matches(selector)?[turn]:[...turn.querySelectorAll(selector)].filter(rendered);
  const body=bodies.at(-1)||turn;
  const markdown=[...body.querySelectorAll('.markdown,[data-markdown-text-tone="'+role+'-message"],[data-markdown-text-style="'+role+'-message"]')].filter(rendered);
  const text=role==="user"?read(body):markdown.length?markdown.filter(el=>!markdown.some(parent=>parent!==el&&parent.contains(el))).map(read).filter(Boolean).join("\n"):read(body);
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
  const messageId=turn=>{
   const el=turn?.el;
   const candidate=el?.getAttribute?.("data-message-id")||el?.closest?.("[data-message-id]")?.getAttribute("data-message-id")||el?.querySelector?.('[data-message-id][data-message-author-role="'+turn.role+'"]')?.getAttribute("data-message-id")||el?.getAttribute?.("data-chatgpt-search-message-ids")||"";
   return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(candidate)?candidate.toLowerCase():null;
  };
  const previousAssistant=user?turns.slice(0,turns.indexOf(user)).filter(t=>t.role==="assistant").at(-1):null;
  const assistantBoundary=turn=>turn?messageId(turn)||fingerprint(bodyText(turn.el,"assistant")):null;
  const priorAssistantBoundary=assistantBoundary(previousAssistant);
  const userMessageId=messageId(user);
  const turnKey=user?.el?.getAttribute?.("data-content-search-unit-key")||user?.el?.getAttribute?.("data-chatgpt-search-unit-key")||user?.el?.getAttribute?.("data-turn-key");
  const userBoundary=user?userMessageId||(turnKey?"turn:"+turnKey:(priorAssistantBoundary||"first")+"|"+fingerprint(userText)):null;
  const latestAssistantBoundary=last?.role==="assistant"?assistantBoundary(last):null;
  // Interim commentary can remain unchanged during a long tool call.
  // Require a turn-local completion control before clarifying a reply
  // that has no explicit final project status.
  const replyTurn=last?.role==="assistant"?(last.el.closest?.('article[data-testid^="conversation-turn-"],article[data-turn="assistant"],[data-turn-key]')||last.el):null;
  const completionSelector='[data-testid="copy-turn-action-button"],[data-testid="good-response-turn-action-button"],[data-testid="bad-response-turn-action-button"],[data-testid="regenerate-turn-action-button"],button[aria-label="Copy response"],button[aria-label="Good response"],button[aria-label="Bad response"],button[aria-label="Regenerate response"],button[aria-label="Try again"]';
  const replyComplete=Boolean(replyTurn&&[...replyTurn.querySelectorAll(completionSelector)].some(el=>visible(el)&&!el.disabled&&el.getAttribute("aria-disabled")!=="true"));
  const generating=[...document.querySelectorAll('[data-testid="stop-button"],[data-testid="stop-generating-button"],button[aria-label="Stop generating"],button[aria-label="Stop streaming"],[data-is-streaming="true"]')].some(rendered);
  const approval=[...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')].some(visible)||
   [...document.querySelectorAll("button")].some(b=>visible(b)&&!b.disabled&&/^(allow|allow once|approve|confirm|authorize|grant access|always allow)$/i.test((b.getAttribute("aria-label")||read(b)).trim()));
  const interrupted=last?.role==="assistant"&&[...last.el.querySelectorAll('button,[role="button"]')].some(b=>visible(b)&&!b.disabled&&/^(resume|resume response|continue generating)$/i.test((b.getAttribute("aria-label")||read(b)).trim()));
  const candidates=[...document.querySelectorAll('[contenteditable="true"],textarea')].filter(el=>visible(el)&&!el.closest('article,pre,[data-message-author-role],[data-turn],[data-content-search-unit-key],[data-chatgpt-search-unit-key]')&&!el.disabled&&!el.readOnly);
  const preferred=candidates.filter(el=>el.id==="prompt-textarea"||el.getAttribute("data-testid")==="prompt-textarea");
  const editors=preferred.length?preferred:candidates;
  const draft=editors.some(el=>read(el));
  const composerReady=editors.length===1&&!generating&&!approval&&!interrupted;
  const replyReason=!root?"multiple-transcripts":!last?"no-visible-messages":last.role!=="assistant"?"last-message-is-user":!answer?"empty-assistant-body":null;
  return {signature:fingerprint(userText)+"|"+fingerprint(answer),role:last?.role||null,hasReply:Boolean(answer),replyComplete,composerReady,replyReason,latestUserText:userText.slice(0,4000),userTextTruncated:userText.length>4000,replyText:answer.slice(0,24000),replyTruncated:answer.length>24000,userBoundary,userMessageId,priorAssistantBoundary,latestAssistantBoundary,assistantMessageId:messageId(last?.role==="assistant"?last:null),generating,approval,interrupted:Boolean(interrupted),draft,editors};
 }
 const state=snapshot();
 const publicState=({editors,...rest})=>rest;
 if(mode==="observe")return publicState(state);
 if(mode!=="send"||prompt!=="proceed"||state.signature!==expected||state.role!=="assistant"||!state.hasReply||state.generating||state.approval||state.interrupted||state.draft||state.editors.length!==1)return {error:"Conversation is not ready or has changed. Nothing sent.",notClicked:true};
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
 editor.focus();document.execCommand("insertText",false,prompt);
 let reason="Send button not enabled yet.";
 for(let i=0;i<40;i++){
  await new Promise(r=>setTimeout(r,i===0?1000:300));
  if(!same())return {error:"Conversation changed; check the draft."};
  const fresh=snapshot();
  if(fresh.signature!==expected||fresh.generating||fresh.approval||fresh.interrupted||!fresh.composerReady)return {error:"Conversation changed; check the draft."};
  if(fresh.editors.length!==1){reason="Composer not uniquely available after insertion.";continue;}
  const el=fresh.editors[0];
  if(!matches(el)){reason="Inserted prompt could not be verified.";continue;}
  const send=selectSend(el);
  if(!send){reason="Composer Send button not enabled or not uniquely identified.";continue;}
  // One verified click only. Receipt is checked by the state machine.
  send.click();return {clicked:true};
 }
 return {error:reason+" Draft left intact. Clear it before restarting Auto Run.",notClicked:true};
}
async function projectLoopObserve(s,mode="observe",token=s.token,prompt="",expected=""){
 const tab=await chrome.tabs.get(s.tabId);
 if(chatFixUrl(tab.url)!==s.url)throw Error("The project conversation was closed or changed.");
 const result=await chrome.scripting.executeScript({target:{tabId:s.tabId},func:projectLoopPage,args:[s.url,mode,token,prompt,expected]});
 if(!result[0]?.result)throw Error("Could not inspect the project conversation.");
 return result[0].result;
}
async function projectLoopSubmit(s,token,prompt,signature){
 const latest=await projectLoopRead();
 if(latest?.id!==s.id||latest.phase!=="submitting"||latest.token!==token)return;
 const sent=await projectLoopObserve(latest,"send",token,prompt,signature);
 if(!sent.clicked){
  await projectLoopPatch(s.id,{phase:"paused",message:"Human needed before continuing. "+String(sent.error||"Unconfirmed submission. Check the conversation.").slice(0,300)});
  return;
 }
 await projectLoopPatch(s.id,{sentAt:Date.now(),message:"Step submitted. Waiting for the conversation to acknowledge it…"});
}
// The plain-text prompt has no request marker. Confirm a new user boundary
// anchored to the specific assistant reply that was observed before Send.
async function projectLoopSimpleTick(s,snap){
 const pause=message=>projectLoopPatch(s.id,{phase:"paused",message:"Human needed before continuing. "+message});
 if(s.phase==="preparing"){
  if(snap.generating||!snap.hasReply||snap.role!=="assistant"){
   const detail=({ "multiple-transcripts":"Multiple visible conversation regions detected.","no-visible-messages":"No rendered messages detected.","last-message-is-user":"The last visible message is a user request.","empty-assistant-body":"The assistant reply has no readable text."})[snap.replyReason];
   const message=snap.generating?"Waiting for ChatGPT to finish its current reply…":"Waiting for the latest assistant reply…"+(detail?" "+detail:"");
   if(s.message!==message)await projectLoopPatch(s.id,{message});
   return;
  }
  if(snap.draft)return pause("Clear the existing draft and restart Auto Run.");
  return projectLoopPatch(s.id,{phase:"ready",stable:null,message:"Reading the latest reply…"});
 }
 if(s.phase==="submitting"){
  if(String(snap.latestUserText||"").trim()==="proceed"&&snap.userBoundary&&snap.userBoundary!==s.beforeUserBoundary&&snap.priorAssistantBoundary===s.beforeAssistantBoundary){
   return projectLoopPatch(s.id,{phase:"waiting",receiptBoundary:snap.userBoundary,receiptMessageId:snap.userMessageId||null,seenUser:true,stable:null,progressAt:Date.now(),message:"Waiting for ChatGPT to finish…"});
  }
  if(Date.now()-s.sentAt>20000)return pause("Submission could not be confirmed. Check the conversation.");
  return;
 }
 if(s.phase==="waiting"&&(snap.userBoundary!==s.receiptBoundary||String(snap.latestUserText||"").trim()!=="proceed")){
  if(!snap.userBoundary||snap.generating){
   if(s.missingSince&&Date.now()-s.missingSince>30000)return pause("The latest request could not be identified.");
   if(!s.missingSince||s.stable)return projectLoopPatch(s.id,{missingSince:s.missingSince||Date.now(),stable:null});
   return;
  }
  return pause("The conversation received a different user message.");
 }
 if(s.missingSince)await projectLoopPatch(s.id,{missingSince:null});
 if(snap.generating||!snap.hasReply||snap.role!=="assistant"){
  const message=snap.generating?"Waiting for ChatGPT to finish…":"Waiting for the latest assistant reply…";
  if(s.stable||s.unconfirmed||s.message!==message)await projectLoopPatch(s.id,{stable:null,unconfirmed:null,message});
  return;
 }
 if(snap.draft)return pause("There is an unsent draft.");
 // Treat the actual composer as the readiness signal. The response must
 // remain unchanged while ChatGPT is idle; Send itself is checked again
 // after inserting the exact word. No special response footer or API call.
 if(snap.composerReady!==true){
  const message="Waiting for the chat composer to become available…";
  if(s.unconfirmed?.signature===snap.signature&&Date.now()-s.unconfirmed.at>=30000)return pause("The chat composer is unavailable. Nothing was sent.");
  if(s.unconfirmed?.signature!==snap.signature||s.stable||s.message!==message)await projectLoopPatch(s.id,{stable:null,unconfirmed:{signature:snap.signature,at:Date.now()},message});
  return;
 }
 const completionMode=snap.replyComplete?"controls":"idle-composer";
 if(!s.stable||s.stable.signature!==snap.signature||s.stable.completionMode!==completionMode)return projectLoopPatch(s.id,{unconfirmed:null,stable:{signature:snap.signature,at:Date.now(),completionMode},message:"Reading latest reply · checking for a next action…"});
 if(Date.now()-s.stable.at<(completionMode==="controls"?4000:15000))return;
 const decision=projectLoopDecision(snap);
 if(decision==="done")return projectLoopPatch(s.id,{phase:"done",message:"Project reported complete."});
 if(decision!=="proceed")return pause("ChatGPT needs input, is blocked, or has not proposed a clear next action. See its latest reply.");
 if(!snap.userBoundary||!snap.latestAssistantBoundary)return pause("The latest conversation turn cannot be identified safely.");
 const replyKey=projectLoopActionKey(snap.replyText||snap.context);
 if(s.lastProceedReply===replyKey)return pause("ChatGPT repeated the same recommendation without a new result.");
 if(typeof chatFixBusy!=="undefined"&&chatFixBusy)return;
 const token=crypto.randomUUID(),prompt="proceed";
 const intent=await projectLoopPatch(s.id,{phase:"submitting",token,seenUser:false,beforeUserBoundary:snap.userBoundary,beforeAssistantBoundary:snap.latestAssistantBoundary,receiptBoundary:null,receiptMessageId:null,lastProceedReply:replyKey,sentAt:Date.now(),stable:null,progressAt:Date.now(),steps:s.steps+1,message:"Proceed"});
 if(intent?.id===s.id&&intent.phase==="submitting"&&intent.token===token)await projectLoopSubmit(intent,token,prompt,snap.signature);
}
// Process new evidence before sending another prompt in the pinned chat.
async function projectLoopTick(){
 if(projectLoopBusy)return;
 projectLoopBusy=true;
 let s;
 try{
  s=await projectLoopRead();if(!projectLoopActive(s))return;
  if(s.mode!=="simple"){await projectLoopPatch(s.id,{phase:"paused",message:"Auto Run was updated. Start a new run to use the proceed-only workflow."});return;}
  const snap=await projectLoopObserve(s);
  if(snap.error)throw Error(snap.error);
  if(snap.interrupted&&!snap.generating){await projectLoopPatch(s.id,{phase:"paused",message:"ChatGPT was stopped. Resume the response manually, then start Auto Run again."});return;}
  if(snap.approval){await projectLoopPatch(s.id,{phase:"paused",message:"Human needed before continuing. Approval is required."});return;}
  if(Date.now()-s.progressAt>PROJECT_LOOP_TIMEOUT)throw Error("No completed step within 30 minutes. Check the conversation before restarting.");
  await projectLoopSimpleTick(s,snap);
 }catch(e){if(s)await projectLoopPatch(s.id,{phase:"paused",message:"Human needed before continuing. "+String(e?.message||"Auto Run paused.").slice(0,300)});}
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
  // Never replay an old generated draft on a new start.
  return {id,tabId:target.id,url,mode:"simple",project:null,phase:"preparing",steps:0,token:null,stable:null,progressAt:Date.now(),message:"Checking the conversation and composer…"};
 });
 if(state.id!==id)return {ok:false,error:"Auto Run is already active."};
 await chrome.alarms.create(PROJECT_LOOP_ALARM,{delayInMinutes:0.5,periodInMinutes:0.5});
 void projectLoopTick();
 return {ok:true,state};
}
if(chrome.alarms?.onAlarm)chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name===PROJECT_LOOP_ALARM)void projectLoopTick();});
