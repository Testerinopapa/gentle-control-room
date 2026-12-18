"use strict";
// Serialize the existing local report view using only static, printable elements.
// Never include attributes or markup supplied by a saved report.
function auditExportEscape(value){
  return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
}
function auditExportContent(node){
  if(node?.nodeType===3)return auditExportEscape(node.textContent);
  if(node?.nodeType!==1)return "";
  const tag=String(node.tagName||"").toLowerCase();
  if(!["article","section","h3","h4","p","details","summary","code","pre"].includes(tag))return "";
  return "<"+tag+(tag==="details"?" open":"")+">"+Array.from(node.childNodes||[]).map(auditExportContent).join("")+"</"+tag+">";
}
async function buildPrintableAuditHtml(report,renderedReport){
  const json=JSON.stringify(report,null,2);
  const content=auditExportContent(renderedReport);
  const counts={critical:0,high:0,medium:0,low:0,other:0};
  const observations=Array.isArray(report.observations)?report.observations:[];
  let reviewCount=0;
  for(const observation of observations){
    if(report.scope==="security"&&(observation?.category!=="Security"||observation.kind!=="review"))continue;
    reviewCount++;
    counts[Object.hasOwn(counts,observation?.severity)?observation.severity:"other"]++;
  }
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(json))),v=>v.toString(16).padStart(2,"0")).join("");
  const escape=auditExportEscape;
  const countCards=Object.entries(counts).map(([label,count])=>"<div><strong>"+count+"</strong><span>"+label+"</span></div>").join("");
  const scope=report.scope==="security"
    ?"This public-page report contains passive review signals only. Authentication and authorization, private-data exposure, full API behavior, DNS/email policy validity, TLS configuration and other hosts are not assessed by the browser. Optional public DNS presence checks are separate and do not validate policy. Any attached external configuration or documentation results are separately labeled as user-supplied, not verified by this audit. Any OpenHack benchmark summary describes only the separate fictional source fixture, never this website. No overall exposure grade is assigned."
    :"Legacy structural audit: detected issues and review signals refer to selected automated checks only; coverage of security vulnerabilities is not established.";
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>Website audit report</title><style>'+
    '@page{size:A4;margin:16mm}*{box-sizing:border-box}body{font:16px/1.5 Arial,sans-serif;color:#17253b;background:#fff;margin:0 auto;padding:32px;max-width:880px;overflow-wrap:anywhere}header{border-bottom:3px solid #233c60;padding-bottom:16px}h1{font-size:30px;line-height:1.15;margin:8px 0}h2{font-size:21px;color:#233c60;margin-top:28px}h3{font-size:18px;color:#233c60;border-bottom:1px solid #cbd5e1;padding-bottom:4px}h4{font-size:16px;margin-bottom:4px}p{margin:8px 0}.meta{color:#42546e}.notice{border-left:4px solid #64748b;padding:12px 16px;background:#f1f5f9}.counts{display:flex;gap:8px;flex-wrap:wrap}.counts div{flex:1;min-width:85px;border:1px solid #cbd5e1;border-radius:6px;padding:12px}.counts strong,.counts span{display:block}.counts strong{font-size:26px}.counts span{text-transform:capitalize;color:#42546e}section{border-top:1px solid #dce4ee;margin-top:14px;padding-top:8px}details{margin:12px 0}summary{font-weight:bold}pre,code{white-space:pre-wrap;overflow-wrap:anywhere}footer{margin-top:28px;border-top:1px solid #cbd5e1;padding-top:14px}footer code{display:block}h2,h3,h4{break-after:avoid}p{orphans:3;widows:3}@media print{body{padding:0}.counts{break-inside:avoid}.notice{background:white}}'+
    '</style></head><body><header><p class="meta">Gentle Control Room · Local evidence report</p><h1>Website audit</h1><p>'+escape(report.url)+'</p><p class="meta">Captured '+escape(report.createdAt)+' · Report '+escape(report.id)+'</p></header><main><h2>Executive summary</h2><p>'+escape(report.summary)+'</p><div class="counts">'+countCards+'</div><p class="meta">'+reviewCount+' '+(report.scope==="security"?"current-page security review signal(s); counts are not verified vulnerabilities.":"current-page automated observation(s); counts are not site-wide.")+'</p><h2>Scope and limits</h2><p class="notice">'+escape(scope)+'</p><h2>Detailed observations and coverage</h2>'+content+'</main><footer><h2>Evidence integrity</h2><p>SHA-256 of the exact UTF-8 Download JSON export for this saved report:</p><code>'+hash+'</code><p class="meta">The digest can detect a change to that JSON file. It is not a signature, timestamp certification, independent validation or proof of exploitability. No additional collection was performed. Open the printable file in your browser and use Print / Save as PDF.</p></footer></body></html>';
}
