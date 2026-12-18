const test=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync}=require("node:fs");
const {join}=require("node:path");
const {createHash}=require("node:crypto");
const {review}=require("./review.cjs");

test("recorded HAR matches direct ZAP 2.17.1 output and secure attributes clear cookie alerts",async t=>{
  const root=mkdtempSync(join(require("node:os").tmpdir(),"gcr-fixture-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,createHash("sha256").update("https://example.test").digest("hex"));
  mkdirSync(dir);
  const input=join(dir,"traffic.har");
  const fixture=JSON.parse(readFileSync(join(__dirname,"fixtures/cookies.har"),"utf8"));
  for(const secure of [false,true]){
    if(secure)fixture.log.entries[0].response.headers[1].value+="; Secure; HttpOnly; SameSite=Strict";
    writeFileSync(input,JSON.stringify(fixture));
    const {zap}=await review(dir);
    t.diagnostic(JSON.stringify(zap));
    assert.equal(zap.status,"completed");
    assert.equal(zap.version,"2.17.1");
    assert.doesNotMatch(JSON.stringify(zap),/fixture|synthetic|example/);
    const ids=zap.rules.map(r=>r.id).sort();
    if(!secure)assert.deepEqual(ids,[10010,10011,10015,10020,10021,10035,10038,10054]);
    for(const id of [10010,10011,10054])assert.equal(ids.includes(id),!secure);
  }
});
