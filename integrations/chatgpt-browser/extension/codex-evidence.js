"use strict";

// Pure, reviewable outbound payload. Conversation excerpts appear only after
// the user explicitly captures a chat and reviews the Codex payload.

// The saved browser transcript is consulted only for the on-screen Codex review.
// No conversation text is added to automatic evidence exports or sent by scanning.
const CORRELATION_STOP = new Set((
  "a an and are as at be been but by can could did do does for from had has have " +
  "how i if in into is it its me my of on or our so that the their them there these " +
  "this those to was we were what when where which who why will with would you your " +
  "about after again all also already any before each even first get getting go just " +
  "make more much need now only other out please really some still than then there " +
  "through too use used using want work working yet github git code coding chatgpt " +
  "gentle control room extension browser project repo repository commit commits changes " +
  "change update updated push pushed main file files task tasks request requests fix " +
  "fixed issue problem done analyze analysis test tests"
).split(/\s+/));
const CORRELATION_KEY = /^[a-z0-9-]{1,39}\/[a-z0-9_.-]{1,100}@[a-f0-9]{40}$/i;
const CODING_INTENT = /\b(?:fix|implement|build|add|remove|replace|update|debug|install|installer|reinstall|native|codex|bridge|deploy|commit|push|error|issue|broken|analy[sz]|scan|capture|test|workflow|coding|code|extension|github|repository|repo|patch)\b/i;

function correlateWords(value) {
  const matches = String(value || "").replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase().match(/[a-z][a-z0-9]{2,}/g) || [];
  return new Set(matches.map(word => {
    if (/^reinstall(?:ed|ing)?$/.test(word) || /^install(?:er|ers|ation|ations|ed|ing)?$/.test(word))
      return "install";
    if (/^captur(?:e|ed|ing)$/.test(word)) return "capture";
    if (/^par(?:se|ser|sing|sed)$/.test(word)) return "parse";
    if (/^scann?(?:er|ing|ed|s)?$/.test(word)) return "scan";
    if (/^messag(?:e|es)$/.test(word)) return "message";
    if (/^retriev(?:e|al|ed|ing)$/.test(word)) return "retrieve";
    return word;
  }).filter(word => word.length > 2 && !CORRELATION_STOP.has(word)));
}
function conversationCommitRefs(message) {
  const refs = new Set();
  for (const ref of message?.github?.commits || []) {
    const key = String(ref?.repository || "").toLowerCase() + "@" +
      String(ref?.sha || "").toLowerCase();
    if (CORRELATION_KEY.test(key)) refs.add(key);
  }
  // Older saved snapshots may contain a displayed URL without structured hrefs.
  const text = String(message?.text || "");
  const regex = /https?:\/\/github\.com\/([a-z0-9-]{1,39}\/[a-z0-9_.-]{1,100})\/commit\/([a-f0-9]{40})(?![a-f0-9])/gi;
  for (const match of text.matchAll(regex))
    refs.add(match[1].toLowerCase() + "@" + match[2].toLowerCase());
  return refs;
}
// Agent Insight's evidence-index and chunking design keeps original identities
// and distinguishes exposed text from omitted text. This bounded browser
// adapter uses head/tail excerpts rather than running another model per chunk.
// The marker is synthetic; neither it nor omitted text is a quotation.
function boundedExcerpt(value, limit) {
  const text=String(value||"").trim();
  if(text.length<=limit)return {text,omitted:false};
  const marker="\n[Middle omitted from captured excerpt]\n";
  const room=limit-marker.length;
  let head=Math.floor(room/2),tail=text.length-(room-head);
  if(/[\uD800-\uDBFF]/.test(text[head-1]))head--;
  if(/[\uDC00-\uDFFF]/.test(text[tail]))tail++;
  return {text:text.slice(0,head)+marker+text.slice(tail),omitted:true};
}
function correlateConversation(snapshot, commits) {
  if (!snapshot || !Array.isArray(snapshot.messages))
    return { available: false, requests: [], matchedRequests: 0, unmatchedCommits: Object.keys(commits).length,
      limitation: "No saved browser conversation for this ChatGPT tab; code evidence is still available." };
  const available = new Set(Object.keys(commits).filter(key => CORRELATION_KEY.test(key)));
  const descriptors = [...available].map(key => {
    const commit = commits[key], title = correlateWords(commit.message);
    const fileWords = correlateWords((commit.files || []).map(file => file.path).join(" "));
    return { key, title, fileWords };
  });
  const turns = [];
  for (const message of snapshot.messages.slice(-160)) {
    if (!message || !["user", "assistant"].includes(message.role)) continue;
    if (message.role === "user") turns.push({ user: message, replies: [] });
    else if (turns.length) turns[turns.length - 1].replies.push(message);
  }
  const requests = [];
  for (const [index, turn] of turns.entries()) {
    const userText = String(turn.user.text || "").trim();
    const directUser = conversationCommitRefs(turn.user);
    const directReplies = new Set(turn.replies.flatMap(reply => [...conversationCommitRefs(reply)]));
    // A user may simply say "proceed"; an explicit commit in the assistant
    // response still belongs in the reviewed conversation linkage.
    if (!userText || (!CODING_INTENT.test(userText) &&
        !directUser.size && !directReplies.size)) continue;
    const requestedWords = correlateWords(userText.slice(0, 1600));
    const matches = [];
    for (const candidate of descriptors) {
      const { key, title, fileWords } = candidate;
      if (directReplies.has(key)) {
        matches.push({ commit: key, evidence: "commit_link_in_assistant_reply",
          confidence: "explicit_reference_not_authorship" });
        continue;
      }
      if (directUser.has(key)) {
        matches.push({ commit: key, evidence: "commit_link_in_user_request",
          confidence: "explicit_reference_not_authorship" });
        continue;
      }
      const titleHits = [...requestedWords].filter(term => title.has(term));
      const pathHits = [...requestedWords].filter(term => fileWords.has(term));
      const shared = [...new Set([...titleHits, ...pathHits])];
      // Two distinctive words are required. Mere repository membership,
      // timing, shared generic terms or a single matching filename never
      // becomes a claimed connection.
      if (shared.length < 2 || titleHits.length * 2 + pathHits.length < 3) continue;
      matches.push({ commit: key, evidence: "request_to_commit_topic_overlap",
        confidence: "possible_only", matchingTerms: shared.slice(0, 5),
        score: titleHits.length * 2 + pathHits.length });
    }
    matches.sort((a, b) =>
      Number(b.confidence === "explicit_reference_not_authorship") -
      Number(a.confidence === "explicit_reference_not_authorship") ||
      (b.score || 0) - (a.score || 0) || a.commit.localeCompare(b.commit));
    const explicit=matches.some(m=>m.evidence==="commit_link_in_assistant_reply");
    const requestExcerpt=boundedExcerpt(userText,700);
    // Prefer the reply that actually contains a retrieved reference, not a
    // later unrelated assistant message grouped into the same visible turn.
    const linkedReplies=turn.replies.filter(r=>[...conversationCommitRefs(r)].some(key=>available.has(key)));
    const replyText=(linkedReplies.length?linkedReplies:turn.replies).map(r=>String(r.text||"")).join("\n\n");
    const replyExcerpt=boundedExcerpt(replyText,explicit?1200:450);
    requests.push({
      turn: index + 1, request: requestExcerpt.text,
      assistantReported: turn.replies.length ? replyExcerpt.text : null,
      contextOmitted: requestExcerpt.omitted||replyExcerpt.omitted,
      scope: explicit?"commit-linked":"context-only",
      candidateCommits: matches.slice(0,8).map(({ score, ...match }) => match),
      matchTruncated: matches.length > 8
    });
  }
  // Prefer the most recent requests, preserving transcript ordering.
  const kept = requests.slice(-30);
  const matched = new Set(kept.flatMap(item => item.candidateCommits.map(match => match.commit)));
  return {
    available: true, capturedAt: snapshot.capturedAt || null,
    scanMayBeIncomplete: snapshot.truncated === true ||
      snapshot.orderUncertain === true || snapshot.coverage?.verifiedComplete !== true,
    requests: kept, matchedRequests: kept.filter(item => item.candidateCommits.length).length,
    unmatchedCommits: [...available].filter(key => !matched.has(key)).length,
    limitation: "Explicit links establish a conversation reference, not authorship or completion. Topic overlap is a suggestion only; browser turns have no verified historical timestamps. Tests and outcomes remain unverified."
  };
}


// Partition the verified full-history input into bounded, chronological
// evidence records. Reuse the existing commit-reference extractor. Unlike
// boundedExcerpt, this path never drops middle text or older messages.
// Text fragments and references retain the same stable message/turn identity.
// The planner is pure; it does not send, persist, or authorize any data.
function planHistoryBatches(history) {
  if(history?.ok!==true||history.truncated!==false||
      history.coverage?.verifiedComplete!==true||
      history.coverage?.retrievedComplete!==true||
      history.coverage?.historyMode!=="all-visible-text"||
      !Array.isArray(history.messages)||!history.messages.length||
      history.coverage.visibleMessages!==history.messages.length)
    throw Error("Complete structured history is required for cumulative analysis.");
  const encoder=new TextEncoder(),size=value=>encoder.encode(JSON.stringify(value)).length;
  const MAX_BATCH_BYTES=40000,MAX_FRAGMENT_CHARS=4000,MAX_BATCH_COMMITS=8;
  const batches=[],seenMessages=new Set(),allCommits=new Set();
  let records=[],recordBytes=2,commits=new Set(),turn=0;
  let totalFragments=0,totalReferences=0;
  function flush(){
    if(!records.length)return;
    const batch={index:batches.length+1,records,commitKeys:[...commits]};
    // Count the actual serialized envelope, including identifiers.
    batch.bytes=size(batch);
    if(batch.bytes>MAX_BATCH_BYTES)throw Error("History batch exceeds safety bound.");
    batches.push(batch);records=[];recordBytes=2;commits=new Set();
  }
  function append(record){
    const bytes=size(record),key=record.kind==="commit-reference"?record.commit:null;
    // Reserve envelope space, including up to eight commit identifiers.
    const next=recordBytes+bytes+(records.length?1:0);
    if(records.length&&(next>MAX_BATCH_BYTES-2400||
      (key&&!commits.has(key)&&commits.size>=MAX_BATCH_COMMITS)))flush();
    if(recordBytes+bytes+(records.length?1:0)>MAX_BATCH_BYTES-2400)throw Error("History record exceeds safety bound.");
    recordBytes+=bytes+(records.length?1:0);
    records.push(record);
    if(key){commits.add(key);allCommits.add(key);}
  }
  for(const message of history.messages){
    if(!["user","assistant"].includes(message?.role)||typeof message.key!=="string"||
        !message.key||message.key.length>200||seenMessages.has(message.key)||
        typeof message.text!=="string"||!message.text.length)
      throw Error("Invalid or duplicate full-history message.");
    seenMessages.add(message.key);
    if(message.role==="user")turn++;
    const identity={turn,messageKey:message.key,role:message.role};
    for(let start=0;start<message.text.length;){
      let end=Math.min(message.text.length,start+MAX_FRAGMENT_CHARS);
      if(end<message.text.length&&/[\uD800-\uDBFF]/.test(message.text[end-1])&&/[\uDC00-\uDFFF]/.test(message.text[end]))end--;
      append({kind:"text",...identity,start,end,text:message.text.slice(start,end)});
      totalFragments++;start=end;
    }
    // Keep a single explicit reference per message, including a link
    // crossing a fragment boundary or supplied by normalized metadata.
    for(const commit of conversationCommitRefs(message)){
      append({kind:"commit-reference",...identity,commit});
      totalReferences++;
    }
  }
  flush();
  return {batches,coverage:{messages:seenMessages.size,turns:turn,
    textFragments:totalFragments,referenceOccurrences:totalReferences,
    uniqueCommits:allCommits.size,batches:batches.length}};
}


// Adapt each planned batch to the existing native Codex evidence contract.
// Original turn IDs survive even when a single turn spans several batches.
// Excerpts aid the existing report validator; the complete fragments remain
// authoritative and are included verbatim in historyBatch.records.
function historyBatchCorrelation(batch,commits){
  const groups=new Map();
  for(const record of batch.records){
    if(!groups.has(record.turn))groups.set(record.turn,{user:[],assistant:[],refs:new Map()});
    const group=groups.get(record.turn);
    if(record.kind==="text")group[record.role].push(record.text);
    else if(Object.hasOwn(commits,record.commit)){
      const previous=group.refs.get(record.commit);
      if(!previous||record.role==="assistant")group.refs.set(record.commit,record.role);
    }
  }
  const requests=[...groups].map(([turn,g])=>{
    const request=boundedExcerpt(g.user.join("\n"),700),reply=boundedExcerpt(g.assistant.join("\n"),1200);
    const candidateCommits=[...g.refs].map(([commit,role])=>({commit,
      evidence:role==="assistant"?"commit_link_in_assistant_reply":"commit_link_in_user_request",
      confidence:"explicit_reference_not_authorship"}));
    return {turn,request:request.text||"[Request text in another batch]",
      assistantReported:reply.text||null,
      contextOmitted:true,scope:candidateCommits.some(r=>r.evidence==="commit_link_in_assistant_reply")?"commit-linked":"context-only",
      candidateCommits,matchTruncated:false};
  });
  const matched=new Set(requests.flatMap(r=>r.candidateCommits.map(c=>c.commit)));
  return {available:true,capturedAt:null,scanMayBeIncomplete:true,requests,
    matchedRequests:requests.filter(r=>r.candidateCommits.length).length,
    unmatchedCommits:Object.keys(commits).filter(k=>!matched.has(k)).length,
    limitation:"This is one chronological history batch. Excerpts are navigation aids; read all historyBatch.records. Original turn numbers are stable across batches. Missing context belongs to other batches, not invented evidence."};
}
function buildHistoryBatch(batch,exported){
  const encoder=new TextEncoder();
  if(!Number.isSafeInteger(batch?.index)||batch.index<1||!Array.isArray(batch.records)||!batch.records.length||
      !Array.isArray(batch.commitKeys)||batch.commitKeys.length>8||encoder.encode(JSON.stringify(batch)).length>40000)
    throw Error("Invalid cumulative history batch.");
  const refs=new Set(),messages=new Map();
  for(const r of batch.records){
    if(!Number.isSafeInteger(r?.turn)||r.turn<0||!["user","assistant"].includes(r.role)||
        typeof r.messageKey!=="string"||!r.messageKey||r.messageKey.length>200)throw Error("Invalid history record.");
    let message=messages.get(r.messageKey);
    if(!message){message={key:r.messageKey,role:r.role,text:"",github:{commits:[]},turn:r.turn};messages.set(r.messageKey,message);}
    if(message.role!==r.role||message.turn!==r.turn)throw Error("Conflicting history record identity.");
    if(r.kind==="text"){
      if(typeof r.text!=="string"||!r.text.length||!Number.isSafeInteger(r.start)||r.start<0||
          !Number.isSafeInteger(r.end)||r.end-r.start!==r.text.length||r.text.length>4000)
        throw Error("Invalid history text fragment.");
      message.text+=r.text;
    }else if(r.kind==="commit-reference"&&typeof r.commit==="string"&&CORRELATION_KEY.test(r.commit)){
      refs.add(r.commit);
      const [repository,sha]=r.commit.split("@");message.github.commits.push({repository,sha});
    }else throw Error("Invalid history record.");
  }
  if(refs.size!==batch.commitKeys.length||batch.commitKeys.some(k=>!refs.has(k))||new Set(batch.commitKeys).size!==refs.size)
    throw Error("History batch reference mismatch.");
  // Never import unrelated repository history, tasks, or cached patches.
  // Source evidence must have an explicit reference in this batch.
  const commits=Object.fromEntries(Object.entries(exported?.commits||{}).filter(([k])=>refs.has(k)));
  const events=(exported?.events||[]).filter(e=>e?.type==="github_commit_ref"&&e.discovery==="conversation_scan"&&refs.has(String(e.repository).toLowerCase()+"@"+String(e.commitSha).toLowerCase()));
  const data={analysis:{tasks:[],patterns:[],coverage:{historyBatch:batch.index},
    limitations:["One batch of full-history analysis, not the entire conversation. Read every historyBatch record, including context-only fragments. Use exact original turn numbers and only supplied retrieved patches. Do not treat absent patches as verified changes."]},commits,events};
  const snapshot={messages:[...messages.values()],truncated:true,coverage:{verifiedComplete:false}};
  return globalThis.GcrCodexEvidence.build(data,snapshot,batch);
}

globalThis.GcrCodexEvidence = Object.freeze({
  buildHistoryBatch,
  planHistoryBatches,
  build(exported, snapshot = null, historyBatch = null) {
    if (!exported?.analysis || !Array.isArray(exported.analysis.tasks) ||
        !Array.isArray(exported.analysis.patterns) || !exported.commits ||
        typeof exported.commits !== "object")
      throw new Error("No valid coding analysis evidence is available.");
    // Only include retrieved patches that have a recorded evidence source.
    // Historical conversation references and public repository lookups are
    // not attributable to ChatGPT's actions, but they are valid code evidence.
    const taskCommits = new Set(exported.analysis.tasks.flatMap(task =>
      Array.isArray(task?.commitReferences)
        ? task.commitReferences.map(ref => ref?.key).filter(Boolean)
        : []));
    const discovery = new Map();
    for (const event of exported.events || []) {
      if (event?.type !== "github_commit_ref" ||
          !["conversation_scan", "repository_history", "manual"].includes(event.discovery) ||
          typeof event.repository !== "string" || typeof event.commitSha !== "string") continue;
      const key = event.repository.toLowerCase() + "@" + event.commitSha.toLowerCase();
      const origin = event.discovery === "conversation_scan" ? "conversation_link" :
        event.discovery === "repository_history" ? "public_repository_history" : "manual_link";
      if (!discovery.has(key)) discovery.set(key, origin);
    }
    const commits = {};
    for (const [key, commit] of Object.entries(exported.commits)) {
      if ((!taskCommits.has(key) && !discovery.has(key)) ||
          commit?.status !== "retrieved" || !Array.isArray(commit.files)) continue;
      commits[key] = {
        repository: commit.repository, sha: commit.sha,
        provenance: taskCommits.has(key) ? "task_linked" : discovery.get(key),
        attribution: taskCommits.has(key) ? "task_reference_not_authorship" : "unattributed",
        message: typeof commit.message === "string" ? commit.message.slice(0, 160) : "",
        committedAt: typeof commit.committedAt === "string" ? commit.committedAt.slice(0, 40) : null,
        files: commit.files.map(file => ({
          path: file.path, status: file.status,
          additions: file.additions, deletions: file.deletions,
          patch: file.patch
        }))
      };
    }
    const conversationCorrelation = historyBatch ? historyBatchCorrelation(historyBatch, commits) : correlateConversation(snapshot, commits);
    // Context-only reviews are useful when no task boundary/commit event was
    // captured; they must never claim verified source edits.
    if (!exported.analysis.tasks.length && !Object.keys(commits).length &&
        !conversationCorrelation.requests.length)
      throw new Error("No captured coding tasks, saved coding requests, or GitHub patches yet. Scan this conversation first.");
    const capturedRepos = new Set((snapshot?.messages || [])
      .flatMap(message => message.github?.repositories || [])
      .filter(repo => /^[a-z0-9-]{1,39}\/[a-z0-9_.-]{1,100}$/i.test(repo)));
    const capturedLinks = new Set((snapshot?.messages || [])
      .flatMap(message => message.github?.commits || [])
      .map(ref => String(ref?.repository || "").toLowerCase() + "@" + String(ref?.sha || "").toLowerCase())
      .filter(ref => CORRELATION_KEY.test(ref)));
    const refs = (exported.events || []).filter(event => event?.type === "github_commit_ref");
    const records = Object.values(exported.commits);
    const unavailable = records.filter(record => record?.status === "unavailable").length;
    const metadataOnly = records.filter(record => record?.status === "metadata_only").length;
    const retrievalStatus = Object.keys(commits).length ? "retrieved_patches" :
      unavailable ? "github_fetch_failed" :
      metadataOnly ? "metadata_only_no_safe_patch" :
      !snapshot ? "conversation_not_captured_for_tab" :
      !capturedRepos.size && !capturedLinks.size ? "no_repository_or_commit_link_in_captured_chat" :
      !refs.length ? "github_references_not_recorded" : "no_retrieved_patches";
    // One stable observed code-change unit per retrieved, explicitly referenced
    // commit, even when several commits share one request. These are NOT
    // independent user goals, verified deliveries or authorship attributions.
    const codeChangeUnits=[];
    for(const [key,commit] of Object.entries(commits)){
      const turns=conversationCorrelation.requests.filter(r=>r.candidateCommits.some(m=>m.commit===key&&m.evidence==="commit_link_in_assistant_reply")).map(r=>r.turn);
      if(!turns.length||!commit.files.length)continue;
      codeChangeUnits.push({commit:key,turns,title:commit.message||"Referenced code change",files:commit.files.map(file=>file.path)});
    }
    const review = {
      source: "Gentle Control Room opt-in Edge evidence",
      analysis: {
        tasks: exported.analysis.tasks,
        patterns: exported.analysis.patterns,
        coverage: exported.analysis.coverage,
        limitations: exported.analysis.limitations
      },
      commits,
      conversationCorrelation,
      ...(historyBatch ? {historyBatch:{index:historyBatch.index,records:historyBatch.records,commitKeys:historyBatch.commitKeys}} : {}),
      codeChangeUnits,
      evidenceCoverage: {
        retrievedPatchCommits: Object.keys(commits).length,
        capturedRepositoryIdentities: capturedRepos.size,
        capturedCommitLinks: capturedLinks.size,
        recordedGitHubReferences: refs.length,
        failedPublicGitHubFetches: unavailable,
        metadataOnlyCommits: metadataOnly,
        retrievalStatus,
        ...(exported.reviewDiagnostics ? { reviewDiagnostics: exported.reviewDiagnostics } : {}),
        limitation: "Conversation reports and stage labels do not verify edits, command execution, test results, or authorship. Public GitHub patches require a detectable repository or full commit URL and a successful accessible API response."
      }
    };
    const json = JSON.stringify(review, null, 2);
    const bytes = new TextEncoder().encode(json).length;
    if (bytes > 150_000)
      throw new Error("The evidence is too large for a single Codex review (150 KB limit).");
    return {
      json,
      taskCount: review.analysis.tasks.length,
      patternCount: review.analysis.patterns.length,
      commitCount: Object.keys(commits).length,
      matchedRequests: review.conversationCorrelation.matchedRequests,
      retrievalStatus,
      bytes
    };
  }
});
