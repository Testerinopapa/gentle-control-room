// Fixed-origin receiver for the latest explicitly approved structural report.
(() => {
  if(window.top!==window||location.pathname!=="/dashboard"||globalThis.GcrActiveAuditSync)return;
  globalThis.GcrActiveAuditSync=true;
  let busy=false;
  async function sync(){
    if(busy||document.hidden)return;busy=true;
    try{const result=await chrome.runtime.sendMessage({type:"codeAnalyzerReadActiveAudit"});
      if(result?.ok&&result.report)window.postMessage({type:"CODEANALYZER_ACTIVE_AUDIT_V1",report:result.report},location.origin);
    }catch{}finally{busy=false;}
  }
  void sync();setInterval(sync,3000);document.addEventListener("visibilitychange",sync);
})();
