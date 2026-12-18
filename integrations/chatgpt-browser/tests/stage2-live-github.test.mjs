// Run: node --test integrations/chatgpt-browser/tests/stage2-live-github.test.mjs
// Simulated ChatGPT DOM, actual extension code, real public GitHub HTTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { JSDOM } from "jsdom";
const source = name => readFileSync(new URL("../extension/" + name, import.meta.url), "utf8");
const repo = "testerinopapa/gentle-control-room";
const shas = ["68d7812184d74b7c10f623b643d26770f92721a5", "19f70cc9a13bd9f02a3f50764aeed72065880fbb"];
const href = sha => "https://github.com/" + repo + "/commit/" + sha;
const url = "https://chatgpt.com/c/stage2-regression";
function setup(html, transport = fetch, structuredPages = null) {
  const id="12345678-abcd-1234-abcd-123456789abc";
  const pageUrl=structuredPages?"https://chatgpt.com/c/"+id:url;
  const dom = new JSDOM(html, { url:pageUrl, runScripts: "outside-only" });
  const requests = [], raw = new Map(), injected=[], pageRequests=[];
  if(structuredPages)dom.window.fetch=async(path,options)=>{
    pageRequests.push(path);
    if(path==="/api/auth/session")return {ok:true,status:200,text:async()=>JSON.stringify({accessToken:"fixture-only-token"})};
    const page=structuredPages.shift();if(!page)throw Error("Unexpected request");
    return {ok:!page.status||page.status===200,status:page.status||200,text:async()=>JSON.stringify({...page,conversation_id:id})};
  };
  let listener, storageAccesses = 0;
  const chrome = {
    sidePanel: { setPanelBehavior: async () => {} },
    runtime: { getURL: name => "chrome-extension://diagnostic/" + name,
      onMessage: { addListener: fn => { listener = fn; } } },
    tabs: { get: async () => ({ id: 9, url:pageUrl }),
      onRemoved: { addListener() {} }, onUpdated: { addListener() {} } },
    scripting: { executeScript: async details => {
      assert.equal(details.target.tabId, 9);
      if (details.files) { for (const file of details.files) {injected.push(file);dom.window.eval(source(file));} return []; }
      return [{ result: await dom.window.eval("(" + details.func.toString() + ")(..."+JSON.stringify(details.args||[])+")") }];
    }},
    storage: { get local() { storageAccesses++; throw Error("Unexpected normal history access"); },
      get session() { storageAccesses++; throw Error("Unexpected session history access"); } }
  };
  const ctx = vm.createContext({ chrome, URL, Date, JSON, TextEncoder, AbortController, setTimeout, clearTimeout,
    fetch: async (address, options) => {
      requests.push(address);
      const result = await transport(address, options);
      if (result.ok) raw.set(address, address.endsWith(".patch") ? await result.clone().text() : await result.clone().json());
      return result;
    } });
  ctx.importScripts = (...names) => names.forEach(name=>vm.runInContext(source(name),ctx));
  vm.runInContext(source("background.js"), ctx);
  return { requests, raw, injected, pageRequests, storageAccesses: () => storageAccesses,
    send: async () => {
      if(!structuredPages){
        dom.window.eval(source("live-archiver-reader.js"));
        const snapshot=await dom.window.GcrLiveArchiverReader.testRead(true);
        ctx.fixtureSnapshot=snapshot;
        try{return await vm.runInContext("testConversationGitHub(9, fixtureSnapshot)",ctx);}
        catch(e){return {ok:false,error:String(e?.message||e)};}
      }
      return new Promise(resolve => listener({type:"testCodexGitHub",tabId:9},{url:"chrome-extension://diagnostic/sidepanel.html"},resolve));
    },
    build: response => ctx.GcrCodexEvidence.build(response.data, response.snapshot),
    close: () => dom.window.close() };
}
const turn = (role, id, body) => '<div data-message-author-role="' + role +
  '" data-message-id="' + id + '">' + body + '</div>';
test("DOM links -> actual GitHub diffs -> linked Codex payload", { timeout: 45000 }, async () => {
  const h = setup(turn("user", "u1", "Connect GitHub patches to the Codex analysis workflow.") +
    turn("assistant", "a1", '<a href="' + href(shas[0]) + '">Implementation commit</a>') +
    turn("user", "u2", "Improve error diagnostics.") +
    turn("assistant", "a2", '<span role="link" data-url="' + href(shas[1]) + '">Error fix commit</span>'));
  try {
    const r = await h.send();
    assert.equal(r.ok, true, r.error);
    assert.equal(r.diagnostics.discovered, 2);
    assert.equal(r.diagnostics.retrieved, 2, JSON.stringify(r.diagnostics));
    assert.equal(r.diagnostics.unavailable, 0);
    assert.ok(r.diagnostics.sourceFiles.some(file => file.endsWith("background.js")));
    assert.ok(h.requests.length>=2&&h.requests.length<=6, "bounded public lookups");
    if(h.requests.length!==6)assert.ok(r.data.githubVerification.some(v=>v.actionsLookup==="unavailable"||v.pullsLookup==="unavailable"),"missing lookups must be visible");
    assert.equal(r.data.githubVerification.length,2);
    for(const record of r.data.githubVerification){assert.ok(shas.some(sha=>record.commit===repo+'@'+sha));assert.ok(['complete','partial','unavailable'].includes(record.actionsLookup));assert.ok(['complete','partial','unavailable'].includes(record.pullsLookup));}
    const built = h.build(r), payload = JSON.parse(built.json);
    assert.equal(built.commitCount, 2);
    assert.equal(built.matchedRequests, 2);
    for (const sha of shas) {
      const key = repo + "@" + sha, commit = payload.commits[key];
      assert.equal(commit.provenance, "conversation_link");
      assert.ok(commit.files.length);
      const raw = h.raw.get("https://api.github.com/repos/" + repo + "/commits/" + sha);
      const patch = h.raw.get(href(sha)+".patch");
      for (const file of commit.files) {
        if(raw){
          assert.equal(file.patch,raw.files.find(f=>f.filename===file.path)?.patch);
        }else{
          // The rate-limit fallback can legitimately have no REST JSON.
          // Independently compare the exact file hunk to the downloaded patch.
          assert.equal(typeof patch,"string","retrieved commit must have an actual response");
          assert.ok(patch.startsWith("From "+sha+" Mon Sep 17 00:00:00 2001"));
          // Both pinned commits only modify files. The payload omits previousPath.
          const section=patch.replace(/\r\n/g,"\n").split(/^diff --git /m).find(s=>s.startsWith("a/"+(file.previousPath??file.path)+" b/"+file.path+"\n"));
          assert.ok(section,"matching file section must exist");
          assert.ok(("\n"+section+"\n").includes("\n"+file.patch+"\n"),"exact hunk must exist in the downloaded patch");
        }
      }
      assert.ok(payload.conversationCorrelation.requests.some(request =>
        request.candidateCommits.some(ref => ref.commit === key &&
          ref.evidence === "commit_link_in_assistant_reply")));
    }
    assert.equal(h.storageAccesses(), 0);
    console.log("PASS: " + built.commitCount + " real commits, " + r.diagnostics.sourceFiles.length +
      " source files, " + built.matchedRequests + " explicit request matches, " + built.bytes + " payload bytes");
  } finally { h.close(); }
});
test("missing links never trigger a hardcoded or history lookup", async () => {
  const h = setup(turn("user", "u1", "Fix a bug") + turn("assistant", "a1", "Done."),
    async () => { throw Error("No GitHub fetch expected"); });
  try {
    const r = await h.send();
    assert.equal(r.ok, false);
    assert.match(r.error, /no full GitHub commit URLs/i);
    assert.equal(h.requests.length, 0);
    assert.equal(h.storageAccesses(), 0);
  } finally { h.close(); }
});
test("GitHub HTTP failures remain visible, never fabricate patches", async () => {
  const h = setup(turn("user", "u1", "Fix the error") + turn("assistant", "a1",
    '<a href="' + href(shas[0]) + '">Commit</a>'), async () => new Response("", { status: 403 }));
  try {
    const r = await h.send();
    assert.equal(r.ok, true, r.error);
    assert.equal(r.diagnostics.discovered, 1);
    assert.equal(r.diagnostics.retrieved, 0);
    assert.equal(r.diagnostics.unavailable, 1);
    assert.match(r.diagnostics.failures[0].error, /403/);
    assert.equal(h.storageAccesses(), 0);
  } finally { h.close(); }
});

test("exact SHA verification keeps failure, pending, empty, and partial results distinct",async()=>{
 const sha=shas[0],other=shas[1];
 const transport=async address=>{
  if(address.includes("/actions/runs"))return new Response(JSON.stringify({total_count:4,workflow_runs:[{id:1,head_sha:sha,name:"Build",status:"completed",conclusion:"success"},{id:2,head_sha:sha,name:"Regression",status:"completed",conclusion:"failure"},{id:3,head_sha:sha,name:"Pending",status:"queued",conclusion:null},{id:4,head_sha:other,name:"Wrong SHA",status:"completed",conclusion:"success"}]}));
  if(address.includes("/pulls?"))return new Response(JSON.stringify([{number:8,state:"closed",merged_at:"2026-11-28T00:00:00Z",base:{ref:"main"}}]));
  return new Response(JSON.stringify({sha,files:[{filename:"src/test.js",status:"modified",additions:1,deletions:0,patch:"@@ -1 +1 @@\n+x"}],commit:{message:"Test"}}));
 };
 const h=setup(turn("user","u1","Fix bug")+turn("assistant","a1",'<a href="'+href(sha)+'">Commit</a>'),transport);
 try{const r=await h.send();assert.equal(r.ok,true,r.error);const v=r.data.githubVerification[0];assert.equal(v.actionsLookup,"partial");assert.deepEqual(Array.from(v.runs,x=>[x.status,x.conclusion]),[["completed","success"],["completed","failure"],["pending",null]]);assert.equal(v.pulls[0].state,"merged");assert.equal(v.pullsLookup,"complete");assert.equal(h.storageAccesses(),0);}finally{h.close();}
});

test("REST 403 backoff retrieves a real-shaped public patch and does not retry REST verification",async()=>{
 const sha=shas[0];const patch="From "+sha+" Mon Sep 17 00:00:00 2001\nSubject: [PATCH] Repair sample\n\n---\n diff summary\n\ndiff --git a/src/example.js b/src/example.js\nindex abc..def 100644\n--- a/src/example.js\n+++ b/src/example.js\n@@ -1 +1 @@\n-old\n+new\n-- \n2.50.0\n";
 const h=setup(turn("user","u1","Fix sample")+turn("assistant","a1",'<a href="'+href(sha)+'">Commit</a>'),async address=>address.endsWith(".patch")?new Response(patch):new Response("",{status:403,headers:{"x-ratelimit-remaining":"0","x-ratelimit-reset":String(Math.floor(Date.now()/1000)+3600)}}));
 try{const r=await h.send();assert.equal(r.ok,true,r.error);assert.equal(r.diagnostics.retrieved,1);const c=r.data.commits[repo+"@"+sha];assert.equal(c.files[0].patch,"@@ -1 +1 @@\n-old\n+new");assert.equal(c.message,"Repair sample");assert.equal(r.data.githubVerification[0].actionsLookup,"unavailable");assert.equal(r.data.githubVerification[0].pullsLookup,"unavailable");assert.equal(h.requests.length,2);assert.ok(h.requests[1].endsWith(".patch"));}finally{h.close();}
});
test("public patch fallback rejects an incorrect commit identity",async()=>{
 const sha=shas[0];const h=setup(turn("user","u1","Fix sample")+turn("assistant","a1",'<a href="'+href(sha)+'">Commit</a>'),async address=>address.endsWith(".patch")?new Response("From "+"b".repeat(40)+" Mon Sep 17 00:00:00 2001\nSubject: [PATCH] Different change\n"):new Response("",{status:429}));
 try{const r=await h.send();assert.equal(r.diagnostics.retrieved,0);assert.match(r.diagnostics.failures[0].error,/SHA mismatch/);}finally{h.close();}
});

test("structured current-chat pages feed actual Stage 2 evidence without invoking the DOM reader",async()=>{
 const sha=shas[0];
 const msg=(id,role,text)=>({id,author:{role},recipient:"all",content:{content_type:"text",parts:[text]}});
 const pages=[{messages:[msg("u2","user","Proceed"),msg("a2","assistant","Finished")],page_info:{has_previous_page:true,start_cursor:"old"}},
 {messages:[msg("u1","user","Implement GitHub review"),msg("a1","assistant","[Changes saved]("+href(sha)+")")],page_info:{has_previous_page:false}}];
 const transport=async address=>{
  if(address.includes("/actions/runs"))return new Response(JSON.stringify({total_count:0,workflow_runs:[]}));
  if(address.includes("/pulls?"))return new Response("[]");
  return new Response(JSON.stringify({sha,files:[{filename:"src/review.js",status:"modified",additions:1,deletions:0,patch:"@@ -1 +1 @@\n+x"}],commit:{message:"Implement review"}}));
 };
 const h=setup("",transport,pages);
 try{
  const result=await h.send();assert.equal(result.ok,true,result.error);
  assert.equal(result.snapshot.coverage.scanMethod,"structured_conversation_api");
  assert.equal(result.snapshot.coverage.pages,2);assert.equal(result.diagnostics.discovered,1);
  assert.ok(!h.injected.includes("live-archiver-reader.js"));
  const payload=JSON.parse(h.build(result).json);
  assert.ok(payload.conversationCorrelation.requests.some(r=>r.candidateCommits.some(c=>c.commit===repo+"@"+sha&&c.evidence==="commit_link_in_assistant_reply")));
  assert.ok(!JSON.stringify(result).includes("fixture-only-token"));
  assert.equal(h.storageAccesses(),0);
 }finally{h.close();}
});
test("structured endpoint denial never invokes the DOM reader or GitHub retrieval",async()=>{
 const sha=shas[0],h=setup(turn("user","u","Fix")+turn("assistant","a",'<a href="'+href(sha)+'">Commit</a>'),async()=>new Response("",{status:403}),[{status:403}]);
 try{
  const r=await h.send();assert.equal(r.ok,false);
  assert.match(r.error,/http-403.*No scrolling performed/);
  assert.ok(!h.injected.includes("live-archiver-reader.js"));
  assert.equal(h.requests.length,0);
  assert.equal(h.storageAccesses(),0);
 }finally{h.close();}
});

test("user-only historical references cannot crowd out the assistant commit used for analysis",async()=>{
 const sha=shas[0],historical=Array.from({length:10},(_,i)=>String(i).repeat(40));
 const h=setup(turn("user","u1","Implement review")+turn("assistant","a1",'<a href="'+href(sha)+'">Commit</a>')+
 turn("user","u2",historical.map(s=>'<a href="'+href(s)+'">History</a>').join("")),
 async address=>{
  if(address.includes("/actions/runs"))return new Response(JSON.stringify({total_count:0,workflow_runs:[]}));
  if(address.includes("/pulls?"))return new Response("[]");
  if(address.endsWith("/"+sha))return new Response(JSON.stringify({sha,files:[{filename:"src/review.js",status:"modified",additions:1,deletions:0,patch:"@@ -1 +1 @@\n+x"}],commit:{message:"Implement review"}}));
  return new Response("",{status:404});
 });
 try{const r=await h.send();assert.equal(r.ok,true,r.error);assert.equal(r.diagnostics.assistantReferences,1);assert.equal(r.diagnostics.selected,8);
 assert.equal(r.data.commits[repo+"@"+sha].status,"retrieved");
 assert.ok(JSON.parse(h.build(r).json).conversationCorrelation.requests.some(t=>t.candidateCommits.some(c=>c.commit===repo+"@"+sha&&c.evidence==="commit_link_in_assistant_reply")));
 }finally{h.close();}
});
