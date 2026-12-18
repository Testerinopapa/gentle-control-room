const test=require("node:test");
const assert=require("node:assert/strict");
const {mkdtempSync,writeFileSync,rmSync,existsSync}=require("node:fs");
const {tmpdir}=require("node:os");
const {join}=require("node:path");
const {Spectral}=require("@stoplight/spectral-core");
const rules=require("@stoplight/spectral-owasp-ruleset");
const {CVSS31}=require("./cvss.cjs");
const {review}=require("./review.cjs");

function inputs(t){
  const dir=mkdtempSync(join(tmpdir(),"gcr-review-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return {dir,put:(name,data)=>writeFileSync(join(dir,name),data)};
}
test("Spectral and CVSS match direct upstream results on synthetic inputs",async t=>{
  const {dir,put}=inputs(t);
  const engine=new Spectral();
  engine.setRuleset(rules.default??rules);
  for(const positive of [true,false]){
    const spec={openapi:"3.0.3",info:{title:"PRIVATE",version:"1"},paths:{},
      servers:[{"x-internal":false,url:(positive?"http":"https")+"://example.test"}]};
    const direct=await engine.run(spec);
    assert.equal(direct.length,positive?1:0);assert.equal(direct.some(d=>d.code==="owasp:api8:2023-no-server-http"),positive);
    put("openapi.json",JSON.stringify(spec));
    const vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/"+(positive?"C:H/I:H/A:H":"C:N/I:N/A:N");
    put("vectors.json",JSON.stringify({"CVE-2020-1234":vector}));
    const result=await review(dir);
    assert.equal(result.spectral.status,"completed");
    assert.equal(result.spectral.categories[7],direct.filter(d=>d.code.startsWith("owasp:api8:")).length);
    assert.equal(result.spectral.categories.reduce((a,b)=>a+b),direct.length);
    assert.equal(result.cvss.scores["CVE-2020-1234"],new CVSS31(vector).BaseScore());
    assert.equal(result.cvss.scores["CVE-2020-1234"],positive?9.8:0);
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE|example\.test/);
  }
});
test("missing or invalid input, remote refs and limits fail closed",async t=>{
  const {dir,put}=inputs(t);
  assert.ok(Object.values(await review(dir)).every(r=>r.status==="not-assessed"));
  put("vectors.json",'{"CVE-2020-1234":"CVSS:3.1/invalid"}');
  for(const input of ["{","{}"," ".repeat(512001),JSON.stringify({openapi:"3.0.3",info:{title:"x",version:"1"},paths:{},x:{$ref:"https://example.test/PRIVATE"}})]){
    put("openapi.json",input);
    const result=await review(dir);
    assert.equal(result.spectral.status,"failed");
    assert.equal(result.cvss.status,"failed");
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
  }
});
test("Presidio positive and negative text", {skip:!existsSync(".venv/Scripts/python.exe")},async t=>{
  const {dir,put}=inputs(t);
  for(const [text,count] of [["PRIVATE example@example.com 4111111111111111",1],["PRIVATE sample only",0]]){
    put("evidence.txt",text);
    const result=await review(dir);
    assert.equal(result.presidio.status,"completed");
    assert.equal(result.presidio.emails,count);
    assert.equal(result.presidio.cards,count);
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE|example|411111/);
  }
});
