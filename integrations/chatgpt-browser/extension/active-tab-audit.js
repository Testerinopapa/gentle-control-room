"use strict";
// One-shot, user-reviewed structural observations. No network calls, raw DOM,
// screenshot, cookies, form values, links, page text, or authenticated data.
const ACTIVE_AUDIT_KEY="gcrActiveTabAuditV1";
let activeAuditPreview=null;
function activeAuditUrl(raw){
  try{
    const u=new URL(raw);
    if(u.protocol!=="https:"||u.username||u.password||u.port||u.search||u.hash||u.href.length>2048||!u.hostname.includes(".")||/^(?:[0-9.]+)$/.test(u.hostname)||/\.(?:local|internal|localhost)$/i.test(u.hostname)||CODEANALYZER_ORIGINS.includes(u.origin)||eligible(u.href))return null;
    return u.href;
  }catch{return null;}
}
// Executed in the selected tab's isolated world, only after an explicit click.
function captureActiveAudit(expected){
  if(location.href!==expected||window.top!==window||document.readyState!=="complete")return {error:"Page changed or is still loading."};
  const visible=e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.display!=="none";};
  const select=s=>Array.from(document.querySelectorAll(s)).filter(visible);
  const text=(document.body?.innerText||"").slice(0,1800);
  if(/access denied|verify (?:that )?you are human|are you (?:a )?human|checking your browser|just a moment|security check|error 15|captcha|request blocked/i.test(document.title+" "+text)||document.querySelector('input[type="password"]')||!document.body||text.trim().length<80)return {error:"Page content is restricted, private, or not sufficiently loaded. No evidence sent."};
  const imgs=select("img"),buttons=select("button,[role=button]"),fields=select("input:not([type=hidden]),select,textarea");
  const named=e=>Boolean(e.getAttribute("aria-label")?.trim()||e.getAttribute("aria-labelledby")?.trim()||e.textContent?.trim()||e.getAttribute("title")?.trim());
  const nav=performance.getEntriesByType("navigation")[0];
  const bound=n=>Math.max(0,Math.min(1000000,Math.round(Number(n)||0)));
  return {url:expected,metrics:{
    titleLength:bound(document.title.trim().length),descriptionLength:bound(document.querySelector('meta[name="description"]')?.content?.trim().length),
    languagePresent:Number(Boolean(document.documentElement.lang.trim())),
    h1:bound(select("h1").length),h2:bound(select("h2").length),h3:bound(select("h3").length),
    links:bound(select("a[href]").length),images:bound(imgs.length),imagesMissingAlt:bound(imgs.filter(e=>!e.hasAttribute("alt")).length),
    buttons:bound(buttons.length),buttonsWithoutObviousName:bound(buttons.filter(e=>!named(e)).length),
    fields:bound(fields.length),fieldsWithoutObviousLabel:bound(fields.filter(e=>!e.labels?.length&&!e.getAttribute("aria-label")&&!e.getAttribute("aria-labelledby")&&!e.title).length),
    viewportWidth:bound(innerWidth),viewportHeight:bound(innerHeight),documentWidth:bound(document.documentElement.scrollWidth),
    navigationTimingAvailable:Number(Boolean(nav)),domContentLoadedMs:bound(nav?.domContentLoadedEventEnd),loadMs:bound(nav?.loadEventEnd)
  }};
}
async function approvedActiveAuditTab(tabId,url){
  const tab=await chrome.tabs.get(tabId).catch(()=>null);
  return Boolean(tab?.active&&tab.status==="complete"&&activeAuditUrl(tab.url)===url);
}
async function handleActiveTabAudit(message,sender){
  if(message.type==="codeAnalyzerReadActiveAudit"){
    if(!codeAnalyzerSender(sender))return {ok:false};
    return {ok:true,report:(await chrome.storage.local.get(ACTIVE_AUDIT_KEY))[ACTIVE_AUDIT_KEY]||null};
  }
  if(sender.tab||sender.url!==chrome.runtime.getURL("sidepanel.html"))return {ok:false,error:"Use the extension sidebar."};
  if(message.type==="activeAuditReadSaved"||message.type==="activeAuditSyncSaved"){
    const report=(await chrome.storage.local.get(ACTIVE_AUDIT_KEY))[ACTIVE_AUDIT_KEY]||null;
    if(message.type==="activeAuditReadSaved")return {ok:true,report};
    if(!report)return {ok:true,status:"empty"};
    if(!Number.isInteger(message.tabId))return {ok:false,error:"Open CodeAnalyzer dashboard first."};
    try{
      const tab=await chrome.tabs.get(message.tabId);
      const url=new URL(tab.url);
      if(!tab.active||!CODEANALYZER_ORIGINS.includes(url.origin)||url.pathname!=="/dashboard")return {ok:false,error:"Open CodeAnalyzer dashboard first."};
      const result=await chrome.scripting.executeScript({target:{tabId:tab.id},args:[url.origin,report],func:(origin,saved)=>{
        if(window.top!==window||location.origin!==origin||location.pathname!=="/dashboard")return false;
        window.postMessage({type:"CODEANALYZER_ACTIVE_AUDIT_V1",report:saved},origin);
        return true;
      }});
      return result?.[0]?.result===true?{ok:true,status:"sent"}:{ok:false,error:"Dashboard changed or is unavailable."};
    }catch{return {ok:false,error:"Dashboard is unavailable. The report remains saved."};}
  }
  if(message.type==="activeAuditPreview"){
    activeAuditPreview=null;
    const url=activeAuditUrl(message.url);
    if(!url||!Number.isInteger(message.tabId)||!await approvedActiveAuditTab(message.tabId,url))return {ok:false,error:"Open an authorized, public HTTPS page and click the extension toolbar icon."};
    try{
      const result=await chrome.scripting.executeScript({target:{tabId:message.tabId},func:captureActiveAudit,args:[url]});
      const evidence=result?.[0]?.result;
      if(!evidence||evidence.error||evidence.url!==url||!await approvedActiveAuditTab(message.tabId,url))return {ok:false,error:evidence?.error||"Page changed or capture failed."};
      const id=crypto.randomUUID();
      activeAuditPreview={id,tabId:message.tabId,url,evidence,until:Date.now()+120000};
      return {ok:true,id,evidence};
    }catch{return {ok:false,error:"Cannot inspect this page. Check the site-specific permission in Edge. No evidence collected."};}
  }
  if(message.type==="activeAuditCancel"){activeAuditPreview=null;return {ok:true};}
  if(message.type!=="activeAuditAnalyze")return {ok:false};
  const preview=activeAuditPreview;activeAuditPreview=null;
  if(message.approved!==true||!preview||preview.id!==message.id||preview.until<Date.now())return {ok:false,error:"Review a fresh capture first."};
  if(analysisRunning||fixBusy)return {ok:false,error:"Another Codex job is running. Capture again when it finishes."};
  const job={automatic:false,cancelled:false,cancel:null};analysisRunning=job;
  try{
    if(!await approvedActiveAuditTab(preview.tabId,preview.url))return {ok:false,error:"The approved tab changed. Capture again."};
    const caps=await requestNativeCodex({version:1,type:"codex_capabilities"},job,10000);
    if(caps?.activeTabAuditVersion!==1)return {ok:false,error:"Reinstall the updated native host."};
    const result=await requestNativeCodex({version:1,type:"active_tab_audit",approved:true,evidence:preview.evidence},job);
    if(result?.ok!==true)return {ok:false,error:String(result?.error||"Codex audit failed.").slice(0,300)};
    let r;try{r=JSON.parse(result.output);}catch{return {ok:false,error:"Codex did not return JSON."};}
    if(!r||r.status!=="partial"||typeof r.summary!=="string"||r.summary.length>4000||!Array.isArray(r.observations)||r.observations.length>12||!r.observations.every(o=>o&&["category","finding","evidence","recommendation"].every(k=>typeof o[k]==="string"&&o[k].length<=2000)))return {ok:false,error:"Invalid structural audit report."};
    const report={id:preview.id,url:preview.url,createdAt:new Date().toISOString(),status:"partial",summary:r.summary,observations:r.observations.map(({category,finding,evidence,recommendation})=>({category,finding,evidence,recommendation})),source:"codex-agent-reported",mode:"active-tab",metrics:preview.evidence.metrics};
    await chrome.storage.local.set({[ACTIVE_AUDIT_KEY]:report});
    return {ok:true};
  }catch(e){return {ok:false,error:String(e?.message||"Audit failed.").slice(0,300)};}
  finally{if(analysisRunning===job)analysisRunning=null;}
}
