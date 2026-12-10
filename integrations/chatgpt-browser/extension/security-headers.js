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
  const cspEvaluation=typeof reviewObservedCsp==="function"?reviewObservedCsp(csp,reportOnly):{status:"unavailable",checks:[]};
  if(hasCsp&&cspEvaluation.status==="completed"){
    results.csp="selected-policy-checks-completed";
    for(const check of cspEvaluation.checks)checks.push({rule:check.rule,category:"Security",severity:"low",kind:"review",finding:check.category,evidence:check.count+" selected CSP review observation(s). Individual response policies only; combined enforcement not verified.",recommendation:check.recommendation});
  }
  const zapContentType=typeof reviewZapContentType==="function"?reviewZapContentType(headers):{status:"unavailable",checks:[]};
  const zapDisclosure=typeof reviewZapDisclosure==="function"?reviewZapDisclosure(headers):{status:"unavailable",checks:[]};
  return {zapDisclosure,zapContentType,cspEvaluation,status:"completed",engine:"MDN HTTP Observatory (adapted response-only subset)",revision:"354b442c397606fea27dc44470490c73f880c34b",results,checks};
}
async function armSecurityHeaders(tabId,url,previousDocumentId=null){
  if(!(chrome.webRequest?.onHeadersReceived||chrome.webRequest?.onCompleted)||!chrome.storage?.session)return {ok:false,error:"Header observation is unavailable in this browser."};
  return headerAuditSerial(async()=>{
    if(!await approvedActiveAuditTab(tabId,url))return {ok:false,error:"Select a completed public page first."};
    await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{tabId,url,previousDocumentId,armedAt:Date.now(),until:Date.now()+120000,diagnostic:{headersReceived:false,completed:false,httpStatus:null,fromCache:null,documentIdAvailable:false,code:"no-response-event"}}});
    return {ok:true};
  });
}
// Keep one bounded candidate, correlated by request ID. No raw headers,
// request IDs, document IDs or URLs are exported in diagnostics.
async function observeSecurityHeaders(details,stage="completed",cookieVisibility=false){
  if(!Number.isInteger(details?.tabId)||details.tabId<0||details.type!=="main_frame"||details.frameId!==0||details.method!=="GET")return;
  await headerAuditSerial(async()=>{
    const state=(await chrome.storage.session.get(HEADER_AUDIT_KEY))[HEADER_AUDIT_KEY];
    if(!state)return;
    if(state.until<Date.now()){await chrome.storage.session.remove(HEADER_AUDIT_KEY);return;}
    if(state.tabId!==details.tabId||!Number.isFinite(details.timeStamp)||details.timeStamp<state.armedAt)return;
    if(state.ambiguous)return;
    if(state.url!==details.url||!activeAuditUrl(details.url)){
      await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...state,ambiguous:true,result:null,candidate:null,diagnostic:{...state.diagnostic,code:"navigation-changed"}}});return;
    }
    const d={...state.diagnostic};
    if(stage==="before-request"){
      const id=typeof details.requestId==="string"&&details.requestId?details.requestId:null;
      if(!id||state.requestId||state.beforeRequestId){
        await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...state,ambiguous:true,result:null,candidate:null,diagnostic:{...d,code:"multiple-navigation-requests"}}});return;
      }
      await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...state,requestId:id,beforeRequestId:id,beforeRequestAt:details.timeStamp,diagnostic:{...d,requestStarted:true}}});return;
    }
    if(stage==="headers-received")d.headersReceived=true;else d.completed=true;
    d.httpStatus=Number.isInteger(details.statusCode)?details.statusCode:null;
    if(typeof details.fromCache==="boolean")d.fromCache=details.fromCache;
    d.documentIdAvailable=d.documentIdAvailable||Boolean(details.documentId);
    const requestId=typeof details.requestId==="string"?details.requestId:null;
    // Reject ambiguous concurrent requests rather than choose a likely match.
    if(state.requestId&&requestId&&state.requestId!==requestId){
      await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...state,result:null,candidate:null,ambiguous:true,diagnostic:{...d,code:"multiple-navigation-requests"}}});return;
    }
    if(state.ambiguous)return;
    const next={...state,requestId:state.requestId||requestId,diagnostic:d};
    if(details.documentId===state.previousDocumentId&&state.previousDocumentId){
      await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...next,ambiguous:true,result:null,candidate:null,diagnostic:{...d,code:"previous-document-id"}}});return;
    }
    if(state.documentId&&details.documentId&&state.documentId!==details.documentId){
      await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...next,ambiguous:true,result:null,candidate:null,diagnostic:{...d,code:"document-mismatch"}}});return;
    }
    if(stage==="headers-received")next.headersRequestId=requestId;
    if(stage==="completed")next.completedRequestId=requestId;
    if(details.statusCode>=300&&details.statusCode<400&&details.statusCode!==304){
      await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...next,ambiguous:true,result:null,candidate:null,diagnostic:{...d,code:"redirect-response"}}});return;
    }
    if(details.statusCode!==200){
      next.result=null;next.candidate=null;d.code=details.statusCode===304?"cache-revalidation":"non-200-response";
    }else{
      const classified=classifySecurityHeaders(details.responseHeaders);
      const sameRequest=Boolean(requestId&&state.requestId===requestId);
      if(classified.status==="completed"){
        // Only the already correlated early response may supply cookie evidence.
        // Later completion events can hide Set-Cookie; retain categorical evidence only.
        classified.zapCookies=stage==="headers-received"&&cookieVisibility&&typeof reviewZapCookies==="function"?reviewZapCookies(details.responseHeaders,true):sameRequest&&state.candidate?.zapCookies?state.candidate.zapCookies:{status:"unavailable",checks:[]};
      }
      const candidate=classified.status==="completed"?classified:sameRequest?state.candidate:null;
      next.candidate=candidate||null;
      const doc=details.documentId&&details.documentId!==state.previousDocumentId?details.documentId:sameRequest?state.documentId:null;
      next.documentId=doc||null;
      next.result=doc&&candidate?candidate:null;
      d.code=next.result?"captured":!candidate?"headers-unavailable":details.documentId===state.previousDocumentId?"previous-document-id":"document-id-missing";
    }
    await chrome.storage.session.set({[HEADER_AUDIT_KEY]:next});
  });
}
function headerUnavailable(code,diagnostic={}){
  return {status:"not-captured",checks:[],diagnostic:{...diagnostic,code}};
}
async function takeSecurityHeaders(tabId,url,documentId,attempt=null,navigation=null){
  if(!chrome.storage?.session)return headerUnavailable("session-storage-unavailable");
  return headerAuditSerial(async()=>{
    const state=(await chrome.storage.session.get(HEADER_AUDIT_KEY))[HEADER_AUDIT_KEY];
    if(!state)return headerUnavailable(attempt?.code||"not-armed");
    if(state.until<Date.now()){await chrome.storage.session.remove(HEADER_AUDIT_KEY);return headerUnavailable("capture-expired",state.diagnostic);}
    if(state.tabId!==tabId||state.url!==url)return headerUnavailable("tab-or-url-mismatch");
    await chrome.storage.session.remove(HEADER_AUDIT_KEY);
    const d=state.diagnostic||{};
    if(state.ambiguous)return headerUnavailable(d.code||"ambiguous-navigation",d);
    if(state.result&&documentId&&state.documentId===documentId)return {...withSecondaryCookieEvidence(state,state.result,documentId),diagnostic:{...d,code:"captured",correlation:"document-id"}};
    if(state.result||state.documentId)return headerUnavailable("document-mismatch",d);
    // Some Chromium response events omit documentId for a main-frame request.
    // Do not guess from URL alone: require the explicitly requested reload,
    // one started/received/completed request, a new injected document ID,
    // and matching reload navigation timing from that document.
    if(attempt?.code==="document-id-missing"&&state.previousDocumentId&&documentId&&documentId!==state.previousDocumentId&&
       !d.documentIdAvailable&&d.headersReceived&&d.completed&&d.httpStatus===200&&state.candidate&&
       state.beforeRequestId&&state.beforeRequestId===state.headersRequestId&&state.beforeRequestId===state.completedRequestId&&
       navigation?.type==="reload"&&Number.isFinite(navigation.timeOrigin)&&
       navigation.timeOrigin>=state.armedAt-1000&&Math.abs(navigation.timeOrigin-state.beforeRequestAt)<=5000){
      return {...withSecondaryCookieEvidence(state,state.candidate,documentId),diagnostic:{...d,code:"captured",correlation:"reload-request-and-new-document"}};
    }
    return headerUnavailable(d.code==="no-response-event"&&attempt?.code==="timeout"?"no-response-event-timeout":d.code||attempt?.code||"not-captured",d);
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
  if(headerReloadBusy)return {code:"capture-busy"};
  if(!previousDocumentId)return {code:"preflight-document-id-missing"};
  if(!chrome.tabs?.reload||!(chrome.webRequest?.onHeadersReceived||chrome.webRequest?.onCompleted))return {code:"browser-api-unavailable"};
  if(!chrome.storage?.session)return {code:"session-storage-unavailable"};
  headerReloadBusy=true;
  try{
    if(chrome.permissions?.contains&&!await chrome.permissions.contains({permissions:["webRequest"],origins:[new URL(url).origin+"/*"]}))return {code:"permission-missing"};
    const armed=await armSecurityHeaders(tabId,url,previousDocumentId);
    if(!armed.ok)return {code:"arm-failed"};
    if(!await approvedActiveAuditTab(tabId,url)){await clearSecurityHeaders(tabId);return {code:"tab-changed"};}
    try{await chrome.tabs.reload(tabId,{bypassCache:false});}
    catch{await clearSecurityHeaders(tabId);return {code:"reload-failed"};}
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){
      const tab=await chrome.tabs.get(tabId).catch(()=>null);
      if(!tab?.active||activeAuditUrl(tab.url)!==url){await clearSecurityHeaders(tabId);return {code:"tab-changed"};}
      const observed=await headerAuditSerial(async()=>{
        const state=(await chrome.storage.session.get(HEADER_AUDIT_KEY))[HEADER_AUDIT_KEY];
        return state?.tabId===tabId&&state.url===url&&(state.result||state.diagnostic?.completed)?state.diagnostic?.code:null;
      });
      if(observed&&tab.status==="complete")return {code:observed};
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    return {code:"timeout"};
  }catch{
    await clearSecurityHeaders(tabId).catch(()=>{});
    return {code:"capture-error"};
  }finally{headerReloadBusy=false;}
}
// Passive listeners only; no blocking, request modification or extra requests.
const headerRequestFilter={urls:["https://*/*"],types:["main_frame"]};
chrome.webRequest?.onBeforeRequest?.addListener(details=>{void observeSecurityHeaders(details,"before-request").catch(()=>{});},headerRequestFilter);
// Chromium hides Set-Cookie unless extraHeaders is requested. No cookies API,
// request headers or raw cookie persistence. Correlation precedes classification.
if(chrome.webRequest?.onHeadersReceived){
  try{chrome.webRequest.onHeadersReceived.addListener(details=>{void observeSecurityHeaders(details,"headers-received",true).catch(()=>{});},headerRequestFilter,["responseHeaders","extraHeaders"]);}
  catch{chrome.webRequest.onHeadersReceived.addListener(details=>{void observeSecurityHeaders(details,"headers-received").catch(()=>{});},headerRequestFilter,["responseHeaders"]);}
}
chrome.webRequest?.onCompleted?.addListener(details=>{void observeSecurityHeaders(details,"completed").catch(()=>{});},headerRequestFilter,["responseHeaders"]);


// Secondary responses are observed only inside the explicitly armed reload.
// Group by opaque browser document ID, never by URL alone. Retain bounded
// numeric summaries and request IDs for deduplication, not raw headers/paths.
const secondaryCookieTypes=["xmlhttprequest","script","stylesheet","image","font","media","other","ping"];
async function observeSecondaryCookies(details){
  if(!secondaryCookieTypes.includes(details?.type)||!["GET","POST"].includes(details.method)||
     details.frameId!==0||!Number.isInteger(details.tabId)||details.tabId<0||
     typeof details.documentId!=="string"||!details.documentId||details.documentId.length>128||
     typeof details.requestId!=="string"||!details.requestId||details.requestId.length>128||
     (details.documentLifecycle&&details.documentLifecycle!=="active")||
     !Number.isInteger(details.statusCode)||details.statusCode<200||details.statusCode>=300||
     !Array.isArray(details.responseHeaders)||!details.responseHeaders.length)return;
  await headerAuditSerial(async()=>{
    const state=(await chrome.storage.session.get(HEADER_AUDIT_KEY))[HEADER_AUDIT_KEY];
    if(!state||state.ambiguous||state.tabId!==details.tabId||!state.beforeRequestId||!state.previousDocumentId||
       details.documentId===state.previousDocumentId||(state.documentId&&details.documentId!==state.documentId)||
       !Number.isFinite(details.timeStamp)||details.timeStamp<state.beforeRequestAt||
       details.timeStamp>state.until||Date.now()>state.until)return;
    let origin;try{
      origin=new URL(state.url).origin;
      const u=new URL(details.url);
      if(u.origin!==origin||u.username||u.password||details.initiator!==origin)return;
    }catch{return;}
    if(chrome.tabs?.get){
      const tab=await chrome.tabs.get(state.tabId).catch(()=>null);
      if(!tab?.active||activeAuditUrl(tab.url)!==state.url)return;
    }else if(!await approvedActiveAuditTab(state.tabId,state.url))return;
    const groups=state.secondaryCookies||[];
    let group=groups.find(g=>g.documentId===details.documentId);
    if(!group){
      if(groups.length>=4){await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...state,secondaryLimited:true}});return;}
      group={documentId:details.documentId,responses:0,requestIds:[],partial:false};
      for(const field of ZAP_COOKIE_COUNT_FIELDS)group[field]=0;
      groups.push(group);
    }
    if(group.requestIds.includes(details.requestId))return;
    if(group.responses>=200||group.observed>=1000){
      group.partial=true;
    }else{
      const counts=reviewZapCookies(details.responseHeaders,true);
      group.requestIds.push(details.requestId);group.responses++;
      for(const field of ZAP_COOKIE_COUNT_FIELDS)group[field]+=counts[field]||0;
      group.partial=group.partial||counts.status==="partial";
    }
    await chrome.storage.session.set({[HEADER_AUDIT_KEY]:{...state,secondaryCookies:groups}});
  });
}
function withSecondaryCookieEvidence(state,main,documentId){
  if(typeof combineZapCookieCounts!=="function")return main;
  const secondary=state.secondaryCookies?.find(g=>g.documentId===documentId);
  return {...main,zapCookies:combineZapCookieCounts(main.zapCookies,secondary,Boolean(state.secondaryLimited))};
}
if(chrome.webRequest?.onHeadersReceived&&typeof reviewZapCookies==="function"){
  try{
    chrome.webRequest.onHeadersReceived.addListener(details=>{void observeSecondaryCookies(details).catch(()=>{});},{urls:["https://*/*"],types:secondaryCookieTypes},["responseHeaders","extraHeaders"]);
  }catch{/* main response still works; secondary visibility is unverified */}
}
