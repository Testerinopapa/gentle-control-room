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
let analysisRunning=null,autoPolling=false,autoStateQueue=Promise.resolve();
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

// Execute all chronological batches through the existing read-only bridge.
// Consent is rechecked before each request and accepting each result.
// Publication is separate: no partial run can be marked complete here.

// Session-only checkpoint of already validated model reviews, keyed by the
// exact input digest and conversation. No raw history, patches or drafts are
// retained. The browser session retains progress through worker restarts.
const HISTORY_CHECKPOINT="gcrHistoryCheckpointV1",HISTORY_CHECKPOINT_BYTES=1500000;
async function historyCheckpoint(url,requireConsent){
  const key=await autoAnalysisKey(url);
  const storage=chrome.storage?.session;
  if(!key||!storage?.get||!storage?.set)return null;
  let data;
  try{data=(await storage.get(HISTORY_CHECKPOINT))[HISTORY_CHECKPOINT];}catch{return null;}
  // Migrate the old single-conversation session cache without discarding it.
  // The same global byte budget applies across all conversation keys.
  const entries=Array.isArray(data?.entries)
    ? data.entries.filter(e=>e&&typeof e.id==="string"&&e.value&&typeof (data.key||e.key)==="string")
      .map(e=>({key:data.key||e.key,id:e.id,value:e.value}))
    : [];
  const clean=report=>({
    version:report.version,summary:report.summary,limitations:report.limitations,
    ...(report.projectCheckpoint?{projectCheckpoint:report.projectCheckpoint}:{}),
    ...(report.tasks?{tasks:report.tasks.map(({id,title,objective,implementation,status,verification,practices,blocker,evidence})=>({id,title,objective,implementation,status,verification,practices,blocker,evidence}))}:{}),
    findings:report.findings.map(({id,kind,title,observation,hypothesis,impact,evidence})=>({id,kind,title,observation,hypothesis,impact,evidence})),
    actions:(report.actions||[]).map(({findingId,kind,priority,title,destination,validation})=>({findingId,kind,priority,title,destination,validation})),
    ...(report.codeAssessment?{codeAssessment:report.codeAssessment}:{}),
    ...(report.approachAssessment?{approachAssessment:report.approachAssessment}:{}),
    ...(report.clientCopy?{clientCopy:report.clientCopy}:{})
  });
  return {
    digest:async(kind,value)=>autoDigest(JSON.stringify(["history-review-v2",kind,value])),
    get:id=>entries.find(e=>e.key===key&&e.id===id)?.value||null,
    async put(id,value){
      await requireConsent();
      const safe=value.reports?{...value,reports:value.reports.map(r=>({...r,report:clean(r.report)}))}:clean(value);
      const next={key,id,value:safe};
      if(new TextEncoder().encode(JSON.stringify(next)).length>HISTORY_CHECKPOINT_BYTES)return;
      const previous=entries.findIndex(e=>e.key===key&&e.id===id);
      if(previous>=0)entries.splice(previous,1);
      entries.push(next);
      while(entries.length&&new TextEncoder().encode(JSON.stringify({entries})).length>HISTORY_CHECKPOINT_BYTES)entries.shift();
      try{await storage.set({[HISTORY_CHECKPOINT]:{entries}});}catch{/* Optional cache; quota cannot prevent analysis. */}
    }
  };
}

async function reviewHistoryBatches(plan,job,requireConsent,onProgress=()=>{},checkpoint=null){
  if(!Array.isArray(plan?.batches)||!plan.batches.length||plan.coverage?.batches!==plan.batches.length)
    throw Error("Invalid full-history batch plan.");
  const reports=[],analyzed=new Set(),unavailable=new Set();
  let completed=0,submissions=0,hasSourceLink=false;
  const isSource=path=>/\.(?:[cm]?[jt]sx?|py|cs|rs|go|java|kt|rb|php|cpp|c|h|sql|ps1|sh|html|css|xaml)$/i.test(path);
  // Preserve the source-backed gate before sending any conversation text.
  const assistantKeys=[...new Set(plan.batches.flatMap(b=>b.records.filter(r=>r.kind==="commit-reference"&&r.role==="assistant").map(r=>r.commit)))];
  const preflight=new Map();
  for(const key of assistantKeys){
    await requireConsent();
    const [repository,sha]=key.split("@");
    if(!REPOSITORY.test(repository||"")||!COMMIT_SHA.test(sha||"")||key!==repository+"@"+sha)
      throw Error("Invalid history commit reference.");
    let commit;
    try{commit=await fetchExplicitCommit(repository,sha);}catch{}
    await requireConsent();
    if(commit?.status==="retrieved"&&Array.isArray(commit.files)&&commit.files.some(f=>isSource(f.path)&&typeof f.patch==="string"&&f.patch.trim())){
      preflight.set(key,commit);break;
    }
  }
  if(!preflight.size)throw Error("Full history has no retrieved source patch linked to an assistant reply. Nothing sent to Codex.");
  const submit=async (evidence,cacheSplit=false)=>{
    const payload=JSON.parse(evidence.json);
    await requireConsent();
    // Large batches can require several independent Codex submissions. Save
    // each validated split by its exact evidence digest, so an interrupted
    // batch does not repeat already successful work on retry.
    const id=cacheSplit&&checkpoint?await checkpoint.digest("split-submission",evidence.json):null;
    let report=id&&checkpoint.get(id);
    await requireConsent();
    if(!report){
      const result=await requestNativeCodex({type:"codex_analyze",version:1,approved:true,evidence:evidence.json},job);
      const problem=codexResponseProblem(result);
      if(problem)throw Error(problem);
      await requireConsent();
      const formatted=formatActionableReport(result.output,payload);
      report=reconcileCodeChangeUnits(formatted.report,payload);
      if(id)await checkpoint.put(id,report);
    }
    for(const [key,commit] of Object.entries(payload.commits))
      if(commit.files?.some(f=>typeof f.patch==="string"&&f.patch.trim()))analyzed.add(key);
    if(payload.conversationCorrelation.requests.some(r=>r.candidateCommits.some(c=>
      c.evidence==="commit_link_in_assistant_reply"&&payload.commits[c.commit]?.files?.some(f=>isSource(f.path)&&f.patch?.trim()))))hasSourceLink=true;
    reports.push({batch:payload.historyBatch.index,report});submissions++;
  };
  for(const [i,batch] of plan.batches.entries()){
    if(batch.index!==i+1)throw Error("History batch order changed.");
    await requireConsent();onProgress(i+1,plan.batches.length);
    const id=checkpoint?await checkpoint.digest("batch",batch):null;
    const cached=id&&checkpoint.get(id);
    if(cached){
      reports.push(...cached.reports);
      for(const key of cached.analyzed)analyzed.add(key);
      hasSourceLink=hasSourceLink||cached.hasSourceLink;
      completed++;submissions+=cached.reports.length;
      continue;
    }
    const firstReport=reports.length;
    const commits=Object.create(null),events=[];
    for(const key of batch.commitKeys){
      const [repository,sha]=key.split("@");
      if(!REPOSITORY.test(repository||"")||!COMMIT_SHA.test(sha||"")||key!==repository+"@"+sha)
        throw Error("Invalid history commit reference.");
      await requireConsent();
      let commit;
      try{commit=preflight.has(key)?preflight.get(key):await fetchExplicitCommit(repository,sha);}
      catch{unavailable.add(key);continue;}
      await requireConsent();
      if(commit?.status!=="retrieved"||!Array.isArray(commit.files)||!commit.files.length){
        unavailable.add(key);continue;
      }
      commits[key]={...commit,repository,sha};
      events.push({type:"github_commit_ref",repository,commitSha:sha,discovery:"conversation_scan"});
    }
    let combined;
    try{combined=GcrCodexEvidence.buildHistoryBatch(batch,{commits,events});}
    catch(e){if(!/too large for a single Codex review/.test(String(e?.message)))throw e;}
    if(combined)await submit(combined);
    else{
      // Review all original text first, then each linked source file.
      // No patch is silently removed to fit the bridge's input limit.
      await submit(GcrCodexEvidence.buildHistoryBatch(batch,{}),true);
      for(const [key,commit] of Object.entries(commits)){
        const linkBatch={index:batch.index,records:batch.records.filter(r=>r.kind==="commit-reference"&&r.commit===key),commitKeys:[key]};
        // Pack several files into each bounded review instead of launching
        // a fresh Codex process for every file of a large commit.
        const build=files=>GcrCodexEvidence.buildHistoryBatch(linkBatch,{
          commits:{[key]:{...commit,files}},events:events.filter(e=>e.repository+"@"+e.commitSha===key)
        });
        let files=[],packed=null;
        for(const file of commit.files){
          await requireConsent();
          try{packed=build([...files,file]);files.push(file);}
          catch(e){
            if(!/too large for a single Codex review/.test(String(e?.message))||!packed)throw e;
            await submit(packed,true);files=[file];packed=build(files);
          }
        }
        if(packed)await submit(packed,true);
      }
    }
    if(id&&batch.commitKeys.every(k=>Object.hasOwn(commits,k))){
      const localAnalyzed=batch.commitKeys.filter(k=>commits[k]?.files?.some(f=>typeof f.patch==="string"&&f.patch.trim()));
      const localSource=batch.records.some(r=>r.kind==="commit-reference"&&r.role==="assistant"&&commits[r.commit]?.files?.some(f=>isSource(f.path)&&f.patch?.trim()));
      // Only cache fully available batches. Failed GitHub lookups stay retryable.
      await checkpoint.put(id,{reports:reports.slice(firstReport),analyzed:localAnalyzed,hasSourceLink:localSource});
    }
    completed++;
  }
  await requireConsent();
  if(!hasSourceLink)throw Error("Full history reviewed, but no retrieved source patch linked to an assistant reply. No report saved.");
  return {reports,analyzed:[...analyzed],unavailable:[...unavailable].filter(k=>!analyzed.has(k)),
    coverage:{...plan.coverage,completedBatches:completed,submissions}};
}


// Balanced reduction avoids a latest-batch-only report and avoids repeatedly
// passing an increasingly large accumulated transcript into the bridge.
// A failed reduction never returns a complete consolidated report.
async function consolidateHistoryReports(review,job,requireConsent,checkpoint=null){
  if(!Array.isArray(review?.reports)||!review.reports.length||
      review.coverage?.completedBatches!==review.coverage?.batches||
      review.coverage?.submissions!==review.reports.length)
    throw Error("All history batches must finish before consolidation.");
  let nodes=review.reports.map(({batch,report})=>({firstBatch:batch,lastBatch:batch,report}));
  if(nodes.some((n,i)=>!Number.isSafeInteger(n.firstBatch)||n.firstBatch<1||
      n.firstBatch>review.coverage.batches||(i&&n.firstBatch<nodes[i-1].lastBatch))||
      new Set(nodes.map(n=>n.firstBatch)).size!==review.coverage.batches)
    throw Error("History report coverage mismatch.");
  while(nodes.length>1){
    const next=[];
    for(let i=0;i<nodes.length;i+=2){
      if(i+1===nodes.length){next.push(nodes[i]);continue;}
      const left=nodes[i],right=nodes[i+1];
      const synthesis=historySynthesisPayload(left,right);
      await requireConsent();
      const id=checkpoint?await checkpoint.digest("synthesis",synthesis.json):null;
      const cached=id&&checkpoint.get(id);
      if(cached){next.push({firstBatch:left.firstBatch,lastBatch:right.lastBatch,report:cached});continue;}
      const result=await requestNativeCodex({type:"codex_analyze",version:1,approved:true,evidence:synthesis.json},job);
      const problem=codexResponseProblem(result);
      if(problem)throw Error(problem);
      await requireConsent();
      const formatted=formatActionableReport(result.output,synthesis.payload,synthesis.validatedPatchRefs);
      if(id)await checkpoint.put(id,formatted.report);
      next.push({firstBatch:left.firstBatch,lastBatch:right.lastBatch,report:formatted.report});
    }
    nodes=next;
  }
  await requireConsent();
  const coverage=review.coverage;
  const limitations=[
    "Full visible-text history processed: "+coverage.messages+" messages across "+coverage.turns+" user requests and "+coverage.completedBatches+" chronological batches.",
    "The dashboard report is a condensed synthesis of all completed batch reviews; its display limits do not enumerate every individual change.",
    ...(review.unavailable?.length?["Source patches unavailable for "+review.unavailable.length+" explicit commit reference(s); their outcomes remain unverified."]:[])
  ];
  return {...nodes[0].report,limitations:[...limitations,...nodes[0].report.limitations.filter(l=>!limitations.includes(l))].slice(0,12)};
}



// A submitted Auto Run request proves its preceding reply was accepted as
// complete by the continuation loop. Use the exact user request marker to
// exclude the current in-flight turn, without scrolling or waiting for it.
function completedLoopHistory(history,token){
  if(!/^[a-f0-9-]{36}$/i.test(token||"")||history?.ok!==true||history.truncated!==false||
    history.coverage?.verifiedComplete!==true||history.coverage?.retrievedComplete!==true||
    history.coverage?.historyMode!=="all-visible-text"||!Array.isArray(history.messages)||
    history.coverage.visibleMessages!==history.messages.length)return null;
  const matches=history.messages.flatMap((m,i)=>m.role==="user"&&String(m.text).split(/\r?\n/,1)[0]==="Request ID: "+token?[i]:[]);
  if(matches.length!==1||matches[0]<2||history.messages[matches[0]-1]?.role!=="assistant")return null;
  const messages=history.messages.slice(0,matches[0]);
  return {...history,messages,coverage:{...history.coverage,visibleMessages:messages.length,selectedMessages:messages.length},loopBoundary:token};
}
async function captureLoopHistory(tabId,state,loop){
  if(!loop||loop.tabId!==tabId||loop.url!==state.url||loop.phase!=="waiting"||!loop.seenUser||!loop.token)return null;
  if(!await approvedTab(tabId,state.url,state.token))return null;
  await chrome.scripting.executeScript({target:{tabId},files:["third_party/clarinet.js","structured-conversation-reader.js"]});
  const result=await chrome.scripting.executeScript({target:{tabId},func:async expected=>globalThis.GcrStructuredConversationReader?.readHistory(expected),args:[state.url]});
  if(!await approvedTab(tabId,state.url,state.token))return null;
  const current=await projectLoopRead();
  if(current?.id!==loop.id||!["waiting","submitting","ready"].includes(current.phase))return null;
  return completedLoopHistory(result?.[0]?.result,loop.token);
}

async function runFullHistoryAnalysis(tabId,url,automatic=false,token=null,snapshot=null,silent=automatic,extraPermission=async()=>true,captured=null){
  if(analysisRunning)throw Error("Another analysis is already running.");
  const job={tabId,automatic,cancelled:false,cancel:null,status:"Retrieving complete conversation history…"};
  analysisRunning=job;
  const allowed=async()=>!job.cancelled&&await approvedTab(tabId,url,token)&&await extraPermission();
  const requireConsent=async()=>{if(!await allowed())throw Error("Conversation changed during full-history analysis. Nothing further sent.");};
  const checkStableReply=async()=>{
    await requireConsent();
    if(!automatic||captured)return;
    const live=await probeAutoTab(tabId);
    if(!snapshot?.ok||!live?.ok||await autoFingerprint(live,passiveCommitKeys(live))!==await autoFingerprint(snapshot,passiveCommitKeys(snapshot)))
      throw Error("Conversation changed during automatic full-history analysis; previous report preserved.");
    await requireConsent();
  };
  try{
    await checkStableReply();
    const caps=await requestNativeCodex({type:"codex_capabilities",version:1},job);
    const mismatch=codexCapabilityProblem(caps);
    if(mismatch)throw Error(mismatch);
    if(caps.actionableReportVersion!==1||caps.historyAnalysisVersion!==1)
      throw Error("Reinstall the updated native host using install-host.ps1 to enable full-history analysis.");
    await requireConsent();
    let history=captured;
    if(!history){
      await chrome.scripting.executeScript({target:{tabId},files:["third_party/clarinet.js","structured-conversation-reader.js"]});
      const result=await chrome.scripting.executeScript({target:{tabId},func:async expected=>globalThis.GcrStructuredConversationReader?.readHistory(expected),args:[url]});
      history=result?.[0]?.result;
    }
    await requireConsent();
    if(!history?.ok)throw Error("Full history retrieval failed: "+(history?.reason||"unavailable")+". No sampled report saved.");
    await checkStableReply();
    // The validated history is a snapshot; later replies may arrive during review.
    const capturedAt=typeof history.capturedAt==="string"&&Number.isFinite(Date.parse(history.capturedAt))?history.capturedAt:new Date().toISOString();
    const plan=GcrCodexEvidence.planHistoryBatches(history);
    if(!plan.batches.some(b=>b.records.some(r=>r.kind==="commit-reference"&&r.role==="assistant")))
      throw Error("No explicit assistant commit links in the complete conversation. Nothing sent for analysis.");
    const checkpoint=await historyCheckpoint(url,requireConsent);
    const review=await reviewHistoryBatches(plan,job,requireConsent,(i,total)=>{job.status="Analyzing history batch "+i+" of "+total+"…";},checkpoint);
    job.status="Consolidating all history batches…";
    const report=await consolidateHistoryReports(review,job,requireConsent,checkpoint);
    const cited=[...new Set([...(report.tasks||[]),...report.findings].flatMap(x=>x.evidence.filter(e=>e.commit&&review.analyzed.includes(e.commit)).map(e=>e.commit)))].slice(0,8);
    const verification=[];
    for(const key of cited){
      await requireConsent();
      const [repository,sha]=key.split("@");
      try{verification.push(await fetchCommitVerification(repository,sha));}catch{}
    }
    const finalReport=attachGitHubVerification(report,verification.filter(Boolean));
    finalReport.limitations=[finalReport.limitations[0],"Conversation snapshot captured at "+capturedAt+(history.loopBoundary?"; reviewed through the completed reply before the next Auto Run request; subsequent replies are not included.":"; subsequent replies are not included."),...finalReport.limitations.slice(1)].slice(0,12);
    const raw=buildCodeAnalyzerReport(finalReport);
    const repositories=[...new Set(review.analyzed.map(k=>k.split("@")[0]))].filter(r=>REPOSITORY.test(r));
    const key=await autoAnalysisKey(url);
    // Auto Run may continue after capture. Preserve the completed snapshot
    // while keeping exact-conversation consent and serialized publication.
    await requireConsent();
    // Only a checkpoint derived from every completed batch is eligible. Older
    // native hosts and incomplete checkpoint coverage fall back to short prompts.
    const checkpointState=review.reports.every(r=>r.report.projectCheckpoint)
      ?normalizeProjectCheckpoint(report.projectCheckpoint):null;
    const saved=await storeAnalyzedReport(raw,silent,allowed,key&&repositories.length?{
      key,repositories,...(checkpointState?.goal?{projectCheckpoint:checkpointState,capturedAt}:{} )
    }:null);
    if(!saved.ok)throw Error(saved.error||"Could not save full-history report.");
    return {...saved,raw,analyzed:review.analyzed,observed:[...new Set(plan.batches.flatMap(b=>b.commitKeys))],
      counts:review.coverage.messages+" messages · "+review.coverage.completedBatches+" history batches",
      historyCoverage:review.coverage};
  }finally{if(analysisRunning===job)analysisRunning=null;}
}

async function runBackgroundAnalysis(tabId,url,automatic=false,token=null,snapshot=null,silent=automatic,extraPermission=async()=>true,captured=null){
  // The scheduler can reuse a verified completed prefix during Auto Run.
  // Never publish a bounded passive snapshot as a complete history review.
  if(automatic)return runFullHistoryAnalysis(tabId,url,true,token,snapshot,silent,extraPermission,captured);
  if(analysisRunning)throw Error("Another analysis is already running.");
  const job={tabId,automatic,cancelled:false,cancel:null};
  analysisRunning=job;
  const allowed=async()=>!job.cancelled&&await approvedTab(tabId,url,token)&&await extraPermission();
  const requireConsent=async()=>{if(!await allowed())throw Error("Conversation or analysis permission changed. Nothing further sent.");};
  try{
    await requireConsent();
    const response=await testConversationGitHub(tabId,snapshot);
    const d=response.diagnostics||{};
    if(!d.retrieved)throw Error("No report: no real GitHub patches retrieved. "+(d.scanLabel?d.scanLabel+". ":"")+(d.failures||[]).map(f=>f.error).join("; "));
    const evidence=GcrCodexEvidence.build(response.data,response.snapshot);
    const payload=JSON.parse(evidence.json);
    const explicitSourceLink=payload.conversationCorrelation.requests.some(request=>request.candidateCommits.some(ref=>ref.evidence==="commit_link_in_assistant_reply"&&payload.commits[ref.commit]?.files.some(file=>(d.sourceFiles||[]).includes(file.path))));
    if(!evidence.commitCount||!d.sourceFiles?.length||!explicitSourceLink)throw Error("Stage 2 check failed: no retrieved source patch linked to an assistant reply. "+(d.scanLabel?d.scanLabel+" · ":"")+(Number.isInteger(d.assistantReferences)?d.assistantReferences+" assistant commit references. ":"")+"Nothing sent to Codex.");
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
    return {ok:true,allowed,enabled:Boolean(url),running:Boolean(analysisRunning),status:analysisRunning?.tabId===tabId&&analysisRunning.status?analysisRunning.status:state?.url===url?state.status:url?"Automatic analysis on · waiting for coding activity.":"Open a ChatGPT conversation."};
  }
  if(!allowed||message.url!==tab.url)throw Error("Selected conversation changed.");
  const state=await ensureAutoTab(tab);
  const result=await runFullHistoryAnalysis(tabId,tab.url);
  if(state){
    const saved=await rememberAuto(state,{seen:result.analyzed,batch:null,attempts:0,retryAt:0});
    await autoPatchState(tabId,state.token,{seen:saved.seen,status:"Latest report saved.",candidate:null,batch:null,attempts:0,retryAt:0});
  }
  return result;
}
async function pollAutoAnalysis(){
  if(autoPolling||analysisRunning)return;
  autoPolling=true;
  try{
    const tabs=await chrome.tabs.query({url:["https://chatgpt.com/*","https://chat.openai.com/*"]});
    const unique=new Map();
    for(const tab of tabs){const url=autoChatUrl(tab.url);if(url&&(!unique.has(url)||tab.active))unique.set(url,tab);}
    const entries=[];
    for(const tab of unique.values()){const state=await ensureAutoTab(tab);if(state)entries.push([autoKey(tab.id),state]);}
    for(const [key,state] of entries){
      if(analysisRunning)break;
      const tabId=Number(key.slice(AUTO_PREFIX.length)),token=state.token;
      if(!Number.isInteger(tabId)||!await approvedTab(tabId,state.url,token)){await disableAutoAnalysis(tabId);continue;}
      try{
        const loop=typeof projectLoopRead==="function"?await projectLoopRead().catch(()=>null):null;
        const looping=loop?.tabId===tabId&&loop.url===state.url&&loop.phase==="waiting"&&loop.seenUser&&loop.token;
        let captured=null;
        if(looping){
          if(state.loopBoundary===loop.token||Date.now()<state.retryAt)continue;
          captured=await captureLoopHistory(tabId,state,loop);
          if(!captured)continue; // Marker may not yet exist in the server history.
        }
        const snapshot=captured||await probeAutoTab(tabId);
        if(!snapshot?.ok){
          const status=({generating:"Automatic analysis: ChatGPT is generating a reply.", "no-messages":"Automatic analysis: no rendered messages detected. Click Analyze coding activity to scan manually.", "no-assistant":"Automatic analysis: no completed assistant reply detected. Click Analyze coding activity to scan manually.", "scroll-position":"Automatic analysis: scroll to the latest reply, or click Analyze coding activity to scan manually."})[snapshot?.reason]||"Automatic analysis: reply not detected. Click Analyze coding activity to scan manually.";
          await autoPatchState(tabId,token,{candidate:null,since:0,status});continue;
        }
        const keys=passiveCommitKeys(snapshot),fresh=keys.filter(k=>!state.seen.includes(k));
        if(!fresh.length){
          await autoPatchState(tabId,token,{candidate:null,since:0,attempts:0,retryAt:0,...(captured?{loopBoundary:captured.loopBoundary}:{}),status:keys.length?"Up to date · waiting for new commits.":"Waiting for new commit links."});continue;
        }
        const fingerprint=await autoFingerprint(snapshot,keys);
        const batch=await autoDigest(JSON.stringify(fresh.sort()));
        if(!captured&&state.candidate!==fingerprint){
          await autoPatchState(tabId,token,{candidate:fingerprint,since:Date.now(),batch,attempts:state.batch===batch?state.attempts:0,retryAt:state.batch===batch?state.retryAt:0,status:"New commits detected · waiting for the reply to settle."});continue;
        }
        if(!captured&&Date.now()-state.since<AUTO_SETTLE||Date.now()<state.retryAt)continue;
        const attempts=state.batch===batch?state.attempts:0;
        if(attempts>=AUTO_MAX_ATTEMPTS){await autoPatchState(tabId,token,{...(captured?{loopBoundary:captured.loopBoundary}:{}),status:"Automatic retries exhausted. Use Analyze to retry or wait for new commits."});continue;}
        if(analysisRunning)break;
        if(!await approvedTab(tabId,state.url,token))continue;
        const retryAt=Date.now()+AUTO_RETRY;
        await rememberAuto(state,{batch,attempts:attempts+1,retryAt});
        if(!await autoPatchState(tabId,token,{batch,attempts:attempts+1,retryAt,status:"Analyzing in the background…"}))continue;
        const result=await runBackgroundAnalysis(tabId,state.url,true,token,snapshot,true,async()=>true,captured);
        // A successful partial report must not mark omitted or unavailable
        // patches as completed. Preserve the retry budget for the remaining
        // batch even if some of the original keys were successfully analyzed.
        const analyzed=new Set(result.analyzed);
        const remaining=fresh.filter(k=>!analyzed.has(k));
        const pending=remaining.length?{batch:await autoDigest(JSON.stringify(remaining.sort())),attempts:attempts+1,retryAt}:{batch:null,attempts:0,retryAt:0};
        const saved=await rememberAuto(state,{seen:result.analyzed,...pending});
        await autoPatchState(tabId,token,{seen:saved.seen,candidate:null,...pending,...(captured&&!remaining.length?{loopBoundary:captured.loopBoundary}:{}),status:remaining.length?"Partial report saved · some commits remain unreviewed.":result.delivery==="accepted"?"Report saved and synced.":"Report saved · syncs when dashboard is open."});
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

