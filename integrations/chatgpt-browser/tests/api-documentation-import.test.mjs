import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {webcrypto} from "node:crypto";
const read=name=>readFileSync(new URL("../extension/"+name,import.meta.url),"utf8");
const source=read("active-tab-audit.js");
const diagnostic=(code,severity=1)=>({code,severity,path:["paths","PRIVATE LOCATION"],message:"PRIVATE DIAGNOSTIC",source:"file:///PRIVATE FILE",range:{start:{line:1,character:0},end:{line:1,character:3}}});
const fixture=[
 diagnostic("owasp:api2:2023-no-http-basic",0),
 diagnostic("owasp:api2:2023-no-api-keys-in-url",1),
 diagnostic("owasp:api8:2023-no-server-http",2),
 diagnostic("oas3-schema",0),
];
const plain=x=>JSON.parse(JSON.stringify(x));
function parser(){const ctx=vm.createContext({URL});vm.runInContext(source,ctx);return ctx.normalizeSpectralEvidence;}
test("Spectral JSON imports only fixed category and diagnostic level counts",()=>{
 const normalize=parser();
 const summary=plain(normalize(JSON.stringify(fixture)));
 assert.deepEqual(summary.categoryCounts,[0,2,0,0,0,0,0,1,0,0]);
 assert.deepEqual(summary.diagnosticLevels,{error:1,warning:1,information:1,hint:0});
 assert.equal(summary.recognizedCount,3);
 assert.equal(summary.diagnosticCount,4);
 assert.equal(summary.otherCount,1);
 assert.equal(summary.association,"user-selected-report-unverified");
 assert.equal(summary.producerVersion,"unverified");
 assert.ok(!JSON.stringify(summary).includes("PRIVATE"));
 assert.ok(!JSON.stringify(summary).includes("no-http-basic"));
});
test("empty results retain unknown coverage; malformed, oversized or unrelated reports are rejected",()=>{
 const normalize=parser();
 assert.equal(normalize("[]").recognizedCount,0);
 for(const invalid of [
  "not JSON","{}","[null]",JSON.stringify([diagnostic("oas3-schema")]),
  JSON.stringify([diagnostic("owasp:api11:2023-invalid")]),
  JSON.stringify([diagnostic("owasp:api2:2019-legacy")]),
  JSON.stringify([diagnostic("owasp:api2:2023-no-http-basic",4)]),
  JSON.stringify([diagnostic("owasp:api2:2023-no-http-basic","1")]),
  JSON.stringify([{code:"owasp:api2:2023-no-http-basic",severity:1,message:"no path"}]),
  JSON.stringify(Array(10001).fill(null)),
  " ".repeat(512001)
 ]) assert.equal(normalize(invalid),null);
});
test("only the trusted sidebar can attach to a selected saved security audit; no website or Codex calls",async()=>{
 const report={mode:"active-tab",id:"selected",url:"https://example.test/",createdAt:"2026-12-01T00:00:00Z",scope:"security",source:"local-automated-checks",summary:"Original",observations:[],engineCoverage:[],domainMailEvidence:{preserved:true}};
 const latest={...report,id:"latest",url:"https://another.test/"};
 const legacy={...report,id:"legacy",scope:"legacy"};
 const saved={gcrActiveTabAuditV1:latest,gcrActiveTabAuditHistoryV1:[latest,report,legacy]};
 const never=()=>{throw new Error("No network, browser, or Codex access allowed for this import");};
 const ctx=vm.createContext({URL,fetch:never,requestNativeCodex:never,chrome:{runtime:{getURL:p=>"extension://test/"+p},tabs:{get:never},scripting:{executeScript:never},storage:{local:{get:async()=>saved,set:async patch=>Object.assign(saved,patch)}}}});
 vm.runInContext(source,ctx);
 const side={url:"extension://test/sidepanel.html"};
 const msg={type:"activeAuditImportApiEvidence",reportId:"selected",authorized:true,json:JSON.stringify(fixture)};
 const handle=ctx.handleActiveTabAudit;
 for(const [m,s] of [[msg,{tab:{id:7},url:side.url}],[{...msg,authorized:false},side],[{...msg,reportId:"unknown"},side],[{...msg,reportId:"legacy"},side],[{...msg,json:"bad"},side]]) assert.equal((await handle(m,s)).ok,false);
 const attached=await handle(msg,side);
 assert.equal(attached.ok,true);
 assert.deepEqual(plain(attached.reports[0]),latest);
 const savedReport=plain(attached.reports[1]);
 assert.equal(savedReport.apiDocumentationEvidence.recognizedCount,3);
 delete savedReport.apiDocumentationEvidence;
 assert.deepEqual(savedReport,report);
 assert.ok(!JSON.stringify(saved).includes("PRIVATE"));
 const second=await handle({...msg,json:"[]"},side);
 assert.equal(second.reports[1].apiDocumentationEvidence.recognizedCount,0);
 assert.equal(second.reports.length,3);
 assert.equal((await handle({type:"activeAuditReadHistory"},side)).reports[1].apiDocumentationEvidence.recognizedCount,0);
});
test("report view and printable output distinguish documentation diagnostics from actual vulnerabilities",async()=>{
 class Node{
  constructor(tag){this.tagName=tag;this.nodeType=1;this.childNodes=[];this.style={};}
  set textContent(text){this.childNodes=[{nodeType:3,textContent:String(text)}];}
  get textContent(){return this.childNodes.map(n=>n.textContent).join(" ");}
  appendChild(n){this.childNodes.push(n);}
  replaceChildren(){this.childNodes=[];}
 }
 const view=new Node("article"),apiImport=new Node("div");
 const document={createElement:t=>new Node(t),getElementById:id=>id==="audit-report"?view:id==="audit-api-import"?apiImport:null};
 const report={id:"saved",url:"https://example.test/",scope:"security",source:"local-automated-checks",summary:"Original",createdAt:"2026-12-01T00:00:00Z",observations:[],apiDocumentationEvidence:{...plain(parser()(JSON.stringify(fixture))),importedAt:"2026-12-17T00:00:00Z"}};
 const panel=read("sidepanel.js");
 const ctx=vm.createContext({document,crypto:webcrypto,TextEncoder,savedReports:[report],selectedReportId:"saved"});
 vm.runInContext(panel.slice(panel.indexOf("function addAuditText"),panel.indexOf("async function loadAuditHistory")),ctx);
 vm.runInContext(read("audit-report-export.js"),ctx);
 ctx.renderAuditReport();
 assert.equal(apiImport.hidden,false);
 const html=await ctx.buildPrintableAuditHtml(report,view);
 assert.match(html,/API security · imported documentation review/);
 assert.match(html,/3 reported OWASP documentation diagnostic/);
 assert.match(html,/not security severity/);
 assert.match(html,/not independently verified/);
 assert.match(html,/No API requests, authentication or access-control tests were performed/);
 assert.ok(!html.includes("PRIVATE"));
 assert.match(html,/0 current-page security review signal/);
 report.apiDocumentationEvidence={...plain(parser()("[]")),importedAt:"2026-12-17T00:00:00Z"};
 ctx.renderAuditReport();
 assert.match(view.textContent,/Coverage remains unknown/);
 delete report.apiDocumentationEvidence;
 ctx.renderAuditReport();
 assert.match(view.textContent,/No Spectral OWASP results attached/);
});
