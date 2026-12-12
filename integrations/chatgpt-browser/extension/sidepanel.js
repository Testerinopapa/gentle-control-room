"use strict";
const analyzeButton=document.getElementById("prepare-codex");
const statusNode=document.getElementById("codex-status");
const fixDetails=document.getElementById("fix-diagnostics");
const fixButton=document.getElementById("check-fix-connection");
const fixStatus=document.getElementById("fix-connection-status");
function isDashboard(url){try{const u=new URL(url);return u.pathname==="/dashboard"&&["https://codeanalyzerboto.lovable.app","https://id-preview--61bac7b4-3733-42bd-b6db-4b02173d15f2.lovable.app"].includes(u.origin);}catch{return false;}}
const activeAuditSection=document.getElementById("active-audit-section");
function canShowActiveAudit(url){
  try{
    const u=new URL(url);
    return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.hostname.includes(".")&&!/^(?:[0-9.]+)$/.test(u.hostname)&&!/\.(?:local|internal|localhost)$/i.test(u.hostname)&&!["chatgpt.com","chat.openai.com","codeanalyzerboto.lovable.app","id-preview--61bac7b4-3733-42bd-b6db-4b02173d15f2.lovable.app"].includes(u.hostname);
  }catch{return false;}
}
let busy=false,refreshVersion=0,manualMessage=null;
const MANUAL_STATUS_MS=60000;
function analysisStatus(result,tab,manual,now=Date.now()){
  const current=result.running?"Analysis in progress…":result.status||"";
  const recent=manual&&manual.tabId===tab.id&&manual.url===tab.url&&now<manual.until;
  // Keep the current scheduler status visible, even if a previous manual
  // request failed. Label that result separately and expire it.
  return recent?[current,"Last manual analysis: "+manual.text].filter(Boolean).join("\n"):current;
}
let displayedAuditTab=null;
let savedReports=[],historyLoaded=false,historyLoading=false,selectedReportId=null;
function selectedAuditOrigin(raw){
  const value=String(raw||"").trim();
  if(!value||value.length>2048)return null;
  const url=/^[a-z][a-z0-9+.-]*:/i.test(value)?value:"https://"+value;
  if(!canShowActiveAudit(url))return null;
  return new URL(url).origin;
}
// Invoke directly in the trusted button handler, before any asynchronous tab lookup.
function requestAuditSiteAccess(origin){
  return chrome.permissions.request({origins:[origin+"/*"]});
}
async function activeTab(){
  const current=await chrome.tabs.query({active:true,currentWindow:true});
  return current[0]||(await chrome.tabs.query({active:true,lastFocusedWindow:true}))[0]||null;
}
async function refresh(){
  if(busy)return;
  const version=++refreshVersion;
  try{
    const tab=await activeTab();
    if(version!==refreshVersion||busy)return;
    displayedAuditTab=tab;
    const unknownUrl=Number.isInteger(tab?.id)&&!tab.url;
    const auditEligible=canShowActiveAudit(tab?.url);
    if(activeAuditSection)activeAuditSection.hidden=!(unknownUrl||auditEligible);
    const accessHint=document.getElementById("active-audit-access-hint");
    if(accessHint)accessHint.hidden=!unknownUrl;
    const capture=document.getElementById("active-audit-capture");
    if(capture&&!capture.dataset.auditRunning)capture.disabled=!(unknownUrl||auditEligible);
    if(fixDetails)fixDetails.hidden=!isDashboard(tab?.url);
    const historySection=document.getElementById("audit-history-section");
    if(historySection)historySection.hidden=!(auditEligible||unknownUrl||savedReports.length);
    if(!historyLoaded&&!historyLoading)void loadAuditHistory();
    if(!Number.isInteger(tab?.id))throw Error("Open a ChatGPT conversation.");
    const result=await chrome.runtime.sendMessage({type:"getAutoAnalyze",tabId:tab.id});
    if(version!==refreshVersion||busy)return;
    if(!result?.ok)throw Error("Could not check analysis status.");
    analyzeButton.disabled=!result.allowed||result.running;
    analyzeButton.textContent=result.running?"Analyzing…":"Analyze coding activity";
    if(manualMessage&&Date.now()>=manualMessage.until)manualMessage=null;
    statusNode.textContent=analysisStatus(result,tab,manualMessage);
  }catch(e){if(version===refreshVersion&&!busy){analyzeButton.disabled=true;statusNode.textContent=e.message;}}
}
async function analyzeWithCodex(){
  if(busy)return;
  busy=true;manualMessage=null;++refreshVersion;
  analyzeButton.disabled=true;analyzeButton.textContent="Analyzing…";
  statusNode.textContent="Checking code changes…";
  let tab;
  try{
    tab=await activeTab();
    if(!Number.isInteger(tab?.id))throw Error("Open a ChatGPT conversation.");
    const result=await chrome.runtime.sendMessage({type:"runCodexAnalysis",tabId:tab.id,url:tab.url});
    if(!result?.ok)throw Error(result?.error||"Analysis failed.");
    statusNode.textContent=result.delivery==="accepted"?"Analysis complete · report synced.":result.delivery==="rejected"?"Analysis complete · saved locally; dashboard rejected the report.":"Analysis complete · report saved.";
  }catch(e){statusNode.textContent=e.message||"Analysis failed.";}
  finally{manualMessage=Number.isInteger(tab?.id)?{tabId:tab.id,url:tab.url,text:statusNode.textContent,until:Date.now()+MANUAL_STATUS_MS}:null;busy=false;analyzeButton.textContent="Analyze coding activity";void refresh();}
}
analyzeButton.addEventListener("click",()=>void analyzeWithCodex());
chrome.tabs.onActivated.addListener(()=>void refresh());
chrome.tabs.onUpdated.addListener((id,info)=>{if(info.url||info.status==="loading"){if(manualMessage?.tabId===id)manualMessage=null;void refresh();}});
setInterval(()=>void refresh(),2500);
void refresh();

fixButton?.addEventListener("click",async()=>{
 fixButton.disabled=true;fixStatus.textContent="Checking local bridge…";
 try{const r=await chrome.runtime.sendMessage({type:"sidepanelFixDiagnostics"});if(!r?.ok)throw Error(r?.error||"Connection test failed.");const d=r.diagnostic;fixStatus.textContent="Extension "+d.extensionVersion+" · "+d.nativeMessage+(d.analysisBusy?" · Codex busy.":"")+(d.last?" · Last request: "+d.last.status+" — "+d.last.message:" · No fix request received yet.");}
 catch(e){fixStatus.textContent=e.message||"Connection test failed.";}
 finally{fixButton.disabled=false;}
});

const captureButton=document.getElementById("active-audit-capture"),auditStatus=document.getElementById("active-audit-status");
let auditStopRequested=false;
function parseAuditPageQueue(currentUrl,raw,origin){
  const lines=String(raw||"").split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(lines.length>4)throw Error("Enter at most four additional public page addresses.");
  const urls=new Set([currentUrl]);
  for(const line of lines){
    if(!canShowActiveAudit(line))throw Error("Use complete public HTTPS page addresses without queries or fragments.");
    const u=new URL(line);
    if(u.origin!==origin)throw Error("All additional pages must belong to the current website origin.");
    const path=decodeURIComponent(u.pathname);
    if(/(?:^|\/)(?:login|logout|log-in|log-out|sign-in|sign-out|signin|signout|register|account|checkout|payment|payments|delete|remove|unsubscribe|admin|settings|profile|cart|basket|order|orders|reset|confirm|authorize|oauth|auth|session)(?:\/|$)/i.test(path))throw Error("Account, transaction, or action pages cannot be queued.");
    urls.add(u.href);
  }
  return [...urls];
}
async function waitForAuditNavigation(tabId,previousUrl,nextUrl){
  const until=Date.now()+20000;
  while(Date.now()<until){
    if(auditStopRequested)return false;
    const tab=await activeTab();
    if(tab?.id!==tabId||(tab.pendingUrl&&tab.pendingUrl!==nextUrl)||(tab.url!==previousUrl&&tab.url!==nextUrl))
      throw Error("The tab changed or redirected. Remaining pages were not visited.");
    if(tab.url===nextUrl&&tab.status==="complete"&&!tab.pendingUrl)return true;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw Error("The next page did not finish loading. Remaining pages were not visited.");
}
async function auditCurrentPage(event){
  if(!event.isTrusted||!captureButton)return;
  if(captureButton.dataset.auditRunning==="true"){
    auditStopRequested=true;captureButton.disabled=true;
    auditStatus.textContent="Stopping; no additional page will be opened.";
    return;
  }
  if(captureButton.disabled)return;
  auditStopRequested=false;captureButton.dataset.auditRunning="true";captureButton.disabled=true;
  auditStatus.textContent="Running security checks (one normal page reload for headers)…";
  const queueInput=document.getElementById("active-audit-page-queue");
  const rawQueue=queueInput?.value||"";
  let completed=0,total=1;
  try{
    const selected=displayedAuditTab;
    if(!Number.isInteger(selected?.id))throw Error("Select an authorized public website tab first.");
    const address=document.getElementById("active-audit-url");
    const origin=selectedAuditOrigin(selected.url||address?.value);
    if(!origin){address?.focus();throw Error("Enter the HTTPS address of the current authorized public page.");}
    // The trusted click authorizes only these explicit addresses, captured now.
    const granted=await requestAuditSiteAccess(origin);
    if(!granted)throw Error("Site access was not granted. Nothing was collected.");
    const tab=await activeTab();
    if(tab?.id!==selected.id||!canShowActiveAudit(tab.url)||new URL(tab.url).origin!==origin||(selected.url&&tab.url!==selected.url))
      throw Error("The active page does not match the approved page, or Edge still withholds access. No evidence collected.");
    const queue=parseAuditPageQueue(tab.url,rawQueue,origin);
    total=queue.length;
    if(queueInput)queueInput.disabled=true;
    if(total>1){captureButton.disabled=false;captureButton.textContent="Stop audit";}
    for(let i=0;i<queue.length;i++){
      if(auditStopRequested)break;
      const url=queue[i];
      const before=await activeTab();
      if(before?.id!==tab.id||before.url!==queue[Math.max(0,i-1)]||before.pendingUrl)
        throw Error("The approved tab changed. Remaining pages were not visited.");
      if(i>0){
        auditStatus.textContent="Opening approved page "+(i+1)+" of "+total+"…";
        if(auditStopRequested)break;
        await chrome.tabs.update(tab.id,{url});
        if(!await waitForAuditNavigation(tab.id,queue[i-1],url))break;
      }
      if(auditStopRequested)break;
      auditStatus.textContent="Running security checks · page "+(i+1)+" of "+total+"…";
      const r=await chrome.runtime.sendMessage({type:"activeAuditPreview",tabId:tab.id,url,scope:"security",reloadForHeaders:true});
      if(!r?.ok||typeof r.id!=="string")throw Error(r?.error||"Capture failed.");
      const current=await activeTab();
      if(current?.id!==tab.id||current.url!==url||current.pendingUrl)
        throw Error("The approved page changed. Audit stopped.");
      if(total>1&&Number(r.evidence?.headers?.diagnostic?.httpStatus)>=400){
        await chrome.runtime.sendMessage({type:"activeAuditCancel"});
        throw Error("The page returned an HTTP error. Remaining pages were not visited.");
      }
      auditStatus.textContent="Preparing report · page "+(i+1)+" of "+total+"…";
      const result=await chrome.runtime.sendMessage({type:"activeAuditAnalyze",id:r.id,approved:true});
      if(!result?.ok)throw Error(result?.error||"Analysis failed.");
      completed++;
      showAuditReports(result.reports||[],true);
    }
    auditStatus.textContent=(auditStopRequested?"Audit stopped.":"Audit complete.")+" "+completed+" of "+total+" page(s) saved.";
  }catch(e){auditStatus.textContent=(total>1?completed+" of "+total+" page(s) saved. ":"")+(e.message||"Audit failed.");}
  finally{if(queueInput)queueInput.disabled=false;delete captureButton.dataset.auditRunning;captureButton.textContent="Audit current page";captureButton.disabled=false;void refresh();}
}
captureButton?.addEventListener("click",auditCurrentPage);

function addAuditText(parent,tag,value){
  const node=document.createElement(tag);node.textContent=String(value??"");parent.appendChild(node);return node;
}
function showAuditReports(reports,latest=false){
  if(!Array.isArray(reports))return;
  savedReports=reports;historyLoaded=true;
  const section=document.getElementById("audit-history-section"),status=document.getElementById("audit-history-status"),controls=document.getElementById("audit-report-controls"),select=document.getElementById("audit-history-select");
  if(!section||!status||!controls||!select)return;
  if(reports.length)section.hidden=false;
  status.textContent=reports.length?reports.length+" locally saved report"+(reports.length===1?"":"s"):"No completed audits saved yet.";
  controls.hidden=!reports.length;select.replaceChildren();
  for(const report of reports){const option=document.createElement("option");option.value=report.id;option.textContent=new Date(report.createdAt).toLocaleString()+" · "+report.url;select.appendChild(option);}
  if(latest||!reports.some(r=>r.id===selectedReportId))selectedReportId=reports[0]?.id||null;
  if(selectedReportId)select.value=selectedReportId;
  renderAuditReport();
}
function renderAuditReport(){
  const target=document.getElementById("audit-report");if(!target)return;target.replaceChildren();
  const report=savedReports.find(r=>r.id===selectedReportId);if(!report)return;
  addAuditText(target,"h3",report.scope==="security"?"Security audit · current page":report.source==="local-automated-checks"?"Website audit · current page":"Partial structural audit");addAuditText(target,"p",report.url);
  addAuditText(target,"p",report.summary);
  const coverage=report.siteCoverage;
  if(coverage?.mode==="manually-audited-pages"){
    addAuditText(target,"h3","Website coverage · saved page audits");
    addAuditText(target,"p",coverage.pageCount+" distinct page(s) audited · "+coverage.uniqueReviewRules+" unique security review rule(s).");
    addAuditText(target,"p",coverage.limitations);
    const details=document.createElement("details");
    addAuditText(details,"summary","Audited pages and shared review signals");
    for(const page of coverage.pages)addAuditText(details,"p",page.url+" · "+page.reviewSignals+" review signal(s) · headers: "+page.headerStatus+" · dependencies: "+page.dependencyStatus);
    for(const rule of coverage.reviewRules){
      addAuditText(details,"h4",rule.finding+" · "+rule.affectedPages+" page(s)");
      for(const url of rule.pages)addAuditText(details,"p",url);
    }
    target.appendChild(details);
  }
  if(Array.isArray(report.engineCoverage)){
    addAuditText(target,"h3","Audit coverage");
    addAuditText(target,"p","Completion describes the selected checks, not proof of security.");
    for(const engine of report.engineCoverage)addAuditText(target,"p",engine.name+": "+engine.status.replaceAll("-"," ")+" — "+engine.detail);
  }
  if(report.headers){
    addAuditText(target,"h3","Security · HTTP response headers");
    if(report.headers.status!=="completed"){
      addAuditText(target,"p","No matching header capture from this audit. Header security remains unknown; the other passive checks are unaffected.");
      if(report.headers.diagnostic?.code)addAuditText(target,"p","Capture diagnostic: "+report.headers.diagnostic.code);
    }
    else{
      addAuditText(target,"p","MDN HTTP Observatory · adapted response-only checks. No complete security score.");
      for(const [name,result] of Object.entries(report.headers.results||{}))addAuditText(target,"p",name+": "+result.replaceAll("-"," "));
      const policy=report.headers.cspEvaluation;
      if(policy){
        addAuditText(target,"h4","CSP Evaluator · policy review");
        addAuditText(target,"p",policy.status==="completed"?policy.enforcedPolicies+" enforced response policy/policies reviewed individually. "+policy.reportOnlyPolicies+" report-only policies observed.":policy.status.replaceAll("-"," "));
        if(policy.limitations)addAuditText(target,"p",policy.limitations);
        for(const check of policy.checks||[])addAuditText(target,"p",check.category+" ("+check.count+") — "+check.recommendation);
      }
    }
  }
  if(report.zap&&report.scope==="security"){
    addAuditText(target,"h3","ZAP · adapted passive checks");
    const z=report.zap;
    addAuditText(target,"p","Mixed content: "+z.mixedContent.status+(Number.isInteger(z.mixedContent.examined)?" · "+z.mixedContent.examined+" resource declarations checked":""));
    addAuditText(target,"p","Response media type: "+z.contentType.status);
    const disclosure=z.disclosure;
    if(disclosure){
      addAuditText(target,"p","Information disclosure: "+disclosure.status+". Selected main-response headers only; software versions are not verified.");
      if(Number.isInteger(disclosure.serverHeaders))addAuditText(target,"p","Server version hints: "+disclosure.serverVersionHints+" · X-Powered-By: "+disclosure.poweredByHeaders+" · ASP.NET version headers: "+(disclosure.aspNetVersionHeaders+disclosure.aspNetMvcVersionHeaders)+" · X-Backend-Server: "+disclosure.backendServerHeaders+".");
    }
    const cookies=z.cookies;
    addAuditText(target,"p","Cookie attributes: "+(cookies?.status||"not-assessed").replaceAll("-"," ")+". Only declarations on the selected document and eligible same-origin responses are assessed; no cookie identities are retained.");
    if(Number.isInteger(cookies?.assessed)){
      if(Number.isInteger(cookies.secondaryResponses))addAuditText(target,"p",(cookies.mainResponses||0)+" main response · "+cookies.secondaryResponses+" eligible same-origin secondary responses inspected.");
      addAuditText(target,"p",cookies.assessed+" non-expired declarations assessed · "+cookies.skippedExpired+" expired skipped · "+cookies.skippedMalformed+" malformed skipped.");
      addAuditText(target,"p","Missing Secure: "+cookies.missingSecure+" · Missing HttpOnly: "+cookies.missingHttpOnly+" · Missing SameSite: "+cookies.missingSameSite+" · Invalid SameSite: "+cookies.invalidSameSite+" · SameSite None: "+cookies.sameSiteNone+".");
    }
  }
  if(report.security){
    const security=report.security;
    addAuditText(target,"h3","Security · JavaScript dependencies");
    if(security.status==="failed")addAuditText(target,"p","Retire.js inspection failed. No dependency security conclusion can be drawn.");
    else if(security.status==="unavailable")addAuditText(target,"p","Retire.js unavailable. No dependency security conclusion can be drawn.");
    else if(security.status==="no-script-evidence")addAuditText(target,"p","No observed script URL evidence. Dependency security remains unknown.");
    else{
      addAuditText(target,"p","Retire.js "+security.engineVersion+" · "+security.scannedScriptUrls+" observed script URLs inspected · "+security.matchedComponents+" possible component/version matches.");
      addAuditText(target,"p","URL-based identification only. A match is not proof of exploitability; no match is not proof of security. Confirm installed versions before remediation.");
      if(security.status==="partial")addAuditText(target,"p","Coverage limited by scan or display bounds, or unprocessed URLs.");
      for(const match of security.matches||[]){
        const article=document.createElement("section");
        addAuditText(article,"h4",match.component+" "+match.version+" · "+match.severity.toUpperCase()+" advisory severity");
        addAuditText(article,"p",match.advisoryCount+" matching advisories · version hint only");
        if(match.advisoryIds.length)addAuditText(article,"p",match.advisoryIds.join(", "));
        target.appendChild(article);
      }
    }
  }
  if(report.codexPlan){
    addAuditText(target,"h3","Executive summary · Codex");
    addAuditText(target,"p",report.codexPlan.summary);
    addAuditText(target,"p","AI-proposed action plan · "+report.codexPlan.coveredFindings+" of "+report.codexPlan.totalFindings+" findings. Effort estimates are provisional; no fixes have been applied.");
  }
  addAuditText(target,"p",report.source==="local-automated-checks"?"Detected issues are automated rule results. Review signals need human verification.":"One-page numeric observations; AI interpretation is not independent verification.");
  if(report.accessibility?.status==="completed"&&report.accessibility.violationRules>report.accessibility.reportedRules)addAuditText(target,"p","Accessibility results limited to the 40 highest-priority rules.");
  for(const o of report.observations){const article=document.createElement("section");article.style.borderTop="1px solid #ddd";if(o.severity)addAuditText(article,"p",o.severity.toUpperCase()+" · "+(o.kind==="review"?"Needs review":"Detected"));addAuditText(article,"h4",o.category+" — "+o.finding);addAuditText(article,"p","Evidence: "+o.evidence);addAuditText(article,"p","Recommendation: "+o.recommendation);
    if(Number.isInteger(o.affectedNodes)){
      const locations=Array.isArray(o.locations)?o.locations:[];
      const details=document.createElement("details");addAuditText(details,"summary","Affected elements ("+locations.length+" located of "+o.affectedNodes+")");
      for(const path of locations){const code=addAuditText(details,"code",path);code.style.display="block";code.style.margin="8px 0";}
      addAuditText(details,"p","Paths identify elements in the captured DOM; they may change after navigation or dynamic updates. Shadow DOM or ambiguous targets may be unavailable.");
      article.appendChild(details);
    }
    if(o.fix?.instructions){addAuditText(article,"p","Suggested fix: "+o.fix.instructions);if(o.fix.example){const example=addAuditText(article,"pre",o.fix.example);example.style.whiteSpace="pre-wrap";example.style.overflowWrap="anywhere";}}
    const action=report.codexPlan?.actions?.find(a=>a.rule===o.rule);
    if(action){
      const plan=document.createElement("details");plan.open=true;
      addAuditText(plan,"summary","Action plan · estimated effort: "+action.effort);
      addAuditText(plan,"p","Potential impact: "+action.impact);
      addAuditText(plan,"p","Implementation: "+action.implementation);
      addAuditText(plan,"p","Verification: "+action.verification);
      article.appendChild(plan);
    }
    target.appendChild(article);}
  if(report.scope!=="security"&&report.performance){const details=document.createElement("details");addAuditText(details,"summary","Current session performance");for(const [k,v] of Object.entries(report.performance))addAuditText(details,"p",k+": "+(v===null?"Unavailable":v+" ms"));target.appendChild(details);}
  if(report.codexStatus==="not-needed")addAuditText(target,"p","No security review signals for Codex to interpret. Coverage remains limited.");
  else if(report.codexStatus&&report.codexStatus!=="completed"){
    addAuditText(target,"p","Optional Codex commentary: "+report.codexStatus+". Local findings are unaffected.");
    if(report.codexError){
      const d=report.codexError;
      addAuditText(target,"p","Codex error: "+d.message);
      addAuditText(target,"p","Stage: "+d.stage+" · Code: "+d.code+(Number.isInteger(d.exitCode)?" · Exit code: "+d.exitCode:""));
    }
  }
  if(report.codexSummary&&!report.codexPlan){const details=document.createElement("details");addAuditText(details,"summary","Codex metrics commentary");addAuditText(details,"p",report.codexSummary);target.appendChild(details);}
  if(report.scope==="security")return;
  const details=document.createElement("details");addAuditText(details,"summary","Captured metrics");for(const [k,v] of Object.entries(report.metrics||{}))addAuditText(details,"p",k+": "+v);target.appendChild(details);
}
async function loadAuditHistory(){
  historyLoading=true;
  try{const r=await chrome.runtime.sendMessage({type:"activeAuditReadHistory"});if(r?.ok&&Array.isArray(r.reports))showAuditReports(r.reports);}
  catch{const status=document.getElementById("audit-history-status");if(status)status.textContent="Could not load locally saved reports. Reopen the sidebar.";}
  finally{historyLoading=false;historyLoaded=true;}
}
document.getElementById("audit-history-select")?.addEventListener("change",event=>{selectedReportId=event.target.value;renderAuditReport();});
document.getElementById("audit-download")?.addEventListener("click",event=>{
  if(!event.isTrusted)return;
  const report=savedReports.find(r=>r.id===selectedReportId);if(!report)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="website-audit-"+report.id+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});

const loopButton=document.getElementById("project-loop-button"),loopStatus=document.getElementById("project-loop-status");
let loopState=null,loopRequest=false,loopReadBusy=false;
function renderProjectLoop(state){
 loopState=state;
 const active=state&&["preparing","ready","submitting","waiting"].includes(state.phase);
 loopButton.textContent=active?"Stop Auto Run":"Start Auto Run";
 loopButton.disabled=loopRequest;
 loopStatus.textContent=state?state.message+" · "+state.steps+" continued steps":"Continue the open project until it is done, blocked or needs human testing.";
}
async function refreshProjectLoop(){
 if(!loopButton||loopRequest||loopReadBusy)return;
 loopReadBusy=true;
 try{const r=await chrome.runtime.sendMessage({type:"projectLoopRead"});if(!loopRequest&&r?.ok)renderProjectLoop(r.state);}
 catch{}finally{loopReadBusy=false;}
}
loopButton?.addEventListener("click",async event=>{
 if(!event.isTrusted||loopRequest)return;
 loopRequest=true;loopButton.disabled=true;
 try{
  const active=loopState&&["preparing","ready","submitting","waiting"].includes(loopState.phase);
  const tab=active?null:await activeTab();
  const r=await chrome.runtime.sendMessage(active?{type:"projectLoopStop"}:{type:"projectLoopStart",tabId:tab?.id});
  if(!r?.ok)throw Error(r?.error||"Auto Run could not start.");
  renderProjectLoop(r.state);
 }catch(e){loopStatus.textContent=e.message;}
 finally{loopRequest=false;loopButton.disabled=false;}
});
if(loopButton){void refreshProjectLoop();setInterval(()=>void refreshProjectLoop(),5000);}
