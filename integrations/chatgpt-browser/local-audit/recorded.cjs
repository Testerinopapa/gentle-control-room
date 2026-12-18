"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {createHash}=require("node:crypto");

function recorded(text,directory){
  const entries=JSON.parse(text)?.log?.entries;
  if(!Array.isArray(entries)||!entries.length||entries.length>40)throw Error();
  const origin=new URL(entries[0].request.url).origin;
  if(createHash("sha256").update(origin).digest("hex")!==path.basename(directory))throw Error();
  for(const entry of entries){
    const url=new URL(entry.request.url);
    if(url.protocol!=="https:"||url.origin!==origin||url.username||url.password||
       !Number.isInteger(entry.response.status)||entry.response.status<100||
       entry.response.status>599||!Array.isArray(entry.response.headers))throw Error();
  }
  const base=path.join(process.env.LOCALAPPDATA,"GentleControlRoom","PassiveTools");
  const java=path.join(base,"jdk-17.0.21.1+2-jre","bin","java.exe");
  const jar=path.join(base,"ZAP_2.17.1","zap-2.17.1.jar");
  fs.accessSync(java);
  fs.accessSync(jar);
  const temp=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"gcr-passive-"));
  try{
    const plan=fs.readFileSync(path.join(__dirname,"recorded.yaml"),"utf8");
    fs.writeFileSync(path.join(temp,"plan.yaml"),plan.replace("ORIGIN_JSON",JSON.stringify(origin)));
    fs.writeFileSync(path.join(temp,"sample.har"),text);
    execFileSync(java,["-Xmx512m","-Djava.awt.headless=true","-jar",jar,"-cmd","-silent","-notel",
      "-dir",path.join(temp,"home"),"-autorun",path.join(temp,"plan.yaml")],
      {cwd:temp,windowsHide:true,timeout:450000,stdio:"ignore"});
    const file=path.join(temp,"result.json");
    if(fs.statSync(file).size>16000000)throw Error();
    const report=JSON.parse(fs.readFileSync(file,"utf8"));
    if(report["@version"]!=="2.17.1"||report.site?.length!==1||
       new URL(report.site[0]["@name"]).origin!==origin)throw Error();
    const rules=report.site[0].alerts.map(alert=>({
      id:Number(alert.pluginid),risk:Number(alert.riskcode),instances:Number(alert.count)
    }));
    return {version:report["@version"],rules};
  }finally{
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:4});
  }
}
module.exports=recorded;
