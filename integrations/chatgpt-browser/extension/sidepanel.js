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
let displayedAuditTab=null;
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
    const savedSection=document.getElementById("saved-audit-section");
    if(savedSection)savedSection.hidden=!isDashboard(tab?.url);
    if(isDashboard(tab?.url))void syncSavedAudit(tab.id);
    if(!Number.isInteger(tab?.id))throw Error("Open a ChatGPT conversation.");
    const result=await chrome.runtime.sendMessage({type:"getAutoAnalyze",tabId:tab.id});
    if(version!==refreshVersion||busy)return;
    if(!result?.ok)throw Error("Could not check analysis status.");
    analyzeButton.disabled=!result.allowed||result.running;
    analyzeButton.textContent=result.running?"Analyzing…":"Analyze coding activity";
    statusNode.textContent=result.running?"Analysis in progress…":manualMessage&&manualMessage.url===tab.url&&Date.now()<manualMessage.until?manualMessage.text:result.status;
  }catch(e){if(version===refreshVersion&&!busy){analyzeButton.disabled=true;statusNode.textContent=e.message;}}
}
async function analyzeWithCodex(){
  if(busy)return;
  busy=true;++refreshVersion;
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
  finally{manualMessage={url:tab?.url,text:statusNode.textContent,until:Date.now()+12000};busy=false;analyzeButton.textContent="Analyze coding activity";void refresh();}
}
analyzeButton.addEventListener("click",()=>void analyzeWithCodex());
chrome.tabs.onActivated.addListener(()=>{manualMessage=null;void refresh();});
chrome.tabs.onUpdated.addListener((_id,info)=>{if(info.url||info.status==="loading"){manualMessage=null;void refresh();}});
setInterval(()=>void refresh(),2500);
void refresh();

fixButton?.addEventListener("click",async()=>{
 fixButton.disabled=true;fixStatus.textContent="Checking local bridge…";
 try{const r=await chrome.runtime.sendMessage({type:"sidepanelFixDiagnostics"});if(!r?.ok)throw Error(r?.error||"Connection test failed.");const d=r.diagnostic;fixStatus.textContent="Extension "+d.extensionVersion+" · "+d.nativeMessage+(d.analysisBusy?" · Codex busy.":"")+(d.last?" · Last request: "+d.last.status+" — "+d.last.message:" · No fix request received yet.");}
 catch(e){fixStatus.textContent=e.message||"Connection test failed.";}
 finally{fixButton.disabled=false;}
});

const captureButton=document.getElementById("active-audit-capture"),auditStatus=document.getElementById("active-audit-status"),auditPreviewNode=document.getElementById("active-audit-preview"),auditEvidence=document.getElementById("active-audit-evidence"),auditSend=document.getElementById("active-audit-send"),auditCancel=document.getElementById("active-audit-cancel");
let auditId=null;
function clearActivePreview(){auditId=null;auditPreviewNode.hidden=true;auditEvidence.textContent="";}
captureButton?.addEventListener("click",async event=>{
  if(!event.isTrusted)return;
  clearActivePreview();captureButton.dataset.auditRunning="true";captureButton.disabled=true;auditStatus.textContent="Reading permitted page structure…";
  try{
    const selected=displayedAuditTab;
    if(!Number.isInteger(selected?.id))throw Error("Select an authorized public website tab first.");
    const address=document.getElementById("active-audit-url");
    const origin=selectedAuditOrigin(selected.url||address?.value);
    if(!origin){address?.focus();throw Error("Enter the HTTPS address of the current authorized public page.");}
    const granted=await requestAuditSiteAccess(origin);
    if(!granted)throw Error("Site access was not granted. Nothing was collected.");
    const tab=await activeTab();
    if(tab?.id!==selected.id||!canShowActiveAudit(tab.url)||new URL(tab.url).origin!==origin)
      throw Error("The active page does not match the approved site, or Edge still withholds access. No evidence collected.");
    const r=await chrome.runtime.sendMessage({type:"activeAuditPreview",tabId:tab.id,url:tab.url});if(!r?.ok)throw Error(r?.error||"Capture failed.");
    auditId=r.id;auditEvidence.textContent=JSON.stringify(r.evidence,null,2);auditPreviewNode.hidden=false;auditStatus.textContent="Review exactly what will be sent to Codex.";
  }catch(e){auditStatus.textContent=e.message;}
  finally{delete captureButton.dataset.auditRunning;captureButton.disabled=false;void refresh();}
});
auditCancel?.addEventListener("click",()=>{clearActivePreview();void chrome.runtime.sendMessage({type:"activeAuditCancel"});auditStatus.textContent="Cancelled. No evidence sent.";});
auditSend?.addEventListener("click",async event=>{
  if(!event.isTrusted||!auditId)return;
  const id=auditId;clearActivePreview();captureButton.dataset.auditRunning="true";captureButton.disabled=true;auditStatus.textContent="Analyzing structural evidence with Codex…";
  try{const r=await chrome.runtime.sendMessage({type:"activeAuditAnalyze",id,approved:true});if(!r?.ok)throw Error(r?.error||"Analysis failed.");auditStatus.textContent="Audit saved. Open or refresh CodeAnalyzer to see the report.";}
  catch(e){auditStatus.textContent=e.message;}
  finally{delete captureButton.dataset.auditRunning;captureButton.disabled=false;void refresh();}
});

let savedAuditSyncRunning=false,savedAuditLastStatus="";
async function syncSavedAudit(tabId){
  if(savedAuditSyncRunning)return;
  savedAuditSyncRunning=true;
  const status=document.getElementById("saved-audit-status");
  try{
    const result=await chrome.runtime.sendMessage({type:"activeAuditSyncSaved",tabId});
    const message=result?.ok?(result.status==="empty"?"No completed active tab audit is saved.":"Saved report sent to dashboard. Open Website audit → Active tab audit."):(result?.error||"Could not send saved report.");
    if(status&&message!==savedAuditLastStatus){status.textContent=message;savedAuditLastStatus=message;}
  }catch{if(status)status.textContent="Could not connect to the extension.";}
  finally{savedAuditSyncRunning=false;}
}
document.getElementById("saved-audit-sync")?.addEventListener("click",async event=>{
  if(!event.isTrusted)return;
  const tab=await activeTab();
  if(isDashboard(tab?.url))await syncSavedAudit(tab.id);
});
let savedAuditReport=null;
document.getElementById("saved-audit-view")?.addEventListener("click",async event=>{
  if(!event.isTrusted)return;
  const status=document.getElementById("saved-audit-status"),pre=document.getElementById("saved-audit-report"),download=document.getElementById("saved-audit-download");
  try{
    const r=await chrome.runtime.sendMessage({type:"activeAuditReadSaved"});
    if(!r?.ok||!r.report)throw Error("No completed active tab audit is saved.");
    savedAuditReport=r.report;pre.textContent=JSON.stringify(r.report,null,2);pre.hidden=false;download.hidden=false;
  }catch(e){status.textContent=e.message;}
});
document.getElementById("saved-audit-download")?.addEventListener("click",event=>{
  if(!event.isTrusted||!savedAuditReport)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(savedAuditReport,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="active-tab-audit.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
