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
  function poll(){if(!document.hidden)void sync();}
  document.addEventListener("visibilitychange",poll);
  void sync();
  setInterval(poll,1500);
})();
