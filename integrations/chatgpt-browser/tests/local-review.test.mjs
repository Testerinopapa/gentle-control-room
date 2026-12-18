import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {createHash,webcrypto} from "node:crypto";

const source=readFileSync(new URL("../extension/active-tab-audit.js",import.meta.url),"utf8");
async function run(reply){
  const requests=[];
  const context=vm.createContext({URL,TextEncoder,crypto:webcrypto,requestNativeCodex:async message=>{
    requests.push(message);
    if(reply instanceof Error)throw reply;
    return reply;
  }});
  vm.runInContext(source,context);
  const report={url:"https://example.test/PRIVATE",engineCoverage:[],security:{matches:[{advisoryIds:["CVE-2020-1234"]}]}};
  await context.appendLocalReview(report,{});
  assert.deepEqual(JSON.parse(JSON.stringify(requests)),[{type:"local_security_review",version:1,approved:true,
    originKey:createHash("sha256").update("https://example.test").digest("hex")}]);
  delete report.url;
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE/);
  return report;
}
test("only counts and relevant advisory scores reach the report",async()=>{
  const report=await run({
    retireContent:{status:"completed",version:"6.1.2",identified:1,flagged:1,hashes:0,raw:"PRIVATE"},
    checkdmarc:{status:"completed",version:"6.0.4",spf:"invalid",dmarc:"warnings",domain:"PRIVATE"},
    sslyze:{status:"completed",version:"7.0.1",protocol:"TLS_1_3",deployments:1,trusted:0,labCA:false,certificate:"PRIVATE"},
    zap:{status:"completed",version:"2.17.1",rules:[{id:10010,risk:1,instances:2,raw:"PRIVATE"}]},
    spectral:{status:"completed",version:"1.24.1",ruleset:"2.0.1",categories:[0,1,0,0,0,0,0,1,0,0],path:"PRIVATE"},
    presidio:{status:"completed",version:"2.2.1",cards:0,emails:2,text:"PRIVATE"},
    cvss:{status:"completed",version:"0.4.4",scores:{"CVE-2020-1234":9.8,"CVE-2021-0001":1}}
  });
  assert.deepEqual(Object.keys(report.localCvss.baseScores),["CVE-2020-1234"]);
  assert.equal(report.localPrivacyReview.emails,2);
  assert.equal(report.localApiReview.categoryCounts[7],1);
  assert.ok(report.engineCoverage.every(r=>r.status==="completed"));
});
test("missing, invalid and timed out reviews never pass or echo errors",async()=>{
  for(const [reply,status] of [[Error("PRIVATE"),"unavailable"],[{status:"not-assessed"},"not-assessed"],
    [{status:"timeout"},"failed"],[{status:"failed",message:"PRIVATE"},"failed"],
    [{spectral:{status:"completed",version:"1.0.0",categories:["PRIVATE"]}},"failed"]]){
    const report=await run(reply);
    assert.equal(report.engineCoverage.length,7);
    assert.ok(report.engineCoverage.every(r=>r.status===status));
  }
});
test("DefectDojo projection excludes private report content and keeps reviews unverified",async()=>{
  const {genericFindings}=await import("../local-audit/defectdojo.cjs");
  const report={scope:"security",source:"local-automated-checks",url:"PRIVATE",observations:[
    {rule:"headers:hsts",category:"Security",kind:"review",severity:"medium",evidence:"PRIVATE"},
    {rule:"PRIVATE",category:"Other",kind:"detected"}
  ]};
  const result=genericFindings(report);
  assert.equal(result.findings.length,1);
  assert.equal(result.findings[0].verified,false);
  assert.equal(result.findings[0].severity,"Medium");
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
  assert.throws(()=>genericFindings({...report,observations:[]}));
});

test("OpenHack benchmark is opt-in and sends no public-site evidence",async()=>{
  const requests=[];
  const reply={status:"partial",phase:"router",nextPhase:"experts",scope:"isolated-source-benchmark",
    expert:"broken-access-control",routingUnits:1,scenarios:1,reviewed:0,candidates:0,triaged:0,findings:0,validated:false,private:"PRIVATE"};
  const context=vm.createContext({requestNativeCodex:async message=>{requests.push(message);return message.type==="codex_capabilities"?{openhackBenchmarkVersion:1}:reply;}});
  vm.runInContext(source,context);
  const skipped={url:"https://example.test/PRIVATE",engineCoverage:[],observations:[]};
  await context.appendOpenHackBenchmark(skipped,{},null);
  assert.equal(requests.length,0);
  assert.equal(skipped.engineCoverage[0].status,"not-assessed");
  const report={url:"https://example.test/PRIVATE",engineCoverage:[],observations:[]};
  await context.appendOpenHackBenchmark(report,{},"router");
  assert.deepEqual(JSON.parse(JSON.stringify(requests)),[{version:1,type:"codex_capabilities"},{type:"openhack_benchmark",version:1,approved:true,phase:"router"}]);
  assert.equal(report.openhackBenchmark.nextPhase,"experts");
  assert.equal(report.openhackBenchmark.scenarios,1);
  assert.equal(report.engineCoverage[0].status,"partial");
  assert.equal(report.observations.length,0);
  assert.doesNotMatch(JSON.stringify(report.openhackBenchmark),/PRIVATE/);
  reply.status="completed";
  await context.appendOpenHackBenchmark(skipped,{},"router");
  assert.equal(skipped.engineCoverage.at(-1).status,"failed");
  reply.status="completed";reply.validated=true;reply.phase="triage";reply.nextPhase="none";reply.reviewed=1;reply.candidates=1;reply.triaged=1;reply.findings=1;
  await context.appendOpenHackBenchmark(report,{},"triage");
  assert.equal(report.openhackBenchmark.findings,1);
  assert.equal(report.engineCoverage.at(-1).status,"completed");
  assert.equal(report.observations.length,0);
});
