"use strict";
// Dashboard requests can select only exact, retained review observations.
// They never supply commands, filesystem locations, model prompts or patches.
// The native host independently asks the person at the PC before each action.
const FIX_STORAGE="gcrRemediationJobsV1";
const FIX_DIMENSIONS=new Set(["correctness","maintainability","simplicity","security","compatibility","fit"]);
const FIX_REPO=/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/;
const FIX_SHA=/^[a-f0-9]{40}$/;
const FIX_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
let fixBusy=false,lastFix=0;
const FIX_LAST="gcrRemediationLastAttemptV1";
let diagnosticRunning=null;
async function fixDiagnostics(){
 if(!diagnosticRunning)diagnosticRunning=(async()=>{
  const version=chrome.runtime.getManifest().version;
  const last=(await chrome.storage.local.get(FIX_LAST))[FIX_LAST]||null;
  try{
   const cap=await requestNativeCodex({type:"codex_capabilities",version:1},{},8000);
   const ready=cap?.ok===true&&cap.remediationVersion===2&&cap.remediationProgressVersion===1&&cap.remediationPatchVersion===1;
   return {ok:true,diagnostic:{extensionVersion:version,nativeReady:ready,nativeMessage:ready?"Native fix bridge connected.":"Native host is outdated. Reinstall it.",analysisBusy:Boolean(analysisRunning),last}};
  }catch(e){return {ok:true,diagnostic:{extensionVersion:version,nativeReady:false,nativeMessage:String(e?.message||"Native host unavailable.").slice(0,200),analysisBusy:Boolean(analysisRunning),last}};}
 })().finally(()=>{diagnosticRunning=null;});
 return diagnosticRunning;
}
async function recordFixAttempt(project,operation,status,message){
 try{await chrome.storage.local.set({[FIX_LAST]:{project,operation,status,message:String(message||"").slice(0,250),at:new Date().toISOString()}});}catch{}
}
const fixProgress=new Map();
const FIX_STEPS={
 prepare:[["connect","Connecting to native bridge"],["evidence","Checking saved issue evidence"],["approve-prepare","Waiting for Windows approval"],["retrieve-source","Retrieving current source files"],["codex-review","Codex is generating a correction"],["validate-fix","Validating proposed changes"],["prepare-commit","Preparing local commit and diff"]],
 pushMain:[["connect","Connecting to native bridge"],["check-main","Checking remote main and GitHub access"],["approve-push","Waiting for Windows approval"],["push-main","Pushing correction to main"],["verify-main","Verifying remote commit"]]
};
function setFixProgress(project,operation,stage){
 const steps=FIX_STEPS[operation],index=steps?.findIndex(s=>s[0]===stage)??-1;
 if(index<0)return;
 const previous=fixProgress.get(project);
 if(previous?.operation===operation&&previous.index>index)return;
 fixProgress.set(project,{operation,stage,index,total:steps.length,message:steps[index][1],startedAt:previous?.startedAt??Date.now()});
}

function validFixRepo(v){return typeof v==="string"&&FIX_REPO.test(v)&&!v.split("/").some(p=>p==="."||p==="..");}
function fixPath(p){
 if(typeof p!=="string"||p.length>240||!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(p)||!/\.(?:js|mjs|cjs|jsx|ts|tsx|py|cs|rs|go|java|kt|rb|php|c|cpp|h|sql|css|html|xaml|ps1|sh|json|md)$/i.test(p))return false;
 const parts=p.split("/");
 return !parts.some(v=>v.startsWith(".")||v.endsWith(".")||/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(v)||/(?:secret|credential|token|password|private[-_]?key)/i.test(v))&&!/^(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|composer\.json|tsconfig.*\.json|.*\.lock|AGENTS\.md)$/i.test(parts.at(-1));
}
function refKey(e){return JSON.stringify([typeof e?.commit==="string"?e.commit.trim().toLowerCase():null,typeof e?.path==="string"?e.path.trim():null]);}
function sameEvidence(a,b){return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.map(refKey).sort().join("\n")===b.map(refKey).sort().join("\n");}
function selectFixIssues(project,requested,reports){
 if(!validFixRepo(project)||!Array.isArray(requested)||requested.length<1||requested.length>6||new Set(requested.map(c=>c?.dimension)).size!==requested.length)throw Error("Invalid correction request.");
 const available=reports.flatMap(r=>r.codeAssessment?.criteria||[]);
 const issues=requested.map(input=>{
  if(!FIX_DIMENSIONS.has(input?.dimension)||typeof input.reason!=="string"||input.reason.length>500||!Array.isArray(input.evidence)||input.evidence.length<1||input.evidence.length>6)throw Error("Invalid review observation.");
  const c=available.find(c=>c.dimension===input.dimension&&typeof c.reason==="string"&&c.reason.trim()===input.reason.trim()&&["mixed","weak"].includes(c.rating)&&sameEvidence(c.evidence,input.evidence));
  if(!c)throw Error("This observation is not in the extension's saved reports. Sync or analyze again.");
  if(c.evidence.some(e=>{const parts=String(e.commit||"").trim().toLowerCase().split("@");return parts.length!==2||parts[0].toLowerCase()!==project||!FIX_SHA.test(parts[1]);}))throw Error("Select an observation belonging to one project.");
  const evidence=c.evidence.map(e=>({commit:e.commit.trim().toLowerCase(),path:e.path.trim()})).filter(e=>fixPath(e.path));
  if(!evidence.length)throw Error("This observation has no supported source file to edit.");
  return {dimension:c.dimension,reason:c.reason,evidence};
 });
 if(new Set(issues.flatMap(c=>c.evidence.map(e=>e.path))).size>8)throw Error("Too many files for one correction. Fix individual observations instead.");
 return issues;
}
// Dashboard history and extension history have independent retention limits.
// A historical observation is not proof of a current defect. If its source
// report is absent, independently re-fetch its exact cited public patches.
// Only supported files in those verified commits may be proposed for edits;
// the current-source Codex review and local Windows approval remain required.
async function resolveFixIssues(project,requested,reports,retrieve=fetchExplicitCommit){
 if(!validFixRepo(project)||!Array.isArray(requested)||requested.length<1||requested.length>6||new Set(requested.map(c=>c?.dimension)).size!==requested.length)throw Error("Invalid correction request.");
 const issues=[],cache=new Map();
 for(const input of requested){
  if(!FIX_DIMENSIONS.has(input?.dimension)||!["mixed","weak"].includes(input.rating)||typeof input.reason!=="string"||!input.reason.trim()||input.reason.length>500||!Array.isArray(input.evidence)||input.evidence.length<1||input.evidence.length>6)throw Error("Invalid review observation.");
  const refs=input.evidence.map(e=>{
   if(typeof e?.commit!=="string"||typeof e?.path!=="string")throw Error("Invalid historical evidence.");
   const commit=e.commit.trim().toLowerCase(),path=e.path.trim(),parts=commit.split("@");
   if(parts.length!==2||parts[0]!==project||!FIX_SHA.test(parts[1]))throw Error("Select an observation belonging to one project.");
   return {commit,path};
  });
  try{issues.push(...selectFixIssues(project,[input],reports));continue;}
  catch(e){if(!String(e?.message).startsWith("This observation is not in"))throw e;}
  const supported=refs.filter(e=>fixPath(e.path));
  if(!supported.length)throw Error("This historical observation has no supported source file to edit.");
  for(const e of supported){
   const sha=e.commit.split("@")[1];
   if(!cache.has(sha)){
    if(cache.size>=12)throw Error("Too many historical commits. Fix individual observations instead.");
    try{cache.set(sha,await retrieve(project,sha));}
    catch{throw Error("Could not reverify historical commit "+sha.slice(0,7)+". Check GitHub access or rate limits and retry; no analysis is required.");}
   }
   const record=cache.get(sha);
   if(record?.status!=="retrieved"||!record.files?.some(f=>f.path===e.path&&typeof f.patch==="string"&&f.patch.startsWith("@@ ")))throw Error("The historical changed file "+e.path.slice(0,120)+" could not be verified in commit "+sha.slice(0,7)+". No correction was prepared.");
  }
  issues.push({dimension:input.dimension,reason:("Historical dashboard observation (recheck against current source): "+input.reason.trim()).slice(0,500),evidence:supported});
 }
 if(new Set(issues.flatMap(c=>c.evidence.map(e=>e.path))).size>8)throw Error("Too many files for one correction. Fix individual observations instead.");
 return issues;
}
async function fixJobs(){
 const v=(await chrome.storage.local.get(FIX_STORAGE))[FIX_STORAGE];
 return Array.isArray(v)?v.filter(j=>validFixRepo(j?.repository)&&FIX_UUID.test(j.jobId||"")).slice(0,8):[];
}
async function saveFix(job){
 const old=await fixJobs();
 await chrome.storage.local.set({[FIX_STORAGE]:[job,...old.filter(j=>j.jobId!==job.jobId)].slice(0,8)});
}
function preparedFix(result,project){
 if(result?.ok!==true)return {ok:false,error:String(result?.error||"Local correction failed.").slice(0,250)};
 if(result.status==="no-change")return {ok:true,status:"no-change",summary:String(result.summary||"No correction proposed.").slice(0,500)};
 if(result.status!=="prepared"||result.repository!==project||!FIX_UUID.test(result.jobId||"")||result.branch!=="codeanalyzer/fix-"+result.jobId||!FIX_SHA.test(result.commit||"")||!FIX_SHA.test(result.head||"")||!Array.isArray(result.files)||result.files.length<1||result.files.length>8||!result.files.every(fixPath)||typeof result.preview!=="string"||!result.preview.length||result.preview.length>40000)throw Error("Invalid correction receipt.");
 return {ok:true,status:"prepared",jobId:result.jobId,repository:project,branch:result.branch,commit:result.commit,head:result.head,files:result.files,summary:String(result.summary||"Proposed correction").slice(0,500),preview:result.preview,verification:"Git diff whitespace check passed. Runtime tests not run.",createdAt:new Date().toISOString()};
}
async function runRemediation(message,sender){
 if(!codeAnalyzerSender(sender))return {ok:false,error:"Unauthorized dashboard."};
 if(message.type==="codeAnalyzerFixDiagnostics")return fixDiagnostics();
 const project=message.repository;
 if(!validFixRepo(project))return {ok:false,error:"Select a valid project."};
 if(message.type==="codeAnalyzerReadFix")return {ok:true,job:(await fixJobs()).find(j=>j.repository===project)||null,running:fixProgress.has(project),progress:fixProgress.get(project)||null,reassessment:await correctionReviewStatus(project)};
 if(fixBusy||analysisRunning){const error="Another Codex job is running. Try again when it completes.";await recordFixAttempt(project,message.type,"blocked",error);return {ok:false,error};}
 if(Date.now()-lastFix<10000)return {ok:false,error:"Please wait before submitting another correction."};
 fixBusy=true;lastFix=Date.now();
 const operation=message.type==="codeAnalyzerPushMain"?"pushMain":"prepare";
 setFixProgress(project,operation,"connect");
 const progress=stage=>setFixProgress(project,operation,stage);
 const job={tabId:null,automatic:false,cancelled:false,cancel:null};
 analysisRunning=job;
 try{
  const cap=await requestNativeCodex({type:"codex_capabilities",version:1},job,8000);
  if(cap?.remediationVersion!==2||cap?.remediationProgressVersion!==1||cap?.remediationPatchVersion!==1)return {ok:false,error:"Reinstall the updated Windows native host to enable large-file corrections."};
  if(message.type==="codeAnalyzerPrepareFix"){
   progress("evidence");
   const latest=(await chrome.storage.local.get(CODEANALYZER_LATEST))[CODEANALYZER_LATEST];
   const reports=(await readCodeAnalyzerArchive(latest)).map(e=>JSON.parse(e.raw));
   const issues=await resolveFixIssues(project,message.criteria,reports);
   progress("approve-prepare");
   const result=preparedFix(await requestNativeCodex({type:"codex_prepare_fix",version:1,repository:project,issues},job,600000,progress),project);
   if(result.ok&&result.status==="prepared")await saveFix(result);
   return result;
  }
  if(message.type==="codeAnalyzerPushMain"){
   const existing=(await fixJobs()).find(j=>j.jobId===message.jobId&&j.repository===project);
   if(!existing||existing.status!=="prepared")return {ok:false,error:"No matching prepared correction."};
   progress("check-main");
   const result=await requestNativeCodex({type:"codex_push_main",version:1,jobId:existing.jobId},job,600000,progress);
   if(result?.ok!==true)return {ok:false,error:String(result?.error||"Publishing failed.").slice(0,250)};
   if(result.status!=="pushed-main"||result.targetBranch!=="main"||result.repository!==project||result.branch!==existing.branch||result.commit!==existing.commit||typeof result.url!=="string")throw Error("Invalid main push receipt.");
   const u=new URL(result.url);
   if(u.origin!=="https://github.com"||u.pathname.toLowerCase()!=="/"+project+"/commit/"+existing.commit||u.username||u.password)throw Error("Invalid GitHub review link.");
   const updated={...existing,status:"pushed-main",targetBranch:"main",url:u.href};
   await saveFix(updated);try{await queueCorrectionReview(project,existing.jobId,existing.head,existing.files);}catch{}return updated;
  }
  return {ok:false,error:"Unsupported correction request."};
 }catch(e){return {ok:false,error:String(e?.message||"Correction failed.").slice(0,250)};}
 finally{analysisRunning=null;fixBusy=false;fixProgress.delete(project);}
}

async function handleRemediation(message,sender){
 const permitted=codeAnalyzerSender(sender);
 const record=permitted&&validFixRepo(message.repository)&&["codeAnalyzerPrepareFix","codeAnalyzerPushMain"].includes(message.type);
 if(record)await recordFixAttempt(message.repository,message.type,"received","Dashboard request reached extension.");
 const result=await runRemediation(message,sender);
 if(record)await recordFixAttempt(message.repository,message.type,result.ok?result.status||"complete":"failed",result.ok?result.summary||"Request completed.":result.error);
 return result;
}
