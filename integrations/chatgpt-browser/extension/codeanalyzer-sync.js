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
  let directApproval=null,autoApproval=null,autoSession=null;
  document.addEventListener("click",event=>{
    if(!event.isTrusted||location.pathname!=="/dashboard")return;
    const start=event.target?.closest?.('button[data-codeanalyzer-auto-start]');
    if(start&&!start.disabled&&start.getAttribute("aria-disabled")!=="true"){
      try{
        const raw=start.getAttribute("data-codeanalyzer-auto-start");
        if(raw&&raw.length<=32000)autoApproval={scope:JSON.stringify(JSON.parse(raw)),until:Date.now()+2000};
      }catch{}
      return;
    }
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
    if(!Object.hasOwn(fixTypes,data.action)&&!["autoStart","autoNext","autoStop"].includes(data.action))return;
    if(typeof data.id!=="string"||!/^[a-f0-9-]{36}$/i.test(data.id)||typeof data.repository!=="string"||data.repository.length>140)return;
    const send=result=>window.postMessage({type:"CODEANALYZER_FIX_RESULT_V1",id:data.id,...result},ORIGIN);
    if(["autoStart","autoNext","autoStop"].includes(data.action)){
      const finish=result=>send({phase:"complete",result});
      if(data.action==="autoStop"){
        if(autoSession?.project===data.repository&&autoSession.id===data.sessionId)autoSession=null;
        finish({ok:true,status:"auto-stopped"});return;
      }
      if(data.action==="autoStart"){
        const approval=autoApproval;autoApproval=null;
        const scope=JSON.stringify({repository:data.repository,criteria:data.criteria,targetUrl:data.targetUrl||""});
        if(!approval||approval.until<Date.now()||approval.scope!==scope||autoSession){
          finish({ok:false,error:"Start Auto Fix using its explicit approval button; stop any existing session first."});return;
        }
        const criteria=data.criteria;
        if(!Array.isArray(criteria)||criteria.length<1||criteria.length>5||new Set(criteria.map(c=>c?.dimension)).size!==criteria.length||
          !/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/.test(data.repository)||
          !criteria.every(c=>c&&["weak","mixed"].includes(c.rating)&&typeof c.reason==="string"&&c.reason.length<=500&&Array.isArray(c.evidence)&&c.evidence.length>=1&&c.evidence.length<=6)){
          finish({ok:false,error:"Invalid approved Auto Fix scope."});return;
        }
        let url="";try{if(data.targetUrl){const u=new URL(data.targetUrl);if(!["https://chatgpt.com","https://chat.openai.com"].includes(u.origin)||!/^\/(?:g\/[^/]+\/)?c\/[a-zA-Z0-9-]+\/?$/.test(u.pathname)||u.username||u.password)throw Error();url=u.origin+u.pathname.replace(/\/$/,"");}}catch{finish({ok:false,error:"Enter an exact existing ChatGPT conversation URL."});return;}
        autoSession={id:data.id,project:data.repository,url,remaining:criteria.map(c=>JSON.stringify(c)),last:null,busy:false,expires:Date.now()+2*60*60*1000};
        finish({ok:true,status:"auto-armed",id:data.id,url});return;
      }
      const session=autoSession;
      const fail=error=>{if(autoSession===session)autoSession=null;finish({ok:false,error});};
      if(!session||session.id!==data.sessionId||session.project!==data.repository||session.expires<Date.now()||session.busy||!Array.isArray(data.criteria)||data.criteria.length!==1){
        finish({ok:false,error:"Auto Fix session is not active or is busy. Start a new approved session if necessary."});return;
      }
      const key=JSON.stringify(data.criteria[0]),index=session.remaining.indexOf(key);
      if(index<0){fail("This finding was not approved or was already attempted.");return;}
      session.busy=true;send({phase:"connected"});
      (async()=>{
        const state=await chrome.runtime.sendMessage({type:"codeAnalyzerReadFix",repository:session.project});
        if(autoSession!==session)throw Error("Auto Fix stopped.");
        if(!state?.ok||state.running||state.job?.status==="prepared")throw Error("Another correction is active.");
        const w=state.reassessment;
        if(session.last){
          if(w?.id!==session.last||w.status!=="reviewed"||!w.base||!w.head||w.base===w.head)throw Error("The previous correction has not received a matching fresh review.");
        }else if(["waiting","reassessing"].includes(w?.status))throw Error("A prior correction is still awaiting reassessment.");
        session.remaining.splice(index,1);
        const result=await chrome.runtime.sendMessage({type:"codeAnalyzerStageChatFix",repository:session.project,criteria:data.criteria,includeDiff:false,targetUrl:session.url,direct:true,auto:true,requestId:data.id});
        if(autoSession!==session){finish({ok:false,error:"Auto Fix stopped. An already submitted correction may still complete."});return;}
        if(!result?.ok||result.status!=="delivered"){fail(result?.error||"ChatGPT delivery was not confirmed; check the conversation before restarting.");return;}
        if(typeof result.url!=="string"||!result.url||(session.url&&session.url!==result.url)){fail("ChatGPT returned an unexpected conversation. Check delivery before restarting.");return;}
        session.url=result.url;session.last=result.id;session.busy=false;finish(result);
      })().catch(e=>fail(String(e?.message||"Auto Fix delivery failed.")));
      return;
    }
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
  // A synthetic postMessage or click cannot start a browser investigation.
  let auditApproval=null,auditBusy=false;
  document.addEventListener("click",event=>{
    if(!event.isTrusted||location.pathname!=="/dashboard")return;
    const button=event.target?.closest?.('button[data-codeanalyzer-website-audit]');
    if(!button||button.disabled)return;
    const url=button.getAttribute("data-codeanalyzer-website-audit");
    if(url&&url.length<=2048)auditApproval={url,until:Date.now()+2000};
  },true);
  window.addEventListener("message",event=>{
    if(event.source!==window||event.origin!==ORIGIN||location.pathname!=="/dashboard"||event.data?.type!=="CODEANALYZER_WEBSITE_AUDIT_V1")return;
    const {id,url}=event.data;
    if(typeof id!=="string"||!/^[a-f0-9-]{36}$/i.test(id)||typeof url!=="string")return;
    const approval=auditApproval;auditApproval=null;
    const send=result=>window.postMessage({type:"CODEANALYZER_WEBSITE_AUDIT_RESULT_V1",id,result},ORIGIN);
    if(!approval||approval.url!==url||approval.until<Date.now()||auditBusy){send({ok:false,error:"Use the explicit Run website audit button. Only one audit can run at once."});return;}
    auditBusy=true;
    chrome.runtime.sendMessage({type:"codeAnalyzerWebsiteAudit",url,approved:true}).then(send).catch(()=>send({ok:false,error:"Extension disconnected. Reload and refresh."})).finally(()=>{auditBusy=false;});
  });
  document.documentElement.setAttribute("data-codeanalyzer-website-audit","v1");
  document.documentElement.setAttribute("data-codeanalyzer-auto-fix","v1");
  document.documentElement.setAttribute("data-codeanalyzer-remediation","v2");
  document.documentElement.setAttribute("data-codeanalyzer-chat-fix","v2");
  document.documentElement.setAttribute("data-codeanalyzer-extension-version",chrome.runtime.getManifest?.()?.version||"unknown");
  function poll(){if(!document.hidden)void sync();}
  document.addEventListener("visibilitychange",poll);
  void sync();
  setInterval(poll,1500);
})();
