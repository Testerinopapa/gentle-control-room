import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../extension/active-tab-audit.js",import.meta.url),"utf8");
const plain=v=>JSON.parse(JSON.stringify(v));
function context(options={}){
 const calls=[],permissions=[];
 const url="https://example.com/",tab={id:7,active:true,status:"complete",url};
 const saved={};
 const ctx=vm.createContext({URL,Date,JSON,TextDecoder,AbortSignal,
  crypto:{randomUUID:(()=>{let i=0;return ()=>"audit-"+(++i);})()},
  CODEANALYZER_ORIGINS:[],eligible:()=>false,analysisRunning:null,fixBusy:false,
  fetch:async (raw,opts)=>{
   calls.push({raw,opts});
   const u=new URL(raw),name=u.searchParams.get("name"),type=Number(u.searchParams.get("type"));
   const payload={Status:0,TC:false,AD:true,Question:[{name:name+".",type}],Answer:[{name:name+".",type,data:type===15?"10 PRIVATE-MAIL-HOST.":name.startsWith("_dmarc.")?'"v=DMARC1; PRIVATE"':name.startsWith("_mta-sts.")?'"v=STSv1; PRIVATE"':name.startsWith("_smtp._tls.")?'"v=TLSRPTv1; PRIVATE"':'"v=spf1 PRIVATE"'}]};
   if(options.reply)options.reply(payload,u);
   return new Response(JSON.stringify(payload),{headers:{"Content-Type":"application/dns-json"}});
  },
  chrome:{runtime:{getURL:p=>"extension://test/"+p},
   permissions:{contains:async opts=>{permissions.push(plain(opts));return options.grant!==false;}},
   tabs:{get:async()=>tab},scripting:{executeScript:async opts=>[{result:opts.files?undefined:opts.func.name==="runActiveRetire"?{status:"no-script-evidence",matches:[]}:{url:tab.url,metrics:{},checks:[]}}]},
   storage:{local:{get:async()=>saved,set:async p=>Object.assign(saved,p)}}},
  requestNativeCodex:()=>{throw new Error("Unexpected Codex call");}
 });
 vm.runInContext(source,ctx);
 return {ctx,calls,permissions,saved,tab,handle:ctx.handleActiveTabAudit,side:{url:"extension://test/sidepanel.html"}};
}
test("automatic lookup is bounded to five exact public DNS questions and discards all record content",async()=>{
 const s=context();
 const result=plain(await s.ctx.runPublicDnsReview("https://example.com/path"));
 assert.equal(result.status,"completed");
 assert.equal(s.calls.length,5);
 assert.deepEqual(s.permissions,[{origins:["https://dns.google/*"]}]);
 assert.deepEqual(s.calls.map(c=>{const u=new URL(c.raw);return [u.searchParams.get("name"),u.searchParams.get("type")];}),[["example.com","16"],["_dmarc.example.com","16"],["example.com","15"],["_mta-sts.example.com","16"],["_smtp._tls.example.com","16"]]);
 for(const {raw,opts} of s.calls){
  const target=new URL(raw);
  assert.equal(target.origin,"https://dns.google");
  assert.equal(target.pathname,"/resolve");
  assert.equal(target.searchParams.get("edns_client_subnet"),"0.0.0.0/0");
  assert.equal(opts.credentials,"omit");
  assert.equal(opts.redirect,"error");
  assert.equal(opts.referrerPolicy,"no-referrer");
  assert.equal(target.searchParams.has("path"),false);
 }
 for(const v of Object.values(result.checks))assert.deepEqual(v,{status:"record-observed",count:1,dnssec:"resolver-reports-authenticated"});
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});
test("resolver permission denial and ineligible names make no network requests",async()=>{
 const s=context({grant:false});
 assert.equal((await s.ctx.runPublicDnsReview("https://example.com/")).status,"unavailable");
 for(const url of ["https://127.0.0.1/","https://host.local/","https://test.invalid/","https://localhost/"])assert.equal(await s.ctx.runPublicDnsReview(url),null);
 assert.equal(s.calls.length,0);
});
test("mismatched answers, truncation, resolver failures and alias records cannot become a pass",async()=>{
 const s=context({reply:(p,u)=>{
  const name=u.searchParams.get("name"),type=u.searchParams.get("type");
  if(name.startsWith("_dmarc."))p.Question[0].name="wrong.example";
  else if(name.startsWith("_mta-sts."))p.TC=true;
  else if(name.startsWith("_smtp._tls.")){p.Status=2;delete p.Answer;}
  else if(type==="15"){p.Answer[0].type=5;}
  else {p.Status=3;p.AD=false;delete p.Answer;}
 }});
 const result=await s.ctx.runPublicDnsReview("https://example.com/");
 assert.equal(result.status,"partial");
 assert.equal(result.checks.spf.status,"name-not-found");
 for(const id of ["dmarc","mx","mtaSts","smtpTlsReporting"])assert.equal(result.checks[id].status,"unavailable");
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});
test("nonmatching TXT values and unauthenticated responses remain accurately classified",()=>{
 const {ctx}=context();
 const q=ctx.publicDnsQuestionSet("example.com")[0];
 const r={Status:0,TC:false,AD:false,Question:[{name:"example.com.",type:16}],Answer:[{name:"example.com.",type:16,data:'"unrelated private text"'}]};
 assert.deepEqual(plain(ctx.classifyPublicDnsAnswer(r,q)),{status:"no-matching-record-observed",count:0,dnssec:"not-reported-authenticated"});
});
test("automated checks run only following approved public-page capture, are saved separately and reused per hostname",async()=>{
 const s=context();
 async function audit(publicDns,refreshDns=false){
  const r=await s.handle({type:"activeAuditPreview",tabId:7,url:s.tab.url,scope:"security",publicDns,refreshDns},s.side);
  assert.equal(r.ok,true);
  const a=await s.handle({type:"activeAuditAnalyze",id:r.id,approved:true,localOnly:true},s.side);
  assert.equal(a.ok,true);
  return a.reports[0];
 }
 const original=await audit(false);
 assert.equal(s.calls.length,0);
 assert.equal(original.publicDnsEvidence,undefined);
 const report=await audit(true);
 assert.equal(s.calls.length,5);
 assert.equal(report.publicDnsEvidence.status,"completed");
 assert.ok(report.engineCoverage.some(x=>x.id==="public-dns"&&x.status==="completed"));
 assert.deepEqual(plain(report.observations),plain(original.observations));
 assert.ok(!JSON.stringify(s.saved).includes("PRIVATE"));
 s.tab.url="https://example.com/another";
 const second=await audit(true);
 assert.equal(s.calls.length,5);
 assert.equal(second.publicDnsEvidence.checkedAt,report.publicDnsEvidence.checkedAt);
 await audit(true,true);
 assert.equal(s.calls.length,10);
 const pending=await s.handle({type:"activeAuditPreview",tabId:7,url:s.tab.url,scope:"security",publicDns:true,refreshDns:true},s.side);
 assert.equal(pending.ok,true);
 s.tab.url="https://other.example.com/";
 assert.equal((await s.handle({type:"activeAuditAnalyze",id:pending.id,approved:true,localOnly:true},s.side)).ok,false);
 assert.equal(s.calls.length,10);
});
test("response byte cap rejects oversized bodies before JSON interpretation",async()=>{
 const {ctx}=context();
 const body="x".repeat(65537);
 assert.equal(await ctx.readPublicDnsJson(new Response(body,{headers:{"content-type":"application/dns-json"}})),null);
});
