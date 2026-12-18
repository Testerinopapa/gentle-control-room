const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const {review}=require("./review.cjs");
const origin="https://example.test";
function fixture(t){
  const root=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"gcr-offline-"));
  const dir=path.join(root,crypto.createHash("sha256").update(origin).digest("hex"));
  fs.mkdirSync(dir);
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return {dir,put:(name,value)=>fs.writeFileSync(path.join(dir,name),typeof value==="string"?value:JSON.stringify(value))};
}
test("Retire content inspection never executes JS and matches direct upstream",async t=>{
  const {dir,put}=fixture(t);
  await import("../extension/vendor/retire.js");
  await import("../extension/vendor/retire-repository.js");
  for(const [version,flagged] of [["1.6.1",1],["3.7.1",0]]){
    const source=("/*! jQuery v"+version+" | jquery.org/license */\n").repeat(2)+"throw Error('PRIVATE')";
    put("script.js",source);
    const direct=GcrRetire.scanFileContent(source,GcrRetireRepository,{sha1:s=>crypto.createHash("sha1").update(s).digest("hex")});
    assert.equal(direct[0].version,version);
    assert.equal(Number(Boolean(direct[0].vulnerabilities?.length)),flagged);
    const result=await review(dir);
    assert.deepEqual(result.retireContent,{status:"completed",version:"6.1.2",identified:1,flagged,hashes:0});
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE|jquery/);
  }
});
test("checkdmarc handles syntax, warning, DNS-dependent and wrong-origin inputs",async t=>{
  const {dir,put}=fixture(t);
  for(const [spf,dmarc,a,b] of [
    ["v=spf1 -all","v=DMARC1; p=reject","valid","warnings"],
    ["v=spf1 bogus","v=DMARC1; p=bogus","invalid","invalid"],
    ["v=spf1 include:private.invalid -all","v=DMARC1; p=reject","requires-dns","warnings"]
  ]){
    put("mail.json",{origin,spf,dmarc});
    const result=await review(dir);
    assert.deepEqual(result.checkdmarc,{status:"completed",version:"6.0.4",spf:a,dmarc:b});
    assert.doesNotMatch(JSON.stringify(result),/example|private|spf1/i);
  }
  put("mail.json",{origin:"https://other.test",spf:"x",dmarc:"x"});
  assert.equal((await review(dir)).checkdmarc.status,"failed");
});
test("TLS refuses an external address, missing opt-in and invalid ports",async t=>{
  const {dir,put}=fixture(t);
  for(const data of [{authorizedLoopback:true,port:8443,host:"example.test"},{port:8443},{authorizedLoopback:true,port:-1}]){
    put("tls.json",data);
    assert.equal((await review(dir)).sslyze.status,"failed");
  }
});
test("malformed HAR, mixed origins and absent ZAP are distinct from a successful run",async t=>{
  const {dir,put}=fixture(t);
  const record=JSON.parse(fs.readFileSync(path.join(__dirname,"fixtures/cookies.har"),"utf8"));
  for(const input of ["invalid",{log:{entries:[]}}]){
    put("traffic.har",input);
    assert.equal((await review(dir)).zap.status,"failed");
  }
  const other=structuredClone(record.log.entries[0]);
  other.request.url="https://other.test/";
  record.log.entries.push(other);
  put("traffic.har",record);
  assert.equal((await review(dir)).zap.status,"failed");
  record.log.entries.pop();
  put("traffic.har",record);
  const previous=process.env.LOCALAPPDATA;
  try{
    process.env.LOCALAPPDATA=dir;
    assert.equal((await review(dir)).zap.status,"unavailable");
  }finally{process.env.LOCALAPPDATA=previous;}
});
