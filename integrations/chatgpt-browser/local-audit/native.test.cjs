const test=require("node:test");
const assert=require("node:assert/strict");
const {mkdtempSync,writeFileSync,rmSync,copyFileSync,mkdirSync,existsSync}=require("node:fs");
const {tmpdir}=require("node:os");
const {join}=require("node:path");
const {spawnSync}=require("node:child_process");
const {randomBytes}=require("node:crypto");

test("allowlisted native messaging with installed offline engines",t=>{
  const host=mkdtempSync(join(tmpdir(),"gcr-native-"));
  const site="https://"+randomBytes(10).toString("hex")+".test";
  const key=require("node:crypto").createHash("sha256").update(site).digest("hex");
  const dir=join(__dirname,"inputs",key);
  mkdirSync(dir,{recursive:true});
  t.after(()=>{for(const folder of [host,dir])rmSync(folder,{recursive:true,force:true});});
  const name="GentleControlRoom.ChatGPTHost";
  for(const suffix of [".exe",".dll",".runtimeconfig.json",".deps.json"])
    copyFileSync(join(__dirname,"../native-host/bin/Debug/net8.0",name+suffix),join(host,name+suffix));
  const origin="chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/";
  writeFileSync(join(host,"native-host.json"),JSON.stringify({allowed_origins:[origin]}));
  function request(originKey,configured=true){
    const body=Buffer.from(JSON.stringify({type:"local_security_review",version:1,approved:true,originKey}));
    const length=Buffer.alloc(4);
    length.writeUInt32LE(body.length);
    const run=spawnSync(join(host,name+".exe"),[origin],{
      input:Buffer.concat([length,body]),timeout:200000,windowsHide:true,
      env:{...process.env,GCR_LOCAL_AUDIT:configured?__dirname:"",GCR_AUDIT_NODE:process.execPath}
    });
    assert.equal(run.status,0);
    assert.equal(run.stdout.readUInt32LE(),run.stdout.length-4);
    assert.doesNotMatch(run.stdout.toString(),/PRIVATE|example\.test|example\.com/);
    return JSON.parse(run.stdout.subarray(4));
  }
  assert.equal(request("../PRIVATE").status,"failed");
  assert.equal(request(key,false).status,"unavailable");
  writeFileSync(join(dir,"openapi.json"),JSON.stringify({openapi:"3.0.3",info:{title:"PRIVATE",version:"1"},paths:{},servers:[{url:"http://example.test"}]}));
  writeFileSync(join(dir,"vectors.json"),JSON.stringify({"CVE-2020-1234":"CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"}));
  const privacy=existsSync(join(__dirname,".venv/Scripts/python.exe"));
  if(privacy)writeFileSync(join(dir,"evidence.txt"),"PRIVATE example@example.com");
  writeFileSync(join(dir,"script.js"),"/*! jQuery v1.6.1 | PRIVATE */");
  if(privacy)writeFileSync(join(dir,"mail.json"),JSON.stringify({origin:site,spf:"v=spf1 -all",dmarc:"v=DMARC1; p=bogus"}));
  const result=request(key);
  assert.equal(result.retireContent.flagged,1);
  assert.equal(result.zap.status,"not-assessed");
  if(privacy)assert.equal(result.checkdmarc.dmarc,"invalid");
  t.diagnostic(JSON.stringify(result));
  assert.equal(result.spectral.categories[7],1);
  assert.equal(result.cvss.scores["CVE-2020-1234"],9.8);
  if(privacy)assert.equal(result.presidio.emails,1);
});
