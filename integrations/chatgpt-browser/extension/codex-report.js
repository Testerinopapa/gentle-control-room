"use strict";
// Shared, DOM-independent validation and minimized report export.
function codexResponseProblem(result) {
  if (!result || typeof result !== "object")
    return "The local Codex bridge returned no usable response. Reinstall the native host with install-host.ps1, then restart Edge.";
  if (result.ok === false) {
    // Native host already classifies stderr locally. Surface only known
    // diagnostic categories, not raw stderr or arbitrary diagnostic fields.
    switch(result.errorCode){
      case "cli-not-found": return "Codex CLI was not found. Check 'codex --version' in PowerShell.";
      case "authentication": return "Codex authentication failed. Check 'codex login status' in PowerShell.";
      case "usage-or-rate-limit": return "Codex usage or rate limit reached. Retry when access is restored.";
      case "cli-exit": return "Codex exited unsuccessfully. Check the local CLI with 'codex --version' and 'codex login status'.";
    }
    if (typeof result.error === "string" && result.error.trim())
      return result.error.trim().slice(0, 400);
    return "The local Codex bridge rejected the request without details. Reinstall the native host with install-host.ps1, then retry.";
  }
  if (result.ok !== true)
    return "The local Codex bridge returned an unrecognized response. Reinstall the native host with install-host.ps1, then restart Edge.";
  if (typeof result.output !== "string")
    return "The local Codex bridge connected but did not return an analysis. The installed Windows host may be outdated. Reinstall it with install-host.ps1 and restart Edge.";
  if (!result.output.trim())
    return "Codex returned an empty analysis. Check 'codex login status' in PowerShell and retry.";
  return null;
}

// A native host installed before Codex support responds with a generic
// {ok:false} to unknown message types. Probe without sending any evidence,
// so the user sees a version-specific error instead of a misleading CLI error.
function codexCapabilityProblem(result) {
  if (result?.ok === true && result.codexAnalyze === true &&
      result.protocolVersion === 1) return null;
  if (result?.ok === false || result?.ok === true)
    return "The installed Windows native host is outdated or does not support Codex analysis. Updating the Edge extension does not update the native host. From the repository folder, run .\\integrations\\chatgpt-browser\\install-host.ps1 and restart Edge.";
  return "The Windows native host did not confirm Codex analysis support. From the repository folder, run .\\integrations\\chatgpt-browser\\install-host.ps1 and restart Edge.";
}

// The explicitly labeled click authorizes this one bounded submission.
// Never send metadata-only or unlinked patches as a successful Stage 2 run.
// Strictly validate model-produced suggestions against the actual outbound evidence.
// Rendering is plain text; suggestions are never executed or written to project files.
function formatActionableReport(raw, payload, validatedPatchRefs = null) {
  let report;
  try { report = JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i, "$1")); }
  catch { throw Error("Codex did not return a structured improvement report. Retry analysis."); }
  const fail = () => { throw Error("Codex improvement report failed validation. No drafts were applied; retry analysis."); };
  const str = (v, max = 3000) => typeof v === "string" && !!v.trim() && v.length <= max;
  const kinds = new Set(["project-rule", "prompt", "skill", "test", "script", "ci-check", "documentation"]);
  const turnIds = new Set((payload.conversationCorrelation?.requests || []).map(request => request.turn));
  const ids = new Set();
  if (report?.version !== 1 || !str(report.summary) || !Array.isArray(report.limitations) ||
      report.limitations.length > 12 || !report.limitations.every(v => str(v)) ||
      !Array.isArray(report.findings) || report.findings.length > 5 ||
      !Array.isArray(report.actions) || report.actions.length > 5) fail();
  for (const f of report.findings) {
    if (!f || !str(f.id, 30) || ids.has(f.id) || !["friction", "win"].includes(f.kind) ||
        ![f.title, f.observation, f.hypothesis, f.impact].every(v => str(v)) ||
        !Array.isArray(f.evidence) || !f.evidence.length || f.evidence.length > 12) fail();
    for (const ref of f.evidence) {
      if (!ref || typeof ref !== "object") fail();
      const hasTurn = Object.hasOwn(ref, "turn"), hasCommit = Object.hasOwn(ref, "commit");
      if (hasTurn === hasCommit) fail();
      if (hasTurn && !turnIds.has(ref.turn)) fail();
      if (hasCommit && (!str(ref.commit, 200) || !str(ref.path, 300) ||
          !Object.hasOwn(payload.commits || {}, ref.commit) ||
          !payload.commits[ref.commit].files?.some(file => file.path === ref.path))) fail();
    }
    ids.add(f.id);
  }
  for (const a of report.actions) {
    if (!a || !ids.has(a.findingId) || !kinds.has(a.kind) ||
        !["high", "medium", "low"].includes(a.priority) ||
        ![a.title, a.destination, a.validation].every(v => str(v)) || !str(a.content, 12000)) fail();
  }
  // Legacy v1 reports have no task array; never manufacture tasks from findings.
  if (report.tasks !== undefined) {
    if (!Array.isArray(report.tasks) || report.tasks.length > 12) fail();
    const taskIds = new Set();
    for (const task of report.tasks) {
      if (!task || !str(task.id,30) || taskIds.has(task.id) ||
          ![task.title,task.objective,task.implementation,task.verification,task.blocker].every(v=>str(v,1500)) ||
          !["reported-delivered","in-progress","blocked","unknown"].includes(task.status) ||
          !Array.isArray(task.practices) || task.practices.length>10 || !task.practices.every(v=>str(v,150)) ||
          !Array.isArray(task.evidence) || !task.evidence.length || task.evidence.length>12) fail();
      for (const ref of task.evidence) {
        if (!ref || typeof ref!=="object") fail();
        const hasTurn=Object.hasOwn(ref,"turn"),hasCommit=Object.hasOwn(ref,"commit");
        if(hasTurn===hasCommit || (hasTurn&&!turnIds.has(ref.turn)) ||
          (hasCommit&&(!str(ref.commit,200)||!str(ref.path,300)||!Object.hasOwn(payload.commits||{},ref.commit)||
          !payload.commits[ref.commit].files?.some(file=>file.path===ref.path)))) fail();
      }
      taskIds.add(task.id);
    }
  }
  // Optional assessment is validated against already accepted task/finding IDs.
  // Drop invalid optional data rather than interrupting otherwise valid delivery.
  if (report.approachAssessment !== undefined) {
    const a=report.approachAssessment;
    const dimensions=new Set(["planning","verification","recovery","uncertainty","change-integrity"]);
    const taskIds=new Set((report.tasks||[]).map(t=>t.id));
    const validIds=(values,allowed,max)=>Array.isArray(values)&&values.length<=max&&values.every(id=>typeof id==="string"&&allowed.has(id));
    if(!a||a.version!==1||!Array.isArray(a.criteria)||a.criteria.length!==5||
      new Set(a.criteria.map(c=>c?.dimension)).size!==5||a.criteria.some(c=>!c||!dimensions.has(c.dimension)||
       !["strong","mixed","weak","unassessed"].includes(c.rating)||!str(c.reason,500)||
       !validIds(c.taskIds,taskIds,12)||!validIds(c.findingIds,ids,5)||
       (c.rating!=="unassessed"&&c.taskIds.length+c.findingIds.length===0))) delete report.approachAssessment;
    else report.approachAssessment={version:1,criteria:a.criteria.map(c=>({dimension:c.dimension,rating:c.rating,reason:c.reason,taskIds:c.taskIds,findingIds:c.findingIds}))};
  }
  if(report.clientCopy!==undefined){
    const c=report.clientCopy,taskIds=new Set((report.tasks||[]).map(t=>t.id)),frictionIds=new Set(report.findings.filter(f=>f.kind==="friction").map(f=>f.id));
    if(!c||c.version!==1||!str(c.summary,240)||!Array.isArray(c.tasks)||c.tasks.length>12||!Array.isArray(c.issues)||c.issues.length>5||
      new Set(c.tasks.map(t=>t?.taskId)).size!==c.tasks.length||c.tasks.some(t=>!t||!taskIds.has(t.taskId)||!str(t.title,80)||!str(t.objective,150)||!str(t.changed,220))||
      new Set(c.issues.map(f=>f?.findingId)).size!==c.issues.length||c.issues.some(f=>!f||!frictionIds.has(f.findingId)||!str(f.description,180)))delete report.clientCopy;
    else report.clientCopy={version:1,summary:c.summary,tasks:c.tasks.map(t=>({taskId:t.taskId,title:t.title,objective:t.objective,changed:t.changed})),issues:c.issues.map(f=>({findingId:f.findingId,description:f.description}))};
  }
  if(report.codeAssessment!==undefined){
    const a=report.codeAssessment,dimensions=new Set(["correctness","maintainability","simplicity","security","compatibility","fit"]);
    const validPatch=e=>e&&str(e.commit,200)&&/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}@[a-fA-F0-9]{40}$/.test(e.commit)&&![".",".."].includes(e.commit.split("@")[0].split("/")[1])&&str(e.path,300)&&Object.hasOwn(payload.commits||{},e.commit)&&payload.commits[e.commit].files?.some(f=>f.path===e.path&&((typeof f.patch==="string"&&f.patch.trim().length>0)||validatedPatchRefs?.has(JSON.stringify([e.commit,e.path]))));
    if(!a||a.version!==1||!Array.isArray(a.criteria)||a.criteria.length!==6||
      new Set(a.criteria.map(c=>c?.dimension)).size!==6||a.criteria.some(c=>!c||!dimensions.has(c.dimension)||
       !["strong","mixed","weak","unassessed"].includes(c.rating)||!str(c.reason,500)||!Array.isArray(c.evidence)||c.evidence.length>6||
       (c.rating!=="unassessed"&&!c.evidence.length)||!c.evidence.every(validPatch)))delete report.codeAssessment;
    else report.codeAssessment={version:1,criteria:a.criteria.map(c=>({dimension:c.dimension,rating:c.rating,reason:c.reason,evidence:c.evidence.map(e=>({commit:e.commit,path:e.path}))}))};
  }
  // Optional continuation metadata is not part of the public report schema.
  if(report.projectCheckpoint!==undefined){
    const checkpoint=(payload.historyBatch||payload.historySynthesis)?normalizeProjectCheckpoint(report.projectCheckpoint):null;
    if(checkpoint)report.projectCheckpoint=checkpoint;else delete report.projectCheckpoint;
  }
  const blocks = ["DEVELOPMENT IMPROVEMENTS", report.summary, "FINDINGS"];
  if (!report.findings.length) blocks.push("Not enough evidence for a reliable finding.");
  for (const f of report.findings) {
    const refs = f.evidence.map(ref => Object.hasOwn(ref, "turn") ? "Conversation turn " + ref.turn : ref.commit + " / " + ref.path);
    blocks.push(f.id + " | " + f.kind.toUpperCase() + " | " + f.title +
      "\nObserved: " + f.observation + "\nPossible cause: " + f.hypothesis + "\nImpact: " + f.impact +
      "\nEvidence: " + refs.join("; "));
  }
  blocks.push("READY-TO-COPY PROPOSALS (not applied or tested)");
  if (!report.actions.length) blocks.push("No justified improvement draft from this evidence.");
  const rank = { high: 0, medium: 1, low: 2 };
  for (const a of [...report.actions].sort((a, b) => rank[a.priority] - rank[b.priority])) {
    blocks.push(a.priority.toUpperCase() + " | " + a.kind + " | " + a.title +
      "\nAddresses: " + a.findingId + "\nSuggested destination: " + a.destination +
      "\n\n" + a.content + "\n\nValidate: " + a.validation);
  }
  blocks.push("EVIDENCE LIMITS", ...(report.limitations.length ? report.limitations : ["No additional limits reported."]),
    "Captured changes do not verify execution, authorship or outcomes. Conversation coverage may be incomplete.");
  return { text: blocks.join("\n\n"), count: report.actions.length, report };
}

function reconcileCodeChangeUnits(report,payload) {
  const units=payload.codeChangeUnits;
  if(!Array.isArray(units)||!units.length)return report;
  const matchedIds=new Map();
  const tasks=units.slice(0,12).map((unit,i)=>{
    const candidate=(report.tasks||[]).find(t=>{
      const commits=[...new Set(t.evidence.filter(r=>Object.hasOwn(r,"commit")).map(r=>r.commit))];
      return commits.length===1&&commits[0]===unit.commit&&t.evidence.some(r=>Object.hasOwn(r,"turn")&&unit.turns.includes(r.turn));
    });
    if(candidate)matchedIds.set(candidate.id,"T"+(i+1));
    const refs=[{turn:unit.turns[0]},...unit.files.slice(0,11).map(path=>({commit:unit.commit,path}))];
    const title=String(unit.title||"Referenced code change").slice(0,1500);
    return {
      id:"T"+(i+1),title,
      objective:candidate?.objective||"Observed commit-level change; exact user objective not independently established.",
      implementation:candidate?.implementation||"Retrieved patch evidence for "+unit.files.length+" file(s); inspect references for actual changes.",
      // Retrieval is evidence of a change, not proof of completion. The
      // existing report schema has no independent outcome attestation.
      status:candidate?.status||"unknown",
      verification:candidate?.verification||"Patch retrieved; runtime, tests and delivery unverified.",
      practices:candidate?.practices||[],
      blocker:candidate?.blocker||"None recorded for this change",
      evidence:refs
    };
  });
  const note="Work items represent distinct explicitly referenced commits, not independent user goals. Unlinked troubleshooting is context only; outcomes and authorship remain unverified.";
  const fallbackNote="Some code-change units lacked an individually matched model analysis; their details are conservative patch-backed fallbacks.";
  const limits=[...report.limitations];
  // Preserve room for the existing export's two mandatory limitations.
  if(limits.length>10)limits.length=10;
  limits.push(note);
  if(tasks.some(t=>t.objective==="Observed commit-level change; exact user objective not independently established."))limits.push(fallbackNote);
  const clientCopy=report.clientCopy?{...report.clientCopy,tasks:report.clientCopy.tasks.filter(t=>matchedIds.has(t.taskId)).map(t=>({...t,taskId:matchedIds.get(t.taskId)}))}:undefined;
  const approachAssessment=report.approachAssessment?{...report.approachAssessment,criteria:report.approachAssessment.criteria.map(c=>c.taskIds.some(id=>!matchedIds.has(id))?{...c,rating:"unassessed",reason:"Some original supporting work items could not be matched to retrieved changes.",taskIds:[],findingIds:[]}:{...c,taskIds:c.taskIds.map(id=>matchedIds.get(id))})}:undefined;
  return {...report,tasks,limitations:limits,clientCopy,approachAssessment};
}

// Attach bounded GitHub metadata from the collector, not the model. Only
// commits cited by accepted tasks/findings may be exported.
function attachGitHubVerification(report, records) {
  if(!Array.isArray(records))return report;
  const cited=new Set([...(report.tasks||[]),...report.findings].flatMap(x=>x.evidence.filter(e=>Object.hasOwn(e,"commit")).map(e=>e.commit)));
  return {...report,githubVerification:records.filter(r=>cited.has(r.commit)).slice(0,8)};
}

// Reduce validated reports, never raw conversation or reconstructed patches.
// Report-local IDs are scoped by child; source turn/commit/file IDs remain
// original. The reducer receives every child summary, finding and task.
// Pi-inspired compact checkpoint; keep local-only and reject malformed output.
function normalizeProjectCheckpoint(value){
  const fields=["goal","constraints","done","inProgress","blocked","decisions","nextSteps","criticalContext"];
  if(!value||value.version!==1||fields.some(k=>typeof value[k]!=="string"||value[k].length>160))return null;
  const clean=Object.fromEntries(fields.map(k=>[k,value[k].trim()]));
  if(Object.values(clean).reduce((n,s)=>n+s.length,0)>850)return null;
  // Never allow a data field to activate the sender's literal recovery marker.
  if(Object.values(clean).some(s=>s.includes("Do not perform any new work in this clarification.")))return null;
  const checkpoint={version:1,...clean};
  return JSON.stringify(checkpoint).length<=1150?checkpoint:null;
}

function historySynthesisPayload(left,right){
  const compact=r=>({
    summary:r.summary,limitations:r.limitations,
    ...(r.projectCheckpoint?{projectCheckpoint:r.projectCheckpoint}:{}),
    tasks:(r.tasks||[]).map(({id,title,objective,implementation,status,verification,practices,blocker,evidence})=>({id,title,objective,implementation,status,verification,practices,blocker,evidence})),
    findings:r.findings.map(({id,kind,title,observation,hypothesis,impact,evidence})=>({id,kind,title,observation,hypothesis,impact,evidence})),
    actions:r.actions.map(({findingId,kind,priority,title,destination,validation})=>({findingId,kind,priority,title,destination,validation})),
    ...(r.approachAssessment?{approachAssessment:r.approachAssessment}:{}),
    ...(r.codeAssessment?{codeAssessment:r.codeAssessment}:{}),
    ...(r.clientCopy?{clientCopy:r.clientCopy}:{})
  });
  const children=[left,right].map(c=>({firstBatch:c.firstBatch,lastBatch:c.lastBatch,report:compact(c.report)}));
  const turns=new Set(),commits=Object.create(null),validatedPatchRefs=new Set();
  function add(e){
    if(Number.isSafeInteger(e?.turn)&&e.turn>0)turns.add(e.turn);
    else if(typeof e?.commit==="string"&&typeof e?.path==="string"){
      if(!Object.hasOwn(commits,e.commit))commits[e.commit]={files:[]};
      if(!commits[e.commit].files.some(f=>f.path===e.path))commits[e.commit].files.push({path:e.path});
    }
  }
  for(const child of children){
    const r=child.report;
    for(const item of [...r.tasks,...r.findings])for(const e of item.evidence)add(e);
    for(const c of r.codeAssessment?.criteria||[])for(const e of c.evidence){
      add(e);validatedPatchRefs.add(JSON.stringify([e.commit,e.path]));
    }
  }
  const payload={analysis:{tasks:[],patterns:[],coverage:{},limitations:["Synthesis of previously validated batch reports. No new raw patches or execution evidence are supplied."]},
    commits,conversationCorrelation:{requests:[...turns].sort((a,b)=>a-b).map(turn=>({turn}))},codeChangeUnits:[],
    historySynthesis:{children}};
  const json=JSON.stringify(payload);
  if(new TextEncoder().encode(json).length>150000)throw Error("Consolidation evidence exceeds the review size limit.");
  return {json,payload,validatedPatchRefs};
}

function buildCodeAnalyzerReport(report, now = new Date()) {
  const refs = list => list.map(ref => Object.hasOwn(ref,"turn") ? {turn:ref.turn} : {commit:ref.commit,path:ref.path});
  const observedFiles=new Set([...(report.tasks||[]),...report.findings].flatMap(t=>t.evidence.filter(e=>Object.hasOwn(e,"commit")).map(e=>JSON.stringify([e.commit,e.path]))));
  const codeAssessment=report.codeAssessment?{version:1,criteria:report.codeAssessment.criteria.map(c=>c.evidence.some(e=>!observedFiles.has(JSON.stringify([e.commit,e.path])))?{dimension:c.dimension,rating:"unassessed",reason:"Supporting changes were not retained in the exported report.",evidence:[]}:c)}:undefined;
  const data = {
    schema:"codeanalyzer.work-report.v1", source:"gentle-control-room", createdAt:now.toISOString(),
    summary:report.summary,
    ...(codeAssessment?{codeAssessment}:{}),
    ...(report.clientCopy?{clientCopy:report.clientCopy}:{}),
    // Reconciliation can remove or replace task IDs. Keep only still-valid references.
    ...(report.approachAssessment?.criteria.every(c=>c.taskIds.every(id=>(report.tasks||[]).some(t=>t.id===id))&&c.findingIds.every(id=>report.findings.some(f=>f.id===id)))?{approachAssessment:report.approachAssessment}:{}),
    ...(Array.isArray(report.githubVerification)?{githubVerification:report.githubVerification}:{}),
    tasks:(report.tasks||[]).map(t=>({id:t.id,title:t.title,objective:t.objective,implementation:t.implementation,status:t.status,verification:t.verification,practices:[...t.practices],blocker:t.blocker,evidence:refs(t.evidence)})),
    findings:report.findings.map(f=>({id:f.id,kind:f.kind,title:f.title,observation:f.observation,hypothesis:f.hypothesis,impact:f.impact,evidence:refs(f.evidence)})),
    recommendations:report.actions.map(a=>({findingId:a.findingId,kind:a.kind,priority:a.priority,title:a.title,destination:a.destination,validation:a.validation})),
    limitations:[...report.limitations,"This is a model-generated summary, not independent proof of authorship, delivery or test execution.","Raw conversation, patches and draft code are excluded.",...(report.tasks===undefined?["Older native host returned no structured tasks; update the host."]:[])]
  };
  const raw=JSON.stringify(data,null,2);
  if(new TextEncoder().encode(raw).length>250000)throw Error("Report too large to share.");
  return raw;
}
