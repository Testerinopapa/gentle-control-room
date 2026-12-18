"use strict";
// One-shot, user-reviewed structural observations. No network calls, raw DOM,
// screenshot, cookies, form values, links, page text, or authenticated data.
const ACTIVE_AUDIT_KEY="gcrActiveTabAuditV1";
const ACTIVE_AUDIT_HISTORY="gcrActiveTabAuditHistoryV1";
function auditHistory(data){
  const candidates=[data[ACTIVE_AUDIT_KEY],...(Array.isArray(data[ACTIVE_AUDIT_HISTORY])?data[ACTIVE_AUDIT_HISTORY]:[])];
  const seen=new Set(),reports=[];
  for(const r of candidates){
    if(!r||r.mode!=="active-tab"||typeof r.id!=="string"||typeof r.url!=="string"||typeof r.summary!=="string"||!Array.isArray(r.observations)||seen.has(r.id))continue;
    seen.add(r.id);reports.push(r);
    if(reports.length===20)break;
  }
  return reports;
}
function buildSiteAuditCoverage(current,history){
  // The saved audit URLs have already passed the active-tab URL validation.
  const originOf=raw=>typeof raw==="string"?raw.match(/^(https:\/\/[a-z0-9.-]+)\/[^?#\\\s]*$/i)?.[1]?.toLowerCase()||null:null;
  const origin=originOf(current?.url);
  if(!origin||current.scope!=="security")return null;
  const seen=new Set(),pages=[],rules=new Map();
  for(const r of [current,...history]){
    if(r?.scope!=="security"||r.mode!=="active-tab"||r.source!=="local-automated-checks"||originOf(r.url)!==origin||seen.has(r.url)||!Array.isArray(r.observations))continue;
    seen.add(r.url);
    const page={url:r.url,reportId:r.id,createdAt:r.createdAt,reviewSignals:0,headerStatus:r.headers?.status||"unavailable",dependencyStatus:r.security?.status||"unavailable"};
    const pageRules=new Set();
    for(const o of r.observations){
      if(o?.category!=="Security"||o.kind!=="review"||typeof o.rule!=="string"||pageRules.has(o.rule))continue;
      pageRules.add(o.rule);
      if(!rules.has(o.rule))rules.set(o.rule,{rule:o.rule,finding:o.finding,affectedPages:0,pages:[]});
      const entry=rules.get(o.rule);entry.affectedPages++;entry.pages.push(r.url);
    }
    page.reviewSignals=pageRules.size;pages.push(page);
    if(pages.length===20)break;
  }
  return {origin,mode:"manually-audited-pages",pageCount:pages.length,uniqueReviewRules:rules.size,pages,reviewRules:[...rules.values()],limitations:"Latest saved security audit per exact URL on this origin, up to 20 reports. Includes only successfully audited pages, not unvisited pages or a site-wide security conclusion. Review signals are not verified vulnerabilities."};
}
// Import-only adapter for the documented checkdmarc 6.0.4 JSON result shape.
// No DNS requests, new findings, raw records, mail addresses or host inventories.
function normalizeCheckdmarcEvidence(raw,pageUrl){
  if(typeof raw!=="string"||raw.length>512000)return null;
  let host,parsed;
  try{
    const page=new URL(pageUrl);
    if(page.protocol!=="https:"||page.username||page.password)return null;
    host=page.hostname.toLowerCase();
    parsed=JSON.parse(raw);
  }catch{return null;}
  const records=Array.isArray(parsed)?parsed:[parsed];
  if(!records.length||records.length>20)return null;
  const matching=records.filter(r=>r&&typeof r==="object"&&!Array.isArray(r)&&typeof r.domain==="string"&&r.domain.toLowerCase().replace(/\.$/,"")===host);
  if(matching.length!==1)return null;
  const record=matching[0];
  const isObject=r=>r&&typeof r==="object"&&!Array.isArray(r);
  const listCount=arr=>Array.isArray(arr)&&arr.length<=10000?arr.length:null;
  const hasError=r=>typeof r?.error==="string"&&r.error.trim().length>0;
  const check=r=>{
    const status=!isObject(r)?"not-reported":hasError(r)?"reported-error":r.valid===true?"reported-valid":r.valid===false?"reported-invalid":"not-reported";
    return {status,warningCount:status==="not-reported"?null:listCount(r.warnings)};
  };
  const checks={spf:check(record.spf),dmarc:check(record.dmarc),mtaSts:check(record.mta_sts),smtpTlsReporting:check(record.smtp_tls_reporting)};
  const dnssec=record.dnssec===true?"reported-validated":record.dnssec===false?"reported-not-validated":"not-reported";
  const mx=record.mx;
  const mxStatus=!isObject(mx)?"not-reported":hasError(mx)?"reported-error":Array.isArray(mx.hosts)?"reported-result":"not-reported";
  const mxSummary={status:mxStatus,recordCount:mxStatus==="reported-result"?listCount(mx.hosts):null,warningCount:mxStatus==="not-reported"?null:listCount(mx.warnings)};
  const policy=record.dmarc?.tags?.p?.value;
  const reportedDmarcPolicy=checks.dmarc.status==="reported-valid"&&["none","quarantine","reject"].includes(policy)?policy:null;
  if(dnssec==="not-reported"&&mxStatus==="not-reported"&&Object.values(checks).every(c=>c.status==="not-reported"))return null;
  return {source:"checkdmarc-import",domain:host,schemaReference:"checkdmarc 6.0.4 documentation",producerVersion:"unverified",dnssec,mx:mxSummary,checks,reportedDmarcPolicy};
}
// Import-only adapter for Spectral JSON diagnostics from the OWASP API Security
// ruleset (2023). No document parsing, reference resolution, or API requests.
// A category count is not a vulnerability count or a completed category test.
function normalizeSpectralEvidence(raw){
  if(typeof raw!=="string"||raw.length>512000)return null;
  let diagnostics;
  try{diagnostics=JSON.parse(raw);}catch{return null;}
  if(!Array.isArray(diagnostics)||diagnostics.length>10000)return null;
  const categoryCounts=Array(10).fill(0);
  const diagnosticLevels={error:0,warning:0,information:0,hint:0};
  const levels=["error","warning","information","hint"];
  let otherCount=0;
  for(const d of diagnostics){
    if(!d||typeof d!=="object"||Array.isArray(d)||(typeof d.code!=="string"&&!Number.isInteger(d.code))||
      !Number.isInteger(d.severity)||d.severity<0||d.severity>3||!Array.isArray(d.path)||typeof d.message!=="string")return null;
    const match=typeof d.code==="string"?/^owasp:api(10|[1-9]):2023-[a-zA-Z0-9-]+$/.exec(d.code):null;
    if(!match){otherCount++;continue;}
    categoryCounts[Number(match[1])-1]++;
    diagnosticLevels[levels[d.severity]]++;
  }
  const recognizedCount=diagnostics.length-otherCount;
  if(diagnostics.length>0&&recognizedCount===0)return null;
  return {source:"spectral-json-import",rulesetReference:"Spectral OWASP API Security 2023",
    association:"user-selected-report-unverified",producerVersion:"unverified",
    diagnosticCount:diagnostics.length,recognizedCount,otherCount,categoryCounts,diagnosticLevels};
}
// Automated presence-only lookup through the documented Google Public DNS JSON
// endpoint. Only five standard public record questions for the selected hostname.
// Never contact mail servers or policy URLs, enumerate names, or retain RDATA.
const PUBLIC_DNS_PROVIDER="https://dns.google/resolve";
const PUBLIC_DNS_PERMISSION="https://dns.google/*";
function publicDnsQuestionSet(host){
  if(typeof host!=="string"||host.length>240||!host.includes(".")||/^(?:[0-9.]+)$/.test(host)||/\.(?:local|internal|localhost|test|invalid|example)$/i.test(host)||!host.split(".").every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(x)))return null;
  return [
    {id:"spf",name:host,type:16,marker:/^"?v=spf1(?:\s|"|$)/i},
    {id:"dmarc",name:"_dmarc."+host,type:16,marker:/^"?v=DMARC1(?:\s*;|"|$)/i},
    {id:"mx",name:host,type:15},
    {id:"mtaSts",name:"_mta-sts."+host,type:16,marker:/^"?v=STSv1(?:\s*;|"|$)/i},
    {id:"smtpTlsReporting",name:"_smtp._tls."+host,type:16,marker:/^"?v=TLSRPTv1(?:\s*;|"|$)/i}
  ];
}
function classifyPublicDnsAnswer(result,question){
  const unknown={status:"unavailable",count:null,dnssec:"unknown"};
  const canonical=name=>typeof name==="string"?name.toLowerCase().replace(/\.$/,""):null;
  if(!result||result.TC!==false||![0,3].includes(result.Status)||
     !Array.isArray(result.Question)||result.Question.length!==1||
     canonical(result.Question[0]?.name)!==question.name||result.Question[0]?.type!==question.type)return unknown;
  const answers=result.Answer===undefined?[]:result.Answer;
  if(!Array.isArray(answers)||answers.length>100||answers.some(a=>!a||canonical(a.name)!==question.name||a.type!==question.type||typeof a.data!=="string"||a.data.length>8192))return unknown;
  if(result.Status===3&&answers.length)return unknown;
  const dnssec=result.AD===true?"resolver-reports-authenticated":result.AD===false?"not-reported-authenticated":"unknown";
  const matching=question.type===15?answers:answers.filter(a=>question.marker.test(a.data));
  const status=matching.length?"record-observed":result.Status===3?"name-not-found":"no-matching-record-observed";
  return {status,count:matching.length,dnssec};
}
async function readPublicDnsJson(response){
  if(!response?.ok||!/^application\/(?:json|dns-json)\b/i.test(response.headers.get("content-type")||""))return null;
  const length=Number(response.headers.get("content-length")||0);
  if(length>65536||!response.body?.getReader)return null;
  const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
  let total=0,text="";
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>65536){await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }finally{reader.releaseLock();}
}
async function runPublicDnsReview(url){
  let host;
  try{const selected=new URL(url);if(selected.protocol!=="https:"||selected.username||selected.password||selected.port||selected.search||selected.hash)return null;host=selected.hostname.toLowerCase();}catch{return null;}
  const questions=publicDnsQuestionSet(host);
  if(!questions)return null;
  const unavailable=()=>({status:"unavailable",count:null,dnssec:"unknown"});
  const base={source:"google-public-dns-json",hostname:host,checkedAt:new Date().toISOString()};
  const failed=()=>({...base,status:"unavailable",checks:Object.fromEntries(questions.map(q=>[q.id,unavailable()]))});
  try{
    if(!await chrome.permissions.contains({origins:[PUBLIC_DNS_PERMISSION]})||typeof AbortSignal?.timeout!=="function")return failed();
  }catch{return failed();}
  const results=await Promise.all(questions.map(async q=>{
    try{
      const target=new URL(PUBLIC_DNS_PROVIDER);
      target.searchParams.set("name",q.name);
      target.searchParams.set("type",String(q.type));
      target.searchParams.set("cd","0");
      target.searchParams.set("edns_client_subnet","0.0.0.0/0");
      const res=await fetch(target.href,{credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(5000)});
      return [q.id,classifyPublicDnsAnswer(await readPublicDnsJson(res),q)];
    }catch{return [q.id,unavailable()];}
  }));
  const completed=results.filter(([,r])=>r.status!=="unavailable").length;
  return {...base,status:completed===questions.length?"completed":completed?"partial":"unavailable",checks:Object.fromEntries(results)};
}
function recentPublicDnsReview(history,url,now=Date.now()){
  let host;
  try{host=new URL(url).hostname.toLowerCase();}catch{return null;}
  return history.map(r=>r.publicDnsEvidence).find(e=>{
    const t=Date.parse(e?.checkedAt);
    return e?.source==="google-public-dns-json"&&e.hostname===host&&Number.isFinite(t)&&now>=t&&now-t<(e.status==="completed"?86400000:300000);
  })||null;
}
let activeAuditPreview=null,activeAuditSaving=false;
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
  const checks=[];
  const add=(rule,category,severity,kind,finding,evidence,recommendation)=>checks.push({rule,category,severity,kind,finding,evidence,recommendation});
  const title=document.title.trim(),description=document.querySelector('meta[name="description"]')?.content?.trim()||"";
  if(!title)add("missing-title","SEO","high","detected","Missing page title","Title length: 0","Add a unique, descriptive title element.");
  if(!description)add("missing-description","SEO","medium","detected","Missing meta description","No nonempty meta description","Add a concise description of the page content.");
  const descriptions=document.querySelectorAll('meta[name="description" i]').length;
  if(descriptions>1)add("duplicate-description","SEO","medium","detected","Multiple meta descriptions",descriptions+" description elements","Keep one descriptive meta description for this page.");
  const canonicals=Array.from(document.querySelectorAll('link[rel~="canonical" i]'));
  if(canonicals.length>1)add("duplicate-canonical","SEO","medium","review","Multiple canonical declarations",canonicals.length+" canonical link elements","Verify the intended canonical URL and keep a single declaration.");
  if(canonicals.some(e=>{try{const raw=e.getAttribute("href")?.trim();return !raw||!["http:","https:"].includes(new URL(raw,document.baseURI).protocol);}catch{return true;}}))add("invalid-canonical","SEO","medium","detected","Invalid canonical declaration","At least one canonical link has an empty or unsupported URL","Specify a valid HTTP(S) canonical URL.");
  const fragmentLinks=select('a[href^="#"]').filter(e=>{
    const href=e.getAttribute("href");if(!href||href==="#"||href.startsWith("#:~:"))return false;
    try{const id=decodeURIComponent(href.slice(1));return id.toLowerCase()!=="top"&&!document.getElementById(id)&&!Array.from(document.getElementsByName(id)).some(n=>n.localName==="a");}catch{return false;}
  });
  if(fragmentLinks.length)add("missing-fragment-target","Navigation","medium","review","Fragment links lack a current document target",fragmentLinks.length+" visible same-page link(s) without a matching ID or named anchor","Check whether these are navigation links or JavaScript controls. Repair missing anchor targets where appropriate.");
  const headings=select("h1,h2,h3,h4,h5,h6");
  const h1Count=headings.filter(e=>e.tagName==="H1").length;
  if(h1Count===0)add("missing-h1","SEO","medium","review","No visible H1","Visible H1 count: 0","Check whether the page has a clear primary heading.");
  if(h1Count>1)add("multiple-h1","SEO","low","review","Multiple visible H1 headings","Visible H1 count: "+h1Count,"Verify that top-level headings reflect the page structure.");
  const skips=[];
  let previous=0;
  for(const e of headings){const level=Number(e.tagName.slice(1));if(previous&&level>previous+1)skips.push(previous+" → "+level);previous=level;}
  if(skips.length)add("heading-order","SEO","medium","review","Heading levels skip a level",skips.length+" transition(s): "+skips.slice(0,6).map(v=>"H"+v.replace(" → "," → H")).join(", "),"Review the heading outline and avoid unnecessary skipped levels.");
  const overflow=Math.max(0,document.documentElement.scrollWidth-innerWidth);
  if(overflow>2)add("horizontal-overflow","Layout","medium","review","Document wider than viewport",overflow+" px beyond the viewport at "+innerWidth+" px width","Inspect wide elements and test at narrower viewport widths; intentional horizontal scrolling may be valid.");
  const broken=imgs.filter(e=>e.complete&&e.naturalWidth===0&&(e.currentSrc||e.getAttribute("src")||e.getAttribute("srcset"))).length;
  if(broken)add("image-load","Resources","medium","review","Images have no decoded width",broken+" visible image(s) marked complete with naturalWidth 0","Inspect image sources and loading errors; a single observation cannot establish the cause.");
  // A covered center is a layout review signal, not proof of an unusable control.
  let covered=0,sampled=0;
  for(const e of select("a[href],button,[role=button],input:not([type=hidden]),select,textarea").slice(0,250)){
    const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    if(x<0||x>=innerWidth||y<0||y>=innerHeight||getComputedStyle(e).pointerEvents==="none")continue;
    const top=document.elementFromPoint(x,y);if(!top)continue;
    sampled++;if(top!==e&&!e.contains(top)&&!top.contains(e))covered++;
  }
  if(covered)add("covered-controls","Layout","medium","review","Possible covered interactive elements",covered+" of "+sampled+" sampled control centers covered by another element","Inspect the overlapping elements; intentional menus, dialogs and overlays can produce this result.");
  const timing=n=>Number.isFinite(n)&&n>0?bound(n):null;
  const fcp=performance.getEntriesByName("first-contentful-paint","paint")[0];
  const performanceSnapshot={ttfbMs:timing(nav?.responseStart),firstContentfulPaintMs:timing(fcp?.startTime),domContentLoadedMs:timing(nav?.domContentLoadedEventEnd),loadMs:timing(nav?.loadEventEnd)};
  if(performanceSnapshot.ttfbMs!==null&&performanceSnapshot.ttfbMs>800)add("ttfb","Performance","medium","review","Slow initial response in this session",performanceSnapshot.ttfbMs+" ms navigation responseStart","Repeat under documented conditions and inspect redirects, network and server response times.");
  if(performanceSnapshot.firstContentfulPaintMs!==null&&performanceSnapshot.firstContentfulPaintMs>1800)add("fcp","Performance","medium","review","Late first contentful paint in this session",performanceSnapshot.firstContentfulPaintMs+" ms FCP","Repeat measurements and review render-blocking resources. This is not a Core Web Vitals assessment.");
  return {url:expected,checks,performance:performanceSnapshot,metrics:{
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
// axe is a packaged, hash-verified library, loaded into the isolated extension world.
async function runActiveAxe(expected){
  if(location.href!==expected||window.top!==window||document.readyState!=="complete")return {error:"Page changed or is still loading."};
  const text=(document.body?.innerText||"").slice(0,1800);
  if(/access denied|verify (?:that )?you are human|are you (?:a )?human|checking your browser|just a moment|security check|error 15|captcha|request blocked/i.test(document.title+" "+text)||document.querySelector('input[type="password"]')||!document.body||text.trim().length<80)return {error:"Page content is restricted, private, or not sufficiently loaded."};
  if(globalThis.axe?.version!=="4.10.3")return {status:"unavailable",checks:[],incompleteRules:0,violationRules:0};
  const result=await globalThis.axe.run(document,{iframes:false,runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]},resultTypes:["violations","incomplete"]});
  const impact={critical:"critical",serious:"high",moderate:"medium",minor:"low"};
  // Resolve only unambiguous light-DOM targets. Export positional paths, not
  // site-provided IDs, classes, selector attributes, raw HTML or text.
  const locate=node=>{
    if(!Array.isArray(node.target)||node.target.length!==1||typeof node.target[0]!=="string")return null;
    try{
      const matches=document.querySelectorAll(node.target[0]);
      if(matches.length!==1)return null;
      let e=matches[0],parts=[];
      while(e){
        const tag=e.localName;
        if(!/^[a-z][a-z0-9-]*$/.test(tag)||tag.includes("-"))return null;
        let index=1;
        for(let sibling=e.previousElementSibling;sibling;sibling=sibling.previousElementSibling)if(sibling.localName===tag)index++;
        parts.unshift(tag+":nth-of-type("+index+")");
        e=e.parentElement;
        if(parts.length>24)return null;
      }
      return parts.join(" > ").length<=800?parts.join(" > "):null;
    }catch{return null;}
  };
  const fixes={
    "meta-viewport":{instructions:"Remove user-scalable=no or restrictive maximum-scale from the existing viewport declaration. Verify that users can zoom to 200%.",example:'<meta name="viewport" content="width=device-width, initial-scale=1">'},
    "scrollable-region-focusable":{instructions:"Ensure the scroll region has a keyboard-focusable descendant or can itself receive focus. Keep its focus indicator visible and give a named region an appropriate accessible name.",example:'<div tabindex="0" role="region" aria-label="Results" style="overflow: auto;">…</div>'},
    "button-name":{instructions:"Give the button meaningful visible text or an accessible name that describes its action.",example:'<button type="button" aria-label="Open menu">…</button>'},
    "image-alt":{instructions:"Describe informative images and use empty alt text only for genuinely decorative images.",example:'<img src="image.jpg" alt="Describe the relevant image content">'},
    "label":{instructions:"Associate the field with an appropriate visible label.",example:'<label for="search">Search</label><input id="search" type="search">'},
    "link-name":{instructions:"Provide link text that explains the destination or purpose.",example:'<a href="/help">Help center</a>'},
    "color-contrast":{instructions:"Adjust text and background colors to meet the relevant WCAG contrast ratio. Verify the actual rendered colors and interaction states.",example:'color: #222; background-color: #fff;'}
  };
  const checks=result.violations.filter(v=>/^[a-z0-9-]+$/.test(v.id)).map(v=>({
    rule:"axe:"+v.id,category:"Accessibility",severity:impact[v.impact]||"medium",kind:"detected",
    finding:String(v.help).slice(0,300),evidence:"axe-core "+v.id+" · "+v.nodes.length+" affected node(s)",
    affectedNodes:v.nodes.length,
    locations:v.nodes.slice(0,8).map(locate).filter(Boolean),
    fix:Object.hasOwn(fixes,v.id)?fixes[v.id]:null,
    recommendation:"Resolve the "+v.id+" rule violation. "+String(v.description).slice(0,400)+" See "+(String(v.helpUrl).startsWith("https://dequeuniversity.com/")?String(v.helpUrl).split("?")[0]:"https://dequeuniversity.com/rules/axe/4.10/"+v.id)
  }));
  const rank={critical:0,high:1,medium:2,low:3};
  checks.sort((a,b)=>rank[a.severity]-rank[b.severity]);
  return {status:"completed",checks:checks.slice(0,40),incompleteRules:result.incomplete.length,violationRules:result.violations.length};
}
// Retire.js runs offline against already-observed script URL hints. No fetch,
 // source reads, global-object probes, payloads, or browsing. URL strings stay
 // in the isolated world and are never exported to reports or Codex.
function runActiveRetire(expected){
  if(location.href!==expected||window.top!==window||document.readyState!=="complete")return {error:"Page changed or is still loading."};
  const text=(document.body?.innerText||"").slice(0,1800);
  if(/access denied|verify (?:that )?you are human|are you (?:a )?human|checking your browser|just a moment|security check|error 15|captcha|request blocked/i.test(document.title+" "+text)||document.querySelector('input[type="password"]')||!document.body||text.trim().length<80)return {error:"Page content is restricted, private, or not sufficiently loaded."};
  const engine=globalThis.GcrRetire,repo=globalThis.GcrRetireRepository;
  if(engine?.version!=="6.1.2"||!repo)return {status:"unavailable",matches:[]};
  // Exclude upstream synthetic test entries and non-component metadata.
  const catalog=Object.fromEntries(Object.entries(repo).filter(([name,v])=>name!=="retire-example"&&/^[a-z0-9@._/-]{1,100}$/i.test(name)&&v?.extractors&&Array.isArray(v.vulnerabilities)));
  const urls=new Set();
  let limited=false,failed=0;
  for(const entry of performance.getEntriesByType("resource")){
    if(entry.initiatorType!=="script")continue;
    try{
      const u=new URL(entry.name);
      if(!["https:","http:"].includes(u.protocol)||u.username||u.password||u.pathname.length>1024)continue;
      const clean=u.origin+u.pathname;
      if(urls.has(clean))continue;
      if(urls.size>=200){limited=true;break;}
      urls.add(clean);
    }catch{}
  }
  const matches=new Map(),rank={critical:0,high:1,medium:2,low:3,unknown:4};
  for(const url of urls){
    try{
      const results=[...engine.scanUri(url,catalog),...engine.scanFileName(new URL(url).pathname,catalog)];
      for(const result of results){
        if(!Object.hasOwn(catalog,result.component)||typeof result.version!=="string"||!/^\d[0-9A-Za-z._+-]{0,49}$/.test(result.version)||!Array.isArray(result.vulnerabilities)||!result.vulnerabilities.length)continue;
        const key=result.component+" "+result.version;
        if(matches.has(key))continue;
        let severity="unknown";
        const advisoryIds=new Set();
        for(const v of result.vulnerabilities){
          if(Object.hasOwn(rank,v.severity)&&rank[v.severity]<rank[severity])severity=v.severity;
          for(const id of Array.isArray(v.identifiers?.CVE)?v.identifiers.CVE:[])if(typeof id==="string"&&/^CVE-\d{4}-\d{4,}$/.test(id))advisoryIds.add(id);
          const gh=v.identifiers?.githubID;
          if(typeof gh==="string"&&/^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/i.test(gh))advisoryIds.add(gh);
        }
        matches.set(key,{component:result.component,version:result.version,severity,advisoryCount:result.vulnerabilities.length,advisoryIds:[...advisoryIds].slice(0,30),confidence:"version-hint"});
      }
    }catch{failed++;}
  }
  const sorted=[...matches.values()].sort((a,b)=>rank[a.severity]-rank[b.severity]||a.component.localeCompare(b.component));
  return {status:urls.size===0?"no-script-evidence":failed||limited||sorted.length>30?"partial":"completed",engine:"Retire.js",engineVersion:"6.1.2",databaseRevision:"d85a8a0ca29f81360362993101c5072ef7556a51",scannedScriptUrls:urls.size,failedScriptUrls:failed,limited,matchedComponents:sorted.length,matches:sorted.slice(0,30)};
}
// Internal correlation only. Absolute timing is not retained in the report.
function readHeaderReloadNavigation(expected){
  if(location.href!==expected||window.top!==window||document.readyState!=="complete")return null;
  const nav=performance.getEntriesByType("navigation")[0];
  if(!nav||nav.name!==expected||nav.redirectCount!==0)return null;
  return {type:nav.type,timeOrigin:performance.timeOrigin};
}
async function approvedActiveAuditTab(tabId,url){
  const tab=await chrome.tabs.get(tabId).catch(()=>null);
  return Boolean(tab?.active&&tab.status==="complete"&&activeAuditUrl(tab.url)===url);
}
// Local-only execution coverage; completion does not mean a page is secure.
// Never include raw errors, URLs, or page evidence in these status rows.
function buildAuditEngineCoverage(evidence,codexStatus){
  const security=evidence.security||{},headers=evidence.headers||{},policy=headers.cspEvaluation||{},zap=evidence.zap||{};
  const row=(id,name,status,detail)=>({id,name,status,detail});
  const result=(id,name,source,states,defaultDetail)=> {
    const [status,detail]=Object.hasOwn(states,source)?states[source]:["unavailable",defaultDetail];
    return row(id,name,status,detail);
  };
  const dependencyStatus=security.status==="partial"&&Number.isInteger(security.scannedScriptUrls)&&security.scannedScriptUrls>0&&security.failedScriptUrls>=security.scannedScriptUrls?"failed":security.status;
  const coverage=[
    result("retire",security.engineVersion==="6.1.2"?"Retire.js 6.1.2":"Retire.js",dependencyStatus,{
      completed:["completed","Observed script URL hints processed; installed versions remain unverified."],
      partial:["partial","Some script hints or results exceeded limits or could not be processed."],
      failed:["failed","Dependency inspection could not complete."],
      "no-script-evidence":["insufficient-evidence","No eligible observed script URLs."]
    },"Dependency engine or database unavailable."),
    result("headers","HTTP response headers",headers.status==="not-captured"&&headers.diagnostic?.code==="observer-unavailable"?"unavailable":headers.status,{
      completed:["completed","Selected checks ran on a matching document response."],
      failed:["failed","Header inspection failed."],
      "not-captured":["insufficient-evidence","No verified matching response was captured."]
    },"Header evidence or observer unavailable."),
    result("csp","CSP Evaluator",policy.status,{
      completed:["completed","Selected checks ran on individual enforced response policies."],
      limited:["partial","Policy count or size exceeded the review bounds."],
      failed:["failed","Policy evaluation did not complete."],
      "not-observed":["insufficient-evidence","No enforced response policy observed."],
      "report-only":["insufficient-evidence","Only report-only response policies observed."]
    },headers.status==="completed"?"Policy evaluator unavailable.":"Requires a verified response header capture.")
  ];
  if(headers.status!=="completed"&&coverage[2].status==="unavailable")coverage[2].status="insufficient-evidence";
  if(evidence.securityFocus){
    coverage.push(
      result("zap-mixed-content","Adapted ZAP rules · mixed content",zap.mixedContent?.status,{
        completed:["completed","Selected resource declarations inspected."],
        partial:["partial","Resource declaration limit reached."],
        failed:["failed","Resource inspection did not complete."]
      },"Resource inspection unavailable."),
      result("zap-content-type","Adapted ZAP rules · response media type",zap.contentType?.status,{
        observed:["completed","Response media type check completed."],
        review:["completed","Response media type check completed with a review signal."]
      },"Requires usable response header evidence."),
      result("zap-cookies","Adapted ZAP rules · cookie attributes",zap.cookies?.status||"not-assessed",{
        completed:["completed","Observed non-expired cookie declarations on the selected document and eligible same-origin responses reviewed."],
        partial:["partial","Some declarations were malformed or exceeded the inspection bounds."],
        "no-cookie-evidence":["insufficient-evidence","No assessable non-expired Set-Cookie declarations observed."],
        "not-assessed":["not-assessed","No cookie evidence in this report."]
      },"Set-Cookie visibility or matching response evidence unavailable."),
      result("zap-disclosure","Adapted ZAP rules · information disclosure",zap.disclosure?.status,{
        completed:["completed","Selected technology-disclosure headers assessed on the main response."],
        partial:["partial","Some response header evidence exceeded inspection bounds or was malformed."]
      },"Matching response header evidence unavailable.")
    );
    if(headers.status!=="completed"&&coverage[4].status==="unavailable")coverage[4].status="insufficient-evidence";
  }else{
    coverage.push(result("axe","axe-core",evidence.accessibility?.status,{
      completed:["completed","Selected accessibility rules ran."]
    },"Accessibility engine unavailable."));
  }
  coverage.push(result("codex","Codex interpretation",codexStatus,{
    completed:["completed","Optional interpretation completed."],
    failed:["failed","Optional interpretation failed; local findings retained."],
    "invalid-output":["failed","Interpretation did not match the required output schema."],
    "not-needed":["not-assessed","No review signals were selected for interpretation."],
    skipped:["not-assessed","Optional Codex interpretation not requested."]
  },"Optional interpretation unavailable; local findings retained."));
  return coverage;
}

async function appendOpenHackBenchmark(report,job,phase){
  const add=(status,detail)=>report.engineCoverage.push({id:"openhack",name:"OpenHack · isolated source benchmark",status,detail});
  if(!["router","experts","triage"].includes(phase)){
    add("not-assessed","Not requested. OpenHack uses a separate authorized source fixture; the public page is not its target.");
    return;
  }
  let response;
  try{
    const caps=await requestNativeCodex({version:1,type:"codex_capabilities"},job,10000);
    if(caps?.openhackBenchmarkVersion!==1){add("unavailable","Update the native host with OpenHack benchmark support.");return;}
    response=await requestNativeCodex({type:"openhack_benchmark",version:1,approved:true,phase},job,700000);
  }catch{add("failed","The isolated benchmark did not complete. Page observations are unaffected.");return;}
  if(response?.status==="unavailable"){add("unavailable","Install the isolated benchmark with the native-host installer.");return;}
  const keys=["routingUnits","scenarios","reviewed","candidates","triaged","findings"];
  if(!["partial","completed","failed"].includes(response?.status)||response.scope!=="isolated-source-benchmark"||
    response.expert!=="broken-access-control"||response.phase!==phase||!["router","experts","triage","none"].includes(response.nextPhase)||
    !keys.every(k=>Number.isSafeInteger(response[k])&&response[k]>=0&&response[k]<=100)||
    response.reviewed>response.scenarios||response.triaged>response.candidates||response.findings>response.triaged||
    typeof response.validated!=="boolean"||(response.status==="completed")!==response.validated||
    (!response.validated&&response.findings!==0)){
    add("failed","No validated benchmark summary returned. No public-site vulnerability inference.");return;
  }
  const summary={scope:response.scope,expert:response.expert,phase,nextPhase:response.nextPhase,status:response.status,validated:response.validated};
  for(const k of keys)summary[k]=response[k];
  report.openhackBenchmark=summary;
  const next={router:"Route benchmark",experts:"Review recorded scenarios",triage:"Triage recorded candidates",none:"No further phase queued"}[summary.nextPhase];
  add(summary.status,summary.routingUnits+" routing unit(s); "+summary.reviewed+" of "+summary.scenarios+" scenario(s) reviewed; "+summary.triaged+" of "+summary.candidates+" candidate(s) triaged; "+summary.findings+" final finding(s) in the isolated benchmark only. "+(summary.validated?"Upstream validation passed. ":"Not yet fully validated. ")+"Next: "+next+". Not findings about this website.");
}

// Keep local diagnostics out of the optional Codex prompt. Only retain bounded
// counts and scores for advisory IDs already present in this report.
async function appendLocalReview(report,job){
  let response;
  try{
    const bytes=new TextEncoder().encode(new URL(report.url).origin);
    const originKey=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
    response=await requestNativeCodex({type:"local_security_review",version:1,approved:true,originKey},job,700000);
  }catch(e){
    const timeout=e?.code==="bridge-timeout"||e?.message==="Codex bridge timed out.";
    const failed=["host-exited","host-communication","bridge-disconnected"].includes(e?.code);
    response={status:timeout?"timeout":failed?"failed":"unavailable"};
  }
  const add=(id,name,status,detail)=>report.engineCoverage.push({id,name,status,detail});
  for(const [id,name] of [["spectral","Spectral · OWASP 2023"],["presidio","Microsoft Presidio"],["cvss","CVSS · js-cvss"],
    ["retireContent","Retire.js · supplied script"],["checkdmarc","checkdmarc · supplied policies"],
    ["sslyze","SSLyze · authorized loopback lab"],["zap","OWASP ZAP · recorded responses"]]){
    const result=response?.[id];
    const status=result?.status??response?.status;
    if(status==="unavailable"||response?.errorCode==="unsupported-host"){
      add(id,name,"unavailable","Local integration or dependency unavailable. No result.");
      continue;
    }
    if(status==="not-assessed"){
      add(id,name,status,"No local input supplied for this origin.");
      continue;
    }
    if(status!=="completed"||!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(result?.version||"")){
      add(id,name,"failed",status==="timeout"?"Local execution timed out.":"Local review did not return a valid result.");
      continue;
    }
    const label=name+" "+result.version;
    const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000;
    if(id==="spectral"&&result.ruleset==="2.0.1"&&Array.isArray(result.categories)&&result.categories.length===10&&result.categories.every(count)){
      const counts=result.categories.map((n,i)=>n?"API"+(i+1)+" ("+n+")":"").filter(Boolean);
      report.localApiReview={version:result.version,ruleset:result.ruleset,categoryCounts:result.categories};
      add(id,label,"completed",(counts.length?"Review documentation diagnostics by category · "+counts.join(", "):"No OWASP diagnostics returned.")+" Supplied OpenAPI JSON only. Verify the documented controls against the implementation.");
    }else if(id==="presidio"&&count(result.emails)&&count(result.cards)){
      report.localPrivacyReview={version:result.version,emails:result.emails,cards:result.cards};
      add(id,label,"completed","Supplied text only · "+result.emails+" possible email and "+result.cards+" possible payment card matches. Review and remove unnecessary identifiers. Text discarded.");
    }else if(id==="cvss"&&result.scores&&typeof result.scores==="object"&&!Array.isArray(result.scores)){
      const ids=new Set((report.security?.matches||[]).flatMap(m=>m.advisoryIds||[]));
      const scores=Object.entries(result.scores).filter(([key,value])=>ids.has(key)&&Number.isFinite(value)&&value>=0&&value<=10);
      if(!scores.length){add(id,label,"not-assessed","No supplied scores matched observed advisory IDs.");continue;}
      report.localCvss={version:result.version,baseScores:Object.fromEntries(scores)};
      add(id,label,"completed","CVSS 3.1 base scores from supplied vectors · "+scores.map(([key,value])=>key+" "+value.toFixed(1)).join(", ")+". Verify the component version and advisory applicability.");
    }else if(id==="retireContent"&&[result.identified,result.flagged,result.hashes].every(count)&&
      result.flagged<=result.identified&&result.hashes<=result.identified){
      add(id,label,result.identified?"completed":"insufficient-evidence",result.identified+" distinct component/version match(es), "+result.hashes+
        " by upstream hash and "+(result.identified-result.hashes)+" by content pattern. "+result.flagged+" matched advisories. Verify the deployed file and upgrade affected versions.");
    }else if(id==="checkdmarc"&&[result.spf,result.dmarc].every(v=>["valid","invalid","warnings","requires-dns"].includes(v))){
      add(id,label,[result.spf,result.dmarc].includes("requires-dns")?"partial":"completed",
        "SPF · "+result.spf+" / DMARC · "+result.dmarc+". Review syntax and warnings against the authoritative records. No DNS or delivery validation.");
    }else if(id==="sslyze"&&["TLS_1_0","TLS_1_1","TLS_1_2","TLS_1_3","SSL_3_0"].includes(result.protocol)&&
      typeof result.labCA==="boolean"&&count(result.deployments)&&result.deployments>0&&count(result.trusted)&&result.trusted<=result.deployments){
      add(id,label,"completed","Loopback fixture only · "+result.protocol+" · "+result.trusted+" of "+result.deployments+
        " certificate deployments validated with "+(result.labCA?"built-in stores plus supplied lab CA":"built-in stores")+
        ". Review untrusted chains. No public-site TLS conclusion.");
    }else if(id==="zap"&&Array.isArray(result.rules)&&result.rules.length<=200&&
      result.rules.every(rule=>Number.isSafeInteger(rule.id)&&rule.id>0&&[0,1,2,3].includes(rule.risk)&&count(rule.instances))){
      const summary=result.rules.map(r=>"ZAP "+r.id+" ("+["informational","low","medium","high"][r.risk]+", "+r.instances+" instances)");
      add(id,label,"completed",(summary.join(", ")||"No alerts reported.")+" Recorded responses only. Review each rule in the ZAP alert catalogue. No requests replayed.");
    }else add(id,name,"failed","Malformed local result discarded.");
  }
}

async function handleActiveTabAudit(message,sender){
  if(sender.tab||sender.url!==chrome.runtime.getURL("sidepanel.html"))return {ok:false,error:"Use the extension sidebar."};
  if(message.type==="activeAuditReadHistory")return {ok:true,reports:auditHistory(await chrome.storage.local.get([ACTIVE_AUDIT_KEY,ACTIVE_AUDIT_HISTORY]))};
  if(["activeAuditImportMailEvidence","activeAuditImportApiEvidence"].includes(message.type)){
    const isApi=message.type==="activeAuditImportApiEvidence";
    if(message.authorized!==true||typeof message.reportId!=="string")return {ok:false,error:"Select a saved audit and permitted local results."};
    if(activeAuditSaving)return {ok:false,error:"Another audit is saving. Try again when it finishes."};
    activeAuditSaving=true;
    try{
      const reports=auditHistory(await chrome.storage.local.get([ACTIVE_AUDIT_KEY,ACTIVE_AUDIT_HISTORY]));
      const index=reports.findIndex(r=>r.id===message.reportId&&r.scope==="security"&&r.source==="local-automated-checks");
      if(index<0)return {ok:false,error:"Choose a saved security audit first."};
      const summary=isApi?normalizeSpectralEvidence(message.json):normalizeCheckdmarcEvidence(message.json,reports[index].url);
      if(!summary)return {ok:false,error:isApi?"Cannot import. Choose a Spectral JSON diagnostic array (max 512 KB) with OWASP 2023 rules or an empty result.":"Cannot import. Use one matching hostname in a checkdmarc JSON export (max 512 KB) containing supported results."};
      const field=isApi?"apiDocumentationEvidence":"domainMailEvidence";
      reports[index]={...reports[index],[field]:{...summary,importedAt:new Date().toISOString()}};
      await chrome.storage.local.set({[ACTIVE_AUDIT_KEY]:reports[0],[ACTIVE_AUDIT_HISTORY]:reports});
      return {ok:true,reports};
    }finally{activeAuditSaving=false;}
  }
  if(message.type==="activeAuditPreview"){
    activeAuditPreview=null;
    const url=activeAuditUrl(message.url);
    if(!url||!Number.isInteger(message.tabId)||!await approvedActiveAuditTab(message.tabId,url))return {ok:false,error:"Open an authorized, public HTTPS page and click the extension toolbar icon."};
    try{
      let result=await chrome.scripting.executeScript({target:{tabId:message.tabId},func:captureActiveAudit,args:[url]});
      let evidence=result?.[0]?.result;
      if(!evidence||evidence.error||evidence.url!==url||!await approvedActiveAuditTab(message.tabId,url))return {ok:false,error:evidence?.error||"Page changed or capture failed."};
      const securityFocus=message.scope==="security";
      let headerAttempt=null;
      if(securityFocus&&message.reloadForHeaders===true&&typeof reloadForSecurityHeaders==="function"){
        const previousDocumentId=result[0].documentId;
        headerAttempt=await reloadForSecurityHeaders(message.tabId,url,previousDocumentId);
        if(!await approvedActiveAuditTab(message.tabId,url)){
          await clearSecurityHeaders(message.tabId);
          return {ok:false,error:"Page changed or did not finish loading. Audit stopped."};
        }
        // Revalidate public content and use only evidence from the resulting
        // document, never mix pre-reload script entries and response headers.
        result=await chrome.scripting.executeScript({target:{tabId:message.tabId},func:captureActiveAudit,args:[url]});
        evidence=result?.[0]?.result;
        if(!evidence||evidence.error||evidence.url!==url||!await approvedActiveAuditTab(message.tabId,url)){
          await clearSecurityHeaders(message.tabId);
          return {ok:false,error:evidence?.error||"Page changed or capture failed."};
        }
      }
      const target=result[0].documentId?{tabId:message.tabId,documentIds:[result[0].documentId]}:{tabId:message.tabId};
      let accessibility={status:"unavailable",checks:[],incompleteRules:0,violationRules:0};
      try{
        if(!securityFocus){
        await chrome.scripting.executeScript({target,files:["vendor/axe.min.js"]});
        const a=await chrome.scripting.executeScript({target,func:runActiveAxe,args:[url]});
        if(a?.[0]?.result?.error)return {ok:false,error:a[0].result.error};
        if(a?.[0]?.result?.status==="completed")accessibility=a[0].result;
        }
      }catch{ /* local checks still work; incomplete accessibility coverage is explicit */ }
      let security={status:"unavailable",matches:[]};
      try{
        await chrome.scripting.executeScript({target,files:["vendor/retire.js","vendor/retire-repository.js"]});
        const r=await chrome.scripting.executeScript({target,func:runActiveRetire,args:[url]});
        if(r?.[0]?.result?.error)return {ok:false,error:r[0].result.error};
        if(["completed","partial","no-script-evidence"].includes(r?.[0]?.result?.status))security=r[0].result;
      }catch{ security={status:"failed",matches:[]}; }
      if(!await approvedActiveAuditTab(message.tabId,url))return {ok:false,error:"Page changed during audit."};
      evidence.security=security;
      evidence.securityFocus=securityFocus;
      let headerNavigation=null;
      if(headerAttempt?.code==="document-id-missing"&&result[0].documentId){
        try{
          const nav=await chrome.scripting.executeScript({target,func:readHeaderReloadNavigation,args:[url]});
          if(nav?.[0]?.documentId===result[0].documentId)headerNavigation=nav[0].result;
        }catch{/* missing correlation evidence remains unavailable */}
      }
      // Bounded passive tail for naturally occurring same-origin requests.
      if(securityFocus&&["captured","document-id-missing"].includes(headerAttempt?.code)&&result[0].documentId){
        await new Promise(resolve=>setTimeout(resolve,4000));
        if(!await approvedActiveAuditTab(message.tabId,url))return {ok:false,error:"Page changed during audit."};
        const verified=await chrome.scripting.executeScript({target,func:readHeaderReloadNavigation,args:[url]});
        if(verified?.[0]?.documentId!==result[0].documentId||!verified[0].result)return {ok:false,error:"Document changed during audit."};
      }
      const headers=typeof takeSecurityHeaders==="function"?await takeSecurityHeaders(message.tabId,url,result[0].documentId,headerAttempt,headerNavigation):{status:"not-captured",checks:[],diagnostic:{code:"observer-unavailable"}};
      evidence.headers=headers;
      let mixed={status:"unavailable",checks:[]};
      if(securityFocus&&typeof reviewZapMixedContent==="function"){
        try{
          const z=await chrome.scripting.executeScript({target,func:reviewZapMixedContent,args:[url]});
          if(["completed","partial"].includes(z?.[0]?.result?.status)&&(!result[0].documentId||z[0].documentId===result[0].documentId))mixed=z[0].result;
        }catch{mixed={status:"failed",checks:[]};}
      }
      const contentType=headers.status==="completed"&&headers.zapContentType?headers.zapContentType:{status:"unavailable",checks:[]};
      const cookies=securityFocus&&headers.status==="completed"&&headers.zapCookies?headers.zapCookies:{status:"unavailable",checks:[]};
      const disclosure=securityFocus&&headers.status==="completed"&&headers.zapDisclosure?headers.zapDisclosure:{status:"unavailable",checks:[]};
      evidence.zap={engine:"ZAP (adapted passive subset)",revision:"534a80e5a17c1c10de04f07d985190e65e51df9f",mixedContent:mixed,contentType,cookies,disclosure};
      evidence.checks=[...(securityFocus?[]:evidence.checks||[]),...accessibility.checks,...headers.checks,...(securityFocus?[...mixed.checks,...contentType.checks,...cookies.checks,...disclosure.checks]:[])];
      if(security.matchedComponents>0){
        const first=security.matches[0]?.severity;
        evidence.checks.push({rule:"retire:dependency-review",category:"Security",severity:["critical","high","medium","low"].includes(first)?first:"medium",kind:"review",finding:"Possible vulnerable JavaScript dependencies",evidence:security.matchedComponents+" component/version hint(s) matched Retire.js advisories. URL-based identification only; actual loaded versions and applicability are unverified.",recommendation:"Verify the actual installed dependency versions against the advisory database, upgrade affected dependencies to supported patched releases, and rerun the check. A URL match does not prove exploitability."});
      }
      evidence.accessibility={status:accessibility.status,violationRules:accessibility.violationRules,incompleteRules:accessibility.incompleteRules,reportedRules:accessibility.checks.length};
      const id=crypto.randomUUID();
      activeAuditPreview={id,tabId:message.tabId,url,evidence,publicDns:securityFocus&&message.publicDns===true,refreshDns:message.refreshDns===true,until:Date.now()+120000};
      return {ok:true,id,evidence};
    }catch{
      if(typeof clearSecurityHeaders==="function")await clearSecurityHeaders(message.tabId).catch(()=>{});
      return {ok:false,error:"Cannot inspect this page. Check the site-specific permission in Edge. No evidence collected."};
    }finally{
      if(typeof clearSecurityHeaders==="function")await clearSecurityHeaders(message.tabId).catch(()=>{});
    }
  }
  if(message.type==="activeAuditCancel"){activeAuditPreview=null;if(typeof clearSecurityHeaders==="function")await clearSecurityHeaders();return {ok:true};}
  if(message.type!=="activeAuditAnalyze")return {ok:false};
  const preview=activeAuditPreview;activeAuditPreview=null;
  if(message.approved!==true||!preview||preview.id!==message.id||preview.until<Date.now())return {ok:false,error:"Review a fresh capture first."};
  const localOnly=message.localOnly===true;
  const openhackPhase=preview.evidence.securityFocus&&["router","experts","triage"].includes(message.openhackPhase)?message.openhackPhase:null;
  const usesCodex=!localOnly||Boolean(openhackPhase);
  if(activeAuditSaving)return {ok:false,error:"Another audit is saving. Capture again when it finishes."};
  if(usesCodex&&(analysisRunning||fixBusy))return {ok:false,error:"Another Codex job is running. Capture again when it finishes."};
  const job={automatic:false,cancelled:false,cancel:null};activeAuditSaving=true;
  if(usesCodex)analysisRunning=job;
  try{
    if(!await approvedActiveAuditTab(preview.tabId,preview.url))return {ok:false,error:"The approved tab changed. Capture again."};
    // Local rule findings are authoritative for this report. Keep the existing
    // native protocol and optional Codex metrics commentary separate.
    const checks=preview.evidence.checks||[],rank={critical:0,high:1,medium:2,low:3};
    const observations=[...checks].sort((a,b)=>Number(b.category==="Security")-Number(a.category==="Security")||rank[a.severity]-rank[b.severity]);
    const detected=observations.filter(o=>o.kind==="detected").length;
    const review=observations.length-detected;
    const accessibility=preview.evidence.accessibility;
    let codexSummary=null,codexPlan=null,codexStatus="unavailable",codexError=null,stage="handshake";
    const selected=observations.slice(0,12);
    const findings=selected.map(o=>({rule:o.rule,severity:o.severity,kind:o.kind,affectedNodes:Number.isInteger(o.affectedNodes)?o.affectedNodes:null}));
    const performance=Object.fromEntries(["ttfbMs","firstContentfulPaintMs","domContentLoadedMs","loadMs"].map(k=>[k,preview.evidence.performance?.[k]??null]));
    const validText=(v,max)=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
    function validatePlan(r){
      if(r?.status!=="partial"||!validText(r.summary,1200)||!Array.isArray(r.actions)||r.actions.length!==findings.length)return null;
      const actions=new Map();
      for(const a of r.actions){
        if(!a||!findings.some(f=>f.rule===a.rule)||actions.has(a.rule)||!["low","medium","high","unknown"].includes(a.effort)||!["impact","implementation","verification"].every(k=>validText(a[k],600)))return null;
        actions.set(a.rule,{rule:a.rule,impact:a.impact,effort:a.effort,implementation:a.implementation,verification:a.verification});
      }
      // Order by observed severity, not the model's suggested ranking.
      return {summary:r.summary,actions:findings.map(f=>actions.get(f.rule)),coveredFindings:findings.length,totalFindings:observations.length};
    }
    const messages={
      "unsupported-host":"The native host does not advertise active-tab audit support. Reinstall the current host.",
      "host-not-found":"Edge could not locate the registered native messaging host.",
      "host-forbidden":"Edge denied access to the native messaging host.",
      "host-communication":"Edge reported a native host communication or startup failure.",
      "host-exited":"The native host exited before returning a response.",
      "bridge-disconnected":"The native messaging connection closed before a response.",
      "bridge-unavailable":"The extension could not open the native messaging connection.",
      "bridge-timeout":"The extension timed out waiting for the native host.",
      "invalid-evidence":"The native host rejected the approved audit evidence.",
      "cli-not-found":"The native process could not find the Codex CLI on its PATH.",
      "usage-or-rate-limit":"Codex stderr indicated a usage or rate limit.",
      "authentication":"Codex stderr indicated an authentication error.",
      "cli-exit":"Codex exited unsuccessfully; the CLI cause was not classified.",
      "cli-timeout":"The native host stopped Codex after its three-minute timeout.",
      "launch-failed":"The native host could not start the Codex subprocess.",
      "stdin-failed":"The native host failed to write the prompt to Codex.",
      "wait-failed":"The native host failed while waiting for Codex.",
      "output-failed":"The native host failed while reading Codex output.",
      "empty-output":"Codex returned no answer.",
      "oversized-output":"Codex returned an oversized answer.",
      "invalid-json":"The native host returned a response that was not valid JSON.",
      "invalid-schema":"Codex returned JSON that did not match the required report schema or supplied rule IDs.",
      "native-rejected":"The native host rejected the request without a recognized error code.",
      "unexpected-error":"An unclassified integration error occurred."
    };
    const fail=(code,exitCode)=>{
      if(!Object.hasOwn(messages,code))code="unexpected-error";
      codexError={stage,code,message:messages[code]};
      if(Number.isInteger(exitCode))codexError.exitCode=exitCode;
    };
    try{
      if(localOnly){codexStatus="skipped";}
      else if(preview.evidence.securityFocus&&!findings.length){codexStatus="not-needed";}
      else{
      const caps=await requestNativeCodex({version:1,type:"codex_capabilities"},job,10000);
      if(caps?.activeTabAuditVersion!==1||(findings.some(f=>f.rule.startsWith("zap:disclosure-"))&&caps.activeTabDisclosureVersion!==1)||(findings.some(f=>f.rule.startsWith("zap:cookie-"))&&caps.activeTabCookieVersion!==1)||(findings.some(f=>f.rule==="retire:dependency-review")&&caps.activeTabSecurityVersion!==1)||(preview.evidence.securityFocus&&caps.activeTabHeaderVersion!==1)||(findings.some(f=>f.rule.startsWith("zap:")||f.rule.startsWith("headers:csp-"))&&caps.activeTabPassiveVersion!==1)|| (findings.some(f=>f.rule.startsWith("headers:"))&&caps.activeTabHeaderVersion!==1))fail("unsupported-host");
      else{
        stage="native-execution";
        const structured=caps.activeTabAuditReportVersion===1;
        const evidence={url:preview.url,metrics:preview.evidence.metrics};
        if(structured)Object.assign(evidence,{findings,performance});
        const result=await requestNativeCodex({version:structured?2:1,type:"active_tab_audit",approved:true,evidence},job);
        codexStatus="failed";
        if(result?.ok!==true){
          // Legacy host errors are mapped by exact known messages only.
          const legacy={
            "Invalid approved structural metrics.":"invalid-evidence",
            "Unable to launch Codex CLI.":"launch-failed",
            "Codex analysis timed out after 3 minutes.":"cli-timeout",
            "Codex failed. Check 'codex login status' and that 'codex' is on PATH.":"cli-exit"
          };
          const code=Object.hasOwn(messages,result?.errorCode)?result.errorCode:legacy[result?.error]||"native-rejected";
          fail(code,result?.exitCode);
        }else{
          stage="response-parsing";
          codexStatus="invalid-output";
          let r;
          try{r=JSON.parse(result.output);}catch{fail("invalid-json");}
          if(!codexError){
            if(structured){
              codexPlan=validatePlan(r);
              if(codexPlan){codexSummary=codexPlan.summary;codexStatus="completed";}
              else fail("invalid-schema");
            }else if(r?.status==="partial"&&validText(r.summary,4000)){codexSummary=r.summary;codexStatus="completed";}
            else fail("invalid-schema");
          }
        }
      }
      }
    }catch(e){
      codexStatus="failed";
      const legacy={"Codex bridge timed out.":"bridge-timeout","Codex bridge unavailable. Check native host and Codex CLI login.":"bridge-unavailable","Codex bridge disconnected. Check the native host and CLI login.":"bridge-disconnected"};
      fail(Object.hasOwn(messages,e?.code)?e.code:legacy[e?.message]||"unexpected-error");
    }
    const summary=preview.evidence.securityFocus?review+" security review signal(s) from the selected passive checks. Header review: "+(preview.evidence.headers?.status||"not-captured")+". Dependency review: "+(preview.evidence.security?.status||"unavailable")+". No finding is proof of exploitability; absence of findings is not proof of security.":detected+" detected issue(s) and "+review+" review signal(s) on the current page. "+(accessibility?.status==="completed"?"axe-core reported "+accessibility.violationRules+" accessibility violation rule(s), "+accessibility.incompleteRules+" rule(s) needing manual review.":"axe-core was unavailable; accessibility coverage is incomplete.")+" One page and one browser session only.";
    const report={id:preview.id,url:preview.url,createdAt:new Date().toISOString(),status:"partial",summary,observations,source:"local-automated-checks",mode:"active-tab",metrics:preview.evidence.metrics,performance:preview.evidence.performance||{},accessibility,scope:preview.evidence.securityFocus?"security":"legacy",headers:preview.evidence.headers,zap:preview.evidence.zap,security:preview.evidence.security,engineCoverage:buildAuditEngineCoverage(preview.evidence,codexStatus),codexSummary,codexPlan,codexStatus,codexError};
    const history=auditHistory(await chrome.storage.local.get([ACTIVE_AUDIT_KEY,ACTIVE_AUDIT_HISTORY]));
    if(preview.publicDns){
      // Capture has succeeded and the same selected public tab must still be active.
      if(!await approvedActiveAuditTab(preview.tabId,preview.url))return {ok:false,error:"The approved tab changed. Audit stopped."};
      report.publicDnsEvidence=(!preview.refreshDns&&recentPublicDnsReview(history,preview.url))||await runPublicDnsReview(preview.url);
      if(!await approvedActiveAuditTab(preview.tabId,preview.url))return {ok:false,error:"The approved tab changed during DNS review. Audit stopped."};
      report.engineCoverage.push({id:"public-dns",name:"Google Public DNS · record presence",status:report.publicDnsEvidence?.status||"not-assessed",detail:"Fixed public record questions for this exact hostname. No policy retrieval, mail connectivity or record validity testing."});
    }
    if(report.scope==="security"){
      await appendLocalReview(report,job);
      await appendOpenHackBenchmark(report,job,openhackPhase);
      report.engineCoverage.push(
        {id:"defectdojo",name:"DefectDojo",status:"not-assessed",detail:"No external tracking or deduplication. Reports stay local."},
        {id:"crapi",name:"OWASP crAPI",status:"not-assessed",detail:"No authorization or business-logic tests on public pages."}
      );
    }
    if(report.scope==="security")report.siteCoverage=buildSiteAuditCoverage(report,history.slice(0,19));
    const reports=[report,...history.filter(r=>r.id!==report.id)].slice(0,20);
    await chrome.storage.local.set({[ACTIVE_AUDIT_KEY]:report,[ACTIVE_AUDIT_HISTORY]:reports});
    return {ok:true,reports};
  }catch(e){return {ok:false,error:String(e?.message||"Audit failed.").slice(0,300)};}
  finally{activeAuditSaving=false;if(analysisRunning===job)analysisRunning=null;}
}
