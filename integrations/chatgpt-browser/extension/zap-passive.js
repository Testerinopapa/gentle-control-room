/* Adapted from ZAP passive rules 10040 (MixedContentScanRule) and
 * 10019 (ContentTypeMissingScanRule), Apache-2.0.
 * Copyright 2012 The ZAP Development Team. See vendor/zap-LICENSE.
 * Upstream revision 534a80e5a17c1c10de04f07d985190e65e51df9f.
 * Restricted browser adaptation: categorical evidence only, no proxy,
 * additional requests, resource URLs, cookie inspection or form submission.
 */
"use strict";
function reviewZapContentType(headers){
  if(!Array.isArray(headers)||!headers.length)return {status:"unavailable",checks:[]};
  const values=headers.filter(h=>typeof h?.name==="string"&&h.name.toLowerCase()==="content-type");
  if(values.some(h=>typeof h.value!=="string"))return {status:"unavailable",checks:[]};
  const review=!values.length||values.some(h=>!h.value.trim());
  return {status:review?"review":"observed",checks:review?[{rule:"zap:content-type",category:"Security",severity:"low",kind:"review",finding:"Review response media type",evidence:"The observed document response has a missing or empty Content-Type header.",recommendation:"Configure the correct Content-Type for the delivered document and verify normal browser rendering."}]:[]};
}
// This function executes in the selected document's isolated world.
// Adapt only the explicit HTTP resource reference portion of ZAP 10040.
function reviewZapMixedContent(expected){
  if(location.href!==expected||window.top!==window||document.readyState!=="complete"||location.protocol!=="https:")return {status:"unavailable",checks:[]};
  const elements=document.querySelectorAll("script[src],img[src],iframe[src],audio[src],video[src],source[src],track[src],embed[src],input[type=image][src],object[data],link[rel~=stylesheet][href]");
  const limit=5000;
  let references=0;
  for(let i=0;i<Math.min(elements.length,limit);i++){
    const e=elements[i],attr=e.localName==="object"?"data":e.localName==="link"?"href":"src";
    const value=e.getAttribute(attr);
    if(typeof value==="string"&&/^http:/i.test(value.trim()))references++;
  }
  const checks=references?[{rule:"zap:mixed-content",category:"Security",severity:"low",kind:"review",finding:"Review insecure resource references",evidence:references+" explicit HTTP resource reference(s) observed in the current HTTPS document. Actual loading, upgrading or blocking was not verified.",recommendation:"Review these resource declarations in the application source and use HTTPS equivalents. Verify normal page behavior after changes."}]:[];
  return {status:elements.length>limit?"partial":"completed",examined:Math.min(elements.length,limit),httpReferences:references,checks};
}


// Adapted from ZAP CookieSecureFlag, CookieHttpOnly and CookieSameSite
// scan rules at the pinned revision above. No cookie identity, value, domain,
// path, expiry timestamp or raw header leaves this classifier.
function reviewZapCookies(headers,visible=false,now=Date.now()){
  const base={status:"unavailable",observed:0,assessed:0,skippedExpired:0,skippedMalformed:0,missingSecure:0,missingHttpOnly:0,missingSameSite:0,invalidSameSite:0,sameSiteNone:0,checks:[]};
  if(!visible||!Array.isArray(headers)||!headers.length)return base;
  const cookies=headers.filter(h=>typeof h?.name==="string"&&h.name.toLowerCase()==="set-cookie");
  const result={...base,observed:cookies.length};
  if(!cookies.length)return {...result,status:"no-cookie-evidence"};
  for(const h of cookies.slice(0,200)){
    if(typeof h.value!=="string"||h.value.length>16384){result.skippedMalformed++;continue;}
    const parts=h.value.split(";");
    const first=parts.shift()||"";
    if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+\s*=/.test(first.trim())||/[\r\n]/.test(h.value)){
      result.skippedMalformed++;continue;
    }
    // A combined header cannot be parsed reliably as independent cookies.
    if(/,\s*[!#$%&'*+.^_`|~0-9A-Za-z-]+\s*=/.test(h.value)){result.skippedMalformed++;continue;}
    const attrs=new Map();
    for(const part of parts){
      const i=part.indexOf("=");
      const name=(i<0?part:part.slice(0,i)).trim().toLowerCase();
      if(["secure","httponly","samesite","max-age","expires"].includes(name))attrs.set(name,i<0?null:part.slice(i+1).trim());
    }
    const maxAge=attrs.get("max-age");
    const validAge=typeof maxAge==="string"&&/^-?\d+$/.test(maxAge);
    const expires=Date.parse(attrs.get("expires")||"");
    if(validAge?Number(maxAge)<=0:Number.isFinite(expires)&&expires<=now){result.skippedExpired++;continue;}
    result.assessed++;
    if(!attrs.has("secure"))result.missingSecure++;
    if(!attrs.has("httponly"))result.missingHttpOnly++;
    const sameSite=attrs.get("samesite")?.toLowerCase();
    if(!attrs.has("samesite"))result.missingSameSite++;
    else if(sameSite==="none")result.sameSiteNone++;
    else if(!["lax","strict"].includes(sameSite))result.invalidSameSite++;
  }
  result.status=result.skippedMalformed||cookies.length>200?"partial":result.assessed?"completed":"no-cookie-evidence";
  return finalizeZapCookieCounts(result);
}
function finalizeZapCookieCounts(result){
  result={...result,checks:[]};
  const add=(count,rule,finding,recommendation)=>{
    if(count)result.checks.push({rule,category:"Security",severity:"low",kind:"review",finding,evidence:count+" observed non-expired Set-Cookie declaration(s) matched this attribute review.",recommendation});
  };
  add(result.missingSecure,"zap:cookie-secure","Review cookie Secure attributes","Use Secure for cookies that should only travel over HTTPS; verify application requirements.");
  add(result.missingHttpOnly,"zap:cookie-httponly","Review cookie HttpOnly attributes","Use HttpOnly for cookies that do not require script access; verify their intended purpose.");
  add(result.missingSameSite+result.invalidSameSite+result.sameSiteNone,"zap:cookie-samesite","Review cookie SameSite attributes","Review missing, invalid or None SameSite values. Choose Lax or Strict where compatible; None can be intentional and requires Secure in modern browsers. Verify legitimate cross-site flows.");
  return result;
}

const ZAP_COOKIE_COUNT_FIELDS=["observed","assessed","skippedExpired","skippedMalformed","missingSecure","missingHttpOnly","missingSameSite","invalidSameSite","sameSiteNone"];
// Count declarations, not unique stored cookies; do not retain cookie identities.
function combineZapCookieCounts(main,secondary,limited=false){
  const result={status:"unavailable",checks:[],scope:"main-document-and-same-origin-responses",mainResponses:main&&main.status!=="unavailable"?1:0,secondaryResponses:secondary?.responses||0};
  for(const field of ZAP_COOKIE_COUNT_FIELDS)result[field]=(main?.[field]||0)+(secondary?.[field]||0);
  const visible=result.mainResponses+result.secondaryResponses>0;
  result.status=limited||main?.status==="partial"||secondary?.partial?"partial":result.assessed?"completed":visible?"no-cookie-evidence":"unavailable";
  return finalizeZapCookieCounts(result);
}


// Adapted from ZAP ServerHeaderInfoLeakScanRule (default threshold),
// XPoweredByHeaderInfoLeakScanRule, XAspNetVersionScanRule and
// XBackendServerInformationLeakScanRule at the pinned revision.
// Only fixed header categories and counts are returned; never raw values.
function reviewZapDisclosure(headers){
  const result={status:"unavailable",serverHeaders:0,serverVersionHints:0,poweredByHeaders:0,aspNetVersionHeaders:0,aspNetMvcVersionHeaders:0,backendServerHeaders:0,skippedMalformed:0,checks:[]};
  if(!Array.isArray(headers)||!headers.length)return result;
  const fields={"server":"serverHeaders","x-powered-by":"poweredByHeaders","x-aspnet-version":"aspNetVersionHeaders","x-aspnetmvc-version":"aspNetMvcVersionHeaders","x-backend-server":"backendServerHeaders"};
  for(const header of headers.slice(0,512)){
    const name=typeof header?.name==="string"?header.name.toLowerCase():"";
    if(!Object.hasOwn(fields,name))continue;
    if(typeof header.value!=="string"||header.value.length>8192||/[\r\n]/.test(header.value)){result.skippedMalformed++;continue;}
    result[fields[name]]++;
    // Upstream pattern .*\d.* is intentionally a hint, not version proof.
    if(name==="server"&&/\d/.test(header.value))result.serverVersionHints++;
  }
  const add=(count,rule,finding,evidence,recommendation)=>{
    if(count)result.checks.push({rule,category:"Security",severity:"low",kind:"review",finding,evidence:count+" "+evidence,recommendation});
  };
  add(result.serverVersionHints,"zap:disclosure-server-version","Review server version disclosure","Server header value(s) contain digits, matching the upstream version hint. Actual software and versions are unverified.","Review the public-facing Server header and suppress unnecessary version details where supported. Confirm service compatibility.");
  add(result.poweredByHeaders,"zap:disclosure-powered-by","Review X-Powered-By disclosure","X-Powered-By header occurrence(s) observed.","Remove unnecessary framework identification headers from public responses where supported.");
  add(result.aspNetVersionHeaders+result.aspNetMvcVersionHeaders,"zap:disclosure-aspnet-version","Review ASP.NET version disclosure","ASP.NET or ASP.NET MVC version header occurrence(s) observed.","Review framework version header settings and suppress unnecessary version details.");
  add(result.backendServerHeaders,"zap:disclosure-backend-server","Review backend server disclosure","X-Backend-Server header occurrence(s) observed.","Review reverse proxy and application response headers; avoid exposing internal infrastructure identifiers unnecessarily.");
  result.status=result.skippedMalformed||headers.length>512?"partial":"completed";
  return result;
}
