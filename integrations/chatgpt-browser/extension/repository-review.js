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
const PROJECT_WATCH_KEY="gcrCorrectionWatchV1",PROJECT_WATCH_INTERVAL=60_000,PROJECT_WATCH_TTL=60*60_000;
let watchWrites=Promise.resolve();
async function readCorrectionWatches(){
 const value=(await chrome.storage.local.get(PROJECT_WATCH_KEY))[PROJECT_WATCH_KEY];
 return Array.isArray(value)?value.filter(w=>validReviewRepo(w?.project)&&typeof w.id==="string"&&Number.isFinite(w.expires)).slice(0,12):[];
}
function updateCorrectionWatches(change){
 const task=watchWrites.then(async()=>{const current=await readCorrectionWatches();await chrome.storage.local.set({[PROJECT_WATCH_KEY]:change(current).slice(0,12)});});
 watchWrites=task.catch(()=>{});return task;
}
async function queueCorrectionReview(project,id,base,paths){
 const now=Date.now();
 await updateCorrectionWatches(all=>[{project,id,base:COMMIT_SHA.test(base||"")?base:null,paths:[...new Set(paths)].slice(0,8),status:"waiting",nextCheck:now,expires:now+PROJECT_WATCH_TTL},...all.filter(w=>w.project!==project)]);
}
async function patchCorrectionWatch(w,patch){
 await updateCorrectionWatches(all=>all.map(x=>x.project===w.project&&x.id===w.id?{...x,...patch}:x));
}
async function correctionReviewStatus(project){
 const w=(await readCorrectionWatches()).find(x=>x.project===project);
 if(!w)return null;
 return {id:w.id,base:w.base||null,status:w.expires<=Date.now()&&["waiting","reassessing"].includes(w.status)?"expired":w.status,head:w.head||null,message:w.message||"",updatedAt:w.updatedAt||null};
}
function priorReviewObservations(archive,repo,records,window={shas:records.map(r=>r.sha)}){
 const patches=new Map();
 for(const r of records)for(const f of r.files||[]){
  if(!patches.has(f.path))patches.set(f.path,new Set());
  patches.get(f.path).add(repo+"@"+r.sha);
 }
 const order=new Map(window.shas.map((sha,index)=>[repo+"@"+sha,index]));
 const previous=window.previous;
 const previouslyReviewed=new Set();
 if(window.mode==="incremental"&&previous){
  previouslyReviewed.add(repo+"@"+previous);
  for(const entry of archive){try{const r=JSON.parse(entry.raw);if(r.projectReview?.repository===repo&&r.projectReview.head===previous)for(const t of r.tasks||[])for(const e of t.evidence||[])if(typeof e.commit==="string")previouslyReviewed.add(e.commit.toLowerCase());}catch{}}
 }
 const isNewer=(old,fresh)=>{const a=order.get(old),b=order.get(fresh);return b!==undefined&&(a!==undefined?b<a:previouslyReviewed.has(old));};
 const out=[],seen=new Set();
 for(const entry of archive){
  let report;try{report=JSON.parse(entry.raw);}catch{continue;}
  for(const c of report.codeAssessment?.criteria||[]){
   if(seen.has(c.dimension)||c.rating==="unassessed"||!Array.isArray(c.evidence)||!c.evidence.length||!c.evidence.every(e=>typeof e.commit==="string"&&e.commit.toLowerCase().startsWith(repo+"@")))continue;
   seen.add(c.dimension);
   if(!["weak","mixed"].includes(c.rating))continue;
   if(c.evidence.some(e=>patches.has(e.path)&&[...patches.get(e.path)].some(fresh=>isNewer(e.commit.toLowerCase(),fresh))))out.push({dimension:c.dimension,rating:c.rating,reason:String(c.reason||"").slice(0,500),evidence:c.evidence});
  }
 }
 return out.slice(0,6);
}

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
async function runRepositoryReview(repo,window,archive=[],permitted=async()=>true){
 if(analysisRunning)throw Error("Another analysis is already running.");
 const job={tabId:null,automatic:true,cancelled:false,cancel:null};
 analysisRunning=job;
 try{
  const requirePermission=async()=>{if(!await permitted())throw Error("Repository analysis stopped or conversation changed.");};
  const records=[];
  for(const sha of window.shas){
   await requirePermission();
   try{records.push({repository:repo,sha,...await fetchExplicitCommit(repo,sha)});}
   catch{records.push({repository:repo,sha,status:"unavailable",files:[]});}
  }
  const selection=selectReviewPatches(records);
  if(window.watchPaths?.length&&!selection.records.some(c=>c.files.some(f=>window.watchPaths.includes(f.path))))return {waiting:true};
  const prior=priorReviewObservations(archive,repo,selection.records,window);
  if(!selection.records.some(c=>c.files.some(f=>/\.(?:[cm]?[jt]sx?|py|cs|rs|go|java|kt|rb|php|cpp|c|h|sql|ps1|sh|html|css|xaml)$/i.test(f.path))))throw Error("No reviewable source patches retrieved.");
  const commits=Object.fromEntries(selection.records.map(c=>[repo+"@"+c.sha,{...c,status:"retrieved"}]));
  const events=selection.records.map(c=>({type:"github_commit_ref",repository:repo,commitSha:c.sha,discovery:"repository_history"}));
  const evidence=GcrCodexEvidence.build({commits,events,analysis:{tasks:[],patterns:[],coverage:{},limitations:["Repository history only. No conversation attribution or verified delivery."]}},null);
  const payload=JSON.parse(evidence.json);
  // No codeChangeUnits because these commits do not correspond to chat turns.
  delete payload.codeChangeUnits;
  payload.repositoryReview={repository:repo,head:window.head,mode:window.mode,listed:window.shas.length,retrieved:selection.records.length,partial:window.partial||selection.partial||selection.records.length!==window.shas.length};
  if(prior.length)payload.priorObservations=prior;
  const rawEvidence=JSON.stringify(payload);
  if(new TextEncoder().encode(rawEvidence).length>150000)throw Error("Repository review evidence exceeds the native host limit.");
  await requirePermission();
  const cap=await requestNativeCodex({type:"codex_capabilities",version:1},job);
  const mismatch=codexCapabilityProblem(cap);
  if(mismatch||cap.actionableReportVersion!==1)throw Error(mismatch||"Native host does not support actionable reports.");
  await requirePermission();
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
  // Record only older observations whose files have fresh retrieved patches.
  // This is not a resolution claim: the dashboard requires a new supported rating.
  const retained=minimized.tasks.flatMap(t=>t.evidence||[]);
  const rechecked=prior.filter(c=>c.evidence.some(old=>retained.some(fresh=>fresh.path===old.path&&typeof fresh.commit==="string"&&fresh.commit.toLowerCase()!==old.commit.toLowerCase()))).map(c=>({dimension:c.dimension,evidence:c.evidence}));
  if(rechecked.length)minimized.projectReview.rechecked=rechecked;
  if(!minimized.codeAssessment?.criteria.some(c=>c.rating!=="unassessed"))throw Error("Assessment references did not survive export.");
  const saved=await storeAnalyzedReport(JSON.stringify(minimized),true,permitted);
  if(!saved.ok)throw Error(saved.error||"Repository review could not be saved.");
  return {head:window.head,delivery:saved.delivery};
 }finally{analysisRunning=null;}
}
async function pollRepositoryReview(){
 if(projectPolling||analysisRunning||(typeof manualAnalysisPending!=="undefined"&&manualAnalysisPending))return;
 projectPolling=true;
 try{
  const data=await chrome.storage.local.get(CODEANALYZER_LATEST);
  const archive=await readCodeAnalyzerArchive(data[CODEANALYZER_LATEST]);
  const watches=await readCorrectionWatches();
  const watch=watches.filter(w=>["waiting","reassessing"].includes(w.status)&&w.expires>Date.now()&&w.nextCheck<=Date.now()).sort((a,b)=>a.nextCheck-b.nextCheck)[0];
  const repos=[...new Set([...watches.filter(w=>w.expires>Date.now()&&["waiting","reassessing"].includes(w.status)).map(w=>w.project),...reviewRepositories(archive)])].slice(0,12);
  if(!repos.length)return;
  const stored=(await chrome.storage.local.get(PROJECT_REVIEW_KEY))[PROJECT_REVIEW_KEY];
  const schedule=stored&&typeof stored==="object"?stored:{};
  const migration="gcrReviewRefreshV2";
  if(!(await chrome.storage.local.get(migration))[migration]){
   for(const repo of repos)if(schedule[repo])schedule[repo]={...schedule[repo],nextCheck:0};
   await chrome.storage.local.set({[PROJECT_REVIEW_KEY]:schedule,[migration]:true});
  }
  const candidates=repos.filter(repo=>Date.now()>=(schedule[repo]?.nextCheck||0)).sort((a,b)=>(schedule[a]?.nextCheck||0)-(schedule[b]?.nextCheck||0));
  const repo=watch?.project||candidates[0];if(!repo)return;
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
   // An explicit correction bypasses ordinary polling cooldown, but only
   // triggers Codex after a new head and a relevant patch are retrieved.
   const previousHead=watch?.base||previous;
   const window=reviewWindow(list.shas,previousHead,list.more);
   if(window)window.previous=previousHead;
   if(watch&&!window){await patchCorrectionWatch(watch,{status:"waiting",nextCheck:Date.now()+PROJECT_WATCH_INTERVAL});state={...old,nextCheck:Date.now()+PROJECT_INTERVAL};await persist();return;}
   if(!window){state={nextCheck:Date.now()+PROJECT_INTERVAL};await persist();return;}
   if(analysisRunning||(typeof manualAnalysisPending!=="undefined"&&manualAnalysisPending))return;
   // Persist the next eligible time before native submission, including on
   // worker interruption. A due failed head is always eligible again.
   state=reviewAttempt(old,window.head,Date.now());await persist();attempted=true;
   if(watch){window.watchPaths=watch.paths;await patchCorrectionWatch(watch,{status:"reassessing",head:window.head,nextCheck:Date.now()+PROJECT_FAILURE_INTERVAL});}
   if(typeof manualAnalysisPending!=="undefined"&&manualAnalysisPending){state=old;await persist();return;}
   const result=await runRepositoryReview(repo,window,archive);
   if(watch){
    if(result?.waiting){await patchCorrectionWatch(watch,{status:"waiting",nextCheck:Date.now()+PROJECT_WATCH_INTERVAL,head:null});state={...old,nextCheck:Date.now()+PROJECT_INTERVAL};await persist();return;}
    await patchCorrectionWatch(watch,{status:"reviewed",head:window.head,updatedAt:Date.now(),message:"Fresh patch assessment saved; individual findings depend on the evidence."});
   }
   state={nextCheck:Date.now()+PROJECT_INTERVAL};
  }catch(error){state={...state,nextCheck:Date.now()+(attempted?reviewRetryDelay(state.attempts):PROJECT_FAILURE_INTERVAL),error:String(error?.message||"Repository review unavailable").slice(0,200)};if(watch)await patchCorrectionWatch(watch,{status:"waiting",nextCheck:state.nextCheck,message:state.error});}
  await persist();
 }finally{projectPolling=false;}
}
