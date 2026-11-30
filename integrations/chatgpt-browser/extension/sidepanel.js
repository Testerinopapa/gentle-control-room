"use strict";
const analyzeButton=document.getElementById("prepare-codex");
const statusNode=document.getElementById("codex-status");
let busy=false,refreshVersion=0,manualMessage=null;
async function activeTab(){
  const current=await chrome.tabs.query({active:true,currentWindow:true});
  return current[0]||(await chrome.tabs.query({active:true,lastFocusedWindow:true}))[0]||null;
}
async function refresh(){
  if(busy)return;
  const version=++refreshVersion;
  try{
    const tab=await activeTab();
    if(!Number.isInteger(tab?.id))throw Error("Open a ChatGPT conversation.");
    const result=await chrome.runtime.sendMessage({type:"getAutoAnalyze",tabId:tab.id});
    if(version!==refreshVersion||busy)return;
    if(!result?.ok)throw Error("Could not check analysis status.");
    analyzeButton.disabled=!result.allowed||result.running;
    analyzeButton.textContent=result.running?"Analyzing…":"Analyze coding activity";
    statusNode.textContent=result.running?"Analysis in progress…":manualMessage?.url===tab.url&&Date.now()<manualMessage.until?manualMessage.text:result.status;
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
