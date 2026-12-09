/* Adapted from MDN HTTP Observatory, MPL-2.0:
 * 354b442c397606fea27dc44470490c73f880c34b, src/analyzer/tests/{strict-transport-security,x-content-type-options,referrer-policy,x-frame-options,csp}.js.
 * Narrow offline adaptation: no scanner, network requests, grades, raw values,
 * cookie inspection, preload or certificate claims. See vendor/observatory-LICENSE.
 */
"use strict";
const HEADER_AUDIT_KEY="gcrHeaderAuditV1";
let headerAuditQueue=Promise.resolve();
function headerAuditSerial(fn){
  const result=headerAuditQueue.then(fn);
  headerAuditQueue=result.catch(()=>{});
  return result;
}
function classifySecurityHeaders(headers){
  if(!Array.isArray(headers)||!headers.length)return {status:"unavailable",checks:[]};
  const allowed=new Set(["strict-transport-security","x-content-type-options","referrer-policy","x-frame-options","content-security-policy","content-security-policy-report-only"]);
  const map=new Map();
  for(const h of headers){
    const name=typeof h?.name==="string"?h.name.toLowerCase():"";
    if(!allowed.has(name))continue;
    if(typeof h.value!=="string"||h.value.length>32768)return {status:"unavailable",checks:[]};
    const values=map.get(name)||[];values.push(h.value);map.set(name,values);
  }
  const checks=[],results={};
  const values=name=>map.get(name)||[];
  const add=(rule,status,severity,finding,evidence,recommendation)=>{
    results[rule]=status;
    if(status==="review")checks.push({rule:"headers:"+rule,category:"Security",severity,kind:"review",finding,evidence,recommendation});
  };
  // Observatory six-month threshold; stricter numeric validation here.
  const hsts=values("strict-transport-security");
  const maxAge=hsts.length===1&&!hsts[0].includes(",")?hsts[0].split(";").map(x=>x.trim()).filter(x=>/^max-age\s*=/i.test(x)):[];
  const age=maxAge.length===1?/^max-age\s*=\s*(\d+)$/i.exec(maxAge[0]):null;
  const hstsOk=Boolean(age&&Number(age[1])>=15552000);
  add("hsts",hstsOk?"observed":"review","medium","Review HTTPS transport policy",hsts.length?"Observed HSTS header does not meet the selected six-month max-age check.":"HSTS header not observed on this response; preload status is unknown.","Review the HTTPS configuration and adopt an appropriate HSTS policy after validating HTTPS coverage. Verify preload and subdomain requirements separately.");
  const nosniff=values("x-content-type-options");
  add("nosniff",nosniff.length===1&&nosniff[0].trim().toLowerCase()==="nosniff"?"observed":"review","low","Review MIME sniffing protection",nosniff.length?"Expected nosniff value not verified.":"X-Content-Type-Options header not observed.","Review response content types and configure X-Content-Type-Options: nosniff where appropriate.");
  // Observatory selects the last recognized policy. Browser defaults and HTML
  // policies are outside this response-only check.
  const safe=["no-referrer","same-origin","strict-origin","strict-origin-when-cross-origin"];
  const other=["origin","origin-when-cross-origin","unsafe-url","no-referrer-when-downgrade"];
  const referrer=values("referrer-policy");
  const policy=referrer.join(",").split(",").map(x=>x.trim().toLowerCase()).filter(x=>safe.includes(x)||other.includes(x)).at(-1);
  results["referrer-policy"]=!referrer.length?"browser-default-not-verified":safe.includes(policy)?"observed":"review";
  if(results["referrer-policy"]==="review")add("referrer-policy","review","low","Review referrer privacy policy","Explicit response policy is not in the selected privacy-preserving set, or is unrecognized.","Review privacy requirements and choose an appropriate Referrer-Policy. Verify effective policy including document overrides.");
  const csp=values("content-security-policy"),reportOnly=values("content-security-policy-report-only");
  const hasCsp=csp.some(x=>x.trim());
  add("csp",hasCsp?"present-not-evaluated":"review","medium","Review enforced Content Security Policy",hasCsp?"Enforced response CSP present; policy strength not evaluated.":reportOnly.some(x=>x.trim())?"Only a report-only response CSP was observed.":"No enforced response CSP observed; document policies have not been evaluated.","Review the application policy and deploy an appropriate enforced CSP after testing. Header presence alone does not establish protection.");
  const xfo=values("x-frame-options");
  const frameDirective=csp.some(x=>/(?:^|[;,])\s*frame-ancestors(?:\s|;|,|$)/i.test(x));
  const validXfo=xfo.length===1&&["deny","sameorigin"].includes(xfo[0].trim().toLowerCase());
  if(frameDirective)results["framing"]="csp-directive-present-not-evaluated";
  else add("framing",validXfo?"observed":"review","medium","Review framing restrictions",validXfo?"Recognized X-Frame-Options observed.":"Neither a recognized X-Frame-Options value nor a response CSP frame-ancestors directive was observed.","Confirm intended embedding behavior and configure appropriate framing restrictions. Verify actual effective policy separately.");
  return {status:"completed",engine:"MDN HTTP Observatory (adapted response-only subset)",revision:"354b442c397606fea27dc44470490c73f880c34b",results,checks};
}
async function armSecurityHeaders(tabId,url,previousDocumentId=null){
  if(!chrome.webRequest?.onCompleted||!chrome.storage?.session)return {ok:false,error:"Header observation is unavailable in this browser."};
  return headerAuditSerial(async()=>{
    if(!await approvedActiveAuditTab(tabId,url))return {ok:false,error:"Select a completed public page first."};
    await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{tabId,url,previousDocumentId,armedAt:Date.now(),until:Date.now()+120000}});
    return {ok:true};
  });
}
async function observeSecurityHeaders(details){
  if(!Number.isInteger(details?.tabId)||details.tabId<0||details.type!=="main_frame"||details.frameId!==0||details.statusCode!==200||!details.documentId||details.method!=="GET")return;
  await headerAuditSerial(async()=>{
    const state=(await chrome.storage.session.get(HEADER_AUDIT_KEY))[HEADER_AUDIT_KEY];
    if(!state)return;
    if(state.until<Date.now()){await chrome.storage.session.remove(HEADER_AUDIT_KEY);return;}
    if(state.result||state.previousDocumentId===details.documentId||state.tabId!==details.tabId||state.url!==details.url||details.timeStamp<state.armedAt||!activeAuditUrl(details.url))return;
    // Only the explicitly armed document is classified, and raw values are discarded.
    const result=classifySecurityHeaders(details.responseHeaders);
    await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...state,documentId:details.documentId,result}});
  });
}
async function takeSecurityHeaders(tabId,url,documentId){
  if(!chrome.storage?.session)return {status:"not-captured",checks:[]};
  return headerAuditSerial(async()=>{
    const state=(await chrome.storage.session.get(HEADER_AUDIT_KEY))[HEADER_AUDIT_KEY];
    if(!state)return {status:"not-captured",checks:[]};
    if(state.until<Date.now()){await chrome.storage.session.remove(HEADER_AUDIT_KEY);return {status:"not-captured",checks:[]};}
    if(state.tabId!==tabId||state.url!==url)return {status:"not-captured",checks:[]};
    await chrome.storage.session.remove(HEADER_AUDIT_KEY);
    return state.result&&documentId&&state.documentId===documentId?state.result:{status:"not-captured",checks:[]};
  });
}
async function clearSecurityHeaders(tabId){
  if(!chrome.storage?.session)return;
  await headerAuditSerial(async()=>{
    const state=(await chrome.storage.session.get(HEADER_AUDIT_KEY))[HEADER_AUDIT_KEY];
    if(state&&(tabId===undefined||state.tabId===tabId))await chrome.storage.session.remove(HEADER_AUDIT_KEY);
  });
}
// Only the explicitly disclosed Audit current page click can initiate one
// normal reload. Do not bypass cache, retry, accept a redirect, or submit forms.
let headerReloadBusy=false;
async function reloadForSecurityHeaders(tabId,url,previousDocumentId){
  if(headerReloadBusy||!previousDocumentId||!chrome.tabs?.reload||!chrome.webRequest?.onCompleted||!chrome.storage?.session)return false;
  headerReloadBusy=true;
  try{
    const armed=await armSecurityHeaders(tabId,url,previousDocumentId);
    if(!armed.ok)return false;
    if(!await approvedActiveAuditTab(tabId,url)){await clearSecurityHeaders(tabId);return false;}
    try{await chrome.tabs.reload(tabId,{bypassCache:false});}
    catch{await clearSecurityHeaders(tabId);return false;}
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){
      const tab=await chrome.tabs.get(tabId).catch(()=>null);
      if(!tab?.active||activeAuditUrl(tab.url)!==url){await clearSecurityHeaders(tabId);return false;}
      const captured=await headerAuditSerial(async()=>{
        const state=(await chrome.storage.session.get(HEADER_AUDIT_KEY))[HEADER_AUDIT_KEY];
        return Boolean(state?.result&&state.tabId===tabId&&state.url===url&&state.documentId!==previousDocumentId);
      });
      if(captured&&tab.status==="complete")return true;
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    // A missing response is not a security finding. The caller rechecks
    // the current document and can still save the remaining passive checks.
    return false;
  }catch{
    await clearSecurityHeaders(tabId).catch(()=>{});
    return false;
  }finally{headerReloadBusy=false;}
}
// One passive listener; no blocking or request modification.
chrome.webRequest?.onCompleted?.addListener(details=>{void observeSecurityHeaders(details).catch(()=>{});},{urls:["https://*/*"],types:["main_frame"]},["responseHeaders"]);
