import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { snapshot,buildBaseline,readExpectedResults } from "../benchmark/baseline.mjs";
test("pinned OWASP v1.2 inventory accounts for all published cases without inventing results",()=>{
 const baseline=buildBaseline();
 assert.equal(baseline.categories.length,11);
 assert.equal(baseline.totals.cases,2740);
 assert.equal(baseline.totals.positive+baseline.totals.negative,2740);
 assert.equal(baseline.totals.candidateCases,67);
 assert.equal(baseline.totals.unsupportedCases,2673);
 assert.equal(baseline.totals.executed,0);
 assert.equal(baseline.totals.unexecuted,2740);
 assert.ok(Object.values(baseline.metrics).every(v=>v===null));
 assert.deepEqual(baseline.categories.filter(c=>c.rule).map(c=>[c.cwe,c.positive,c.negative,c.rule,c.status]),[[614,36,31,"zap:cookie-secure","candidate-unvalidated"]]);
 assert.ok(snapshot.source.revision&&snapshot.source.gitBlob);
});
test("expected results parser validates byte identity, shape and unique IDs",()=>{
 const header="# test name, category, real vulnerability, cwe, Benchmark version: 1.2, 2016-06-1\n";
 function parse(body){
   const bytes=Buffer.from(header+body);
   const gitBlob=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
   return readExpectedResults(bytes,{gitBlob});
 }
 assert.deepEqual(parse("BenchmarkTest00016,securecookie,false,614\nBenchmarkTest00087,securecookie,true,614\n"),[{category:"securecookie",cwe:614,positive:1,negative:1}]);
 assert.throws(()=>parse("BenchmarkTest00016,securecookie,false,614\nBenchmarkTest00016,securecookie,true,614\n"),/duplicate/);
 assert.throws(()=>parse("BenchmarkTest00016,securecookie,unknown,614\n"),/Malformed/);
 assert.throws(()=>readExpectedResults(Buffer.from(header)),/differs/);
});
