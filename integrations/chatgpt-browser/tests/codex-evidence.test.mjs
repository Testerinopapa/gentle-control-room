import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const source = readFileSync(fileURLToPath(new URL("../extension/codex-evidence.js", import.meta.url)), "utf8");
const context = { TextEncoder };
vm.runInNewContext(source, context);
const build = context.GcrCodexEvidence.build;

const example = () => ({
  events: [{ type: "assistant_response", prompt: "SECRET CHAT CONTENT" }],
  cookies: "SECRET COOKIE",
  analysis: {
    tasks: [{ taskId: "task-1", commitReferences: [{
      key: "example/repo@" + "a".repeat(40), repository: "example/repo",
      sha: "a".repeat(40)
    }] }],
    patterns: [{ label: "Repeated test updates", supportingTaskIds: ["task-1"] }],
    coverage: { episodesWithActualDiffPatches: 1 },
    limitations: ["Tests are not verified."]
  },
  commits: {
    ["example/repo@" + "a".repeat(40)]: {
      status: "retrieved", repository: "example/repo", sha: "a".repeat(40),
      files: [{ path: "tests/regression.js", status: "modified",
        additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\\n+test();" }],
      untrustedExtra: "DO NOT FORWARD"
    },
    ["example/repo@" + "b".repeat(40)]: {
      status: "unavailable", repository: "example/repo", files: []
    }
  }
});

test("Codex review includes actual patches and patterns but excludes raw session events", () => {
  const data = build(example());
  const parsed = JSON.parse(data.json);
  assert.equal(data.taskCount, 1);
  assert.equal(data.patternCount, 1);
  assert.equal(data.commitCount, 1);
  assert.equal(parsed.analysis.tasks[0].taskId, "task-1");
  assert.equal(parsed.commits["example/repo@" + "a".repeat(40)].files[0].path, "tests/regression.js");
  assert.equal(parsed.analysis.coverage.episodesWithActualDiffPatches, 1);
  for (const secret of ["SECRET CHAT CONTENT", "SECRET COOKIE", "DO NOT FORWARD"])
    assert.ok(!data.json.includes(secret));
  assert.equal(parsed.events, undefined);
  assert.equal(parsed.cookies, undefined);
});

test("Codex review excludes cached patches that have no task attribution", () => {
  const evidence = example();
  const orphanKey = "example/repo@" + "c".repeat(40);
  evidence.commits[orphanKey] = {
    status: "retrieved", repository: "example/repo", sha: "c".repeat(40),
    files: [{ path: "src/unrelated.js", status: "modified",
      additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\\n+unrelated();" }]
  };
  const reviewed = build(evidence);
  assert.equal(reviewed.commitCount, 1);
  assert.ok(!reviewed.json.includes("src/unrelated.js"));
  assert.ok(!Object.hasOwn(JSON.parse(reviewed.json).commits, orphanKey));
  // A later task can explicitly reference the cached commit.
  evidence.analysis.tasks.push({
    taskId: "task-2",
    commitReferences: [{ key: orphanKey, repository: "example/repo", sha: "c".repeat(40) }]
  });
  const withTask = build(evidence);
  assert.equal(withTask.commitCount, 2);
  assert.equal(JSON.parse(withTask.json).commits[orphanKey].files[0].path, "src/unrelated.js");
});

test("Codex review refuses absent tasks and oversized payloads rather than silently truncating", () => {
  const empty = example();
  empty.analysis.tasks = [];
  assert.throws(() => build(empty), /No captured coding tasks.*GitHub patches/);
  const oversized = example();
  oversized.commits["example/repo@" + "a".repeat(40)].files[0].patch = "x".repeat(151000);
  assert.throws(() => build(oversized), /too large/);
  assert.throws(() => build({}), /No valid coding analysis/);
});

test("Codex accepts retrieved public repository history even when no chat task was recorded", () => {
  const evidence = example();
  evidence.analysis.tasks = [];
  evidence.analysis.patterns = [];
  const key = "example/repo@" + "a".repeat(40);
  evidence.events = [{
    type: "github_commit_ref", repository: "example/repo",
    commitSha: "a".repeat(40), discovery: "repository_history",
    taskId: null, attribution: { state: "unattributed" }
  }];
  const reviewed = build(evidence);
  assert.equal(reviewed.taskCount, 0);
  assert.equal(reviewed.commitCount, 1);
  assert.equal(JSON.parse(reviewed.json).commits[key].provenance, "public_repository_history");
  assert.equal(JSON.parse(reviewed.json).commits[key].attribution, "unattributed");
  assert.equal(JSON.parse(reviewed.json).events, undefined);
  // No authorization to forward unrelated cached patches.
  evidence.events = [];
  assert.throws(() => build(evidence), /No captured coding tasks.*GitHub patches/);
});

test("Codex includes captured conversation commits with an explicit unverified provenance", () => {
  const evidence = example();
  evidence.analysis.tasks = [];
  evidence.events = [{
    type: "github_commit_ref", repository: "example/repo",
    commitSha: "a".repeat(40), discovery: "conversation_scan",
    taskId: null, attribution: { state: "unattributed" }
  }];
  const result = build(evidence);
  assert.equal(result.commitCount, 1);
  assert.equal(JSON.parse(result.json).commits["example/repo@" + "a".repeat(40)]
    .provenance, "conversation_link");
});


test("Codex review links saved conversation turns to explicit and topic-matched commits", () => {
  const evidence = example();
  const shaA = "a".repeat(40), shaB = "b".repeat(40);
  const keyA = "example/repo@" + shaA, keyB = "example/repo@" + shaB;
  evidence.analysis.tasks = [];
  evidence.analysis.patterns = [];
  evidence.events = [shaA, shaB].map(sha => ({
    type: "github_commit_ref", repository: "example/repo",
    commitSha: sha, discovery: "repository_history"
  }));
  evidence.commits[keyA].message = "Save GitHub reference metadata";
  evidence.commits[keyB] = {
    status: "retrieved", repository: "example/repo", sha: shaB,
    message: "Repair native host installer validation",
    files: [{
      path: "integrations/chatgpt-browser/install-host.ps1",
      status: "modified", additions: 3, deletions: 1,
      patch: "@@ -1 +1 @@\n-old\n+new"
    }]
  };
  const chat = { capturedAt: "2026-11-24T01:00:00.000Z", messages: [
    { role: "user", text: "Get commit links from the browser scanner" },
    { role: "assistant", text: "I found the exact GitHub commit", github: {
      commits: [{ repository: "example/repo", sha: shaA }]
    }},
    { role: "user", text: "Repair native host installer validation in PowerShell" },
    { role: "assistant", text: "The patch is reported to fix the installer" },
    { role: "user", text: "Add an unrelated button" },
    { role: "assistant", text: "Discussed it" }
  ] };
  const parsed = JSON.parse(build(evidence, chat).json);
  const linked = parsed.conversationCorrelation;
  assert.equal(linked.available, true);
  assert.equal(linked.matchedRequests, 2);
  assert.equal(linked.requests[0].candidateCommits[0].commit, keyA);
  assert.equal(linked.requests[0].candidateCommits[0].evidence, "commit_link_in_assistant_reply");
  assert.equal(linked.requests[1].candidateCommits[0].commit, keyB);
  assert.equal(linked.requests[1].candidateCommits[0].confidence, "possible_only");
  assert.equal(linked.requests[2].candidateCommits.length, 0);
  assert.equal(parsed.commits[keyB].message, "Repair native host installer validation");
  assert.equal(parsed.conversationCorrelation.unmatchedCommits, 0);
  assert.equal(parsed.analysis.tasks.length, 0);
  assert.equal(parsed.events, undefined);
});

test("No raw chat is transmitted unless a saved browser snapshot is expressly reviewed", () => {
  const evidence = example();
  const noChat = build(evidence);
  assert.equal(JSON.parse(noChat.json).conversationCorrelation.available, false);
  assert.ok(!noChat.json.includes("PRIVATE USER REQUEST"));
  const snapshot = { messages: [
    { role: "user", text: "Fix the PRIVATE USER REQUEST installer issue" },
    { role: "assistant", text: "The installer was changed, reportedly." }
  ] };
  const reviewed = build(evidence, snapshot);
  assert.ok(reviewed.json.includes("PRIVATE USER REQUEST"));
  assert.ok(reviewed.json.includes("unverified"));
  assert.ok(!reviewed.json.includes("SECRET COOKIE"));
});

test("Generic requests do not become author or completion attributions", () => {
  const evidence = example();
  const sha = "a".repeat(40);
  evidence.commits["example/repo@" + sha].message = "Update parser";
  const snapshot = { messages: [
    { role: "user", text: "Fix my code and update the project" },
    { role: "assistant", text: "Pushed to main." }
  ] };
  const parsed = JSON.parse(build(evidence, snapshot).json);
  assert.equal(parsed.conversationCorrelation.matchedRequests, 0);
  assert.equal(parsed.conversationCorrelation.unmatchedCommits, 1);
  assert.ok(parsed.conversationCorrelation.limitation.includes("not authorship"));
});


test("A short 'proceed' reply still captures an explicit assistant commit link", () => {
  const evidence = example();
  const sha = "a".repeat(40);
  const parsed = JSON.parse(build(evidence, {
    messages: [
      { role: "user", text: "Go ahead" },
      { role: "assistant", text: "Pushed an updated commit", github: {
        commits: [{ repository: "example/repo", sha }]
      }}
    ]
  }).json);
  assert.equal(parsed.conversationCorrelation.matchedRequests, 1);
  assert.equal(parsed.conversationCorrelation.requests[0].request, "Go ahead");
  assert.equal(parsed.conversationCorrelation.requests[0].candidateCommits[0].evidence,
    "commit_link_in_assistant_reply");
});

test("saved conversation alone can be reviewed without invented commit evidence", () => {
  const evidence = example();
  evidence.analysis.tasks = [];
  evidence.analysis.patterns = [];
  evidence.commits = {};
  evidence.events = [];
  const snapshot = { messages: [
    { role: "user", text: "Please fix the missing browser capture result" },
    { role: "assistant", text: "I said I repaired the capture flow." }
  ] };
  const result = build(evidence, snapshot);
  const payload = JSON.parse(result.json);
  assert.equal(payload.evidenceCoverage.retrievalStatus,
    "no_repository_or_commit_link_in_captured_chat");
  assert.equal(payload.evidenceCoverage.retrievedPatchCommits, 0);
  assert.equal(payload.conversationCorrelation.requests.length, 1);
  assert.equal(payload.conversationCorrelation.requests[0].candidateCommits.length, 0);
  assert.ok(payload.conversationCorrelation.requests[0].assistantReported.includes("said I repaired"));
});

test("failed GitHub lookups remain explicitly unverified in the review", () => {
  const evidence = example();
  const key = "example/repo@" + "a".repeat(40);
  evidence.analysis.tasks = [];
  evidence.analysis.patterns = [];
  evidence.commits[key].status = "unavailable";
  evidence.commits = { [key]: evidence.commits[key] };
  evidence.events = [{ type: "github_commit_ref", discovery: "conversation_scan",
    repository: "example/repo", commitSha: "a".repeat(40) }];
  const snapshot = { messages: [
    { role: "user", text: "Fix the GitHub parser" },
    { role: "assistant", text: "Repository: example/repo" }
  ] };
  const payload = JSON.parse(build(evidence, snapshot).json);
  assert.equal(payload.evidenceCoverage.retrievalStatus, "github_fetch_failed");
  assert.equal(payload.evidenceCoverage.failedPublicGitHubFetches, 1);
  assert.equal(payload.evidenceCoverage.retrievedPatchCommits, 0);
  assert.equal(payload.conversationCorrelation.matchedRequests, 0);
});

test("keeps late completion context and separates three explicitly linked commits from setup troubleshooting",()=>{
 const data=example(),keyA="example/repo@"+"a".repeat(40);
 const keys=[keyA,"example/repo@"+"b".repeat(40),"example/repo@"+"c".repeat(40)];
 for(const [i,key] of keys.entries()){data.commits[key]={...data.commits[keyA],status:"retrieved",message:"Change "+i,files:[{path:"src/change"+i+".js",patch:"+change"}]};}
 data.analysis.tasks=[];data.events=keys.map(key=>({type:"github_commit_ref",discovery:"conversation_scan",repository:"example/repo",commitSha:key.split("@")[1]}));
 const messages=[{role:"user",text:"Make three coding changes"},{role:"assistant",text:"Early context "+"explanation ".repeat(180)+" Final verification remains unconfirmed.",github:{commits:keys.map(key=>({repository:"example/repo",sha:key.split("@")[1]}))}},{role:"assistant",text:"Unrelated extra assistant message"},{role:"user",text:"PowerShell install error: cannot find path"},{role:"assistant",text:"Try another directory"}];
 const result=JSON.parse(build(data,{messages}).json);
 assert.equal(result.codeChangeUnits.length,3);
 assert.ok(result.codeChangeUnits.every(u=>u.turns.length===1&&u.turns[0]===1));
 assert.ok(result.conversationCorrelation.requests[0].assistantReported.includes("Final verification remains unconfirmed"));
 assert.equal(result.conversationCorrelation.requests[0].contextOmitted,true);
 assert.equal(result.conversationCorrelation.requests[1].scope,"context-only");
 assert.ok(!result.conversationCorrelation.requests[0].assistantReported.includes("Unrelated extra assistant message"));
});


const historyInput=messages=>({ok:true,truncated:false,coverage:{verifiedComplete:true,retrievedComplete:true,historyMode:"all-visible-text",visibleMessages:messages.length},messages});
const plan=context.GcrCodexEvidence.planHistoryBatches;

test("cumulative batches preserve all messages, order, text and explicit commit references",()=>{
 const messages=[];
 for(let i=0;i<121;i++){
  const key="example/repo@"+i.toString(16).padStart(40,"0");
  messages.push({role:"user",key:"u"+i,text:"Question "+i},
    {role:"assistant",key:"a"+i,text:"Reply "+i+" https://github.com/example/repo/commit/"+key.split("@")[1]});
 }
 const result=plan(historyInput(messages));
 assert.equal(result.coverage.messages,242);
 assert.equal(result.coverage.turns,121);
 assert.equal(result.coverage.uniqueCommits,121);
 assert.ok(result.batches.length>1);
 const all=result.batches.flatMap(b=>b.records);
 const fragments=all.filter(r=>r.kind==="text");
 assert.deepEqual(Array.from(fragments,r=>r.messageKey),messages.map(m=>m.key));
 assert.deepEqual(Array.from(fragments,r=>r.text),messages.map(m=>m.text));
 assert.equal(all.filter(r=>r.kind==="commit-reference").length,121);
 assert.ok(result.batches.every(b=>b.commitKeys.length<=8&&new TextEncoder().encode(JSON.stringify(b)).length<=40000));
 assert.equal(all.at(-1).turn,121);
});
test("cumulative batches preserve oversized Unicode messages and metadata-only link associations",()=>{
 const long="x".repeat(3999)+"😀"+"\\\n".repeat(22000)+"尾";
 const commits=Array.from({length:19},(_,i)=>({repository:"example/repo",sha:i.toString(16).padStart(40,"0")}));
 const result=plan(historyInput([{role:"user",key:"u",text:"Original request"},{role:"assistant",key:"a",text:long,github:{commits}}]));
 const all=result.batches.flatMap(b=>b.records);
 const pieces=all.filter(r=>r.kind==="text"&&r.messageKey==="a");
 assert.equal(pieces.map(r=>r.text).join(""),long);
 assert.equal(pieces[0].end,3999);
 assert.ok(pieces.every((r,i)=>r.turn===1&&r.role==="assistant"&&(i===0?r.start===0:r.start===pieces[i-1].end)));
 assert.equal(all.filter(r=>r.kind==="commit-reference"&&r.messageKey==="a"&&r.turn===1).length,19);
 assert.ok(result.batches.every(b=>b.commitKeys.length<=8&&new TextEncoder().encode(JSON.stringify(b)).length<=40000));
});
test("cumulative planner refuses sampled history, incomplete retrieval and duplicate message identities",()=>{
 const messages=[{role:"user",key:"u",text:"Fix"},{role:"assistant",key:"a",text:"Done"}];
 const h=historyInput(messages);
 assert.throws(()=>plan({...h,truncated:true}),/Complete structured history/);
 assert.throws(()=>plan({...h,coverage:{...h.coverage,retrievedComplete:false}}),/Complete structured history/);
 assert.throws(()=>plan(historyInput([...messages,messages[0]])),/duplicate/);
 assert.throws(()=>plan(historyInput([...messages,{role:"tool",key:"tool",text:"private"}])),/Invalid/);
});


test("full-history batch payload preserves complete fragments and original turn IDs",()=>{
 const messages=Array.from({length:45},(_,i)=>[{role:"user",key:"u"+i,text:"Question "+i},{role:"assistant",key:"a"+i,text:"Reply "+i+" "+ "x".repeat(1100)}]).flat();
 const result=plan(historyInput(messages));
 const actual=result.batches.flatMap(batch=>{
   const built=context.GcrCodexEvidence.buildHistoryBatch(batch,{});
   const payload=JSON.parse(built.json);
   assert.equal(payload.historyBatch.index,batch.index);
   assert.equal(payload.conversationCorrelation.requests[0].turn,batch.records[0].turn);
   assert.equal(payload.conversationCorrelation.requests.at(-1).turn,batch.records.at(-1).turn);
   assert.equal(built.commitCount,0);
   return payload.historyBatch.records.filter(r=>r.kind==="text");
 });
 assert.deepEqual(Array.from(actual,r=>r.text),messages.map(m=>m.text));
});
test("batch payload preserves metadata-only explicit links and excludes unrelated patches",()=>{
 const key="example/repo@"+"a".repeat(40),foreign="example/repo@"+"c".repeat(40);
 const data=example();
 data.events=[key,foreign].map(k=>({type:"github_commit_ref",discovery:"conversation_scan",repository:"example/repo",commitSha:k.split("@")[1]}));
 data.commits[foreign]={...data.commits[key],sha:foreign.split("@")[1]};
 const batch={index:7,records:[{kind:"commit-reference",turn:82,role:"assistant",messageKey:"assistant:old",commit:key}],commitKeys:[key]};
 const payload=JSON.parse(context.GcrCodexEvidence.buildHistoryBatch(batch,data).json);
 assert.equal(payload.codeChangeUnits[0].turns[0],82);
 assert.equal(payload.conversationCorrelation.requests[0].candidateCommits[0].evidence,"commit_link_in_assistant_reply");
 assert.deepEqual(Object.keys(payload.commits),[key]);
 assert.equal(payload.analysis.tasks.length,0);
 assert.equal(payload.historyBatch.records[0].messageKey,"assistant:old");
 assert.throws(()=>context.GcrCodexEvidence.buildHistoryBatch({...batch,commitKeys:[foreign]},data),/reference mismatch/);
});
test("history batch payload refuses oversized code evidence instead of dropping source patches",()=>{
 const data=example(),key="example/repo@"+"a".repeat(40);
 data.events=[{type:"github_commit_ref",discovery:"conversation_scan",repository:"example/repo",commitSha:key.split("@")[1]}];
 data.commits[key].files[0].patch="x".repeat(151000);
 const batch={index:1,records:[{kind:"commit-reference",turn:1,role:"assistant",messageKey:"a",commit:key}],commitKeys:[key]};
 assert.throws(()=>context.GcrCodexEvidence.buildHistoryBatch(batch,data),/too large/);
});
