"use strict";
// Automatic while the extension is enabled. Only named ChatGPT conversations
// with explicit assistant commit links are eligible. No transcript is stored here.
const AUTO_PREFIX="gcrAutoAnalyze:";
const AUTO_ALARM="gcr-auto-analyze-v1";
const AUTO_HISTORY="gcrAutoProcessedV2";
const AUTO_HISTORY_LIMIT=50,AUTO_SEEN_LIMIT=160;
const autoChatUrl=url=>{try{const u=new URL(url);return eligible(url)&&/^\/(?:g\/[^/]+\/)?c\/[^/]+\/?$/.test(u.pathname)?u.origin+u.pathname.replace(/\/$/,""):null;}catch{return null;}};
const AUTO_SETTLE=60_000, AUTO_RETRY=5*60_000, AUTO_MAX_ATTEMPTS=2;
const AUTO_HOST="org.gentlecontrolroom.chatgpt";
let analysisRunning=null,manualAnalysisPending=null,autoPolling=false,autoStateQueue=Promise.resolve();
const autoMutate=work=>{const result=autoStateQueue.then(work);autoStateQueue=result.catch(()=>{});return result;};
const autoKey=tabId=>AUTO_PREFIX+tabId;
const autoGet=async tabId=>(await chrome.storage.session.get(autoKey(tabId)))[autoKey(tabId)]||null;
const autoPut=(tabId,state)=>chrome.storage.session.set({[autoKey(tabId)]:state});
async function autoDigest(value){
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
}
async function autoAnalysisKey(url){
 const normalized=autoChatUrl(url);
 const id=normalized&&new URL(normalized).pathname.match(/\/c\/([a-z0-9-]+)$/i)?.[1];
 return id?autoDigest("chatgpt-conversation:"+id):null;
}
async function autoHistory(){
  const data=(await chrome.storage.local.get(AUTO_HISTORY))[AUTO_HISTORY];
  return Array.isArray(data)?data.filter(e=>typeof e?.id==="string"&&Array.isArray(e.seen)).slice(-AUTO_HISTORY_LIMIT):[];
}
async function rememberAuto(state,patch){
  return autoMutate(async()=>{
    const records=await autoHistory();
    const previous=records.find(e=>e.id===state.historyId)||{id:state.historyId,seen:[]};
    const entry={...previous,...patch,id:state.historyId};
    if(patch.seen)entry.seen=[...new Set([...previous.seen,...patch.seen])].slice(-AUTO_SEEN_LIMIT);
    await chrome.storage.local.set({[AUTO_HISTORY]:[...records.filter(e=>e.id!==entry.id),entry].slice(-AUTO_HISTORY_LIMIT)});
    return entry;
  });
}
async function ensureAutoTab(tab){
  const url=autoChatUrl(tab?.url);
  if(!url||!Number.isInteger(tab.id))return null;
  const existing=await autoGet(tab.id);
  const historyId=existing?.url===url&&existing.historyId?existing.historyId:await autoDigest(url);
  return autoMutate(async()=>{
    const current=await autoGet(tab.id);
    const stored=(await autoHistory()).find(e=>e.id===historyId);
    if(current?.url===url&&current.historyId){
      const seen=[...new Set([...(current.seen||[]),...(stored?.seen||[])])].slice(-AUTO_SEEN_LIMIT);
      const sameBatch=Boolean(stored?.batch&&stored.batch===current.batch);
      const next={...current,seen,attempts:sameBatch?Math.max(current.attempts,stored.attempts||0):current.attempts,retryAt:sameBatch?Math.max(current.retryAt,stored.retryAt||0):current.retryAt};
      await autoPut(tab.id,next);return next;
    }
    const next={token:crypto.randomUUID(),url,historyId,seen:stored?.seen||[],batch:stored?.batch||null,attempts:stored?.attempts||0,retryAt:stored?.retryAt||0,candidate:null,since:0,status:"Automatic analysis on · waiting for coding activity."};
    await autoPut(tab.id,next);
    return next;
  });
}
async function disableAutoAnalysis(tabId){
  if(analysisRunning?.automatic&&analysisRunning.tabId===tabId){analysisRunning.cancelled=true;analysisRunning.cancel?.();}
  await autoMutate(()=>chrome.storage.session.remove(autoKey(tabId)));
}
async function approvedTab(tabId,url,token){
  const tab=await chrome.tabs.get(tabId).catch(()=>null);
  if(!tab||!eligible(tab.url)||(token?autoChatUrl(tab.url)!==url:tab.url!==url))return false;
  if(token){const state=await autoGet(tabId);return state?.token===token;}
  return true;
}
async function autoPatchState(tabId,token,patch){
  return autoMutate(async()=>{const current=await autoGet(tabId);if(current?.token!==token)return false;await autoPut(tabId,{...current,...patch});return true;});
}
function passiveCommitKeys(snapshot){
  return [...new Set((snapshot?.messages||[]).filter(m=>m.role==="assistant").flatMap(m=>(m.github?.commits||[]).flatMap(r=>REPOSITORY.test(r.repository||"")&&COMMIT_SHA.test(r.sha||"")?[(r.repository+"@"+r.sha).toLowerCase()]:[])))].slice(-160);
}
async function probeAutoTab(tabId){
  await chrome.scripting.executeScript({target:{tabId},files:["live-archiver-reader.js"]});
  const result=await chrome.scripting.executeScript({target:{tabId},func:()=>globalThis.GcrLiveArchiverReader?.autoRead()});
  return result?.[0]?.result;
}
async function autoFingerprint(snapshot,keys){
  const last=snapshot.messages.at(-1);
  const raw=JSON.stringify([last.key,last.text,keys]);
  return autoDigest(raw);
}
function requestNativeCodex(message,job,timeoutMs=195_000,onProgress=null){
  return new Promise((resolve,reject)=>{
    let port;
    try{port=chrome.runtime.connectNative(AUTO_HOST);}catch{reject(Error("Codex bridge unavailable. Check native host and Codex CLI login."));return;}
    let settled=false,timer;
    const finish=(error,result)=>{
      if(settled)return;settled=true;clearTimeout(timer);job.cancel=null;
      try{port.disconnect();}catch{}
      if(error)reject(error);else resolve(result);
    };
    // Native connection keeps the MV3 worker alive during analysis. Closing
    // the sidebar has no effect. Revoking consent discards any late response.
    job.cancel=()=>finish(Error("Automatic analysis stopped."));
    port.onMessage.addListener(result=>{
      if(result?.type==="remediation_progress"&&onProgress){if(!settled)onProgress(result.stage);return;}
      finish(null,result);
    });
    port.onDisconnect.addListener(()=>{
      const detail=chrome.runtime.lastError?.message||"";
      const error=Error("Codex bridge disconnected. Check the native host and CLI login.");
      // Keep native messaging diagnostics categorical; do not export raw browser errors.
      error.code=/not found|not registered/i.test(detail)?"host-not-found":
        /forbidden|not allowed|access denied/i.test(detail)?"host-forbidden":
        /failed to start|error when communicating/i.test(detail)?"host-communication":
        /host has exited/i.test(detail)?"host-exited":"bridge-disconnected";
      finish(error);
    });
    timer=setTimeout(()=>finish(Error("Codex bridge timed out.")),timeoutMs);
    try{port.postMessage(message);}catch(e){finish(e);}
  });
}
async function runBackgroundAnalysis(tabId,url,automatic=false,token=null,snapshot=null,silent=automatic,extraPermission=async()=>true){
  if(analysisRunning)throw Error("Another analysis is already running.");
  if(automatic&&manualAnalysisPending)throw Error("Manual analysis has priority.");
  const job={tabId,automatic,cancelled:false,cancel:null};
  analysisRunning=job;
  const allowed=async()=>!job.cancelled&&await approvedTab(tabId,url,token)&&await extraPermission();
  const requireConsent=async()=>{if(!await allowed())throw Error("Conversation or analysis permission changed. Nothing further sent.");};
  try{
    await requireConsent();
    const response=await testConversationGitHub(tabId,snapshot);
    const d=response.diagnostics||{};
    if(!d.retrieved)throw Error("No real patches retrieved. "+(d.failures||[]).map(f=>f.error).join("; "));
    const evidence=GcrCodexEvidence.build(response.data,response.snapshot);
    const payload=JSON.parse(evidence.json);
    const explicitSourceLink=payload.conversationCorrelation.requests.some(request=>request.candidateCommits.some(ref=>ref.evidence==="commit_link_in_assistant_reply"&&payload.commits[ref.commit]?.files.some(file=>(d.sourceFiles||[]).includes(file.path))));
    if(!evidence.commitCount||!d.sourceFiles?.length||!explicitSourceLink)throw Error("Stage 2 check failed: no real source patch explicitly linked to a conversation request. Nothing sent to Codex.");
    await requireConsent();
    const capabilities=await requestNativeCodex({type:"codex_capabilities",version:1},job);
    const mismatch=codexCapabilityProblem(capabilities);
    if(mismatch)throw Error(mismatch);
    if(capabilities.actionableReportVersion!==1)throw Error("Update the Windows native host using install-host.ps1 to enable actionable improvement reports. No evidence sent.");
    await requireConsent();
    if(automatic){
      // Recheck the live, completed reply immediately before transmission.
      const now=await probeAutoTab(tabId);
      if(!now?.ok||await autoFingerprint(now,passiveCommitKeys(now))!==await autoFingerprint(snapshot,passiveCommitKeys(snapshot)))throw Error("Conversation changed before analysis; waiting for it to settle.");
      await requireConsent();
    }
    const result=await requestNativeCodex({type:"codex_analyze",version:1,approved:true,evidence:evidence.json},job);
    const problem=codexResponseProblem(result);
    if(problem)throw Error(problem);
    await requireConsent();
    const formatted=formatActionableReport(result.output,payload);
    formatted.report=attachGitHubVerification(reconcileCodeChangeUnits(formatted.report,payload),response.data.githubVerification);
    const raw=buildCodeAnalyzerReport(formatted.report);
    const analyzed=Object.keys(payload.commits).filter(k=>payload.commits[k]?.files?.some(f=>typeof f.patch==="string"&&f.patch.trim()));
    const repositories=[...new Set(analyzed.map(k=>k.split("@")[0].toLowerCase()))].filter(r=>REPOSITORY.test(r));
    const key=await autoAnalysisKey(url);
    const saved=await storeAnalyzedReport(raw,silent,allowed,key&&repositories.length?{key,repositories}:null);
    if(!saved.ok)throw Error(saved.error||"Could not save report.");
    const counts=evidence.commitCount+" commits · "+d.sourceFiles.length+" source files · "+(d.unavailable||0)+" unavailable";
    // Deduplicate only source-backed commit keys included in the submission.
    return {...saved,formatted,raw,counts,analyzed,observed:passiveCommitKeys(response.snapshot)};
  }finally{analysisRunning=null;}
}
async function handleAutoAnalysisMessage(message){
  const tabId=message.tabId;
  if(!Number.isInteger(tabId))throw Error("Select a ChatGPT conversation.");
  const tab=await chrome.tabs.get(tabId);
  const allowed=eligible(tab.url),url=autoChatUrl(tab.url);
  if(message.type==="getAutoAnalyze"){
    const state=await autoGet(tabId);
    return {ok:true,allowed,enabled:Boolean(url),running:Boolean(analysisRunning),manualPending:Boolean(manualAnalysisPending),status:state?.url===url?state.status:url?"Automatic analysis on · waiting for coding activity.":"Open a ChatGPT conversation."};
  }
  if(!allowed||message.url!==tab.url)throw Error("Selected conversation changed.");
  if(manualAnalysisPending)throw Error("A manual analysis is already queued or running.");
  // Reserve the next slot before yielding to background work. Let in-flight
  // jobs finish safely; do not cancel Codex or overwrite an active report.
  const reservation={tabId,url:tab.url};
  manualAnalysisPending=reservation;
  try{
    const deadline=Date.now()+300000;
    while(analysisRunning||(typeof projectLoopBusy!=="undefined"&&projectLoopBusy)||(typeof fixBusy!=="undefined"&&fixBusy)){
      if(Date.now()>=deadline)throw Error("The current job did not finish within five minutes. Retry Analyze coding activity.");
      if(!await approvedTab(tabId,tab.url,null))throw Error("Selected conversation changed while waiting for analysis.");
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    if(!await approvedTab(tabId,tab.url,null))throw Error("Selected conversation changed while waiting for analysis.");
    const state=await ensureAutoTab(tab);
    const result=await runBackgroundAnalysis(tabId,tab.url);
    if(state){
      const saved=await rememberAuto(state,{seen:[...result.analyzed,...result.observed],batch:null,attempts:0,retryAt:0});
      await autoPatchState(tabId,state.token,{seen:saved.seen,status:"Latest report saved.",candidate:null,batch:null,attempts:0,retryAt:0});
    }
    return result;
  }finally{if(manualAnalysisPending===reservation)manualAnalysisPending=null;}
}
async function pollAutoAnalysis(){
  if(autoPolling||analysisRunning||manualAnalysisPending)return;
  autoPolling=true;
  try{
    const tabs=await chrome.tabs.query({url:["https://chatgpt.com/*","https://chat.openai.com/*"]});
    const unique=new Map();
    for(const tab of tabs){const url=autoChatUrl(tab.url);if(url&&(!unique.has(url)||tab.active))unique.set(url,tab);}
    const entries=[];
    for(const tab of unique.values()){const state=await ensureAutoTab(tab);if(state)entries.push([autoKey(tab.id),state]);}
    for(const [key,state] of entries){
      if(analysisRunning||manualAnalysisPending)break;
      const tabId=Number(key.slice(AUTO_PREFIX.length)),token=state.token;
      if(!Number.isInteger(tabId)||!await approvedTab(tabId,state.url,token)){await disableAutoAnalysis(tabId);continue;}
      try{
        const snapshot=await probeAutoTab(tabId);
        if(!snapshot?.ok){
          await autoPatchState(tabId,token,{candidate:null,since:0,status:"Waiting for the reply to finish at the end of the conversation."});continue;
        }
        const keys=passiveCommitKeys(snapshot),fresh=keys.filter(k=>!state.seen.includes(k));
        if(!fresh.length){
          await autoPatchState(tabId,token,{candidate:null,since:0,attempts:0,retryAt:0,status:keys.length?"Up to date · waiting for new commits.":"Waiting for new commit links."});continue;
        }
        const fingerprint=await autoFingerprint(snapshot,keys);
        const batch=await autoDigest(JSON.stringify(fresh.sort()));
        if(state.candidate!==fingerprint){
          await autoPatchState(tabId,token,{candidate:fingerprint,since:Date.now(),batch,attempts:state.batch===batch?state.attempts:0,retryAt:state.batch===batch?state.retryAt:0,status:"New commits detected · waiting for the reply to settle."});continue;
        }
        if(Date.now()-state.since<AUTO_SETTLE||Date.now()<state.retryAt)continue;
        if(state.attempts>=AUTO_MAX_ATTEMPTS){await autoPatchState(tabId,token,{status:"Automatic retries exhausted. Use Analyze to retry or wait for new commits."});continue;}
        if(analysisRunning||manualAnalysisPending)break;
        if(!await approvedTab(tabId,state.url,token))continue;
        const retryAt=Date.now()+AUTO_RETRY;
        await rememberAuto(state,{batch,attempts:state.attempts+1,retryAt});
        if(!await autoPatchState(tabId,token,{attempts:state.attempts+1,retryAt,status:"Analyzing in the background…"}))continue;
        if(manualAnalysisPending)break;
        const result=await runBackgroundAnalysis(tabId,state.url,true,token,snapshot);
        const saved=await rememberAuto(state,{seen:keys,batch:null,attempts:0,retryAt:0});
        await autoPatchState(tabId,token,{seen:saved.seen,candidate:null,batch:null,attempts:0,retryAt:0,status:result.delivery==="accepted"?"Report saved and synced.":"Report saved · syncs when dashboard is open."});
        break;
      }catch(e){
        await autoPatchState(tabId,token,{status:"Automatic analysis: "+String(e?.message||"Failed").slice(0,200)});
      }
    }
  }finally{autoPolling=false;}
}
// The enabled extension is the control. Recreate the alarm after browser
// restart, without requiring the sidebar to be opened.
async function ensureAutoAlarm(){
  if(!await chrome.alarms.get(AUTO_ALARM))await chrome.alarms.create(AUTO_ALARM,{delayInMinutes:1,periodInMinutes:1});
}
if(chrome.alarms?.onAlarm){
  chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name===AUTO_ALARM)void pollAutoAnalysis().catch(()=>{}).then(()=>typeof pollRepositoryReview==="function"?pollRepositoryReview():undefined).catch(()=>{});});
  chrome.runtime.onInstalled?.addListener(()=>void ensureAutoAlarm().catch(()=>{}));
  chrome.runtime.onStartup?.addListener(()=>void ensureAutoAlarm().catch(()=>{}));
  void ensureAutoAlarm().catch(()=>{});
}

