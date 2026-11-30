"use strict";
// Repository reviews are separate from conversation analysis. No synthetic
// chat turns, no inferred authorship, no commands or changes to repositories.
const PROJECT_REVIEW_KEY="gcrProjectReviewScheduleV1";
const PROJECT_INTERVAL=15*60_000,PROJECT_FAILURE_INTERVAL=30*60_000;
const PROJECT_LIMIT=6,PROJECT_COMMIT_LIMIT=12,PROJECT_PATCH_BUDGET=95000;
const PROJECT_MAX_ATTEMPTS=4; // Saturating backoff counter, not a retry limit.
function reviewRetryDelay(attempts){return PROJECT_FAILURE_INTERVAL*2**(Math.max(1,Math.min(PROJECT_MAX_ATTEMPTS,attempts))-1);}
function reviewAttempt(old,head,now){
 const prior=old.failedHead===head&&Number.isSafeInteger(old.attempts)&&old.attempts>0?old.attempts:0;
 const attempts=Math.min(PROJECT_MAX_ATTEMPTS,prior+1);
 return {failedHead:head,attempts,nextCheck:now+reviewRetryDelay(attempts)};
}
let projectPolling=false;
const validReviewRepo=value=>typeof value==="string"&&REPOSITORY.test(value)&&!value.split("/").some(p=>p==="."||p==="..");
function reviewRepositories(entries){
 const out=new Set();
 for(const entry of entries){
  let report;try{report=JSON.parse(entry.raw);}catch{continue;}
  const refs=[...(report.tasks||[]),...(report.findings||[])].flatMap(t=>t.evidence||[]);
  for(const ref of refs){
   const [repo,sha]=String(ref.commit||"").toLowerCase().split("@");
   if(validReviewRepo(repo)&&COMMIT_SHA.test(sha||""))out.add(repo);
  }
 }
 return [...out].slice(0,PROJECT_LIMIT);
}
function reviewWindow(shas,previous,more){
 const head=shas[0];
 if(!head)return null;
 if(head===previous)return null;
 const index=previous?shas.indexOf(previous):-1;
 const incremental=index>0&&index<=PROJECT_COMMIT_LIMIT;
 const listed=incremental?shas.slice(0,index):shas.slice(0,PROJECT_COMMIT_LIMIT);
 return {head,shas:listed,mode:incremental?"incremental":previous?"window":"baseline",partial:!incremental&&(more||shas.length>PROJECT_COMMIT_LIMIT||Boolean(previous))};
}
function selectReviewPatches(records,budget=PROJECT_PATCH_BUDGET){
 // Round robin prevents a large recent change from consuming every slot.
 // Never cut a patch mid-hunk, never include files filtered by the collector.
 const ordered=records.map(record=>({...record,files:[...(record.files||[])].filter(f=>typeof f.patch==="string"&&f.patch.startsWith("@@ ")&&typeof f.path==="string").sort((a,b)=>Number(!/\.(?:[cm]?[jt]sx?|py|cs|rs|go|java|kt|rb|php|cpp|c|h|sql|ps1|sh|html|css|xaml)$/i.test(a.path))-Number(!/\.(?:[cm]?[jt]sx?|py|cs|rs|go|java|kt|rb|php|cpp|c|h|sql|ps1|sh|html|css|xaml)$/i.test(b.path))||a.patch.length-b.patch.length)}));
 const selected=ordered.map(record=>({...record,files:[]}));
 let remaining=budget;
 for(let i=0;i<12;i++)for(let j=0;j<ordered.length;j++){
  const file=ordered[j].files[i];if(!file)continue;
  const bytes=new TextEncoder().encode(JSON.stringify(file)).length;
  if(bytes<=remaining){remaining-=bytes;selected[j].files.push(file);}
 }
 return {records:selected.filter(r=>r.files.length),partial:selected.some((r,i)=>r.files.length<(ordered[i].changedFiles??ordered[i].files.length)||r.files.length<ordered[i].files.length)};
}
function historyReviewTasks(commits,assessment){
 return Object.entries(commits).map(([commit,c],i)=>{
  const cited=(assessment?.criteria||[]).flatMap(x=>x.evidence||[]).filter(e=>e.commit===commit).map(e=>e.path);
  const paths=[...new Set([...cited,...c.files.map(f=>f.path)])].slice(0,12);
  return {id:"R"+(i+1),title:c.message||"Repository change "+c.sha.slice(0,7),objective:"Review the actual recorded code change.",implementation:"Retrieved "+c.files.length+" changed file patches from repository history.",status:"unknown",verification:"Patch evidence only; runtime and delivery are not established.",practices:[],blocker:"None established from the patch review.",evidence:paths.map(path=>({commit,path}))};
 });
}
async function repositoryReviewList(repo){
 const {body,more}=await fetchVerificationPage("https://api.github.com/repos/"+repo+"/commits?per_page=13");
 if(!Array.isArray(body)||body.length>13||!body.length||body.some(c=>!COMMIT_SHA.test(c?.sha||"")))throw Error("Repository history unavailable.");
 return {shas:[...new Set(body.map(c=>c.sha.toLowerCase()))],more};
}
async function runRepositoryReview(repo,window){
 if(analysisRunning)throw Error("Another analysis is already running.");
 const job={tabId:null,automatic:true,cancelled:false,cancel:null};
 analysisRunning=job;
 try{
  const records=[];
  for(const sha of window.shas){
   try{records.push({repository:repo,sha,...await fetchExplicitCommit(repo,sha)});}
   catch{records.push({repository:repo,sha,status:"unavailable",files:[]});}
  }
  const selection=selectReviewPatches(records);
  if(!selection.records.some(c=>c.files.some(f=>/\.(?:[cm]?[jt]sx?|py|cs|rs|go|java|kt|rb|php|cpp|c|h|sql|ps1|sh|html|css|xaml)$/i.test(f.path))))throw Error("No reviewable source patches retrieved.");
  const commits=Object.fromEntries(selection.records.map(c=>[repo+"@"+c.sha,{...c,status:"retrieved"}]));
  const events=selection.records.map(c=>({type:"github_commit_ref",repository:repo,commitSha:c.sha,discovery:"repository_history"}));
  const evidence=GcrCodexEvidence.build({commits,events,analysis:{tasks:[],patterns:[],coverage:{},limitations:["Repository history only. No conversation attribution or verified delivery."]}},null);
  const payload=JSON.parse(evidence.json);
  // No codeChangeUnits because these commits do not correspond to chat turns.
  delete payload.codeChangeUnits;
  payload.repositoryReview={repository:repo,head:window.head,mode:window.mode,listed:window.shas.length,retrieved:selection.records.length,partial:window.partial||selection.partial||selection.records.length!==window.shas.length};
  const rawEvidence=JSON.stringify(payload);
  if(new TextEncoder().encode(rawEvidence).length>150000)throw Error("Repository review evidence exceeds the native host limit.");
  const cap=await requestNativeCodex({type:"codex_capabilities",version:1},job);
  const mismatch=codexCapabilityProblem(cap);
  if(mismatch||cap.actionableReportVersion!==1)throw Error(mismatch||"Native host does not support actionable reports.");
  const result=await requestNativeCodex({type:"codex_analyze",version:1,approved:true,evidence:rawEvidence},job);
  const problem=codexResponseProblem(result);if(problem)throw Error(problem);
  const formatted=formatActionableReport(result.output,payload);
  const report=formatted.report;
  if(!report.codeAssessment?.criteria.some(c=>c.rating!=="unassessed"))throw Error("Codex did not return usable patch-based assessment criteria.");
  report.tasks=historyReviewTasks(payload.commits,report.codeAssessment);
  // Historical patches cannot substantiate AI approach, customer delivery
  // or the original request. Keep the code evidence separate.
  delete report.approachAssessment;delete report.clientCopy;
  report.limitations=[...report.limitations.slice(0,10),"Repository history review; commit authorship, runtime, user intent and delivery are not independently established."];
  const minimized=JSON.parse(buildCodeAnalyzerReport(report));
  minimized.projectReview=payload.repositoryReview;
  if(!minimized.codeAssessment?.criteria.some(c=>c.rating!=="unassessed"))throw Error("Assessment references did not survive export.");
  const saved=await storeAnalyzedReport(JSON.stringify(minimized),true);
  if(!saved.ok)throw Error(saved.error||"Repository review could not be saved.");
  return {head:window.head,delivery:saved.delivery};
 }finally{analysisRunning=null;}
}
async function pollRepositoryReview(){
 if(projectPolling||analysisRunning)return;
 projectPolling=true;
 try{
  const data=await chrome.storage.local.get(CODEANALYZER_LATEST);
  const archive=await readCodeAnalyzerArchive(data[CODEANALYZER_LATEST]);
  const repos=reviewRepositories(archive);
  if(!repos.length)return;
  const stored=(await chrome.storage.local.get(PROJECT_REVIEW_KEY))[PROJECT_REVIEW_KEY];
  const schedule=stored&&typeof stored==="object"?stored:{};
  const candidates=repos.filter(repo=>Date.now()>=(schedule[repo]?.nextCheck||0)).sort((a,b)=>(schedule[a]?.nextCheck||0)-(schedule[b]?.nextCheck||0));
  const repo=candidates[0];if(!repo)return;
  // Recover a completed review from the archive even if the worker stopped
  // after saving it and before recording the schedule.
  const previous=archive.map(e=>{try{return JSON.parse(e.raw).projectReview;}catch{return null;}}).find(r=>r?.repository===repo)?.head;
  const old=schedule[repo]||{};
  let state={...old,nextCheck:Date.now()+PROJECT_INTERVAL};
  const persist=async()=>chrome.storage.local.set({[PROJECT_REVIEW_KEY]:Object.fromEntries(repos.map(key=>[key,key===repo?state:schedule[key]||{}]))});
  await persist();
  let attempted=false;
  try{
   const list=await repositoryReviewList(repo);
   const window=reviewWindow(list.shas,previous,list.more);
   if(!window){state={nextCheck:Date.now()+PROJECT_INTERVAL};await persist();return;}
   if(analysisRunning)return;
   // Persist the next eligible time before native submission, including on
   // worker interruption. A due failed head is always eligible again.
   state=reviewAttempt(old,window.head,Date.now());await persist();attempted=true;
   await runRepositoryReview(repo,window);
   state={nextCheck:Date.now()+PROJECT_INTERVAL};
  }catch(error){state={...state,nextCheck:Date.now()+(attempted?reviewRetryDelay(state.attempts):PROJECT_FAILURE_INTERVAL),error:String(error?.message||"Repository review unavailable").slice(0,200)};}
  await persist();
 }finally{projectPolling=false;}
}
