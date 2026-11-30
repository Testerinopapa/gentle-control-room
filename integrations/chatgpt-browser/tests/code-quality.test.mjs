import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const panel=readFileSync(new URL("../extension/codex-report.js",import.meta.url),"utf8")+"\n"+readFileSync(new URL("../extension/sidepanel.js",import.meta.url),"utf8");
const start=panel.indexOf("function formatActionableReport(raw, payload)"),end=panel.indexOf("async function analyzeWithCodex()",start);
const {format,build}=new Function(panel.slice(start,end)+"\nreturn {format:formatActionableReport,build:buildCodeAnalyzerReport};")();
const commit="owner/repo@"+"a".repeat(40),path="src/app.ts";
const evidence={commit,path};
const payload={conversationCorrelation:{requests:[{turn:1}]},commits:{[commit]:{files:[{path,patch:"@@ -1 +1 @@\n-old\n+new"},{path:"metadata.ts"}]}}};
const make=()=>({version:1,summary:"Review",limitations:[],findings:[],actions:[],tasks:[{id:"T1",title:"Work",objective:"Goal",implementation:"Change",status:"unknown",verification:"Unknown",practices:[],blocker:"None",evidence:[evidence]}],codeAssessment:{version:1,criteria:["correctness","maintainability","simplicity","security","compatibility","fit"].map(dimension=>({dimension,rating:"strong",reason:"Observed change",evidence:[evidence]}))}});
test("code assessment validates real patch references and exports no patch text",()=>{
 const raw=build(format(JSON.stringify(make()),payload).report);
 const data=JSON.parse(raw);
 assert.equal(data.codeAssessment.criteria.length,6);
 assert.deepEqual(data.codeAssessment.criteria[0].evidence,[evidence]);
 assert.ok(!raw.includes("@@ -1"));
});
test("invalid optional code review is dropped without blocking normal reports",()=>{
 for(const missing of ["metadata.ts","fake.ts"]){const a=make();a.codeAssessment.criteria[0].evidence=[{commit,path:missing}];assert.equal(format(JSON.stringify(a),payload).report.codeAssessment,undefined);}
 const a=make();a.codeAssessment.criteria[0].evidence=[];assert.equal(format(JSON.stringify(a),payload).report.codeAssessment,undefined);
});
test("lost report references downgrade criteria instead of inventing evidence",()=>{
 const a=format(JSON.stringify(make()),payload).report;a.tasks=[];
 const data=JSON.parse(build(a));assert.ok(data.codeAssessment.criteria.every(c=>c.rating==="unassessed"&&c.evidence.length===0));
});
