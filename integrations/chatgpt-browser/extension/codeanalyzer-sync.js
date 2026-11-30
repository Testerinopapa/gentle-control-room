// Fixed-origin content script. Idempotent injection repairs already-open
// dashboards after an extension reload. No report is sent over the network.
(() => {
  const ORIGIN=location.origin;
  const allowed=["https://codeanalyzerboto.lovable.app","https://id-preview--61bac7b4-3733-42bd-b6db-4b02173d15f2.lovable.app"];
  if(!allowed.includes(ORIGIN)||window.top!==window||globalThis.GcrCodeAnalyzerSync)return;
  const selector='[data-codeanalyzer-import="v1"][data-codeanalyzer-ready="v1"]';
  let previous=null,receiver=null,inFlight=null,emptyNotified=false;
  async function deliver(){
    const marker=document.querySelector(selector);
    if(!marker){receiver=null;previous=null;return {status:"not-ready"};}
    if(receiver!==marker){receiver=marker;previous=null;emptyNotified=false;}
    try{
      const response=await chrome.runtime.sendMessage({type:"codeAnalyzerReadLatest"});
      if(!response?.ok)return {status:"read-failed"};
      if(!marker.isConnected||document.querySelector(selector)!==marker)return {status:"not-ready"};
      const report=response.report;
      if(!report){if(!emptyNotified){window.postMessage({type:"CODEANALYZER_REPORT_CLEARED_V1"},ORIGIN);emptyNotified=true;}previous=null;return {status:"empty"};}
      emptyNotified=false;
      if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(report.id)||typeof report.raw!=="string"||new TextEncoder().encode(report.raw).length>250000)return {status:"invalid"};
      // An archive-aware dashboard restores the bounded history in one
      // validated transaction. Older builds continue to receive latest only.
      if(marker.getAttribute("data-codeanalyzer-archive")==="v1"&&marker.getAttribute("data-codeanalyzer-archive-ack")!==report.id){
        const archive=await chrome.runtime.sendMessage({type:"codeAnalyzerReplayArchive",requestId:report.id}).catch(()=>null);
        if(!marker.isConnected||document.querySelector(selector)!==marker)return {status:"not-ready"};
        if(archive?.status==="superseded")return {status:"not-ready"};
        if(archive?.status==="accepted"&&archive.id===report.id&&marker.getAttribute("data-codeanalyzer-archive-ack")===report.id){previous=report.id;return {status:"accepted",id:report.id};}
      }
      if(previous===report.id&&marker.getAttribute("data-codeanalyzer-ack")===report.id)return {status:"accepted",id:report.id};
      if(marker.getAttribute("data-codeanalyzer-rejected")===report.id)return {status:"rejected",id:report.id};
      // Use the same direct, validated receiver as a completed analysis.
      // A freshly opened or refreshed dashboard can restore without Codex.
      const replay=await chrome.runtime.sendMessage({type:"codeAnalyzerReplayLatest",requestId:report.id}).catch(()=>null);
      if(!marker.isConnected||document.querySelector(selector)!==marker)return {status:"not-ready"};
      if(replay?.status==="superseded")return {status:"not-ready"};
      if(replay?.id===report.id&&replay.status==="accepted"&&marker.getAttribute("data-codeanalyzer-ack")===report.id){previous=report.id;return {status:"accepted",id:report.id};}
      if(replay?.id===report.id&&replay.status==="rejected")return {status:"rejected",id:report.id};
      // Retain compatibility with an older worker or receiver.
      window.postMessage({type:"CODEANALYZER_REPORT_V1",mode:"extension-local",raw:report.raw,requestId:report.id},ORIGIN);
      for(let i=0;i<20;i++){
        if(!marker.isConnected||document.querySelector(selector)!==marker)return {status:"not-ready"};
        if(marker.getAttribute("data-codeanalyzer-ack")===report.id){previous=report.id;return {status:"accepted",id:report.id};}
        if(marker.getAttribute("data-codeanalyzer-rejected")===report.id)return {status:"rejected",id:report.id};
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      return {status:"not-acknowledged",id:report.id};
    }catch{return {status:"read-failed"};}
  }
  function sync(){
    if(!inFlight)inFlight=deliver().finally(()=>{inFlight=null;});
    return inFlight;
  }
  globalThis.GcrCodeAnalyzerSync=Object.freeze({sync});
  // A page can request an archived observation only. Native confirmation is
  // the actual authorization; postMessage alone grants no write authority.
  const fixTypes={prepare:"codeAnalyzerPrepareFix",pushMain:"codeAnalyzerPushMain",read:"codeAnalyzerReadFix",diagnose:"codeAnalyzerFixDiagnostics",chat:"codeAnalyzerStageChatFix"};
  // The click is observed in the isolated world. A synthetic click or
  // standalone page postMessage cannot authorize a correction submission.
  let directApproval=null;
  document.addEventListener("click",event=>{
    if(!event.isTrusted||location.pathname!=="/dashboard")return;
    const button=event.target?.closest?.('button[data-codeanalyzer-direct-send]');
    if(!button||button.disabled||button.getAttribute("aria-disabled")==="true")return;
    try{
      const raw=button.getAttribute("data-codeanalyzer-direct-send");
      if(!raw||raw.length>32000)return;
      const scope=JSON.parse(raw);
      directApproval={scope:JSON.stringify(scope),until:Date.now()+2000};
    }catch{}
  },true);
  window.addEventListener("message",event=>{
    if(event.source!==window||event.origin!==ORIGIN||location.pathname!=="/dashboard"||event.data?.type!=="CODEANALYZER_FIX_REQUEST_V1")return;
    const data=event.data;
    if(data.action==="publish"){window.postMessage({type:"CODEANALYZER_FIX_RESULT_V1",id:data.id,phase:"complete",result:{ok:false,error:"Update CodeAnalyzer to use Push to main."}},ORIGIN);return;}
    if(!Object.hasOwn(fixTypes,data.action)||typeof data.id!=="string"||!/^[a-f0-9-]{36}$/i.test(data.id)||typeof data.repository!=="string"||data.repository.length>140)return;
    const send=result=>window.postMessage({type:"CODEANALYZER_FIX_RESULT_V1",id:data.id,...result},ORIGIN);
    if(data.action==="chat"){
      const approval=directApproval;directApproval=null;
      const scope=JSON.stringify({repository:data.repository,criteria:data.criteria,jobId:data.jobId,includeDiff:data.includeDiff===true,targetUrl:data.targetUrl||""});
      if(!approval||approval.until<Date.now()||approval.scope!==scope){send({phase:"complete",result:{ok:false,error:"Use the explicit Send directly to ChatGPT button to authorize delivery."}});return;}
    }
    send({phase:"connected"});
    const message={type:fixTypes[data.action],repository:data.repository};
    if(data.action==="prepare")message.criteria=data.criteria;
    if(data.action==="pushMain")message.jobId=data.jobId;
    if(data.action==="chat"){message.criteria=data.criteria;message.jobId=data.jobId;message.includeDiff=data.includeDiff===true;message.targetUrl=data.targetUrl||"";message.direct=true;message.requestId=data.id;}
    Promise.resolve().then(()=>chrome.runtime.sendMessage(message)).then(result=>send({phase:"complete",result})).catch(()=>send({phase:"complete",result:{ok:false,error:"Extension disconnected. Reload it and refresh the dashboard."}}));
  });
  document.documentElement.setAttribute("data-codeanalyzer-remediation","v2");
  document.documentElement.setAttribute("data-codeanalyzer-chat-fix","v2");
  document.documentElement.setAttribute("data-codeanalyzer-extension-version",chrome.runtime.getManifest?.()?.version||"unknown");
  function poll(){if(!document.hidden)void sync();}
  document.addEventListener("visibilitychange",poll);
  void sync();
  setInterval(poll,1500);
})();
