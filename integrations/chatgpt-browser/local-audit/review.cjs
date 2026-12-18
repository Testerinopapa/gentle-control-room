"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {execFileSync}=require("node:child_process");

function version(name){
  return require("./node_modules/"+name+"/package.json").version;
}
async function spectral(text){
  const {Spectral}=require("@stoplight/spectral-core");
  const {Resolver}=require("@stoplight/json-ref-resolver");
  const rules=require("@stoplight/spectral-owasp-ruleset");
  const spec=JSON.parse(text,(key,value)=>{
    if(key==="$ref"&&(typeof value!=="string"||!value.startsWith("#/")))throw Error();
    return value;
  });
  if(!/^3\.[01]\.\d+$/.test(spec?.openapi)||!spec.info?.title||!spec.info?.version||
     !spec.paths||typeof spec.paths!=="object"||Array.isArray(spec.paths))throw Error();
  const engine=new Spectral({resolver:new Resolver({resolvers:{}})});
  engine.setRuleset(rules.default??rules);
  const diagnostics=await engine.run(spec);
  if(diagnostics.length>10000)throw Error();
  const categories=Array(10).fill(0);
  for(const diagnostic of diagnostics){
    const match=/^owasp:api(10|[1-9]):2023-/.exec(diagnostic.code);
    if(!match)throw Error();
    categories[Number(match[1])-1]++;
  }
  return {version:version("@stoplight/spectral-core"),ruleset:version("@stoplight/spectral-owasp-ruleset"),categories};
}
function cvss(text){
  const {CVSS31}=require("./cvss.cjs");
  const vectors=JSON.parse(text);
  if(!vectors||typeof vectors!=="object"||Array.isArray(vectors)||Object.keys(vectors).length>100)throw Error();
  const scores={};
  for(const [id,vector] of Object.entries(vectors)){
    if(!/^(CVE-\d{4}-\d{4,12}|GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4})$/i.test(id)||
        typeof vector!=="string"||!vector.startsWith("CVSS:3.1/")||vector.length>512)throw Error();
    scores[id]=new CVSS31(vector).BaseScore();
  }
  return {version:version("@pandatix/js-cvss"),scores};
}
function presidio(text){
  const python=path.join(__dirname,".venv","Scripts","python.exe");
  const output=execFileSync(python,["-I","privacy.py"],{cwd:__dirname,input:text,encoding:"utf8",
    timeout:90000,maxBuffer:32768,windowsHide:true,stdio:["pipe","pipe","pipe"]});
  const {version,emails,cards}=JSON.parse(output);
  return {version,emails,cards};
}
async function review(directory){
  const results={};
  for(const [id,file,run] of [["spectral","openapi.json",spectral],["cvss","vectors.json",cvss],["presidio","evidence.txt",presidio]]){
    const input=path.join(directory,file);
    try{
      if(!fs.existsSync(input)){results[id]={status:"not-assessed"};continue;}
      const stat=fs.lstatSync(input);
      if(!stat.isFile()||stat.size===0||stat.size>(id==="presidio"?16384:512000))throw Error();
      results[id]={status:"completed",...await run(fs.readFileSync(input,"utf8"))};
    }catch(e){
      results[id]={status:["MODULE_NOT_FOUND","ENOENT"].includes(e.code)?"unavailable":e.code==="ETIMEDOUT"?"timeout":"failed"};
    }
  }
  return results;
}
module.exports={review,spectral,cvss};
if(require.main===module){
  const key=process.argv[2];
  if(!/^[a-f0-9]{64}$/.test(key))process.exit(1);
  review(path.join(__dirname,"inputs",key)).then(result=>process.stdout.write(JSON.stringify(result)));
}
