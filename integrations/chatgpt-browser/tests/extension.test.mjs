import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID, webcrypto } from "node:crypto";
import vm from "node:vm";
import { JSDOM } from "jsdom";

const background = readFileSync(new URL("../extension/background.js", import.meta.url), "utf8");
const analysisSource = readFileSync(new URL("../extension/analysis.js", import.meta.url), "utf8");
const content = readFileSync(new URL("../extension/content.js", import.meta.url), "utf8");
const liveReader = readFileSync(new URL("../extension/live-archiver-reader.js", import.meta.url), "utf8");
const sharedReport = readFileSync(new URL("../extension/codex-report.js", import.meta.url), "utf8");
const panelSource=readFileSync(new URL("../extension/sidepanel.js", import.meta.url), "utf8");
const panel=sharedReport+"\n"+panelSource;
const autoSource=readFileSync(new URL("../extension/auto-analyze.js",import.meta.url),"utf8");
const codexEvidence = readFileSync(new URL("../extension/codex-evidence.js", import.meta.url), "utf8");
const markup = readFileSync(new URL("../extension/sidepanel.html", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8"));
const HASH = "3d3812a0aade7b5e7c661741054184fd09886613";
const COMMIT = "https://github.com/Testerinopapa/gentle-control-room/commit/" + HASH;
const tick = () => new Promise(resolve => setImmediate(resolve));

function harness(url = "https://chatgpt.com/c/test-conversation", commitResponse = null, fetchOverride = null, browserReply = null) {
  const sessions = new Map(), local = new Map(), badge = [], requests = [], pageCommands = [];
  let listener, tabUpdated, tabRemoved, currentUrl = url;
  const record = commitResponse || {
    sha: HASH,
    files: [
      { filename: "src/feature.ts", status: "modified", additions: 2, deletions: 1,
        patch: "@@ -1 +1,2 @@\n-old\n+new\n+more" },
      { filename: ".env.local", status: "modified", additions: 1, deletions: 0,
        patch: "@@ -1 +1 @@\n-secret\n+changed" }
    ]
  };
  const chrome = {
    sidePanel: { setPanelBehavior: async () => {} },
    storage: {
      session: {
        async get(key) {
          if (key === null) return Object.fromEntries(sessions);
          return { [key]: sessions.get(key) };
        },
        async set(items) { for (const [k, v] of Object.entries(items)) sessions.set(k, v); },
        async remove(key) { sessions.delete(key); }
      },
      local: {
        async get(key) { return { [key]: local.get(key) }; },
        async set(items) { for (const [k, v] of Object.entries(items)) local.set(k, v); }
      }
    },
    runtime: { onMessage: { addListener(fn) { listener = fn; } } },
    tabs: {
      async get(id) { assert.equal(id, 9); return { id: 9, url: currentUrl }; },
      async sendMessage(_tab, message) {
        pageCommands.push(message);
        if (message.type === "gcrCaptureConversation") return browserReply;
      },
      onUpdated: { addListener(fn) { tabUpdated = fn; } },
      onRemoved: { addListener(fn) { tabRemoved = fn; } }
    },
    action: {
      async setBadgeBackgroundColor() {},
      async setBadgeText(entry) { badge.push(entry); }
    },
    scripting: { async executeScript() {} }
  };
  const fetch = async (requested, options) => {
    requests.push({ requested, options });
    if (fetchOverride) return fetchOverride(requested, options);
    return {
      ok: true, status: 200,
      headers: { get() { return null; } },
      text: async () => JSON.stringify(record)
    };
  };
  const context = vm.createContext({
    chrome, URL, crypto: { randomUUID, subtle:webcrypto.subtle }, Date, JSON, fetch,
    setTimeout, clearTimeout, console, AbortController
  });
  context.importScripts = (...filenames) => {
    for(const filename of filenames)vm.runInContext(readFileSync(new URL("../extension/"+filename,import.meta.url),"utf8"),context,{filename});
  };
  vm.runInContext(background, context, { filename: "background.js" });
  async function send(message, sender = {}) {
    return await new Promise(resolve => listener(message, sender, resolve));
  }
  return {
    send, local, sessions, badge, requests, pageCommands,
    navigate(next) { currentUrl = next; tabUpdated(9, { url: next }); },
    tabRemoved,
    analyze: data => context.GentleCodingAnalysis.analyze(data)
  };
}
const origin = { tab: { id: 9 } };
async function enable(h) {
  assert.equal((await h.send({ type: "start", tabId: 9 })).ok, true);
  const state = await h.send({ type: "getState", tabId: 9 });
  assert.equal(state.workflowEnabled, true);
  assert.equal(state.codingMarked, true);
}
async function exported(h) {
  const result = await h.send({ type: "exportEvidence" });
  assert.equal(result.ok, true);
  return result.data;
}

// Commit collection runs asynchronously after a reference is acknowledged.
async function waitForStoredCommit(h, key) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const evidence = await exported(h);
    if (evidence.commits[key]) return evidence.commits[key];
    await tick();
  }
  assert.fail("Timed out waiting for retrieved commit evidence: " + key);
}

test("recording remains standalone while approved Codex analysis has optional native messaging", () => {
  assert.equal(manifest.permissions.includes("nativeMessaging"), true);
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(manifest.host_permissions.includes("https://api.github.com/*"));
  assert.ok(manifest.host_permissions.includes("https://chatgpt.com/*"));
  assert.ok(!background.includes("sendNativeMessage"));
  assert.ok(markup.includes('id="prepare-codex"'));
  assert.ok(!markup.includes('id="clear-evidence"'));
  assert.ok(!markup.includes("Windows connection"));
  assert.ok(!markup.includes('id="export-evidence"'));
  assert.ok(!markup.includes('id="coding-toggle"'));
  assert.ok(!markup.includes('id="workflow-toggle"'));
  assert.ok(!panel.includes("toggleCodingTag"));
  assert.ok(!panel.includes("toggleWorkflow"));
});

test("starts locally without a host and stores minimal session metadata", async () => {
  const h = harness();
  assert.equal((await h.send({ type: "getState", tabId: 9 })).active, false);
  assert.equal(h.local.size, 0);
  assert.equal((await h.send({ type: "start", tabId: 9 })).ok, true);
  const state = await h.send({ type: "getState", tabId: 9 });
  assert.equal(state.active, true);
  assert.equal(state.workflowEnabled, true);
  assert.equal(state.codingMarked, true);
  assert.ok(h.pageCommands.some(message =>
    message.type === "gcrWorkflowMode" && message.enabled === true));
  assert.equal(h.badge.at(-1).text, "ON");
  const data = await exported(h);
  assert.equal(data.version, 1);
  assert.deepEqual(Array.from(data.events, e => e.type), ["session_started", "coding_tag"]);
  assert.equal(data.events[1].codingMarked, true);
  assert.equal(data.events[1].method, "automatic_on_start");
  assert.equal(data.analysis.tasks.length, 0,
    "automatic coding tagging alone must not invent a coding task");
  assert.equal(JSON.stringify(data).includes("/c/test-conversation"), false);
});

test("rejects unapproved pages, invalid counts and background-originated page events", async () => {
  const blocked = harness("https://example.org/c/test");
  assert.equal((await blocked.send({ type: "start", tabId: 9 })).ok, false);
  const h = harness();
  assert.equal((await h.send({ type: "visibleCounts", user: 3, assistant: 4 }, origin)).ok, false);
  await h.send({ type: "start", tabId: 9 });
  assert.equal((await h.send({ type: "visibleCounts", user: "3", assistant: 4 }, origin)).ok, false);
  assert.equal((await h.send({ type: "visibleCounts", user: 3, assistant: 4 })).ok, false);
  assert.equal((await exported(h)).events.length, 2);
});

test("start automatically records a coding tag and enables metadata-only workflow capture", async () => {
  const h = harness();
  await h.send({ type: "start", tabId: 9 });
  assert.equal((await h.send({ type: "getState", tabId: 9 })).workflowEnabled, true);
  const counts = await h.send({
    type: "visibleCounts", user: 3, assistant: 4, codeBlocks: 2,
    prompt: "PRIVATE CHAT", url: "https://chatgpt.com/c/private"
  }, origin);
  assert.equal(counts.ok, true);
  assert.equal((await h.send({ type: "workflowStage", stage: "debugging", prompt: "SECRET" }, origin)).ok, true);
  assert.equal((await h.send({ type: "workflowStage", stage: "arbitrary" }, origin)).ok, false);
  const data = await exported(h);
  assert.deepEqual(Array.from(data.events, x => x.type), ["session_started", "coding_tag", "visible_counts", "workflow_stage"]);
  assert.equal(data.events[1].codingMarked, true);
  assert.equal(data.events.at(-1).stage, "debugging");
  assert.equal(JSON.stringify(data).includes("PRIVATE"), false);
  assert.equal(JSON.stringify(data).includes("SECRET"), false);
  assert.equal(JSON.stringify(data).includes("chatgpt.com/c/"), false);
});

test("GitHub commit link captures actual public diff without local clone or Windows process", async () => {
  const h = harness();
  await enable(h);
  const reference = { type: "githubCommitReference",
    repository: "Testerinopapa/gentle-control-room", sha: HASH, assistantText: "PRIVATE" };
  assert.equal((await h.send(reference, origin)).ok, true);
  const data = await exported(h);
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].requested,
    "https://api.github.com/repos/testerinopapa/gentle-control-room/commits/" + HASH);
  assert.equal(h.requests[0].options.credentials, "omit");
  assert.equal(data.events.at(-1).type, "github_commit_ref");
  assert.equal(data.events.at(-1).commitSha, HASH);
  const commit = data.commits["testerinopapa/gentle-control-room@" + HASH];
  assert.equal(commit.status, "retrieved");
  assert.equal(commit.files.length, 1);
  assert.equal(commit.files[0].path, "src/feature.ts");
  assert.match(commit.files[0].patch, /\+more/);
  assert.equal(JSON.stringify(data).includes("PRIVATE"), false);
  assert.equal(commit.note.includes("unverified"), true);
  assert.equal((await h.send(reference, origin)).duplicate, true);
  assert.equal(h.requests.length, 1);
});

test("explicit Start authorizes public GitHub collection, and Stop revokes it", async () => {
  const h = harness();
  const reference = { type: "githubCommitReference",
    repository: "Testerinopapa/gentle-control-room", sha: HASH };
  assert.equal((await h.send(reference, origin)).ok, false);
  assert.equal(h.requests.length, 0);
  await h.send({ type: "start", tabId: 9 });
  assert.equal((await h.send({ ...reference, sha: "bad" }, origin)).ok, false);
  assert.equal((await h.send({ ...reference, repository: "example.com.evil/a" }, origin)).ok, false);
  assert.equal(h.requests.length, 0);
  assert.equal((await h.send(reference, origin)).ok, true);
  assert.equal(h.requests.length, 1);
  await h.send({ type: "stop", tabId: 9 });
  assert.equal((await h.send(reference, origin)).ok, false);
  assert.equal(h.requests.length, 1);
});

test("renamed secrets, private keys and risky patches are never retained", async () => {
  const h = harness(undefined, { sha: HASH, files: [
    { filename: "src/safe.ts", previous_filename: ".env.local", status: "renamed",
      additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-x\n+y" },
    { filename: "src/token.ts", status: "added", additions: 1, deletions: 0,
      patch: "@@ -0,0 +1 @@\n+sk-ABCDEFGHIJKLMNOPQRSTUVWXabcdefghijklmnop" },
    { filename: "src/ok.ts", status: "added", additions: 1, deletions: 0,
      patch: "@@ -0,0 +1 @@\n+ok" }
  ] });
  await enable(h);
  await h.send({ type: "githubCommitReference",
    repository: "testerinopapa/gentle-control-room", sha: HASH }, origin);
  const data = await exported(h);
  const files = data.commits["testerinopapa/gentle-control-room@" + HASH].files;
  assert.deepEqual(Array.from(files, f => f.path), ["src/ok.ts"]);
});

test("end recording, page switch, and explicit evidence deletion work without native host", async () => {
  const h = harness();
  await enable(h);
  await h.send({ type: "githubCommitReference",
    repository: "testerinopapa/gentle-control-room", sha: HASH }, origin);
  assert.equal((await h.send({ type: "clearEvidence" })).ok, true);
  let data = await exported(h);
  assert.equal(data.events.length, 0);
  assert.equal(Object.keys(data.commits).length, 0);
  assert.equal((await h.send({ type: "stop", tabId: 9 })).ok, true);
  data = await exported(h);
  assert.equal(data.events.at(-1).type, "session_ended");
  assert.equal(h.badge.at(-1).text, "");
  assert.equal((await h.send({ type: "getState", tabId: 9 })).active, false);
});

test("deleting evidence prevents an in-flight GitHub patch from returning", async () => {
  let releaseResponse;
  const delayedResponse = new Promise(resolve => { releaseResponse = resolve; });
  const h = harness(undefined, null, () => delayedResponse);
  await enable(h);

  const pending = h.send({
    type: "githubCommitReference",
    repository: "testerinopapa/gentle-control-room", sha: HASH
  }, origin);
  for (let i = 0; i < 30 && h.requests.length === 0; i++) await tick();
  assert.equal(h.requests.length, 1, "the GitHub fetch must already be in progress");
  assert.equal((await h.send({ type: "clearEvidence" })).ok, true);
  const cleared = await exported(h);
  assert.equal(cleared.events.length, 0);
  assert.equal(Object.keys(cleared.commits).length, 0);

  releaseResponse({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: HASH,
      files: [{ filename: "src/late.ts", status: "modified",
        additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\\n+late" }]
    })
  });
  assert.equal((await pending).ok, true);
  const after = await exported(h);
  assert.equal(after.events.length, 0);
  assert.equal(Object.keys(after.commits).length, 0,
    "cleared evidence must stay deleted after an already-started fetch finishes");
  assert.equal(after.clearGeneration, cleared.clearGeneration);
});

test("a navigation away ends approval and rejects further page events", async () => {
  const h = harness();
  await enable(h);
  h.navigate("https://example.com/");
  await tick();
  assert.equal((await h.send({ type: "workflowStage", stage: "testing" }, origin)).ok, false);
  assert.equal(h.sessions.size, 0);
});

function domHarness(h = null, html = '<article data-turn="assistant" data-turn-id="old">Earlier reply</article>') {
  const dom = new JSDOM('<main data-app-action-timeline-scroll role="region">' + html + '</main>');
  const sent = [];
  let command, poll, mutation, observerOptions;
  const location = { pathname: "/c/test-conversation" };
  vm.runInNewContext(liveReader + "\n" + content, {
    URL, document: dom.window.document, location,
    chrome: { runtime: {
      async sendMessage(message) {
        sent.push(message);
        if (h) return h.send(message, origin);
        return message.type === "githubCommitReferences"
          ? { ok: true, accepted: message.links.map(() => true) } : { ok: true };
      },
      onMessage: { addListener(fn) { command = fn; }, removeListener() {} }
    } },
    MutationObserver: class {
      observe(_target, options) { observerOptions = options; }
      disconnect() {}
      constructor(fn) { mutation = fn; }
    },
    setInterval(fn) { poll = fn; return 1; }, clearInterval() {},
    setTimeout(fn) { queueMicrotask(fn); return 1; }, clearTimeout() {}, Date
  });
  const root = dom.window.document.querySelector('main');
  const flush = async () => { for (let i = 0; i < 35; i++) await tick(); };
  return { sent, root, location, flush, observerOptions: () => observerOptions,
    async enable() { command({ type: "gcrWorkflowMode", enabled: true }); await flush(); },
    async change(html) { root.insertAdjacentHTML('beforeend', html); mutation(); await flush(); },
    async mutate() { mutation(); await flush(); },
    async scan() { poll(); await flush(); }, command };
}
const userTurn = (id, text) => `<article data-turn="user" data-turn-id="${id}"><div data-message-author-role="user">${text}</div></article>`;
const assistantTurn = (id, text) => `<article data-turn="assistant" data-turn-id="${id}"><div data-message-author-role="assistant">${text}</div></article>`;

test("Live Archiver DOM reader extracts modern ChatGPT paired turns without UI labels", async () => {
  const markup = [
    '<div data-turn-key="turn-uuid-1">',
      '<div data-content-search-turn-key="fallback-turn-1"></div>',
      '<div data-chatgpt-search-unit-key="turn-uuid-1:user">',
        '<div data-markdown-text-tone="user-message">Please debug the checkout</div>',
      '</div>',
      '<div data-chatgpt-search-unit-key="turn-uuid-1:assistant">',
        '<h4 data-conversation-role="assistant">ChatGPT said:</h4>',
        '<div data-markdown-text-style="assistant-message">',
          '<p>Fixed the checkout bug</p><pre><code>npm test</code></pre>',
        '</div>',
      '</div>',
    '</div>',
    '<div data-turn-key="turn-uuid-2">',
      '<div data-content-search-turn-key="fallback-turn-2"></div>',
      '<div data-chatgpt-search-unit-key="turn-uuid-2:user">',
        '<div data-markdown-text-tone="user-message">Review the new solution</div>',
      '</div>',
      '<div data-chatgpt-search-unit-key="turn-uuid-2:assistant">',
        '<h4 data-conversation-role="assistant">ChatGPT said:</h4>',
        '<div data-markdown-text-style="assistant-message"><p>Reviewed changes</p></div>',
      '</div>',
    '</div>'
  ].join("");
  const d = domHarness(null, markup);
  await d.enable();
  const answer = await new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  assert.equal(answer.ok, true);
  assert.deepEqual(Array.from(answer.messages, item => item.role),
    ["user", "assistant", "user", "assistant"]);
  assert.ok(answer.messages[1].text.includes("npm test"));
  assert.ok(answer.messages[1].text.includes("Fixed the checkout bug"));
  assert.ok(!JSON.stringify(answer.messages).includes("ChatGPT said:"));
  assert.equal(answer.messages[0].key, "user:turn-uuid-1:user");
  assert.equal(answer.messages[1].key, "assistant:turn-uuid-1:assistant");
});

test("two-pass reader retains GitHub commit href when link text hides the URL", async () => {
  const href = "https://github.com/example/repo/commit/" + HASH;
  const markup = '<div data-turn-key="gh-turn">' +
    '<div data-content-search-unit-key="gh-turn:user">' +
    '<div data-markdown-text-tone="user-message">Please inspect the change</div></div>' +
    '<div data-content-search-unit-key="gh-turn:assistant">' +
    '<div data-markdown-text-style="assistant-message">' +
    '<p>Repository: example/repo</p><a href="' + href + '">View commit</a>' +
    '</div></div></div>';
  const d = domHarness(null, markup);
  await d.enable();
  const captured = await new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  assert.equal(captured.ok, true);
  assert.equal(captured.messages[1].github.commits[0].sha, HASH);
  assert.equal(captured.messages[1].github.commits[0].url, href);
  assert.ok(captured.messages[1].github.repositories.includes("example/repo"));
});

test("assistant body in sibling unit is recovered when explicit wrapper holds only a label", async () => {
  const html = [
    '<div data-turn-key="turn-checkout">',
    '<div data-content-search-turn-key="fallback-turn-7"></div>',
    '<div data-chatgpt-search-unit-key="turn-checkout:user">',
      '<div data-markdown-text-tone="user-message">Fix the checkout flow</div>',
    '</div>',
    '<div data-chatgpt-search-unit-key="turn-checkout:assistant">',
      '<h4 data-conversation-role="assistant">ChatGPT said:</h4>',
    '</div>',
    '<div data-chatgpt-search-message-ids="reply-real-body">',
      '<div data-markdown-text-style="assistant-message">',
        '<p>Updated the checkout handler.</p><p>Validated form submissions.</p>',
      '</div>',
    '</div>',
    '</div>'
  ].join("");
  const d = domHarness(null, html);
  await d.enable();
  const result = await new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.messages, item => item.role), ["user", "assistant"]);
  assert.ok(result.messages[1].text.includes("Updated the checkout handler."));
  assert.ok(result.messages[1].text.includes("Validated form submissions."));
  assert.ok(result.messages[1].text.includes("\n"));
  assert.ok(!result.messages[1].text.includes("ChatGPT said:"));
});

test("legacy out-of-turn response is added to the correct modern user turn", async () => {
  const html = [
    '<div data-turn-key="turn-one">',
    '<div data-chatgpt-search-unit-key="turn-one:user">',
    '<div data-markdown-text-tone="user-message">Where do we install the extension?</div>',
    '</div>',
    '</div>',
    '<div data-message-author-role="assistant" data-message-id="reply-one">',
      '<p>Choose Load unpacked and select the extension directory.</p>',
    '</div>',
    '<div data-turn-key="turn-two">',
    '<div data-chatgpt-search-unit-key="turn-two:user">',
      '<div data-markdown-text-tone="user-message">Can we analyze patterns?</div>',
    '</div>',
    '<div data-chatgpt-search-unit-key="turn-two:assistant">',
      '<div data-markdown-text-style="assistant-message">',
        '<p>Pattern analysis requires verified commit evidence.</p>',
      '</div>',
    '</div>',
    '</div>'
  ].join("");
  const d = domHarness(null, html);
  await d.enable();
  const result = await new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.messages, item => item.role),
    ["user", "assistant", "user", "assistant"]);
  assert.ok(result.messages[1].text.includes("Load unpacked"));
  assert.ok(result.messages[3].text.includes("verified commit evidence"));
  assert.equal(result.coverage.supplementalReplies, 0, "mixed layout is now captured by the primary reader");
});

test("browser history scan waits longer and takes smaller scrolling steps", () => {
  assert.match(liveReader, /TOP_WAIT_MS = 900, DOWN_WAIT_MS = 1600, RECHECK_WAIT_MS = 650/);
  assert.match(liveReader, /SCROLL_FRACTION = 0\.35, MAX_DOWN_STEPS = 340/);
  assert.match(liveReader, /await settleWindow\("up", TOP_WAIT_MS\)/);
  assert.match(liveReader, /await settleWindow\("down", DOWN_WAIT_MS\)/);
  assert.match(liveReader, /scrolling\.clientHeight \* SCROLL_FRACTION/);
});

test("Live Archiver reader runs without internal ChatGPT network requests", async () => {
  assert.ok(liveReader.includes("top"));
  assert.match(liveReader, /\bscrolling\.scrollTop\b|\bscroller\.scrollTop\b/);
  assert.ok(!/fetch\(['"]\/backend-api/.test(liveReader));
  assert.ok(!liveReader.includes("/api/auth/session"));
  assert.ok(background.includes('"live-archiver-reader.js", "content.js"'));
  assert.ok(manifest.host_permissions.every(url =>
    !url.includes("claude.ai") && !url.includes("gstatic.com")),
    "only existing ChatGPT/GitHub permissions should remain");
});

test("content observer reports only categories and local identities; historical references never fetch", async () => {
  const h = harness(); await enable(h);
  const d = domHarness(h, userTurn('old-u', 'PRIVATE old request') + assistantTurn('old-a', `<a href="${COMMIT}">old</a>`));
  await d.enable();
  assert.equal(h.requests.length, 0);
  assert.equal((await exported(h)).analysis.unattributedCommits[0].state, 'historical');
  await d.change(userTurn('new-u', 'Inspect PRIVATE issue then implement and test'));
  await d.change(assistantTurn('new-a', `Done ${COMMIT.replace(HASH, "b".repeat(40))}`));
  const data = await exported(h);
  assert.equal(h.requests.length, 1);
  assert.equal(data.analysis.tasks.length, 2);
  assert.equal(data.analysis.coverage.historicalRenderedTasks, 1);
  assert.equal(data.analysis.tasks.find(task => !task.historical).commitReferences[0].attribution.state, 'automatic');
  assert.ok(!JSON.stringify(data).includes('PRIVATE'));
  assert.ok(!JSON.stringify(data).includes('new-u'));
});

test("Start classifies available old conversation turns without storing text or fetching old commits", async () => {
  const h = harness(); await enable(h);
  const old = userTurn("history-u1", "Debug PRIVATE_OLD_A issue") +
    assistantTurn("history-a1", '<pre>npm test</pre><a href="' + COMMIT + '">commit</a>') +
    userTurn("history-u2", "Debug PRIVATE_OLD_B issue") +
    assistantTurn("history-a2", "<p>Inspecting the failure</p>");
  const d = domHarness(h, old);
  await d.enable();
  const data = await exported(h);
  const history = data.analysis.tasks.filter(task => task.historical);
  assert.equal(history.length, 2);
  assert.equal(data.analysis.coverage.historicalRenderedTasks, 2);
  assert.ok(history.every(task => task.attribution.confidence === "uncertain"));
  assert.equal(data.events.filter(e => e.type === "request_boundary" && e.historical).length, 2);
  assert.equal(history[0].responseMetadata.observedCodeBlocks, 1);
  assert.ok(data.analysis.patterns.some(pattern =>
    pattern.type === "request_stage_recurrence" && pattern.id === "stage:debugging"));
  assert.equal(h.requests.length, 0, "historical commit links must not initiate network fetch");
  assert.ok(!JSON.stringify(data).includes("PRIVATE_OLD_A"));
  assert.ok(!JSON.stringify(data).includes("PRIVATE_OLD_B"));
  await d.scan();
  assert.equal((await exported(h)).events.filter(e => e.type === "request_boundary").length, 2,
    "repeated scans cannot duplicate historical boundaries");
});

test("historical conversation summary is readable, session-scoped and survives Stop", async () => {
  const h = harness(); await enable(h);
  const dom = domHarness(h,
    userTurn("summary-u1", "PRIVATE_NAME please debug the broken login") +
    assistantTurn("summary-a1", "<p>Investigated the login issue</p>") +
    userTurn("summary-u2", "PRIVATE_NAME debug and test the authentication") +
    assistantTurn("summary-a2", "<p>Testing recommendations</p>"));
  await dom.enable();
  let data = await exported(h);
  assert.equal(data.analysis.conversationSummaries.length, 1);
  const summary = data.analysis.conversationSummaries[0];
  assert.equal(summary.requests, 2);
  assert.equal(summary.historicalRequests, 2);
  assert.equal(summary.newRequests, 0);
  assert.match(summary.overview, /debugging/);
  assert.ok(summary.repeatedSignals.some(label => /debugging/i.test(label)));
  assert.ok(!JSON.stringify(data).includes("PRIVATE_NAME"));
  const active = await h.send({ type: "getState", tabId: 9 });
  assert.equal(active.conversationSummary.overview, summary.overview);
  await h.send({ type: "stop", tabId: 9 });
  const stopped = await h.send({ type: "getState", tabId: 9 });
  assert.equal(stopped.conversationSummary.overview, summary.overview);
  await h.send({ type: "clearEvidence" });
  assert.equal((await h.send({ type: "getState", tabId: 9 })).conversationSummary, null);
});

test("actual browser chat is stored only on explicit capture, separate from evidence", async () => {
  const raw = "PRIVATE_DONT_EXPORT_TO_CODEX";
  const h = harness(undefined, null, null, {
    ok: true, renderedCount: 2, truncated: false, messages: [
      { role: "user", text: "Please fix " + raw },
      { role: "assistant", text: "Here is the implementation" }
    ]
  });
  await enable(h);
  assert.equal(h.local.has("gcrBrowserConversationV1"), false,
    "ordinary Start must not store raw conversation text");
  assert.equal((await h.send({ type: "captureBrowserConversation", tabId: 9 }, origin)).ok, false,
    "page events cannot trigger raw chat capture");
  const captured = await h.send({ type: "captureBrowserConversation", tabId: 9 });
  assert.equal(captured.ok, true);
  assert.equal(captured.meta.messageCount, 2);
  const stored = await h.send({ type: "getBrowserConversation", tabId: 9 });
  assert.match(stored.snapshot.messages[0].text, /PRIVATE_DONT_EXPORT_TO_CODEX/);
  const state = await h.send({ type: "getState", tabId: 9 });
  assert.equal(state.browserConversation.messageCount, 2);
  assert.ok(!JSON.stringify(state).includes(raw), "state should expose metadata only");
  const evidence = await exported(h);
  assert.ok(!JSON.stringify(evidence).includes(raw), "raw text cannot enter Codex evidence export");
  assert.equal((await h.send({ type: "clearBrowserConversation" })).ok, true);
  assert.equal((await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot, null);
  assert.equal((await h.send({ type: "captureBrowserConversation", tabId: 9 })).ok, true);
  await h.send({ type: "clearEvidence" });
  assert.equal((await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot, null,
    "Delete evidence must delete stored full conversation text as well");
  await h.send({ type: "stop", tabId: 9 });
  assert.equal((await h.send({ type: "captureBrowserConversation", tabId: 9 })).ok, false);
});

test("conversation capture turns stored commit metadata into GitHub patch evidence without tasks", async () => {
  const h = harness(undefined, null, null, { ok: true, renderedCount: 2, messages: [
    { role: "user", text: "Please fix it" },
    { role: "assistant", text: "Fixed in GitHub", github: {
      repositories: ["testerinopapa/gentle-control-room"],
      commits: [{ repository: "testerinopapa/gentle-control-room", sha: HASH }]
    } }
  ] });
  await enable(h);
  assert.equal((await h.send({ type: "captureBrowserConversation", tabId: 9 })).ok, true);
  const exportedData = await exported(h);
  const key = "testerinopapa/gentle-control-room@" + HASH;
  assert.equal(exportedData.analysis.tasks.length, 0);
  assert.equal(exportedData.commits[key].status, "retrieved");
  assert.equal(exportedData.events.find(e => e.discovery === "conversation_scan").attribution.state,
    "unattributed");
  assert.equal(h.requests.filter(r => r.requested.includes("/commits?")).length, 0);
});

test("repo-only conversation discovers recent public commits without guessing their chat authorship", async () => {
  const second = "b".repeat(40);
  const h = harness(undefined, null, async url => ({
    ok: true, status: 200, headers: { get: () => null },
    text: async () => JSON.stringify(url.endsWith("commits?per_page=3")
      ? [{ sha: HASH }, { sha: second }]
      : { sha: url.split("/").at(-1), files: [{
        filename: "src/test.js", status: "modified", additions: 1, deletions: 0,
        patch: "@@ -0,0 +1 @@\\n+change();"
      }] })
  }), { ok: true, renderedCount: 1, messages: [
    { role: "assistant", text: "Repository: example/repo",
      github: { repositories: ["example/repo"], commits: [] } }
  ] });
  await enable(h);
  assert.equal((await h.send({ type: "captureBrowserConversation", tabId: 9 })).ok, true);
  const data = await exported(h);
  assert.equal(data.analysis.tasks.length, 0);
  assert.equal(Object.values(data.commits).filter(commit => commit.status === "retrieved").length, 2);
  const refs = data.events.filter(e => e.discovery === "repository_history");
  assert.deepEqual(Array.from(refs, ref => ref.commitSha).sort(), [HASH, second].sort());
  assert.ok(refs.every(ref => ref.attribution.state === "unattributed"));
  assert.equal(h.requests.filter(request =>
    request.requested.endsWith("commits?per_page=3")).length, 1);
  assert.equal((await h.send({ type: "captureBrowserConversation", tabId: 9 })).ok, true);
  assert.equal(h.requests.filter(request =>
    request.requested.endsWith("commits?per_page=3")).length, 1);
});

test("content script reads actual text only on explicit capture request", async () => {
  const d = domHarness(null,
    userTurn("raw-u", "Implement PRIVATE_USER_MESSAGE") +
    assistantTurn("raw-a", "<p>Use PRIVATE_ASSISTANT_RESPONSE</p><pre>npm test</pre>"));
  await d.enable();
  assert.ok(!JSON.stringify(d.sent).includes("PRIVATE_ASSISTANT_RESPONSE"),
    "recording normally should not send the raw transcript");
  const getReply = () => new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  let reply = await getReply();
  assert.equal(reply.ok, true);
  assert.deepEqual(Array.from(reply.messages, item => item.role), ["user", "assistant"]);
  assert.ok(reply.messages[0].text.includes("PRIVATE_USER_MESSAGE"));
  assert.ok(reply.messages[1].text.includes("PRIVATE_ASSISTANT_RESPONSE"));
  d.location.pathname = "/c/another-chat";
  reply = await getReply();
  assert.equal(reply.ok, false, "cannot capture a different conversation than the approved tab");
});

test("browser capture strips ChatGPT speaker labels and skips empty placeholders", async () => {
  const h = harness();
  await enable(h);
  const timestamp = new Date().toISOString();
  const activeSession = [...h.sessions.values()].find(item => item?.id);
  assert.ok(activeSession);
  h.local.set("gcrBrowserConversationV1", { version: 1, snapshots: [{
    sessionId: activeSession.id, capturedAt: timestamp,
    messages: [
      { role: "user", text: "What did we build?" },
      { role: "assistant", text: "ChatGPT said:" },
      { role: "assistant", text: "ChatGPT said:\n\nWe built a browser extension." }
    ],
    renderedCount: 3, truncated: false
  }] });
  const existing = await h.send({ type: "getBrowserConversation", tabId: 9 });
  assert.deepEqual(Array.from(existing.snapshot.messages, entry => entry.text), [
    "What did we build?", "We built a browser extension."
  ]);
  assert.equal((await h.send({ type: "getState", tabId: 9 })).browserConversation.messageCount, 2);
  const d = domHarness(null, userTurn("u1", "Please explain") +
    assistantTurn("a1", "ChatGPT said:") +
    assistantTurn("a2", "<p>ChatGPT said:</p><p>Actual response</p>"));
  await d.enable();
  const reply = await new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  assert.deepEqual(Array.from(reply.messages, entry => entry.text), [
    "Please explain", "Actual response"
  ]);
});

test("earlier browser replies survive extension reload and old snapshot migration", async () => {
  const longA = "Detailed explanation of the folder where the browser extension is loaded and how it works.";
  const longB = "Troubleshooting instructions for a browser extension load failure with checks of the manifest.";
  const messages = [
    { role: "user", text: "Where did we stop on the extension that analyzes coding and produces patterns?" },
    { role: "assistant", text: longA },
    { role: "user", text: "Can you also read the already loaded history when the browser extension starts?" },
    { role: "assistant", text: longB },
    { role: "user", text: "Where do I load the extension folder in Edge again?" },
    { role: "assistant", text: "Open edge extensions, enable developer mode and load unpacked." },
    { role: "user", text: "It's failing to load, please check the problem." },
    { role: "assistant", text: "Check the exact loading error." }
  ];
  const visible = { ok: true, messages: [
    messages[0], messages[2], messages[4], messages[6]
  ], renderedCount: 4, truncated: false };
  const h = harness(undefined, null, null, visible);
  await enable(h);
  // This snapshot predates the persistent per-conversation identity feature.
  h.local.set("gcrBrowserConversationV1", { version: 1, snapshots: [{
    sessionId: "previous-recording-uuid", capturedAt: new Date().toISOString(),
    messages, renderedCount: messages.length, truncated: false
  }] });
  // The new capture omits answers that were available to an earlier version.
  // Migrating matching legacy captures must bring those answers back.
  const captured = await h.send({ type: "captureBrowserConversation", tabId: 9 });
  assert.equal(captured.ok, true);
  const restored = (await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot;
  assert.deepEqual(Array.from(restored.messages, message => message.text),
    messages.map(message => message.text));
  assert.equal(typeof restored.conversationKey, "string");
  assert.equal(h.local.get("gcrBrowserConversationV1").snapshots.length, 1);
  await h.send({ type: "stop", tabId: 9 });
  await h.send({ type: "start", tabId: 9 });
  const restarted = (await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot;
  assert.equal(restarted.messages.length, 8,
    "old saved messages must be accessible before any new capture");
  await h.send({ type: "captureBrowserConversation", tabId: 9 });
  const recaptured = (await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot;
  assert.equal(recaptured.messages.length, 8,
    "missing visible replies cannot erase previously captured replies");
  assert.equal(h.local.get("gcrBrowserConversationV1").snapshots.length, 1,
    "subsequent sessions in one conversation should not consume extra snapshot slots");
});

test("near-duplicate assistant renderings collapse on read without losing distinct replies", async () => {
  const h = harness();
  await enable(h);
  const session = [...h.sessions.values()].find(item => item?.id);
  const actual = "Because we added controls for every new feature, the sidebar had eleven buttons. " +
    "I simplified it to Start, Download and Analyze with Codex. " +
    "Manual actions remain under Advanced options. " +
    "Pull main, reload the extension, and verify that the new design works in Edge.";
  const progressWrapped = [
    "Inspected the project panel and listed its controls.",
    "Updated layout and verified component identifiers.",
    "Completed the work and prepared the release.",
    actual
  ].join("\n\n");
  const separateReply = "This is a second, unrelated assistant message containing a completely " +
    "different set of instructions about analyzing software changes, tracking " +
    "GitHub commits, interpreting recurring patterns and reviewing test outcomes.";
  h.local.set("gcrBrowserConversationV1", { version: 1, snapshots: [{
    sessionId: session.id, capturedAt: new Date().toISOString(),
    messages: [
      { role: "user", text: "Why so many buttons?" },
      { role: "assistant", text: progressWrapped, key: "assistant:status-wrapper" },
      { role: "assistant", text: actual, key: "assistant:final-reply" },
      { role: "user", text: "What does pattern analysis do?" },
      { role: "assistant", text: separateReply },
      { role: "assistant", text: "A separate explanation discusses " +
        "database schema changes, migrations, deployment pipelines, credentials " +
        "and permissions. None of that is related to the GitHub review explanation." }
    ], renderedCount: 6, truncated: false
  }] });
  const snapshot = (await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot;
  assert.deepEqual(Array.from(snapshot.messages, row => row.role),
    ["user", "assistant", "user", "assistant", "assistant"]);
  assert.equal(snapshot.messages[1].text, actual,
    "prefer the final reply instead of status-heavy duplicate");
  assert.equal(snapshot.messages.length, 5,
    "do not conflate two substantively distinct assistant responses");
  const evidence = await exported(h);
  assert.ok(!JSON.stringify(evidence).includes(actual),
    "stored transcripts remain isolated from Codex evidence export");
});

test("legacy transcript migration does not merge unrelated chats with generic overlap", async () => {
  const shared = { role: "user", text: "Please explain the next steps for the project in detail." };
  const h = harness(undefined, null, null, {
    ok: true, renderedCount: 2, truncated: false,
    messages: [shared, { role: "assistant", text: "Everything looks good." }]
  });
  await enable(h);
  h.local.set("gcrBrowserConversationV1", { version: 1, snapshots: [{
    sessionId: "different-conversation", capturedAt: new Date().toISOString(),
    messages: [shared, { role: "assistant", text:
      "This old conversation covers an unrelated topic with a much longer answer." }],
    renderedCount: 2, truncated: false
  }] });
  await h.send({ type: "captureBrowserConversation", tabId: 9 });
  const saved = h.local.get("gcrBrowserConversationV1").snapshots;
  assert.equal(saved.length, 2);
  const current = (await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot;
  assert.equal(current.messages.length, 2);
});

test("each browser capture scans a fresh DOM; background merges old saved turns", async () => {
  const d = domHarness(null,
    userTurn("latest-u", "Please review the implementation") +
    assistantTurn("latest-a", "<p>ChatGPT said:</p><p>Latest reply</p>"));
  await d.enable();
  const first = await new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  assert.deepEqual(Array.from(first.messages, row => row.role), ["user", "assistant"]);
  // An older virtualized window replaces the rendered DOM. The reader
  // deliberately rebuilds a new ordered pass instead of re-sorting its old
  // cache by ChatGPT's reused fallback-turn indices. The background worker
  // merges first/second snapshots and preserves old assistant replies.
  d.root.innerHTML = userTurn("older-u", "Earlier debugging request") +
    assistantTurn("older-a", "<p>Earlier response</p>");
  await d.mutate();
  const second = await new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  assert.deepEqual(Array.from(second.messages, row => row.role), ["user", "assistant"]);
  assert.ok(second.messages[0].text.includes("Earlier debugging"));
  assert.ok(second.messages[1].text.includes("Earlier response"));
  assert.equal(second.messages.some(row => row.text.includes("Latest reply")), false,
    "transient in-memory history is not allowed to corrupt the fresh scan's order");
});

test("full DOM re-capture corrects corrupted user-turn order and retains older missing replies", async () => {
  const user = title => ({ role: "user", text: "Please investigate " + title + " in this project" });
  const assistant = title => ({ role: "assistant",
    text: "Earlier detailed assistant reply about " + title + " and how to validate it." });
  const initial = [
    user("extension setup"), assistant("extension setup"),
    user("browser history"), assistant("browser history"),
    user("late sidebar changes"), assistant("late sidebar changes"),
    user("extension loading"), assistant("extension loading"),
    user("missing summaries"), assistant("missing summaries"),
    user("transcript exports"), assistant("transcript exports")
  ];
  const render = { ok: true, messages: initial, renderedCount: 12, truncated: false };
  const h = harness(undefined, null, null, render);
  await enable(h);
  assert.equal((await h.send({ type: "captureBrowserConversation", tabId: 9 })).ok, true);
  // Earlier versions had flagged the incorrect order as uncertain.
  const store = h.local.get("gcrBrowserConversationV1");
  store.snapshots[0].orderUncertain = true;
  h.local.set("gcrBrowserConversationV1", store);

  // The old snapshot had an incorrect ordering of "late sidebar changes".
  // The fresh browser scan visits all the rendered user turns in the true
  // chronological order, but some historical assistant bodies are absent.
  const canonical = [
    user("extension setup"), assistant("extension setup"),
    user("browser history"),
    user("extension loading"),
    user("missing summaries"),
    user("transcript exports"),
    user("late sidebar changes"), assistant("late sidebar changes"),
    user("latest data export"), assistant("latest data export")
  ];
  render.messages = canonical;
  render.coverage = { atTop: true, atBottom: true, initiallyRendered: 4 };
  assert.equal((await h.send({ type: "captureBrowserConversation", tabId: 9 })).ok, true);
  const snap = (await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot;
  assert.deepEqual(
    Array.from(snap.messages.filter(item => item.role === "user"), item => item.text),
    canonical.filter(item => item.role === "user").map(item => item.text),
    "the complete fresh DOM pass must determine user order");
  for (const name of ["browser history", "extension loading", "missing summaries", "transcript exports"])
    assert.ok(snap.messages.some(item => item.role === "assistant" &&
      item.text === assistant(name).text), "missing old reply to " + name + " must survive");
  assert.equal(snap.messages.filter(item => item.role === "assistant").length, 7);
  assert.equal(snap.orderUncertain, false,
    "a complete fresh DOM pass must clear obsolete ordering warnings");
  const newState = await h.send({ type: "getState", tabId: 9 });
  assert.equal(newState.browserConversation.messageCount, 14);
  assert.equal(JSON.stringify(await exported(h)).includes("Earlier detailed assistant reply"), false);
});

test("virtualized browser windows with reused fallback numbers retain top-down order", async () => {
  const turn = (label, idx) => [
    '<div data-turn-key="turn-', label, '">',
      '<div data-content-search-turn-key="fallback-turn-', idx, '"></div>',
      '<div data-chatgpt-search-unit-key="turn-', label, ':user">',
        '<div data-markdown-text-tone="user-message">Question ', label, '</div>',
      '</div>',
      '<div data-chatgpt-search-unit-key="turn-', label, ':assistant">',
        '<div data-markdown-text-style="assistant-message"><p>Answer ', label, '</p></div>',
      '</div>',
    '</div>'
  ].join("");
  const pages = {
    top: turn("A", 0) + turn("B", 1),
    middle: turn("B", 0) + turn("C", 1),
    bottom: turn("C", 0) + turn("D", 1)
  };
  const d = domHarness(null, pages.bottom);
  const root = d.root;
  let top = 1400;
  root.checkVisibility = () => true;
  Object.defineProperty(root, "scrollHeight", { configurable: true, get: () => 1900 });
  Object.defineProperty(root, "clientHeight", { configurable: true, get: () => 500 });
  Object.defineProperty(root, "scrollTop", { configurable: true,
    get: () => top,
    set(value) {
      top = Math.max(0, Math.min(1400, value));
      root.innerHTML = top < 450 ? pages.top : top < 1100 ? pages.middle : pages.bottom;
    }
  });
  await d.enable();
  const reply = await new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  assert.equal(reply.ok, true);
  assert.deepEqual(Array.from(reply.messages, item => item.text),
    ["Question A", "Answer A", "Question B", "Answer B",
      "Question C", "Answer C", "Question D", "Answer D"]);
  assert.equal(reply.coverage.atTop, true);
  assert.equal(reply.coverage.atBottom, true);
  assert.equal(top, 1400, "leave the user at their previous scroll position");
});

test("two-pass capture recovers assistant text lost between the upward and downward passes", async () => {
  const turn = (id, reply = "") => [
    '<div data-turn-key="turn-', id, '">',
      '<div data-chatgpt-search-unit-key="turn-', id, ':user">',
        '<div data-markdown-text-tone="user-message">Question ', id, '</div>',
      '</div>',
      reply ? '<div data-chatgpt-search-unit-key="turn-' + id + ':assistant">' +
        '<div data-markdown-text-style="assistant-message"><p>' + reply + '</p></div>' +
        '</div>' : '',
    '</div>'
  ].join("");
  const d = domHarness(null, turn("C", "Answer C"));
  const root = d.root;
  // jsdom does not lay out elements; explicitly mark the mocked scroll host
  // visible, as in the adjacent virtualization test.
  root.checkVisibility = () => true;
  let scroll = 1200, topVisits = 0;
  Object.defineProperty(root, "scrollHeight", { configurable: true, get: () => 1700 });
  Object.defineProperty(root, "clientHeight", { configurable: true, get: () => 500 });
  Object.defineProperty(root, "scrollTop", { configurable: true,
    get: () => scroll,
    set(value) {
      scroll = Math.max(0, Math.min(1200, value));
      if (scroll < 1) {
        topVisits++;
        root.innerHTML = turn("A", topVisits < 4 ? "Answer A only loaded on first pass" : "");
      } else if (scroll < 800) root.innerHTML = turn("B", "Answer B");
      else root.innerHTML = turn("C", "Answer C");
    }
  });
  await d.enable();
  const captured = await new Promise(resolve =>
    d.command({ type: "gcrCaptureConversation" }, null, resolve));
  assert.equal(captured.ok, true);
  assert.ok(captured.coverage.atTop && captured.coverage.atBottom);
  assert.deepEqual(Array.from(captured.messages.filter(row => row.role === "user"),
    row => row.text), ["Question A", "Question B", "Question C"]);
  assert.equal(captured.messages.filter(row => row.text.includes("Answer A only")).length, 1);
  assert.ok(captured.coverage.recoveredFromUpwardPass >= 1);
  assert.equal(captured.coverage.verifiedComplete, false);
  assert.equal(scroll, 1200);
});

test("browser capture records continuity diagnostics and does not claim full conversation coverage", async () => {
  const h = harness(undefined, null, null, {
    ok: true, renderedCount: 8, truncated: false, orderUncertain: true,
    messages: [
      { role: "user", key: "user:turn-A", text: "Debug browser capture" },
      { role: "assistant", key: "assistant:turn-A", text: "Investigate DOM extraction" },
      { role: "user", key: "user:turn-B", text: "Confirm message coverage" }
    ],
    coverage: { atTop: true, atBottom: true, initiallyRendered: 2,
      observedWindows: 18, disconnectedWindows: 3,
      recoveredUserTurns: 1, recoveredFromUpwardPass: 2,
      uncertainPlacements: 1, unanchoredReplies: 1,
      tabWasHidden: true, verifiedComplete: false }
  });
  await enable(h);
  assert.equal((await h.send({ type: "captureBrowserConversation", tabId: 9 })).ok, true);
  const snapshot = (await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot;
  assert.equal(snapshot.coverage.observedWindows, 18);
  assert.equal(snapshot.coverage.disconnectedWindows, 3);
  assert.equal(snapshot.coverage.recoveredUserTurns, 1);
  assert.equal(snapshot.coverage.recoveredFromUpwardPass, 2);
  assert.equal(snapshot.coverage.uncertainPlacements, 1);
  assert.equal(snapshot.coverage.unanchoredReplies, 1);
  assert.equal(snapshot.coverage.tabWasHidden, true);
  assert.equal(snapshot.coverage.verifiedComplete, false);
  assert.equal(snapshot.messages.length, 3);
  const exportedData = await exported(h);
  assert.equal(JSON.stringify(exportedData).includes("Debug browser capture"), false);
});

test("repeated browser captures merge previous snapshots instead of overwriting them", async () => {
  const firstWindow = { ok: true, renderedCount: 2, truncated: false, messages: [
    { role: "user", key: "user:older-u", text: "Fix the issue" },
    { role: "assistant", key: "assistant:older-a", text: "Done" }
  ] };
  const h = harness(undefined, null, null, firstWindow);
  await enable(h);
  await h.send({ type: "captureBrowserConversation", tabId: 9 });
  firstWindow.messages = [
    { role: "assistant", key: "assistant:older-a", text: "Done" },
    { role: "user", key: "user:new-u", text: "Please test it" },
    { role: "assistant", key: "assistant:new-a", text: "Tests reviewed" }
  ];
  await h.send({ type: "captureBrowserConversation", tabId: 9 });
  const current = (await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot;
  assert.equal(current.messages.length, 4);
  assert.deepEqual(Array.from(current.messages, item => item.text),
    ["Fix the issue", "Done", "Please test it", "Tests reviewed"]);
  assert.equal(current.orderUncertain, false);
  firstWindow.messages = [{ role: "assistant", key: "assistant:oldest", text:
    "ChatGPT said:\n\nFirst analysis" }];
  await h.send({ type: "captureBrowserConversation", tabId: 9 });
  const merged = (await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot;
  assert.equal(merged.messages.length, 5);
  assert.equal(merged.messages[0].text, "First analysis");
  assert.equal(merged.orderUncertain, true,
    "non-overlapping DOM windows must disclose uncertain chronology");
  const evidence = await exported(h);
  assert.equal(JSON.stringify(evidence).includes("First analysis"), false);
});

test("GitHub capture works without message counts, with streamed text and rerendered nested wrappers", async () => {
  const h = harness(); await enable(h); const d = domHarness(h); await d.enable();
  assert.equal(d.sent.find(m => m.type === 'observerStatus').detector, 'waiting');
  await d.change(userTurn('u1', 'Debug then modify then test'));
  await d.change(assistantTurn('a1', 'Streaming...'));
  d.root.lastElementChild.querySelector('div').textContent = 'Finished ' + COMMIT;
  await d.scan();
  const before = await exported(h);
  d.root.innerHTML = d.root.innerHTML;
  await d.scan();
  const after = await exported(h);
  assert.equal(after.analysis.tasks.length, 1);
  assert.equal(after.analysis.tasks[0].taskId, before.analysis.tasks[0].taskId);
  assert.equal(after.events.filter(e => e.type === 'github_commit_ref').length, 1);
  assert.equal(h.requests.length, 1);
});

test("plain-text and delayed href capture excludes user links and stops on navigation", async () => {
  const d = domHarness(); await d.enable();
  await d.change(userTurn('u1', 'Implement ' + COMMIT));
  assert.equal(d.sent.filter(e => e.type === 'githubCommitReferences').length, 0);
  await d.change(assistantTurn('a1', '<a>Commit</a>'));
  d.root.querySelector('a').setAttribute('href', COMMIT);
  await d.scan();
  assert.equal(d.sent.filter(e => e.type === 'githubCommitReferences').length, 1);
  d.location.pathname = '/c/elsewhere';
  await d.change(assistantTurn('a2', COMMIT));
  assert.equal(d.sent.filter(e => e.type === 'githubCommitReferences').length, 1);
});

test("sidepanel manual commit fallback requires active workflow consent and strict GitHub URL", async () => {
  assert.ok(!markup.includes('id="commit-url"'));
  const h = harness();
  const request = { type: "importCommitUrl", tabId: 9, url: COMMIT };
  assert.equal((await h.send(request)).ok, false);
  await h.send({ type: "start", tabId: 9 });
  for (const url of [
    "http://github.com/a/b/commit/" + HASH,
    "https://github.com.evil.invalid/a/b/commit/" + HASH,
    "https://github.com/a/b/commit/" + HASH + "?token=secret",
    "https://github.com/a/b/commit/short-sha"
  ]) assert.equal((await h.send({ ...request, url })).ok, false);
  assert.equal(h.requests.length, 0);
  assert.equal((await h.send(request, origin)).ok, false, "page events cannot impersonate side panel");
  assert.equal((await h.send(request)).ok, true);
  const data = await exported(h);
  assert.equal(data.events.at(-1).type, "github_commit_ref");
  assert.equal(data.events.at(-1).discovery, "manual");
  assert.equal(data.commits["testerinopapa/gentle-control-room@" + HASH].status, "retrieved");
  assert.equal(h.requests.length, 1);
  assert.equal((await h.send(request)).duplicate, true);
  assert.equal(h.requests.length, 1);
});


test("binary-only GitHub commits export metadata without claiming a code diff", async () => {
  const h = harness(undefined, {
    sha: HASH,
    files: [
      { filename: "assets/logo.png", status: "modified", additions: 0, deletions: 0 },
      { filename: ".env.production", status: "modified", additions: 1, deletions: 1,
        patch: "@@ -1 +1 @@\n-old\n+new" }
    ]
  });
  await enable(h);
  const response = await h.send({
    type: "githubCommitReference", repository: "testerinopapa/gentle-control-room", sha: HASH
  }, origin);
  assert.equal(response.ok, true);
  const data = await exported(h);
  const record = data.commits["testerinopapa/gentle-control-room@" + HASH];
  assert.equal(record.status, "metadata_only");
  assert.equal(record.changedFiles, 2);
  assert.equal(record.files.length, 0);
  assert.match(record.note, /no safe textual patches/);
  assert.equal(data.events.at(-1).type, "github_commit_ref");
  assert.equal((await h.send({ type: "getState", tabId: 9 })).recordedCommits, 0);
});

test("JSON export groups stage/commit evidence into a session-scoped coding episode", async () => {
  const h = harness();
  await enable(h);
  await h.send({ type: "requestBoundary", requestId: "m-test-1", confidence: "supported" }, origin);
  await h.send({ type: "workflowStage", stage: "implementation", requestId: "m-test-1" }, origin);
  await h.send({ type: "assistantBoundary", responseId: "m-test-2", requestId: "m-test-1" }, origin);
  await h.send({ type: "githubCommitReference", responseId: "m-test-2",
    repository: "testerinopapa/gentle-control-room", sha: HASH }, origin);
  await h.send({ type: "workflowStage", stage: "testing", requestId: "m-test-1" }, origin);
  const exportedData = await exported(h);
  assert.equal(exportedData.analysis.version, 2);
  assert.equal(exportedData.analysis.method, "deterministic_local_evidence_rules");
  const tasks = exportedData.analysis.tasks;
  assert.equal(tasks.length, 1);
  assert.deepEqual(Array.from(tasks[0].stages), ["implementation", "testing"]);
  assert.equal(tasks[0].commitReferences.length, 1);
  assert.equal(tasks[0].commitReferences[0].retrieval, "retrieved");
  assert.equal(tasks[0].commitReferences[0].filesWithCapturedPatches[0].path, "src/feature.ts");
  assert.equal(tasks[0].evidence.retrievedCommitPatches, 1);
  assert.equal(tasks[0].evidence.reportedLineChanges.additions, 2);
  assert.equal(tasks[0].evidence.reportedLineChanges.deletions, 1);
  assert.equal(tasks[0].evidence.reportedLineChanges.total, 3);
  assert.equal(tasks[0].evidence.reportedLineChanges.scope,
    "github_file_counts_for_retained_text_patches");
  assert.equal(tasks[0].evidence.testExecution, "not_verified");
  assert.equal(tasks[0].evidence.testsPassed, "unknown");
  assert.equal(exportedData.analysis.patterns.length, 0,
    "one coding episode must never imply a recurring habit");
  assert.equal(exportedData.analysis.coverage.inferredCodingEpisodes, 1);
});

test("recurrence requires distinct coding episodes with supporting evidence", () => {
  const h = harness();
  const shaA = HASH;
  const shaB = "a".repeat(40);
  const sessionA = "123e4567-e89b-42d3-a456-426614174000";
  const sessionB = "123e4567-e89b-42d3-a456-426614174001";
  const t = (date, sessionId, type, fields = {}) => ({
    timestamp: date, sessionId, type, ...fields
  });
  const events = [
    t("2026-11-01T10:00:00Z", sessionA, "session_started"),
    t("2026-11-01T10:01:00Z", sessionA, "workflow_stage", { stage: "debugging" }),
    t("2026-11-01T10:02:00Z", sessionA, "workflow_stage", { stage: "implementation" }),
    t("2026-11-01T10:03:00Z", sessionA, "github_commit_ref", {
      repository: "testerinopapa/gentle-control-room", commitSha: shaA, discovery: "assistant" }),
    t("2026-11-01T10:04:00Z", sessionA, "workflow_stage", { stage: "testing" }),
    t("2026-11-02T10:00:00Z", sessionB, "workflow_stage", { stage: "debugging" }),
    t("2026-11-02T10:01:00Z", sessionB, "workflow_stage", { stage: "implementation" }),
    t("2026-11-02T10:02:00Z", sessionB, "github_commit_ref", {
      repository: "testerinopapa/gentle-control-room", commitSha: shaB, discovery: "assistant" }),
    t("2026-11-02T10:03:00Z", sessionB, "workflow_stage", { stage: "testing" })
  ];
  const commits = {
    ["testerinopapa/gentle-control-room@" + shaA]: {
      repository: "testerinopapa/gentle-control-room", sha: shaA, status: "retrieved",
      changedFiles: 1, files: [{ path: "src/shared.ts", additions: 1, deletions: 0,
        patch: "@@ -0,0 +1 @@\n+first" }]
    },
    ["testerinopapa/gentle-control-room@" + shaB]: {
      repository: "testerinopapa/gentle-control-room", sha: shaB, status: "retrieved",
      changedFiles: 1, files: [{ path: "src/shared.ts", additions: 1, deletions: 0,
        patch: "@@ -0,0 +1 @@\n+second" }]
    }
  };
  for (const event of events) {
    event.taskId = event.sessionId + ":request";
    if (event.type === "github_commit_ref") event.attribution = { state: "automatic" };
  }
  for (const sessionId of new Set(events.map(e => e.sessionId)))
    events.unshift({ timestamp: events.find(e => e.sessionId === sessionId).timestamp, sessionId,
      type: "request_boundary", requestId: "m-test-1", taskId: sessionId + ":request", confidence: "supported" });
  const analysis = h.analyze({ events, commits });
  assert.equal(analysis.coverage.inferredCodingEpisodes, 2);
  assert.equal(analysis.patterns.find(p => p.id === "transition:debugging->implementation").distinctTasks, 2);
  assert.equal(analysis.patterns.find(p => p.id === "transition:implementation->testing").distinctTasks, 2);
  const file = analysis.patterns.find(p =>
    p.id === "file:testerinopapa/gentle-control-room/src/shared.ts");
  assert.equal(file.distinctTasks, 2);
  assert.equal(file.supportingCommitRefs.length, 2);
  assert.ok(file.supportingTaskIds.every(x => typeof x === "string"));
  assert.ok(analysis.tasks.every(x => x.evidence.testsPassed === "unknown"));
  assert.ok(!JSON.stringify(analysis).includes("+second"),
    "analysis should link to patches rather than duplicating their source content");
});

test("line-change totals exclude files without saved patches and duplicate references", () => {
  const h = harness();
  const sessionId = "session-line-totals";
  const sha = HASH;
  const events = [
    { timestamp: "2026-11-02T11:00:00Z", sessionId, type: "github_commit_ref",
      repository: "testerinopapa/gentle-control-room", commitSha: sha },
    { timestamp: "2026-11-02T11:02:00Z", sessionId, type: "github_commit_ref",
      repository: "testerinopapa/gentle-control-room", commitSha: sha }
  ];
  const commits = { ["testerinopapa/gentle-control-room@" + sha]: {
    repository: "testerinopapa/gentle-control-room", sha, status: "retrieved",
    changedFiles: 3,
    files: [
      { path: "src/a.ts", additions: 5, deletions: 2, patch: "@@ -1 +1 @@\\n-old\\n+new" },
      { path: "src/b.ts", additions: 3, deletions: 1, patch: "@@ -1 +1 @@\\n-before\\n+after" },
      { path: "src/excluded.ts", additions: 100, deletions: 50 }
    ]
  } };
  for (const event of events) {
    event.taskId = event.sessionId + ":request";
    if (event.type === "github_commit_ref") event.attribution = { state: "automatic" };
  }
  for (const sessionId of new Set(events.map(e => e.sessionId)))
    events.unshift({ timestamp: events.find(e => e.sessionId === sessionId).timestamp, sessionId,
      type: "request_boundary", requestId: "m-test-1", taskId: sessionId + ":request", confidence: "supported" });
  const analysis = h.analyze({ events, commits });
  assert.equal(analysis.tasks.length, 1);
  const task = analysis.tasks[0];
  assert.equal(task.commitReferences.length, 1);
  assert.equal(task.evidence.capturedChangedFiles, 2);
  assert.equal(task.evidence.reportedLineChanges.additions, 8);
  assert.equal(task.evidence.reportedLineChanges.deletions, 3);
  assert.equal(task.evidence.reportedLineChanges.total, 11);
  assert.match(task.evidence.reportedLineChanges.note, /not work effort/);
  assert.equal(analysis.patterns.length, 0);
});

test("one commit referenced twice is not evidence of recurring file edits", () => {
  const h = harness();
  const events = [
    { timestamp: "2026-11-01T10:00:00Z", sessionId: "session-a", type: "github_commit_ref",
      repository: "testerinopapa/gentle-control-room", commitSha: HASH },
    { timestamp: "2026-11-01T11:00:00Z", sessionId: "session-b", type: "github_commit_ref",
      repository: "testerinopapa/gentle-control-room", commitSha: HASH }
  ];
  const commits = { ["testerinopapa/gentle-control-room@" + HASH]: {
    repository: "testerinopapa/gentle-control-room", sha: HASH, status: "retrieved",
    files: [{ path: "src/once.ts", patch: "@@ -1 +1 @@\n-a\n+b" }]
  } };
  const result = h.analyze({ events, commits });
  assert.equal(result.tasks.length, 0);
  assert.equal(result.unattributedCommits.length, 2);
  assert.equal(result.patterns.some(p => p.type === "same_file_in_distinct_commits"), false);
});

test("separates long gaps and ignores count-only sessions and unrecognized stages", () => {
  const h = harness();
  const session = "session-long";
  const events = [
    { timestamp: "2026-11-01T08:00:00Z", sessionId: "session-counts",
      type: "session_started" },
    { timestamp: "2026-11-01T08:05:00Z", sessionId: "session-counts",
      type: "visible_counts", visibleUser: 3, visibleAssistant: 2 },
    { timestamp: "2026-11-01T08:10:00Z", sessionId: session,
      type: "workflow_stage", stage: "implementation" },
    { timestamp: "2026-11-01T08:20:00Z", sessionId: session,
      type: "workflow_stage", stage: "invented_action" },
    { timestamp: "2026-11-01T10:00:00Z", sessionId: session,
      type: "workflow_stage", stage: "testing" }
  ];
  const result = h.analyze({ events, commits: {} });
  assert.equal(result.tasks.length, 2);
  assert.equal(result.tasks[0].sessionId, session);
  assert.equal(result.tasks[0].eventIndices.length, 1);
  assert.equal(result.patterns.length, 0);
  assert.ok(result.limitations.some(x => x.includes("heuristic time segments")));
});

test('multiple requests and commits reconstruct deterministically after JSON export', async () => {
  const h = harness(); await enable(h); const d = domHarness(h); await d.enable();
  await d.change(userTurn('u1', 'Investigate then implement then test'));
  await d.change(assistantTurn('a1', COMMIT + ' https://github.com/testerinopapa/gentle-control-room/commit/' + 'b'.repeat(40)));
  await d.change(userTurn('u2', 'Investigate then implement then test another feature'));
  await d.change(assistantTurn('a2', 'https://github.com/testerinopapa/gentle-control-room/commit/' + 'c'.repeat(40)));
  const data = await exported(h);
  assert.equal(data.analysis.tasks.length, 2);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 2);
  assert.equal(data.analysis.tasks[1].commitReferences.length, 1);
  assert.equal(data.analysis.patterns.find(p => p.id === 'sequence:investigation->implementation->testing').distinctTasks, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(h.analyze(JSON.parse(JSON.stringify(data))))), JSON.parse(JSON.stringify(data.analysis)));
});

test('manual imports stay unattributed until explicit task selection, including later association', async () => {
  const h = harness(); await enable(h);
  await h.send({ type: 'requestBoundary', requestId: 'm-test-1', confidence: 'supported' }, origin);
  await h.send({ type: 'importCommitUrl', tabId: 9, url: COMMIT });
  let data = await exported(h);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 0);
  assert.equal(data.analysis.unattributedCommits[0].state, 'unattributed');
  const taskId = data.analysis.tasks[0].taskId;
  assert.equal((await h.send({ type: 'importCommitUrl', tabId: 9, url: COMMIT, taskId: 'invented' })).ok, false);
  assert.equal((await h.send({ type: 'importCommitUrl', tabId: 9, url: COMMIT, taskId })).ok, true);
  data = await exported(h);
  assert.equal(data.analysis.tasks[0].commitReferences[0].attribution.state, 'manual');
  assert.equal(data.analysis.unattributedCommits[0].resolved, true);
  assert.equal(h.requests.length, 1);
});

test('same commit in separate sessions shares cached patch and does not imply repeated edits', async () => {
  const h = harness();
  for (let i = 0; i < 2; i++) {
    await enable(h);
    await h.send({ type: 'requestBoundary', requestId: 'm-test-1', confidence: 'supported' }, origin);
    await h.send({ type: 'assistantBoundary', responseId: 'm-test-2', requestId: 'm-test-1' }, origin);
    await h.send({ type: 'githubCommitReference', responseId: 'm-test-2', repository: 'testerinopapa/gentle-control-room', sha: HASH }, origin);
    await h.send({ type: 'stop', tabId: 9 });
  }
  const data = await exported(h);
  assert.equal(data.analysis.tasks.length, 2);
  assert.equal(Object.keys(data.commits).length, 1);
  assert.equal(h.requests.length, 1);
  assert.ok(!data.analysis.patterns.some(p => p.type === 'same_file_in_distinct_commits'));
});

test('delayed history, prepended history, and missing stable identities remain uncertain', async () => {
  const h = harness(); await enable(h); const d = domHarness(h, ''); await d.enable();
  await d.change(userTurn('delayed-u', 'Implement historical request') + assistantTurn('delayed-a', COMMIT));
  let data = await exported(h);
  assert.equal(data.analysis.tasks[0].attribution.confidence, 'uncertain');
  assert.equal(data.analysis.tasks[0].commitReferences.length, 0);
  d.root.insertAdjacentHTML('afterbegin', userTurn('older-u', 'Fix older bug'));
  await d.scan();
  await d.change('<div data-role="user">Implement missing stable id</div><div data-role="assistant">' + COMMIT + '</div>');
  data = await exported(h);
  const count = data.analysis.tasks.length;
  d.root.innerHTML = d.root.innerHTML;
  await d.scan();
  data = await exported(h);
  assert.equal(data.analysis.tasks.length, count);
  assert.ok(data.analysis.tasks.every(t => t.attribution.confidence === 'uncertain'));
});

test('consent off and on cannot revive an earlier pending fetch', async () => {
  let release;
  const h = harness(undefined, null, () => new Promise(resolve => { release = resolve; }));
  await enable(h);
  const pending = h.send({ type: 'importCommitUrl', tabId: 9, url: COMMIT });
  for (let i = 0; i < 30 && !release; i++) await tick();
  await h.send({ type: 'setWorkflowAnalysis', tabId: 9, enabled: false });
  await h.send({ type: 'setWorkflowAnalysis', tabId: 9, enabled: true });
  release({ ok: true, headers: { get: () => null }, text: async () => JSON.stringify({ sha: HASH, files: [] }) });
  await pending;
  assert.equal(Object.keys((await exported(h)).commits).length, 0);
});

test('concurrent duplicate deliveries produce one reference and one API fetch', async () => {
  const h = harness(); await enable(h);
  await Promise.all(Array.from({ length: 5 }, () => h.send({ type: 'importCommitUrl', tabId: 9, url: COMMIT })));
  const data = await exported(h);
  assert.equal(data.events.filter(e => e.type === 'github_commit_ref').length, 1);
  assert.equal(h.requests.length, 1);
});

test('return to debugging is an observed request sequence across separate tasks', async () => {
  const h = harness(); await enable(h); const d = domHarness(h); await d.enable();
  for (let i = 1; i <= 2; i++) {
    await d.change(userTurn('loop-' + i, 'Debug, implement, test, then debug again'));
    await d.change(assistantTurn('reply-' + i, 'Response'));
  }
  const data = await exported(h);
  assert.deepEqual(Array.from(data.analysis.tasks[0].stages), ['debugging', 'implementation', 'testing', 'debugging']);
  const pattern = data.analysis.patterns.find(p => p.id === 'sequence:implementation->testing->debugging');
  assert.equal(pattern.distinctTasks, 2);
  assert.equal(pattern.verifiedOutcome, false);
});

test('historical references do not consume the new-commit capture quota', async () => {
  const h = harness(); await enable(h);
  const old = Array.from({ length: 30 }, (_, i) => assistantTurn('old-' + i,
    'https://github.com/example/repo/commit/' + i.toString(16).padStart(40, '0'))).join('');
  const d = domHarness(h, old); await d.enable();
  await d.change(userTurn('new-task', 'Implement a feature'));
  await d.change(assistantTurn('new-response', COMMIT));
  assert.equal(h.requests.length, 1);
  const data = await exported(h);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 1);
});

test('supporting event indices are recomputed after retained chronology changes', async () => {
  const h = harness(); await enable(h);
  await h.send({ type: 'requestBoundary', requestId: 'm-test-1', confidence: 'supported' }, origin);
  await h.send({ type: 'assistantBoundary', requestId: 'm-test-1', responseId: 'm-test-2' }, origin);
  await h.send({ type: 'githubCommitReference', repository: 'testerinopapa/gentle-control-room', sha: HASH, responseId: 'm-test-2' }, origin);
  const data = JSON.parse(JSON.stringify(await exported(h)));
  data.events.shift();
  const analysis = h.analyze(data);
  const ref = analysis.tasks[0].commitReferences[0];
  const expectedIndices = data.events.flatMap((event, index) =>
    ["request_boundary", "assistant_response"].includes(event.type) ? [index] : []);
  assert.deepEqual(Array.from(ref.attribution.evidenceEventIndices), expectedIndices,
    "indices must match the current exported chronology, including automatic coding metadata");
  assert.equal(analysis.tasks[0].taskId, data.analysis.tasks[0].taskId);
});


test('historical links survive rerender while new links in old responses remain unattributed', async () => {
  const h = harness(); await enable(h);
  const d = domHarness(h, assistantTurn('historical', COMMIT)); await d.enable();
  d.root.innerHTML = d.root.innerHTML;
  await d.scan();
  d.root.lastElementChild.querySelector('div').textContent += ' https://github.com/example/repo/commit/' + 'b'.repeat(40);
  await d.scan();
  const data = await exported(h);
  assert.equal(h.requests.length, 1);
  assert.equal(data.analysis.tasks.length, 0);
  assert.equal(data.events.filter(e => e.type === 'github_commit_ref').length, 2);
  assert.deepEqual(Array.from(data.analysis.unattributedCommits, ref => ref.state), ['historical', 'unattributed']);
});


test('a previously visible commit repeated in a new response cannot become automatic task evidence', async () => {
  const h = harness(); await enable(h);
  const d = domHarness(h, assistantTurn('old', COMMIT)); await d.enable();
  await d.change(userTurn('new', 'Implement a different feature'));
  await d.change(assistantTurn('new-reply', COMMIT));
  const data = await exported(h);
  assert.equal(data.analysis.tasks.length, 1);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 0);
  assert.ok(data.analysis.unattributedCommits.every(ref => ref.state === 'historical'));
  assert.equal(h.requests.length, 0);
});


test("analysis export diagnoses automatic versus manual capture and patch availability", () => {
  const h = harness();
  const repo = "testerinopapa/gentle-control-room";
  const alternate = ["a", "b", "c", "d"].map(x => x.repeat(40));
  const now = "2026-11-02T15:00:00Z";
  const commit = (sha, discovery, state) => ({
    sessionId: "session-diagnostics",
    timestamp: now, type: "github_commit_ref",
    repository: repo, commitSha: sha, discovery, attribution: { state }
  });
  const events = [
    commit(HASH, "assistant", "automatic"),
    commit(HASH, "manual", "unattributed"),
    commit(alternate[0], "assistant", "historical"),
    commit(alternate[1], "manual", "unattributed"),
    commit(alternate[2], "assistant", "automatic"),
    commit(alternate[3], "assistant", "unattributed")
  ];
  const commits = {
    [repo + "@" + HASH]: {
      status: "retrieved",
      files: [{ path: "src/test.ts", patch: "@@ -1 +1 @@\\n-old\\n+new" }]
    },
    [repo + "@" + alternate[1]]: { status: "metadata_only", files: [] },
    [repo + "@" + alternate[2]]: { status: "unavailable", files: [] }
  };
  const data = h.analyze({ events, commits });
  const diagnostic = data.captureDiagnostics;
  assert.equal(data.version, 2);
  assert.equal(diagnostic.observedReferenceEvents, 6);
  assert.equal(diagnostic.distinctNonhistoricalReferencedCommits, 4);
  assert.equal(diagnostic.distinctHistoricalReferencedCommits, 1);
  assert.equal(diagnostic.discovery.assistant, 4);
  assert.equal(diagnostic.discovery.manual, 2);
  assert.equal(diagnostic.attribution.automatic, 2);
  assert.equal(diagnostic.attribution.unattributed, 3);
  assert.equal(diagnostic.attribution.historical, 1);
  assert.equal(diagnostic.retrieval.withTextPatches, 1);
  assert.equal(diagnostic.retrieval.metadataOnly, 1);
  assert.equal(diagnostic.retrieval.unavailable, 1);
  assert.equal(diagnostic.retrieval.notCached, 1);
  assert.ok(!JSON.stringify(diagnostic).includes("src/test.ts"),
    "diagnostics must not duplicate code or paths");
});


test("capture diagnostics reject mismatched cached commit identities", () => {
  const h = harness();
  const repository = "testerinopapa/gentle-control-room";
  const alternate = ["a", "b", "c"].map(letter => letter.repeat(40));
  const event = sha => ({
    type: "github_commit_ref", sessionId: "session-cache-identity",
    timestamp: "2026-11-02T20:00:00Z",
    repository, commitSha: sha, discovery: "assistant",
    attribution: { state: "automatic" }
  });
  const data = h.analyze({
    events: [event(HASH), ...alternate.map(event)],
    commits: {
      [repository + "@" + HASH]: {
        repository, sha: alternate[0], status: "retrieved",
        files: [{ path: "src/wrong.ts", patch: "@@ -1 +1 @@\\n-a\\n+b" }]
      },
      [repository + "@" + alternate[0]]: {
        repository: "different/repository", sha: alternate[0], status: "retrieved",
        files: [{ path: "src/mismatch.ts", patch: "@@ -1 +1 @@\\n-x\\n+y" }]
      },
      [repository + "@" + alternate[1]]: {
        repository, sha: alternate[1], status: "queued", files: []
      },
      [repository + "@" + alternate[2]]: {
        repository, sha: alternate[2], status: "retrieved",
        files: [{ path: "src/correct.ts", patch: "@@ -1 +1 @@\\n-a\\n+b" }]
      }
    }
  });
  const d = data.captureDiagnostics;
  assert.equal(d.distinctNonhistoricalReferencedCommits, 4);
  assert.equal(d.retrieval.identityMismatch, 2);
  assert.equal(d.retrieval.unknownStatus, 1);
  assert.equal(d.retrieval.withTextPatches, 1);
  assert.equal(d.retrieval.metadataOnly, 0);
  assert.equal(d.retrieval.unavailable, 0);
  assert.equal(d.retrieval.notCached, 0);
  assert.ok(!JSON.stringify(d).includes("src/wrong.ts"),
    "diagnostics should never copy filenames or patch content");
});


test("capture diagnostics distinguish passive-only recordings from observed coding workflows", () => {
  const h = harness();
  const at = "2026-11-02T23:00:00Z";
  const passive = "passive-session", coded = "coded-session";
  const ev = (sessionId, type, rest = {}) => ({
    sessionId, type, timestamp: at, ...rest
  });
  const result = h.analyze({
    events: [
      ev(passive, "session_started"),
      ev(passive, "coding_tag", { codingMarked: true, method: "automatic_on_start" }),
      ev(passive, "visible_counts", { visibleUser: 4, visibleAssistant: 5 }),
      ev(coded, "session_started"),
      ev(coded, "coding_tag", { codingMarked: true, method: "automatic_on_start" }),
      ev(coded, "request_boundary", {
        taskId: coded + ":m-test-1", requestId: "m-test-1", confidence: "supported"
      }),
      ev(coded, "workflow_stage", {
        stage: "implementation", taskId: coded + ":m-test-1", requestId: "m-test-1"
      }),
      ev(coded, "assistant_response", {
        taskId: coded + ":m-test-1", responseId: "m-test-2"
      }),
      ev(coded, "workflow_stage", { stage: "made_up_stage" })
    ],
    commits: {}
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result.captureDiagnostics.workflow)), {
    sessionsStarted: 2,
    sessionsWithRequestBoundaries: 1,
    sessionsWithoutWorkflowEvidence: 1,
    requestBoundaries: 1,
    assistantResponses: 1,
    workflowStageEvents: 1,
    visibleCountUpdates: 1,
    automaticCodingTags: 2
  });
  assert.equal(result.tasks.length, 1,
    "automatic session tags and visible counts do not create phantom coding tasks");
  assert.equal(result.tasks[0].taskId, coded + ":m-test-1");
});

test("export exposes passive-only workflow diagnostics after one-click Start", async () => {
  const h = harness();
  await enable(h);
  await h.send({
    type: "visibleCounts", user: 2, assistant: 3, codeBlocks: 1
  }, origin);
  const first = await exported(h);
  const workflow = first.analysis.captureDiagnostics.workflow;
  assert.equal(workflow.sessionsStarted, 1);
  assert.equal(workflow.sessionsWithoutWorkflowEvidence, 1);
  assert.equal(workflow.requestBoundaries, 0);
  assert.equal(workflow.automaticCodingTags, 1);
  assert.equal(first.analysis.tasks.length, 0);

  await h.send({
    type: "requestBoundary", requestId: "m-test-1", confidence: "supported"
  }, origin);
  const second = await exported(h);
  assert.equal(second.analysis.captureDiagnostics.workflow.sessionsWithoutWorkflowEvidence, 0);
  assert.equal(second.analysis.captureDiagnostics.workflow.sessionsWithRequestBoundaries, 1);
  assert.equal(second.analysis.tasks.length, 1);
});


test("one-click recording captures a new assistant commit and exports attributable patch evidence", async () => {
  const h = harness();
  await enable(h);
  const d = domHarness(h, assistantTurn("before-opt-in", "Historical assistant response"));
  await d.enable();

  await d.change(userTurn("observed-request", "Implement a small regression fix"));
  await d.change(assistantTurn("observed-reply",
    '<a href="' + COMMIT + '">View the finished commit</a>'));
  const data = await exported(h);
  const diagnostic = data.analysis.captureDiagnostics;

  assert.equal(h.requests.length, 1, "one public GitHub commit should be fetched");
  assert.equal(data.analysis.tasks.length, 1, "start tag should not create a phantom task");
  assert.equal(data.analysis.tasks[0].commitReferences.length, 1);
  assert.equal(data.analysis.tasks[0].commitReferences[0].attribution.state, "automatic");
  assert.equal(diagnostic.discovery.assistant, 1);
  assert.equal(diagnostic.discovery.manual, 0);
  assert.equal(diagnostic.retrieval.withTextPatches, 1);
  assert.equal(diagnostic.workflow.sessionsStarted, 1);
  assert.equal(diagnostic.workflow.sessionsWithRequestBoundaries, 1);
  assert.equal(diagnostic.workflow.sessionsWithoutWorkflowEvidence, 0);
  assert.equal(diagnostic.workflow.requestBoundaries, 1);
  assert.equal(diagnostic.workflow.automaticCodingTags, 1);

  const replayed = h.analyze(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(JSON.parse(JSON.stringify(replayed)), JSON.parse(JSON.stringify(data.analysis)),
    "export must be deterministically reanalyzable without prompt text");
});


test("complete assistant response inspection finds commits beyond 12k and 30 other links", async () => {
  const h = harness(); await enable(h);
  const d = domHarness(h); await d.enable();
  await d.change(userTurn("long-u", "Implement the requested change"));
  const otherLinks = Array.from({ length: 45 }, (_, i) =>
    '<a href="https://example.com/reference/' + i + '">Reference</a>').join("");
  const longText = "irrelevant visible text ".repeat(1100);
  await d.change(assistantTurn("long-a",
    '<div data-message-author-role="assistant"><p>' + longText + '</p>' +
      otherLinks + '<pre>const secretValue = "never export me";</pre></div>' +
      '<div class="assistant-footer"><a href="' + COMMIT + '">See commit</a></div>'));

  const data = await exported(h);
  assert.equal(data.analysis.tasks.length, 1);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 1);
  assert.equal(data.analysis.tasks[0].commitReferences[0].sha, HASH);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedResponses, 1);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCodeBlocks, 1);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCommitLinks, 1);
  assert.ok(data.analysis.tasks[0].responseMetadata.maxObservedResponseCharacters > 12000);
  assert.equal(data.analysis.captureDiagnostics.discovery.assistant, 1);
  assert.equal(h.requests.length, 1);
  assert.equal(data.commits["testerinopapa/gentle-control-room@" + HASH].status, "retrieved");
  assert.ok(!JSON.stringify(data).includes("never export me"),
    "raw assistant text/code must not be sent to persistent storage");
  assert.ok(!JSON.stringify(data).includes("irrelevant visible text"),
    "only structured metadata and filtered GitHub patches are exported");
});

test("plain-text commit at very end of large reply is captured without an anchor", async () => {
  const h = harness(); await enable(h);
  const d = domHarness(h); await d.enable();
  await d.change(userTurn("plain-u", "Implement an update"));
  await d.change(assistantTurn("plain-a",
    "Large assistant response ".repeat(1500) + " Final commit: " + COMMIT));
  const data = await exported(h);
  assert.equal(data.analysis.tasks.length, 1);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 1);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCommitLinks, 1);
  assert.equal(h.requests.length, 1);
});

test("assistant response metadata is updated during streaming and rejects raw payloads", async () => {
  const h = harness(); await enable(h);
  const d = domHarness(h, assistantTurn("old-a", '<pre>Historical code</pre>'));
  await d.enable();
  await d.change(userTurn("new-u", "Implement an update"));
  await d.change(assistantTurn("new-a", '<pre>const safe = true;</pre>'));
  let data = await exported(h);
  assert.equal(data.events.filter(e => e.type === "assistant_evidence").length, 2,
    "Expected one snapshot per assistant turn: " + JSON.stringify(data.events
      .filter(e => ["assistant_response", "assistant_evidence"].includes(e.type))
      .map(e => ({ type: e.type, responseId: e.responseId, taskId: e.taskId,
        observedCodeBlocks: e.observedCodeBlocks }))));
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCodeBlocks, 1);
  const responseId = data.analysis.tasks[0].responseIds[0];
  assert.equal((await h.send({ type: "assistantEvidence", responseId,
    observedCharacters: 100, observedCodeBlocks: 2,
    observedCommitLinks: 1, rawText: "LEAK PRIVATE CHAT" }, origin)).ok, true);
  data = await exported(h);
  const records = data.events.filter(e => e.type === "assistant_evidence");
  assert.equal(records.length, 2, "one snapshot per assistant turn, including historical");
  const updatedResponse = records.find(record => record.responseId === responseId);
  assert.ok(updatedResponse, "new response metadata should be retained");
  assert.equal(updatedResponse.observedCodeBlocks, 2);
  assert.equal(updatedResponse.observedCommitLinks, 1);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCodeBlocks, 2);
  assert.ok(!JSON.stringify(data).includes("LEAK PRIVATE CHAT"));
  assert.equal((await h.send({ type: "assistantEvidence", responseId,
    observedCharacters: -1, observedCodeBlocks: 0, observedCommitLinks: 0 }, origin)).ok, false);
  assert.equal((await h.send({ type: "assistantEvidence", responseId: "m-invalid!",
    observedCharacters: 1, observedCodeBlocks: 0, observedCommitLinks: 0 }, origin)).ok, false);
  await h.send({ type: "stop", tabId: 9 });
  assert.equal((await h.send({ type: "assistantEvidence", responseId,
    observedCharacters: 100, observedCodeBlocks: 0, observedCommitLinks: 0 }, origin)).ok, false);
});


test("complete assistant response yields safe stage mentions and command families without commands", async () => {
  const h = harness(); await enable(h);
  const d = domHarness(h); await d.enable();
  await d.change(userTurn("commands-u", "Please implement this change"));
  await d.change(assistantTurn("commands-a",
    "<p>I tested the bug fix; commands mentioned below are not verified executions.</p>" +
    "<pre>git status\nnpm test\nSECRET_TOKEN=keep-private</pre>"));
  const data = await exported(h);
  assert.equal(data.analysis.tasks.length, 1);
  const evidence = data.analysis.tasks[0].responseMetadata;
  assert.deepEqual(Array.from(evidence.commandFamilies), ["git", "npm"]);
  assert.ok(evidence.mentionedStages.includes("testing"));
  assert.ok(evidence.mentionedStages.includes("version_control"));
  assert.equal(evidence.scope, "rendered_assistant_metadata_not_execution_proof");
  assert.ok(!JSON.stringify(data).includes("SECRET_TOKEN"));
  assert.ok(!JSON.stringify(data).includes("git status"));
  assert.ok(!JSON.stringify(data).includes("npm test"));
  const responseId = data.analysis.tasks[0].responseIds[0];
  assert.equal((await h.send({ type: "assistantEvidence", responseId,
    observedCharacters: 25, observedCodeBlocks: 1, observedCommitLinks: 0,
    commandFamilies: ["curl https://private.example/path"], mentionedStages: [] }, origin)).ok, false);
  assert.equal((await h.send({ type: "assistantEvidence", responseId,
    observedCharacters: 25, observedCodeBlocks: 1, observedCommitLinks: 0,
    commandFamilies: [], mentionedStages: ["unverified_execution"] }, origin)).ok, false);
});


test("link delivery diagnostics distinguish detected links from accepted commit evidence", async () => {
  const h = harness();
  await enable(h);
  await h.send({ type: "requestBoundary", requestId: "m-test-1", confidence: "supported" }, origin);
  await h.send({ type: "assistantBoundary", responseId: "m-test-2", requestId: "m-test-1" }, origin);
  const snapshot = { type: "assistantEvidence", responseId: "m-test-2",
    observedCharacters: 16500, observedCodeBlocks: 1, observedCommitLinks: 1 };
  assert.equal((await h.send(snapshot, origin)).ok, true);
  let data = await exported(h);
  assert.deepEqual(JSON.parse(JSON.stringify(data.analysis.captureDiagnostics.linkDelivery)), {
    inspectedAssistantResponses: 1,
    responsesWithDetectedCommitLinks: 1,
    detectedCommitLinks: 1,
    responsesWithAcceptedCommitReferences: 0,
    responsesWithMissingCommitReferences: 1,
    responsesWithPartialCommitReferences: 0
  });
  assert.equal((await h.send({
    type: "githubCommitReference", responseId: "m-test-2",
    repository: "Testerinopapa/gentle-control-room", sha: HASH
  }, origin)).ok, true);
  data = await exported(h);
  const delivery = data.analysis.captureDiagnostics.linkDelivery;
  assert.equal(delivery.responsesWithDetectedCommitLinks, 1);
  assert.equal(delivery.responsesWithAcceptedCommitReferences, 1);
  assert.equal(delivery.responsesWithMissingCommitReferences, 0);
  assert.equal(delivery.responsesWithPartialCommitReferences, 0);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 1);
});

test("link delivery counts are deduplicated per response and expose partial delivery", () => {
  const h = harness();
  const sha2 = "a".repeat(40);
  const sessionId = "session-link-delivery";
  const observed = (responseId, count) => ({
    type: "assistant_evidence", sessionId, responseId,
    observedCommitLinks: count, observedCharacters: 20000
  });
  const accepted = (responseId, sha) => ({
    type: "github_commit_ref", sessionId, repository: "testerinopapa/gentle-control-room",
    commitSha: sha, discovery: "assistant",
    attribution: { state: "automatic", responseId }
  });
  const data = h.analyze({ events: [
    observed("m-test-1", 1), accepted("m-test-1", HASH),
    observed("m-test-2", 1), observed("m-test-2", 2),
    accepted("m-test-2", sha2),
    observed("m-test-3", 1),
    observed("m-test-4", 0)
  ], commits: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(data.captureDiagnostics.linkDelivery)), {
    inspectedAssistantResponses: 4,
    responsesWithDetectedCommitLinks: 3,
    detectedCommitLinks: 4,
    responsesWithAcceptedCommitReferences: 2,
    responsesWithMissingCommitReferences: 1,
    responsesWithPartialCommitReferences: 1
  });
  assert.ok(!JSON.stringify(data.captureDiagnostics.linkDelivery).includes("m-test-"),
    "diagnostics must not contain response identifiers or source text");
});


test("a rendered reply with two distinct commit links captures both automatically", async () => {
  const second = "a".repeat(40);
  const repository = "testerinopapa/gentle-control-room";
  const url2 = "https://github.com/" + repository + "/commit/" + second;
  const h = harness(undefined, null, async url => ({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: url.split("/").at(-1),
      files: [{ filename: "src/change.js", status: "modified", additions: 1,
        deletions: 0, patch: "@@ -0,0 +1 @@\n+change" }]
    })
  }));
  await enable(h);
  const d = domHarness(h); await d.enable();
  await d.change(userTurn("batch-u", "Implement the two changes"));
  await d.change(assistantTurn("batch-a",
    '<a href="' + COMMIT + '">First commit</a>' +
    '<a data-url="' + url2 + '">Second commit</a> ' + url2));
  const exportedData = await exported(h);
  const references = exportedData.events.filter(e => e.type === "github_commit_ref");
  assert.equal(references.length, 2);
  assert.deepEqual(Array.from(references, e => e.commitSha).sort(), [HASH, second].sort());
  assert.ok(references.every(e => e.attribution.state === "automatic"));
  assert.equal(exportedData.analysis.tasks.length, 1);
  assert.equal(exportedData.analysis.tasks[0].commitReferences.length, 2);
  assert.equal(exportedData.analysis.tasks[0].responseMetadata.observedCommitLinks, 2);
  assert.equal(exportedData.analysis.captureDiagnostics.linkDelivery.responsesWithPartialCommitReferences, 0);
  assert.equal(h.requests.length, 2);
  assert.equal(exportedData.analysis.captureDiagnostics.retrieval.withTextPatches, 2);
  await d.scan();
  assert.equal((await exported(h)).events.filter(e => e.type === "github_commit_ref").length, 2,
    "rerender and repeated scans must not create duplicate references");
});

test("a second commit streamed into an earlier reply is still captured and counted", async () => {
  const second = "b".repeat(40);
  const h = harness(undefined, null, async url => ({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: url.split("/").at(-1),
      files: [{ filename: "src/stream.ts", status: "modified", additions: 1,
        deletions: 0, patch: "@@ -0,0 +1 @@\n+stream" }]
    })
  }));
  await enable(h);
  const d = domHarness(h); await d.enable();
  await d.change(userTurn("stream-u", "Implement, then add regression tests"));
  await d.change(assistantTurn("stream-a", '<a href="' + COMMIT + '">First</a>'));
  d.root.lastElementChild.querySelector('div').insertAdjacentHTML("beforeend",
    '<a href="https://github.com/testerinopapa/gentle-control-room/commit/' + second + '">Second</a>');
  await d.scan();
  let data = await exported(h);
  assert.equal(data.events.filter(e => e.type === "github_commit_ref").length, 2);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCommitLinks, 2);
  // Removing a streamed link must not erase that it was already observed.
  d.root.lastElementChild.querySelector('a').remove();
  await d.scan();
  data = await exported(h);
  assert.equal(data.events.filter(e => e.type === "github_commit_ref").length, 2);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCommitLinks, 2);
  assert.equal(data.analysis.captureDiagnostics.linkDelivery.detectedCommitLinks, 2);
});

test("batch capture accepts remaining links when one reference is rejected", async () => {
  const second = "c".repeat(40);
  const h = harness();
  await enable(h);
  await h.send({ type: "requestBoundary", requestId: "m-test-1", confidence: "supported" }, origin);
  await h.send({ type: "assistantBoundary", responseId: "m-test-2", requestId: "m-test-1" }, origin);
  const result = await h.send({ type: "githubCommitReferences", responseId: "m-test-2",
    links: [
      { repository: "evil/invalid/path", sha: HASH, historical: false },
      { repository: "Testerinopapa/gentle-control-room", sha: HASH, historical: false },
      { repository: "Testerinopapa/gentle-control-room", sha: second, historical: false }
    ]
  }, origin);
  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.accepted), [false, true, true]);
  const data = await exported(h);
  assert.equal(data.events.filter(e => e.type === "github_commit_ref").length, 2);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 2);
  assert.equal(h.requests.length, 2);
});


test("one temporarily rejected commit retries without losing the other link", async () => {
  const second = "d".repeat(40);
  const h = harness(undefined, null, async url => ({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: url.split("/").at(-1),
      files: [{ filename: "src/retry.js", status: "modified", additions: 1,
        deletions: 0, patch: "@@ -0,0 +1 @@\\n+retry" }]
    })
  }));
  await enable(h);
  let firstBatch = true;
  const proxy = { send: async (message, sender) => {
    if (message.type === "githubCommitReferences" && firstBatch) {
      firstBatch = false;
      const accepted = await h.send({ ...message, links: [message.links[1]] }, sender);
      return { ok: true, accepted: [false, accepted.accepted[0]] };
    }
    return h.send(message, sender);
  } };
  const d = domHarness(proxy);
  await d.enable();
  await d.change(userTurn("retry-u", "Implement two updates"));
  await d.change(assistantTurn("retry-a", '<a href="' + COMMIT + '">First</a>' +
    '<a href="https://github.com/testerinopapa/gentle-control-room/commit/' + second + '">Second</a>'));
  let data = await exported(h);
  assert.equal(data.events.filter(e => e.type === "github_commit_ref").length, 1);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCommitLinks, 2);
  await d.scan();
  data = await exported(h);
  assert.equal(data.events.filter(e => e.type === "github_commit_ref").length, 2);
  assert.equal(data.analysis.captureDiagnostics.linkDelivery.responsesWithMissingCommitReferences, 0);
  assert.equal(data.analysis.captureDiagnostics.linkDelivery.responsesWithPartialCommitReferences, 0);
  assert.equal(h.requests.length, 2);
});


test("missed first commit retries after its link disappears during streaming", async () => {
  const second = "e".repeat(40);
  const h = harness(undefined, null, async url => ({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: url.split("/").at(-1),
      files: [{ filename: "src/disappearing-link.ts", status: "modified",
        additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\\n+streamed" }]
    })
  }));
  await enable(h);
  let firstBatch = true;
  const proxy = { send: async (message, sender) => {
    if (message.type === "githubCommitReferences" && firstBatch) {
      firstBatch = false;
      const secondAck = await h.send({
        ...message, links: [message.links[1]]
      }, sender);
      return { ok: true, accepted: [false, secondAck.accepted[0]] };
    }
    return h.send(message, sender);
  } };
  const d = domHarness(proxy);
  await d.enable();
  await d.change(userTurn("lost-link-u", "Implement two independent commits"));
  await d.change(assistantTurn("lost-link-a",
    '<a href="' + COMMIT + '">First</a>' +
    '<a href="https://github.com/testerinopapa/gentle-control-room/commit/' +
    second + '">Second</a>'));

  let data = await exported(h);
  assert.equal(data.events.filter(e => e.type === "github_commit_ref").length, 1);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCommitLinks, 2);

  // ChatGPT re-renders away the first link before the worker acknowledges it.
  d.root.lastElementChild.querySelector("a").remove();
  await d.scan();
  data = await exported(h);
  const refs = data.events.filter(e => e.type === "github_commit_ref");
  assert.deepEqual(Array.from(refs, e => e.commitSha).sort(), [HASH, second].sort());
  assert.equal(data.analysis.tasks.length, 1);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 2);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCommitLinks, 2);
  assert.equal(data.analysis.captureDiagnostics.linkDelivery.responsesWithPartialCommitReferences, 0);
  assert.equal(data.analysis.captureDiagnostics.retrieval.withTextPatches, 2);
  assert.equal(h.requests.length, 2);
  await d.scan();
  assert.equal((await exported(h)).events.filter(e => e.type === "github_commit_ref").length, 2);
});

// Minimal version-1 evidence envelope; no prompt/stage signals contribute.
function patchEvidence(taskNumbers = [0, 1]) {
  const repository = 'example/project';
  const timestamp = new Date().toISOString();
  const sessionId = 'session-patch-tests';
  const events = [...new Set(taskNumbers)].map(task => ({ timestamp, sessionId,
    type: 'request_boundary', taskId: sessionId + ':' + task, requestId: 'm-patch-' + task,
    confidence: 'supported' }));
  const commits = {};
  taskNumbers.forEach((task, index) => {
    const sha = String(index + 1).repeat(40), key = repository + '@' + sha;
    events.push({ timestamp, sessionId, type: 'github_commit_ref', repository, commitSha: sha,
      taskId: sessionId + ':' + task, discovery: 'assistant', attribution: { state: 'automatic' } });
    commits[key] = { repository, sha, status: 'retrieved', files: [
      { path: 'src/handler.ts', status: 'modified', patch: '@@ -1 +1,2 @@\n-old();\n+if (!input) return;\n+throw new Error("invalid");' },
      { path: 'tests/handler.test.ts', status: index ? 'modified' : 'added', patch: '@@ -0,0 +1 @@\n+test("input", () => {});' }
    ] };
  });
  return { version: 1, events, commits };
}
const codePatterns = data => harness().analyze(data).patterns.filter(p => p.basis === 'captured_patch_changes');

test('patch patterns require separate tasks and cite only matching commits and paths', () => {
  const data = patchEvidence([0, 1, 2]);
  const keys = Object.keys(data.commits);
  data.commits[keys[2]].files = [{ path: 'README.md', status: 'modified', patch: '@@ -0,0 +1 @@\n+throw new Error("documentation example");' }];
  const patterns = codePatterns(data);
  for (const type of ['same_file_in_distinct_commits', 'test_file_changes', 'error_handling_additions']) {
    const pattern = patterns.find(p => p.type === type);
    assert.ok(pattern, type);
    assert.equal(pattern.distinctTasks, 2);
    assert.equal(pattern.distinctCommits, 2);
    assert.deepEqual(Array.from(pattern.supportingCommitRefs), keys.slice(0, 2));
    assert.ok(pattern.supportingEvidence.every(e => pattern.supportingTaskIds.includes(e.taskId) && pattern.supportingCommitRefs.includes(e.commitRef)));
    assert.equal(pattern.verifiedOutcome, false);
  }
  assert.ok(!JSON.stringify(patterns).includes('new Error'));
  assert.equal(JSON.stringify(codePatterns(data)), JSON.stringify(codePatterns(JSON.parse(JSON.stringify(data)))));
});

test('two commits on one task do not produce recurring patch patterns', () => {
  const result = harness().analyze(patchEvidence([0, 0]));
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].commitReferences.length, 2);
  assert.equal(result.patterns.length, 0);
});

test('missing, metadata-only, malformed, oversized and identity-mismatched patches cannot support recurrence', () => {
  for (const change of [
    commit => { commit.status = 'metadata_only'; },
    commit => { commit.files.forEach(file => { delete file.patch; }); },
    commit => { commit.files.forEach(file => { file.patch = 'not a patch'; }); },
    commit => { commit.files.forEach(file => { file.patch = '@@ -0,0 +1 @@\n+' + 'x'.repeat(24000); }); },
    commit => { commit.sha = 'f'.repeat(40); },
  ]) {
    const data = patchEvidence();
    change(Object.values(data.commits)[1]);
    assert.equal(codePatterns(data).length, 0);
  }
  const data = patchEvidence();
  delete data.commits[Object.keys(data.commits)[1]];
  assert.equal(codePatterns(data).length, 0);
});

test('the same commit referenced by two tasks is not a recurring patch change', () => {
  const data = patchEvidence();
  const refs = data.events.filter(e => e.type === 'github_commit_ref');
  refs[1].commitSha = refs[0].commitSha;
  assert.equal(codePatterns(data).length, 0);
});

test('error-handling rules ignore context, removals, comments, strings and generic conditions', () => {
  for (const line of [' throw new Error("context");', '-throw new Error("removed");', '+// throw new Error("comment");', '+const text = "catch (error)";', '+if (ready) work();']) {
    const data = patchEvidence();
    Object.values(data.commits)[1].files[0].patch = '@@ -1 +1,2 @@\n' + line + '\n+work();';
    assert.ok(!codePatterns(data).some(p => p.type === 'error_handling_additions'), line);
  }
  for (const line of ['+} catch (error) {', '+except ValueError:', '+assert input is not None', '+guard input != nil else {', '+if not input: raise ValueError()']) {
    const data = patchEvidence();
    Object.values(data.commits)[1].files[0].patch = '@@ -0,0 +1 @@\n' + line;
    assert.ok(codePatterns(data).some(p => p.type === 'error_handling_additions'), line);
  }
});

test('test-file patterns require changed test source, not deletion or prompt labels', () => {
  const data = patchEvidence();
  Object.values(data.commits)[1].files[1].status = 'removed';
  assert.ok(!codePatterns(data).some(p => p.type === 'test_file_changes'));
  Object.values(data.commits)[1].files[1].status = 'modified';
  Object.values(data.commits)[1].files[1].patch = '@@ -1 +1 @@\n test("unchanged", () => {});';
  assert.ok(!codePatterns(data).some(p => p.type === 'test_file_changes'));
});

test("side panel exposes Analyze and Auto Run in ChatGPT, with dashboard-only connection diagnostics",async()=>{
 const dom=new JSDOM(markup);
 try{
 const doc=dom.window.document;
 assert.deepEqual([...doc.querySelectorAll("button:not([hidden] *)")].map(el=>el.id),["prepare-codex","project-loop-button"]);
 assert.equal(doc.querySelectorAll("input:not([hidden] *),select:not([hidden] *),a:not([hidden] *)").length,0);
 assert.equal(doc.getElementById("fix-diagnostics").hidden,true);
 assert.equal(doc.getElementById("project-loop-button").textContent,"Start Auto Run");
 assert.match(doc.body.textContent,/Automatic analysis off/);
 vm.runInNewContext(panelSource,{document:doc,setInterval(){},clearInterval(){},chrome:{runtime:{sendMessage:async()=>({ok:true,allowed:true,enabled:true,running:false,status:"Waiting for coding activity."})},tabs:{query:async()=>[{id:9,url:"https://chatgpt.com/c/test"}],onActivated:{addListener(){}},onUpdated:{addListener(){}}}}});
 await tick();assert.equal(doc.getElementById("prepare-codex").disabled,false);
 assert.equal(doc.getElementById("codex-status").textContent,"Waiting for coding activity.");
 }finally{dom.window.close();}
});

test("website audit appears on eligible public pages, not ChatGPT",async()=>{
 const dom=new JSDOM(markup);
 try{
 const doc=dom.window.document;
 assert.equal(doc.getElementById("active-audit-section").hidden,true);
 vm.runInNewContext(panelSource,{URL,document:doc,setInterval(){},clearInterval(){},chrome:{runtime:{sendMessage:async()=>({ok:true,allowed:false,running:false,status:"Open a ChatGPT conversation."})},tabs:{query:async()=>[{id:9,url:"https://example.com/"}],onActivated:{addListener(){}},onUpdated:{addListener(){}}}}});
 await tick();
 assert.equal(doc.getElementById("active-audit-section").hidden,false);
 assert.equal(doc.getElementById("active-audit-preview"),null);
 assert.equal(doc.getElementById("active-audit-send"),null);
 assert.equal(doc.getElementById("prepare-codex").disabled,true);
 }finally{dom.window.close();}
});

test("ungranted active tab allows site-specific permission request without a null until error",async()=>{
 const dom=new JSDOM(markup);
 try{
 const doc=dom.window.document;
 vm.runInNewContext(panelSource,{URL,document:doc,setInterval(){},clearInterval(){},chrome:{runtime:{sendMessage:async()=>({ok:true,allowed:false,running:false,status:"Open a ChatGPT conversation."})},tabs:{query:async()=>[{id:9}],onActivated:{addListener(){}},onUpdated:{addListener(){}}}}});
 await tick();
 assert.equal(doc.getElementById("active-audit-section").hidden,false);
 assert.equal(doc.getElementById("active-audit-access-hint").hidden,false);
 assert.equal(doc.getElementById("active-audit-capture").disabled,false);
 assert.equal(doc.getElementById("codex-status").textContent,"Open a ChatGPT conversation.");
 }finally{dom.window.close();}
});

test("site access is requested only for a selected HTTPS origin",async()=>{
 const dom=new JSDOM(markup);
 try{
 const requests=[];
 const context=vm.createContext({URL,document:dom.window.document,setInterval(){},clearInterval(){},chrome:{permissions:{request:async value=>{requests.push(JSON.parse(JSON.stringify(value)));return true;}},runtime:{sendMessage:async()=>({ok:true,allowed:false,running:false,status:"Open a ChatGPT conversation."})},tabs:{query:async()=>[{id:9}],onActivated:{addListener(){}},onUpdated:{addListener(){}}}}});
 vm.runInContext(panelSource,context);
 await tick();
 assert.equal(context.selectedAuditOrigin("example.com"),"https://example.com");
 assert.equal(context.selectedAuditOrigin("https://example.com/page"),"https://example.com");
 for(const url of ["","http://example.com","https://127.0.0.1/","https://chatgpt.com/","https://example.com/?token=secret","https://user@example.com/"])assert.equal(context.selectedAuditOrigin(url),null);
 assert.equal(requests.length,0);
 assert.equal(await context.requestAuditSiteAccess(context.selectedAuditOrigin("https://example.com/")),true);
 assert.deepEqual(requests,[{origins:["https://example.com/*"]}]);
 }finally{dom.window.close();}
});

test("Codex bridge errors identify old host responses rather than generic failure", () => {
  const start = panel.indexOf("function codexResponseProblem(result) {");
  const end = sharedReport.length;
  assert.ok(start !== -1 && end > start);
  const responseProblem = new Function(
    panel.slice(start, end) + "\nreturn codexResponseProblem;"
  )();
  assert.match(responseProblem({ ok: true }), /installed Windows host may be outdated/);
  assert.match(responseProblem({ ok: true, output: "" }), /empty analysis/);
  assert.match(responseProblem({ ok: false, error: "" }), /rejected the request/);
  assert.match(responseProblem(null), /returned no usable response/);
  assert.match(responseProblem({ status: "old-host" }), /unrecognized response/);
  assert.equal(responseProblem({ ok: false, error: "Codex analysis timed out after 3 minutes." }),
    "Codex analysis timed out after 3 minutes.");
  assert.equal(responseProblem({ ok: true, output: "Observed 2 changed files." }), null);
  const capabilityProblem = new Function(
    panel.slice(start, end) + "\nreturn codexCapabilityProblem;"
  )();
  assert.equal(capabilityProblem({ ok: true, codexAnalyze: true, protocolVersion: 1 }), null);
  assert.match(capabilityProblem({ ok: false }), /native host is outdated/);
  assert.match(capabilityProblem({ ok: true }), /native host is outdated/);
  assert.match(capabilityProblem(null), /did not confirm Codex analysis support/);
  assert.match(capabilityProblem({ ok: true, codexAnalyze: true, protocolVersion: 2 }),
    /native host is outdated/);
});

function oneClickFixture() {
  const repository = "testerinopapa/gentle-control-room", key = repository + "@" + HASH;
  return { ok: true, data: { analysis: { tasks: [], patterns: [], coverage: {}, limitations: [] },
    events: [{ type: "github_commit_ref", repository, commitSha: HASH, discovery: "conversation_scan" }],
    commits: { [key]: { repository, sha: HASH, status: "retrieved", files: [
      { path: "src/feature.ts", status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-old\n+new" }
    ] } } }, snapshot: { messages: [{ role: "user", text: "Fix feature" },
      { role: "assistant", text: "Implemented " + COMMIT }] },
    diagnostics: { discovered: 1, retrieved: 1, sourceFiles: ["src/feature.ts"], unavailable: 0, metadataOnly: 0, omitted: 0 } };
}
async function oneClickPanel({ response = oneClickFixture(), capability = { ok: true, codexAnalyze: true, protocolVersion: 1, actionableReportVersion: 1, historyAnalysisVersion: 1 } } = {}) {
  const h = harness(), dom = new JSDOM(markup), doc = dom.window.document, messages = [];
  const url="https://chatgpt.com/c/test-conversation";
  const native=payload=>{
    messages.push(JSON.parse(JSON.stringify(payload)));
    return payload.type==="codex_capabilities"?capability:{ok:true,output:JSON.stringify({
      version:1,summary:"Reduce rework",limitations:["Runtime unverified"],
      findings:[{id:"F1",kind:"friction",title:"Verification gap",observation:"Patch changed src/feature.ts",hypothesis:"Unknown",impact:"Outcome not established",evidence:[{turn:1},{commit:"testerinopapa/gentle-control-room@"+HASH,path:"src/feature.ts"}]}],
      actions:[{findingId:"F1",kind:"project-rule",priority:"high",title:"Verify edits",destination:"AGENTS.md",content:"Run the relevant test before reporting success.",validation:"Check that the report includes actual test results."}]
    })};
  };
  const history={ok:true,truncated:false,messages:response.snapshot.messages.map((m,i)=>({...m,key:m.role+":"+i})),coverage:{verifiedComplete:true,retrievedComplete:true,historyMode:"all-visible-text",visibleMessages:response.snapshot.messages.length}};
  const worker=vm.createContext({URL,Date,TextEncoder,setTimeout,clearTimeout,crypto:{randomUUID,subtle:webcrypto.subtle},REPOSITORY:/^[a-z0-9-]{1,39}\/[a-z0-9_.-]{1,100}$/i,COMMIT_SHA:/^[a-f0-9]{40}$/i,eligible:u=>u===url,fetchExplicitCommit:async(repository,sha)=>response.data.commits[repository+"@"+sha],fetchCommitVerification:async()=>null,storeAnalyzedReport:async()=>({ok:true,delivery:"accepted"}),
    chrome:{scripting:{executeScript:async arg=>arg.files?[]:[{result:history}]},tabs:{get:async()=>({id:9,url})},storage:{session:{get:async()=>({})}},runtime:{connectNative(host){
      assert.equal(host,"org.gentlecontrolroom.chatgpt");
      let receive;
      return {onMessage:{addListener(fn){receive=fn;}},onDisconnect:{addListener(){}},postMessage(payload){receive(native(payload));},disconnect(){}};
    }}}});
  vm.runInContext(codexEvidence+"\n"+sharedReport+"\n"+autoSource,worker);
  const runner=vm.runInContext("runFullHistoryAnalysis",worker);
  vm.runInNewContext(codexEvidence+"\n"+panel,{
    document:doc,Option:dom.window.Option,Date,TextEncoder,setInterval(){},clearInterval(){},
    chrome:{runtime:{sendMessage:async message=>message.type==="runCodexAnalysis"?runner(message.tabId,message.url).catch(e=>({ok:false,error:e.message})):message.type==="getAutoAnalyze"?{ok:true,allowed:true,enabled:false}:h.send(message)},
      storage:{local:{async get(){return {};},async set(){throw Error("Isolated output must not write history");}}},
      tabs:{query:async()=>[{id:9,url}],onActivated:{addListener(){}},onUpdated:{addListener(){}}}}
  });
  for(let i=0;i<8;i++)await tick();
  return {dom,doc,messages,click:async()=>{doc.getElementById("prepare-codex").click();const deadline=Date.now()+5000;while(doc.getElementById("prepare-codex").textContent==="Analyzing…"&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));for(let i=0;i<8;i++)await tick();}};
}
test("single click validates real linked patches and calls Codex without separate approval controls", async () => {
  const p = await oneClickPanel();
  try {
    assert.equal(p.messages.length, 0);
    assert.equal(p.doc.getElementById("codex-approval"), null);
    assert.equal(p.doc.getElementById("test-codex"), null);
    await p.click();
    assert.equal(p.messages.length, 2);
    assert.equal(p.messages[0].type, "codex_capabilities");
    assert.equal(p.messages[1].type, "codex_analyze");
    assert.equal(p.messages[1].approved, true);
    assert.ok(p.messages[1].evidence.includes("src/feature.ts"));
    assert.match(p.doc.getElementById("codex-status").textContent,/Analysis complete/);
    assert.deepEqual([...p.doc.querySelectorAll("button:not([hidden] *)")].map(b=>b.id),["prepare-codex","project-loop-button"]);
  } finally { p.dom.window.close(); }
});
test("actionable report rejects fabricated evidence and malformed drafts", () => {
  const start = panel.indexOf("function formatActionableReport(");
  const end = sharedReport.length;
  const format = new Function(panel.slice(start, end) + "\nreturn formatActionableReport;")();
  const payload = { conversationCorrelation: { requests: [{ turn: 1 }] }, commits: {} };
  const good = { version: 1, summary: "Review", limitations: ["Limited evidence"],
    findings: [{ id: "F1", kind: "friction", title: "Gap", observation: "Request repeated",
      hypothesis: "Unknown", impact: "Rework", evidence: [{ turn: 1 }] }],
    actions: [{ findingId: "F1", kind: "prompt", priority: "high", title: "Clarify",
      destination: "Next prompt", content: "Specify the intended test.", validation: "Check the result." }] };
  assert.match(format(JSON.stringify(good), payload).text, /Specify the intended test/);
  assert.throws(() => format("not JSON", payload), /structured improvement report/);
  good.findings[0].evidence = [{ turn: 999 }];
  assert.throws(() => format(JSON.stringify(good), payload), /failed validation/);
  good.findings[0].evidence = [{ turn: 1 }];
  good.actions[0].findingId = "missing";
  assert.throws(() => format(JSON.stringify(good), payload), /failed validation/);
});
test("actionable report rejects commit references and files in the wrong commit", () => {
  const start = panel.indexOf("function formatActionableReport(");
  const end = sharedReport.length;
  const format = new Function(panel.slice(start, end) + "\nreturn formatActionableReport;")();
  const payload = { commits: { "fixture/repo@a": { files: [{ path: "src/a.js" }] },
    "fixture/repo@b": { files: [{ path: "src/b.js" }] } } };
  const report = { version: 1, summary: "Fixture", limitations: [], actions: [],
    findings: [{ id: "F1", kind: "win", title: "Fixture", observation: "Fixture", hypothesis: "Unknown",
      impact: "Fixture", evidence: [{ commit: "fixture/repo@a", path: "src/a.js" }] }] };
  const check = () => format(JSON.stringify(report), payload);
  assert.doesNotThrow(check);
  report.findings[0].evidence[0].commit = "fixture/repo@missing";
  assert.throws(check, /failed validation/);
  report.findings[0].evidence[0] = { commit: "fixture/repo@a", path: "src/b.js" };
  assert.throws(check, /failed validation/);
});
test("old compatible host without actionable output support is not sent evidence", async () => {
  const p = await oneClickPanel({ capability: { ok: true, codexAnalyze: true, protocolVersion: 1 } });
  try {
    await p.click();
    assert.deepEqual(p.messages, [{ type: "codex_capabilities", version: 1 }]);
    assert.match(p.doc.getElementById("codex-status").textContent, /enable full-history analysis/);
  } finally { p.dom.window.close(); }
});
test("single click does not submit evidence when history has no assistant commit link", async () => {
  const response = oneClickFixture();
  response.snapshot.messages[1].text = "Done.";
  const p = await oneClickPanel({ response });
  try {
    await p.click();
    assert.deepEqual(p.messages, [{ type: "codex_capabilities", version: 1 }]);
    assert.match(p.doc.getElementById("codex-status").textContent, /No explicit assistant commit links/);
  } finally { p.dom.window.close(); }
});
test("single click refuses to send text without retrieved assistant-linked source patches", async () => {
  const response=oneClickFixture();
  response.data.commits={};
  const p=await oneClickPanel({response});
  try{
    await p.click();
    assert.deepEqual(p.messages,[{type:"codex_capabilities",version:1}]);
    assert.match(p.doc.getElementById("codex-status").textContent,/no retrieved source patch linked to an assistant reply/i);
  }finally{p.dom.window.close();}
});
test("legacy native host rejection never receives coding evidence", async () => {
  const p = await oneClickPanel({ capability: { ok: false } });
  try {
    await p.click();
    assert.deepEqual(p.messages, [{ type: "codex_capabilities", version: 1 }]);
    assert.match(p.doc.getElementById("codex-status").textContent, /Updating the Edge extension does not update the native host/);
  } finally { p.dom.window.close(); }
});

test("backend evidence patterns remain available after sidebar simplification",async()=>{
 const h=harness();h.local.set("gcrEvidenceV1",patchEvidence());
 const state=await h.send({type:"getState",tabId:9});
 assert.ok(state.patterns.some(p=>p.type==="error_handling_additions"));
});

test('patch patterns exclude unattributed evidence and the same SHA mirrored across repositories', () => {
  const unattributed = patchEvidence();
  unattributed.events.at(-1).attribution.state = 'unattributed';
  assert.equal(codePatterns(unattributed).length, 0);
  const mirrored = patchEvidence();
  const references = mirrored.events.filter(e => e.type === 'github_commit_ref');
  const oldKey = Object.keys(mirrored.commits)[1];
  const commit = mirrored.commits[oldKey];
  delete mirrored.commits[oldKey];
  references[1].repository = commit.repository = 'example/fork';
  references[1].commitSha = commit.sha = references[0].commitSha;
  mirrored.commits[commit.repository + '@' + commit.sha] = commit;
  assert.equal(codePatterns(mirrored).length, 0);
});


test("commit patches and recurring patterns survive recording Stop and Start", async () => {
  const otherSha = "a".repeat(40);
  const repository = "testerinopapa/gentle-control-room";
  const h = harness(undefined, null, async url => ({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: url.split("/").at(-1),
      files: [{ filename: "src/persistent.ts", status: "modified",
        additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+export const persisted = true;" }]
    })
  }));

  await enable(h);
  const firstSession = (await h.send({ type: "getState", tabId: 9 })).active;
  assert.equal(firstSession, true);
  assert.equal((await h.send({ type: "requestBoundary",
    requestId: "m-persist-1", confidence: "supported" }, origin)).ok, true);
  assert.equal((await h.send({ type: "assistantBoundary",
    responseId: "m-persist-2", requestId: "m-persist-1" }, origin)).ok, true);
  assert.equal((await h.send({ type: "githubCommitReferences",
    responseId: "m-persist-2", links: [
      { repository, sha: HASH, historical: false }
    ] }, origin)).accepted[0], true);

  await waitForStoredCommit(h, repository + "@" + HASH);
  const before = await exported(h);
  assert.equal(before.commits[repository + "@" + HASH].status, "retrieved");
  assert.equal(before.analysis.tasks.length, 1);
  assert.equal(before.analysis.patterns.filter(p => p.basis === "captured_patch_changes").length, 0);

  assert.equal((await h.send({ type: "stop", tabId: 9 })).ok, true);
  const stopped = await exported(h);
  assert.equal(stopped.commits[repository + "@" + HASH].status, "retrieved",
    "Stop must not delete previously retrieved patches");

  await enable(h);
  const restarted = await exported(h);
  assert.equal(restarted.commits[repository + "@" + HASH].status, "retrieved",
    "Start must not reset persistent evidence");
  assert.equal(restarted.events.filter(e => e.type === "session_started").length, 2);

  assert.equal((await h.send({ type: "requestBoundary",
    requestId: "m-persist-3", confidence: "supported" }, origin)).ok, true);
  assert.equal((await h.send({ type: "assistantBoundary",
    responseId: "m-persist-4", requestId: "m-persist-3" }, origin)).ok, true);
  assert.equal((await h.send({ type: "githubCommitReferences",
    responseId: "m-persist-4", links: [
      { repository, sha: otherSha, historical: false }
    ] }, origin)).accepted[0], true);

  await waitForStoredCommit(h, repository + "@" + otherSha);
  const after = await exported(h);
  assert.equal(Object.keys(after.commits).length, 2);
  assert.equal(h.requests.length, 2);
  assert.equal(after.analysis.tasks.length, 2);
  assert.equal(after.analysis.coverage.episodesWithActualDiffPatches, 2);
  const sameFile = after.analysis.patterns.find(
    p => p.type === "same_file_in_distinct_commits" &&
      p.basis === "captured_patch_changes");
  assert.ok(sameFile, "cross-session edits to the same source file should be detected");
  assert.equal(sameFile.distinctTasks, 2);
  assert.equal(sameFile.distinctCommits, 2);
  assert.deepEqual(Array.from(sameFile.supportingCommitRefs).sort(),
    [repository + "@" + HASH, repository + "@" + otherSha].sort());
});


test("switching conversations keeps previously collected patches available", async () => {
  const repository = "testerinopapa/gentle-control-room";
  const nextSha = "b".repeat(40);
  const h = harness("https://chatgpt.com/c/first-conversation", null, async url => ({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: url.split("/").at(-1),
      files: [{ filename: "src/session-evidence.ts", status: "modified",
        additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+export const retained = true;" }]
    })
  }));

  await enable(h);
  assert.equal((await h.send({
    type: "githubCommitReference", repository, sha: HASH
  }, origin)).ok, true);
  await waitForStoredCommit(h, repository + "@" + HASH);
  const original = await exported(h);
  assert.equal(original.commits[repository + "@" + HASH].status, "retrieved");

  h.navigate("https://chatgpt.com/c/second-conversation");
  for (let i = 0; i < 12; i++) await tick();
  assert.equal((await h.send({ type: "getState", tabId: 9 })).active, false);
  const navigated = await exported(h);
  assert.equal(navigated.commits[repository + "@" + HASH].status, "retrieved",
    "Changing conversations must stop recording without clearing local evidence");

  await enable(h);
  assert.equal((await h.send({
    type: "githubCommitReference", repository, sha: nextSha
  }, origin)).ok, true);
  await waitForStoredCommit(h, repository + "@" + nextSha);
  const after = await exported(h);
  assert.equal(after.events.filter(event => event.type === "session_started").length, 2);
  assert.equal(after.commits[repository + "@" + HASH].status, "retrieved");
  assert.equal(after.commits[repository + "@" + nextSha].status, "retrieved");
  assert.equal(h.requests.length, 2);
});


test("accessible ChatGPT link controls capture two commits without HTML anchors", async () => {
  const second = "f".repeat(40);
  const repository = "testerinopapa/gentle-control-room";
  const next = "https://github.com/" + repository + "/commit/" + second;
  const h = harness(undefined, null, async url => ({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: url.split("/").at(-1),
      files: [{ filename: "src/accessible-link.ts", status: "modified",
        additions: 1, deletions: 0,
        patch: "@@ -0,0 +1 @@" + "\\n+export const linked = true;" }]
    })
  }));
  await enable(h);
  const d = domHarness(h); await d.enable();
  await d.change(userTurn("aria-u", "Implement two changes"));
  await d.change(assistantTurn("aria-a",
    '<span role="link" aria-label="Open commit: ' + COMMIT + '">First</span>' +
    '<button data-clipboard-text="Copy commit ' + next + '">Second</button>' +
    '<div title="https://github.com/example/ignored/commit/' + "e".repeat(40) +
    '">Unrelated</div>'));

  const captured = await exported(h);
  const refs = captured.events.filter(e => e.type === "github_commit_ref" &&
    e.attribution?.state === "automatic");
  assert.deepEqual(Array.from(refs, e => e.commitSha).sort(), [HASH, second].sort());
  assert.equal(captured.analysis.tasks.length, 1);
  assert.equal(captured.analysis.tasks[0].responseMetadata.observedCommitLinks, 2);
  assert.equal(captured.analysis.tasks[0].commitReferences.length, 2);
  assert.equal(captured.analysis.captureDiagnostics.linkDelivery.responsesWithPartialCommitReferences, 0);
  assert.equal(h.requests.length, 2);
  assert.ok(!JSON.stringify(captured).includes("Open commit: "),
    "accessible descriptions must not be exported verbatim");
});


test("late link metadata updates capture two commits without reloading the page", async () => {
  const second = "a".repeat(40);
  const repository = "testerinopapa/gentle-control-room";
  const secondUrl = "https://github.com/" + repository + "/commit/" + second;
  const h = harness(undefined, null, async url => ({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: url.split("/").at(-1),
      files: [{ filename: "src/late-link.ts", status: "modified",
        additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+export const captured = true;" }]
    })
  }));
  await enable(h);
  const d = domHarness(h);
  await d.enable();

  const attrs = d.observerOptions().attributeFilter;
  for (const name of ["href", "data-href", "data-url", "data-clipboard-text", "aria-label", "title"])
    assert.ok(attrs.includes(name), "content observer must watch " + name);

  await d.change(userTurn("attribute-u", "Implement two changes"));
  await d.change(assistantTurn("attribute-a",
    '<span role="link" aria-label="Commit link pending">First</span>' +
    '<button data-clipboard-text="Pending">Second</button>'));
  assert.equal((await exported(h)).analysis.tasks[0].commitReferences.length, 0);

  // Commit destinations appear ONLY through late attribute updates; no
  // child-list, text, or href mutation occurs.
  d.root.querySelector('[role="link"]').setAttribute("aria-label", "View " + COMMIT);
  d.root.querySelector("button").setAttribute("data-clipboard-text", "Copy " + secondUrl);
  await d.mutate();

  const captured = await exported(h);
  const refs = captured.events.filter(e => e.type === "github_commit_ref" &&
    e.attribution?.state === "automatic");
  assert.deepEqual(Array.from(refs, e => e.commitSha).sort(), [HASH, second].sort());
  assert.equal(captured.analysis.tasks[0].commitReferences.length, 2);
  assert.equal(captured.analysis.tasks[0].responseMetadata.observedCommitLinks, 2);
  assert.equal(captured.analysis.captureDiagnostics.linkDelivery.responsesWithPartialCommitReferences, 0);
  await waitForStoredCommit(h, repository + "@" + HASH);
  await waitForStoredCommit(h, repository + "@" + second);
  assert.equal((await exported(h)).analysis.captureDiagnostics.retrieval.withTextPatches, 2);
  await d.mutate();
  assert.equal((await exported(h)).events.filter(e => e.type === "github_commit_ref" &&
    e.attribution?.state === "automatic").length, 2,
    "repeat metadata updates must not duplicate commit references");
});


test("assistant DOM replacement retains previously seen commit links in the same task", async () => {
  const repository = "testerinopapa/gentle-control-room";
  const secondSha = "b".repeat(40);
  const secondUrl = "https://github.com/" + repository + "/commit/" + secondSha;
  const h = harness(undefined, null, async url => ({
    ok: true, status: 200, headers: { get() { return null; } },
    text: async () => JSON.stringify({
      sha: url.split("/").at(-1),
      files: [{ filename: "src/response-rerender.ts", status: "modified",
        additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\\n+export const captured = true;" }]
    })
  }));
  await enable(h);
  const d = domHarness(h);
  await d.enable();
  await d.change(userTurn("replacement-u", "Implement a fix and a test"));
  await d.change(assistantTurn("replacement-a", '<a href="' + COMMIT + '">Fix</a>'));

  // ChatGPT replaces the entire assistant DOM node during streaming. The
  // second render exposes only the new link, not the old one.
  d.root.lastElementChild.outerHTML = assistantTurn("replacement-a",
    '<a href="' + secondUrl + '">Test</a>');
  await d.mutate();

  await waitForStoredCommit(h, repository + "@" + HASH);
  await waitForStoredCommit(h, repository + "@" + secondSha);
  const data = await exported(h);
  const refs = data.events.filter(e => e.type === "github_commit_ref" &&
    e.attribution?.state === "automatic");
  assert.deepEqual(Array.from(refs, e => e.commitSha).sort(), [HASH, secondSha].sort());
  assert.equal(data.analysis.tasks.length, 1);
  assert.equal(data.analysis.tasks[0].commitReferences.length, 2);
  assert.equal(data.analysis.tasks[0].responseMetadata.observedCommitLinks, 2);
  assert.equal(data.analysis.captureDiagnostics.linkDelivery.responsesWithPartialCommitReferences, 0);
  assert.equal(data.analysis.captureDiagnostics.retrieval.withTextPatches, 2);
  await d.mutate();
  assert.equal((await exported(h)).events.filter(e => e.type === "github_commit_ref" &&
    e.attribution?.state === "automatic").length, 2,
    "a repeated scan must not duplicate the commits");
});

test("a failed GitHub commit fetch retries on the same approved reference", async () => {
  let attempt = 0;
  const h = harness(undefined, null, async () => {
    attempt++;
    if (attempt === 1) return { ok: false, status: 403 };
    return { ok: true, status: 200, headers: { get: () => null },
      text: async () => JSON.stringify({ sha: HASH, files: [
        { filename: "src/retry.ts", status: "modified", additions: 1, deletions: 0,
          patch: "@@ -1 +1 @@\\n-old\\n+new" }
      ] }) };
  });
  await enable(h);
  const request = { type: "importCommitUrl", tabId: 9, url: COMMIT };
  assert.equal((await h.send(request)).ok, true);
  const key = "testerinopapa/gentle-control-room@" + HASH;
  assert.equal((await exported(h)).commits[key].status, "unavailable");
  const retried = await h.send(request);
  assert.equal(retried.ok, true);
  assert.equal(retried.duplicate, true);
  assert.equal((await exported(h)).commits[key].status, "retrieved");
  assert.equal(h.requests.length, 2);
  assert.equal((await exported(h)).events.filter(e => e.type === "github_commit_ref").length, 1);
});

test("cached repo history can re-fetch a failed patch without repeating discovery", async () => {
  let patchCount = 0;
  const h = harness(undefined, null, async url => {
    if (url.endsWith("commits?per_page=3"))
      return { ok: true, headers: { get: () => null },
        text: async () => JSON.stringify([{ sha: HASH }]) };
    patchCount++;
    if (patchCount === 1) return { ok: false, status: 403 };
    return { ok: true, headers: { get: () => null },
      text: async () => JSON.stringify({ sha: HASH, files: [
        { filename: "src/cached.ts", status: "modified", additions: 1, deletions: 0,
          patch: "@@ -1 +1 @@\\n-before\\n+after" }
      ] }) };
  }, { ok: true, renderedCount: 1, messages: [
    { role: "assistant", text: "Repository: example/repo" }
  ] });
  await enable(h);
  await h.send({ type: "captureBrowserConversation", tabId: 9 });
  const key = "example/repo@" + HASH;
  assert.equal((await exported(h)).commits[key].status, "unavailable");
  await h.send({ type: "captureBrowserConversation", tabId: 9 });
  assert.equal((await exported(h)).commits[key].status, "retrieved");
  assert.equal(h.requests.filter(r => r.requested.endsWith("commits?per_page=3")).length, 1);
  assert.equal(h.requests.filter(r => r.requested.includes("/commits/" + HASH)).length, 2);
});

test("old saved chat text recovers repository and commit identity without fresh DOM data", async () => {
  const h = harness();
  await enable(h);
  const session = [...h.sessions.values()].find(value => value?.id);
  h.local.set("gcrBrowserConversationV1", { version: 1, snapshots: [{
    sessionId: session.id, capturedAt: new Date().toISOString(),
    messages: [
      { role: "user", text: "Please inspect repo: Testerinopapa/gentle-control-room" },
      { role: "assistant", text: "Commit github.com/Testerinopapa/gentle-control-room/commit/" + HASH },
      { role: "user", text: "Do not trust https://evilgithub.com/fake/repo/commit/" + HASH }
    ]
  }] });
  const result = await h.send({ type: "getBrowserConversation", tabId: 9 });
  assert.equal(result.ok, true);
  assert.ok(result.snapshot.messages[0].github.repositories.includes(
    "testerinopapa/gentle-control-room"));
  assert.equal(result.snapshot.messages[1].github.commits[0].sha, HASH);
  assert.equal(result.snapshot.messages[2].github, undefined,
    "a lookalike hostname must not produce an inferred public GitHub commit");
});

test("saved conversations are never returned for unrelated browser tabs", async () => {
  const h = harness(undefined, null, null, { ok: true, renderedCount: 1,
    messages: [{ role: "user", text: "Fix code on the first tab" }] });
  await enable(h);
  await h.send({ type: "captureBrowserConversation", tabId: 9 });
  assert.ok((await h.send({ type: "getBrowserConversation", tabId: 9 })).snapshot);
  h.navigate("https://example.com/");
  const result = await h.send({ type: "getBrowserConversation", tabId: 9 });
  assert.equal(result.ok, true);
  assert.equal(result.snapshot, null);
  const state = await h.send({ type: "getState", tabId: 9 });
  assert.equal(state.browserConversation, null);
});

test("CodeAnalyzer export excludes raw evidence and draft code and validates task refs",()=>{
 const start=panel.indexOf("function formatActionableReport(");
 const end=sharedReport.length;
 const {format,build}=new Function(panel.slice(start,end)+"\nreturn {format:formatActionableReport,build:buildCodeAnalyzerReport};")();
 const payload={conversationCorrelation:{requests:[{turn:1}]},commits:{}};
 const report={version:1,summary:"Review",limitations:[],tasks:[{id:"T1",title:"Fix",objective:"Resolve issue",implementation:"Reported patch",status:"reported-delivered",verification:"Unknown",practices:["Testing"],blocker:"None recorded",evidence:[{turn:1}]}],findings:[{id:"F1",kind:"friction",title:"Gap",observation:"Unknown test",hypothesis:"Unknown",impact:"Uncertain",evidence:[{turn:1}]}],actions:[{findingId:"F1",kind:"test",priority:"high",title:"Check",destination:"test.js",content:"SECRET_DRAFT_CODE",validation:"Run test"}]};
 const raw=build(format(JSON.stringify(report),payload).report,new Date("2026-11-27T00:00:00Z"));
 assert.equal(JSON.parse(raw).tasks[0].status,"reported-delivered");assert.ok(!raw.includes("SECRET_DRAFT_CODE"));
 report.tasks[0].evidence=[{turn:999}];assert.throws(()=>format(JSON.stringify(report),payload),/failed validation/);
});


test("fixed-origin report storage rejects other origins and exposes latest session report",async()=>{
 const start=background.indexOf("const CODEANALYZER_ORIGIN =");
 const end=background.indexOf("chrome.runtime.onMessage.addListener",start);
 const storage=new Map(),origin="https://id-preview--61bac7b4-3733-42bd-b6db-4b02173d15f2.lovable.app";
 const session=new Map();
 const chrome={runtime:{getURL:p=>"chrome-extension://test/"+p},storage:{local:{get:async k=>({[k]:storage.get(k)}),set:async obj=>{for(const [k,v] of Object.entries(obj))storage.set(k,v)},remove:async k=>storage.delete(k)},session:{remove:async k=>session.delete(k)}}};
 const sync=new Function("chrome","crypto","TextEncoder",background.slice(start,end)+"\nreturn codeAnalyzerSync;")(chrome,{randomUUID},TextEncoder);
 const raw=JSON.stringify({schema:"codeanalyzer.work-report.v1",source:"gentle-control-room",tasks:[],findings:[],recommendations:[]});
 const panel={url:"chrome-extension://test/sidepanel.html"};
 assert.equal((await sync({type:"codeAnalyzerStoreLatest",raw},panel)).ok,true);
 assert.equal((await sync({type:"codeAnalyzerReadLatest"},{tab:{},frameId:0,url:"https://unrelated.example"})).ok,false);
 assert.equal((await sync({type:"codeAnalyzerReadLatest"},{tab:{},frameId:1,url:origin})).ok,false);
 const read=await sync({type:"codeAnalyzerReadLatest"},{tab:{},frameId:0,url:origin+"/dashboard"});
 assert.equal(read.report.raw,raw);
 assert.equal(storage.get("gcrCodeAnalyzerLatestV1").raw,raw);
 assert.equal(session.size,0,"report must not rely on session storage");
 const restarted=new Function("chrome","crypto","TextEncoder",background.slice(start,end)+"\nreturn codeAnalyzerSync;")(chrome,{randomUUID},TextEncoder);
 assert.equal((await restarted({type:"codeAnalyzerReadLatest"},{tab:{},frameId:0,url:origin+"/dashboard"})).report.raw,raw);
 await sync({type:"codeAnalyzerClearLatest"},panel);
 assert.equal(storage.has("gcrCodeAnalyzerLatestV1"),false);
 assert.equal((await sync({type:"codeAnalyzerReadLatest"},{tab:{},frameId:0,url:origin+"/dashboard"})).report,null);
});

test("reconcile separates three code changes, ignores unlinked setup task and preserves uncertainty",()=>{
 const start=panel.indexOf("function reconcileCodeChangeUnits("),end=panel.indexOf("function buildCodeAnalyzerReport(",start);
 const reconcile=new Function(panel.slice(start,end)+"\nreturn reconcileCodeChangeUnits;")();
 const units=[1,2,3].map(i=>({commit:"repo/test@"+String(i).repeat(40),turns:[1],title:"Change "+i,files:["src/test.js"]}));
 const report={limitations:[],tasks:[{id:"T1",title:"Combined changes",objective:"Three changes",implementation:"Combined",status:"reported-delivered",verification:"Unknown",practices:[],blocker:"None",evidence:[{turn:1},...units.map(u=>({commit:u.commit,path:u.files[0]}))]},{id:"T2",title:"PowerShell setup",objective:"Setup",implementation:"Proposed",status:"blocked",verification:"Unknown",practices:[],blocker:"Directory",evidence:[{turn:3}]}]};
 const out=reconcile(report,{codeChangeUnits:units});
 assert.equal(out.tasks.length,3);assert.ok(out.tasks.every((t,i)=>t.title===units[i].title&&t.status==="unknown"&&t.evidence[0].turn===1&&t.evidence[1].commit===units[i].commit));
 assert.ok(out.limitations.some(s=>s.includes("not independent user goals")));
 assert.equal(report.tasks.length,2);
});

test("report export attaches API verification only for cited commits",()=>{
 const start=panel.indexOf("function attachGitHubVerification("),end=sharedReport.length;
 const {attach,build}=new Function("TextEncoder",panel.slice(start,end)+"\nreturn {attach:attachGitHubVerification,build:buildCodeAnalyzerReport};")(TextEncoder);
 const key="owner/repo@"+"a".repeat(40),other="owner/repo@"+"b".repeat(40);
 const report={summary:"Review",tasks:[{id:"T1",title:"Change",objective:"Fix",implementation:"Patch",status:"unknown",verification:"Unknown",practices:[],blocker:"None",evidence:[{commit:key,path:"src/test.js"}]}],findings:[],actions:[],limitations:[]};
 const records=[{commit:key,checkedAt:"2026-11-28T00:00:00.000Z",actionsLookup:"complete",pullsLookup:"unavailable",runs:[{id:1,name:"Build",status:"completed",conclusion:"failure"}],pulls:[]},{commit:other}];
 const out=JSON.parse(build(attach(report,records),new Date("2026-11-28T00:00:00Z")));assert.equal(out.githubVerification.length,1);assert.equal(out.githubVerification[0].runs[0].conclusion,"failure");assert.equal(out.tasks[0].status,"unknown");
});

test("dashboard content script pulls a stored report and acknowledges only accepted schema delivery",async()=>{
 const source=readFileSync(new URL("../extension/codeanalyzer-sync.js",import.meta.url),"utf8");
 const origin="https://id-preview--61bac7b4-3733-42bd-b6db-4b02173d15f2.lovable.app",id="00000000-0000-4000-8000-000000000001";
 const dom=new JSDOM('<div data-codeanalyzer-import="v1" data-codeanalyzer-ready="v1"></div>',{url:origin+"/dashboard"});
 const marker=dom.window.document.querySelector("div"),posts=[];
 let report={id,raw:JSON.stringify({schema:"codeanalyzer.work-report.v1"})},reject=false;
 const window={addEventListener(){},postMessage(message,destination){assert.equal(destination,origin);posts.push(message);marker.setAttribute(reject?"data-codeanalyzer-rejected":"data-codeanalyzer-ack",message.requestId);}};
 window.top=window;
 const ctx=vm.createContext({window,location:{origin},document:dom.window.document,chrome:{runtime:{sendMessage:async()=>({ok:true,report})}},TextEncoder,setTimeout,clearTimeout,setInterval:()=>1});
 vm.runInContext(source,ctx);
 const result=await ctx.GcrCodeAnalyzerSync.sync();assert.equal(result.status,"accepted");assert.equal(result.id,id);
 vm.runInContext(source,ctx);await ctx.GcrCodeAnalyzerSync.sync();assert.equal(posts.length,1,"duplicate injection cannot repost acknowledged reports");
 reject=true;report={...report,id:"00000000-0000-4000-8000-000000000002"};
 assert.equal((await ctx.GcrCodeAnalyzerSync.sync()).status,"rejected");
 dom.window.close();
});


test("Analyze uses the normal scanner's 35 percent viewport step and 1600/650ms settling", async () => {
  const dom = new JSDOM('<div data-message-author-role="assistant" data-message-id="a1">A rendered reply.</div>', { url: "https://chatgpt.com/c/scan-speed" });
  const document = dom.window.document, positions = [], waits = [];
  let top = 700;
  const scrolling = { clientHeight: 1000, scrollHeight: 3000, get scrollTop() { return top; }, set scrollTop(value) { top = value; positions.push(value); } };
  Object.defineProperty(document, "scrollingElement", { value: scrolling });
  const ctx = vm.createContext({ document, location: { pathname: "/c/scan-speed" }, Date, setTimeout: (fn, ms) => { waits.push(ms); fn(); } });
  vm.runInContext(liveReader, ctx);
  const result = await ctx.GcrLiveArchiverReader.testRead();
  assert.equal(result.ok, true);
  assert.deepEqual(positions, [350, 0, 700]);
  assert.deepEqual(waits, [1600, 650, 1600, 650]);
  assert.equal(result.coverage.observedWindows, 5);
  assert.equal(top, 700, "restore original position");
  dom.window.close();
});


test("Analyze reinjection replaces an outdated reader instead of retaining the fast scanner", async () => {
  const dom = new JSDOM('<div data-message-author-role="assistant" data-message-id="a1">A rendered reply.</div>', {url:"https://chatgpt.com/c/updated-scan"});
  const doc=dom.window.document,positions=[],waits=[];
  let top=700,oldCalled=false;
  const scrolling={clientHeight:1000,scrollHeight:3000,get scrollTop(){return top;},set scrollTop(v){top=v;positions.push(v);}};
  Object.defineProperty(doc,"scrollingElement",{value:scrolling});
  const oldReader=Object.freeze({testRead(){oldCalled=true;throw Error("obsolete fast scanner");}});
  const ctx=vm.createContext({document:doc,location:{pathname:"/c/updated-scan"},Date,GcrLiveArchiverReader:oldReader,setTimeout:(fn,ms)=>{waits.push(ms);fn();}});
  vm.runInContext(liveReader,ctx);
  const current=ctx.GcrLiveArchiverReader;
  assert.notEqual(current,oldReader);
  assert.equal(current.revision,4);
  vm.runInContext(liveReader,ctx);
  assert.equal(ctx.GcrLiveArchiverReader,current,"same revision retains its instance");
  const result=await current.testRead();
  assert.equal(oldCalled,false);
  assert.equal(result.ok,true);
  assert.equal(result.coverage.readerRevision,4);
  assert.deepEqual(waits,[1600,650,1600,650]);
  assert.deepEqual(positions,[350,0,700]);
  dom.window.close();
});

test("manual restore retries delivery with a fresh receipt but identical saved report",async()=>{
 const start=background.indexOf("const CODEANALYZER_ORIGIN ="),end=background.indexOf("chrome.runtime.onMessage.addListener",start);
 const local=new Map(),session=new Map(),area=map=>({get:async k=>({[k]:map.get(k)}),set:async obj=>{for(const [k,v] of Object.entries(obj))map.set(k,v)},remove:async k=>map.delete(k)});
 const chrome={runtime:{getURL:p=>"chrome-extension://test/"+p},storage:{local:area(local),session:area(session)}};
 const sync=new Function("chrome","crypto","TextEncoder",background.slice(start,end)+"\nreturn codeAnalyzerSync;")(chrome,{randomUUID},TextEncoder);
 const panel={url:"chrome-extension://test/sidepanel.html"},dashboard={tab:{},frameId:0,url:"https://id-preview--61bac7b4-3733-42bd-b6db-4b02173d15f2.lovable.app/dashboard"};
 assert.equal((await sync({type:"codeAnalyzerResendLatest"},panel)).ok,false);
 const raw=JSON.stringify({schema:"codeanalyzer.work-report.v1",source:"gentle-control-room",tasks:[],findings:[],recommendations:[]});
 const saved=await sync({type:"codeAnalyzerStoreLatest",raw},panel);
 assert.equal((await sync({type:"codeAnalyzerResendLatest"},dashboard)).ok,false);
 const resent=await sync({type:"codeAnalyzerResendLatest"},panel);
 assert.equal(resent.ok,true);assert.notEqual(saved.id,resent.id);
 assert.equal((await sync({type:"codeAnalyzerReadLatest"},panel)).report.raw,raw);
 assert.equal((await sync({type:"codeAnalyzerReadLatest"},dashboard)).report.id,resent.id);
 assert.equal((await sync({type:"codeAnalyzerReadLatest"},{url:"chrome-extension://test/other.html"})).ok,false);
});

test("automatic delivery opens the standalone dashboard, waits for readiness and confirms persistence",async()=>{
 const start=background.indexOf("const CODEANALYZER_ORIGIN ="),end=background.indexOf("chrome.runtime.onMessage.addListener",start);
 const origin="https://codeanalyzerboto.lovable.app",url=origin+"/dashboard",local=new Map(),created=[],calls=[],delays=[];
 let ready=false;
 const chrome={runtime:{getURL:p=>"chrome-extension://test/"+p},storage:{local:{get:async k=>({[k]:local.get(k)}),set:async obj=>{for(const [k,v] of Object.entries(obj))local.set(k,v)}}},tabs:{query:async()=>[],create:async options=>{created.push(options);return {id:42,url};},get:async()=>({id:42,url})},scripting:{executeScript:async details=>{
  calls.push(details);
  if(details.files)return [];
  if(details.world==="MAIN"){
   assert.equal(details.args[0],origin);
   assert.equal(JSON.parse(details.args[2]).summary,"Actual analysis");
   return [{result:ready?{status:"accepted",id:details.args[1]}:{status:"not-ready"}}];
  }
  return [{result:{status:"not-ready"}}];
 }}};
 const sync=new Function("chrome","crypto","TextEncoder","setTimeout",background.slice(start,end)+"\nreturn codeAnalyzerSync;")(chrome,{randomUUID},TextEncoder,(fn,ms)=>{delays.push(ms);ready=true;fn();});
 const raw=JSON.stringify({schema:"codeanalyzer.work-report.v1",source:"gentle-control-room",summary:"Actual analysis",tasks:[],findings:[],recommendations:[]});
 const result=await sync({type:"codeAnalyzerStoreLatest",raw},{url:"chrome-extension://test/sidepanel.html"});
 assert.equal(result.delivery,"accepted");
 assert.deepEqual(created,[{url,active:true}]);
 assert.deepEqual(delays,[750]);
 assert.equal(calls.filter(c=>c.world==="MAIN").length,2);
 assert.equal(local.get("gcrCodeAnalyzerLatestV1").raw,raw);
});

test("main-world delivery prefers the direct dashboard receiver",async()=>{
 const start=background.indexOf("const CODEANALYZER_ORIGIN ="),end=background.indexOf("chrome.runtime.onMessage.addListener",start);
 const origin="https://id-preview--61bac7b4-3733-42bd-b6db-4b02173d15f2.lovable.app",url=origin+"/dashboard",local=new Map(),calls=[];
 const dom=new JSDOM('<div data-codeanalyzer-import="v1" data-codeanalyzer-ready="v1"></div>',{url,runScripts:"outside-only"});
 const marker=dom.window.document.querySelector("div");
 const accepted=[];
 dom.window.__codeAnalyzerAcceptReportV1=(raw,id)=>{accepted.push(raw);marker.setAttribute("data-codeanalyzer-ack",id);return {status:"accepted",id};};
 const chrome={runtime:{getURL:p=>"chrome-extension://test/"+p},storage:{local:{get:async k=>({[k]:local.get(k)}),set:async obj=>{for(const [k,v] of Object.entries(obj))local.set(k,v)}}},tabs:{query:async()=>[{id:42,url}],get:async()=>({id:42,url})},scripting:{executeScript:async details=>{
  calls.push(details.world||"ISOLATED");
  assert.equal(details.world,"MAIN");
  const result=await dom.window.eval("("+details.func.toString()+")")(...details.args);
  return [{result}];
 }}};
 const sync=new Function("chrome","crypto","TextEncoder",background.slice(start,end)+"\nreturn codeAnalyzerSync;")(chrome,{randomUUID},TextEncoder);
 const raw=JSON.stringify({schema:"codeanalyzer.work-report.v1",source:"gentle-control-room",summary:"Direct report",tasks:[],findings:[],recommendations:[]});
 try{const result=await sync({type:"codeAnalyzerStoreLatest",raw},{url:"chrome-extension://test/sidepanel.html"});assert.equal(result.delivery,"accepted");assert.deepEqual(calls,["MAIN"]);assert.deepEqual(accepted,[raw]);}finally{dom.window.close();}
});

test("published and preview dashboard origins are authorized, unrelated domains are rejected",async()=>{
 const start=background.indexOf("const CODEANALYZER_ORIGIN ="),end=background.indexOf("chrome.runtime.onMessage.addListener",start);
 const chrome={runtime:{getURL:p=>"chrome-extension://test/"+p},storage:{local:{get:async()=>({})}}};
 const sync=new Function("chrome",background.slice(start,end)+"\nreturn codeAnalyzerSync;")(chrome);
 for(const origin of ["https://codeanalyzerboto.lovable.app","https://id-preview--61bac7b4-3733-42bd-b6db-4b02173d15f2.lovable.app"]){assert.equal((await sync({type:"codeAnalyzerReadLatest"},{tab:{},frameId:0,url:origin+"/dashboard"})).ok,true);assert.equal((await sync({type:"codeAnalyzerReadLatest"},{tab:{},frameId:1,url:origin+"/dashboard"})).ok,false);}
 assert.equal((await sync({type:"codeAnalyzerReadLatest"},{tab:{},frameId:0,url:"https://unrelated.lovable.app/dashboard"})).ok,false);
});

test("opening a dashboard replays the existing saved report without analysis, focus changes or writes",async()=>{
 const start=background.indexOf("const CODEANALYZER_ORIGIN ="),end=background.indexOf("chrome.runtime.onMessage.addListener",start);
 const origin="https://codeanalyzerboto.lovable.app",url=origin+"/dashboard",id="00000000-0000-4000-8000-000000000001",raw='{"summary":"Saved analysis"}',calls=[];
 const dom=new JSDOM('<div data-codeanalyzer-import="v1" data-codeanalyzer-ready="v1"></div>',{url,runScripts:"outside-only"});
 const marker=dom.window.document.querySelector("div");
 dom.window.__codeAnalyzerAcceptReportV1=(value,receipt)=>{assert.equal(value,raw);marker.setAttribute("data-codeanalyzer-ack",receipt);return {status:"accepted",id:receipt};};
 const chrome={runtime:{getURL:p=>"chrome-extension://test/"+p},storage:{local:{get:async k=>({[k]:{id,raw}}),set:async()=>{throw Error("Replay must not write storage")}}},tabs:{get:async()=>({id:42,url}),create:async()=>{throw Error("Replay must not open tabs")},update:async()=>{throw Error("Replay must not activate tabs")}},scripting:{executeScript:async details=>{
  calls.push(details.target.tabId);assert.equal(details.world,"MAIN");
  return [{result:await dom.window.eval("("+details.func.toString()+")")(...details.args)}];
 }}};
 const sync=new Function("chrome",background.slice(start,end)+"\nreturn codeAnalyzerSync;")(chrome);
 try{
 const msg={type:"codeAnalyzerReplayLatest",requestId:id},sender={tab:{id:42},frameId:0,url};
 assert.equal((await sync(msg,{...sender,url:"https://other.example/dashboard"})).ok,false);
 assert.equal((await sync({...msg,requestId:"old"},sender)).status,"superseded");
 const result=await sync(msg,sender);assert.equal(result.status,"accepted");assert.equal(result.id,id);assert.deepEqual(calls,[42]);
 }finally{dom.window.close();}
});

test("persistent archive upgrades the previous latest, deduplicates and clears explicitly",async()=>{
 const start=background.indexOf("const CODEANALYZER_ORIGIN ="),end=background.indexOf("chrome.runtime.onMessage.addListener",start);
 const local=new Map(),session=new Map(),area=map=>({get:async k=>({[k]:map.get(k)}),set:async obj=>{for(const [k,v] of Object.entries(obj))map.set(k,v)},remove:async k=>map.delete(k)});
 const chrome={runtime:{getURL:p=>"chrome-extension://test/"+p},storage:{local:area(local),session:area(session)}};
 const make=()=>new Function("chrome","crypto","TextEncoder",background.slice(start,end)+"\nreturn codeAnalyzerSync;")(chrome,{randomUUID},TextEncoder);
 const panel={url:"chrome-extension://test/sidepanel.html"};
 const raw=n=>JSON.stringify({schema:"codeanalyzer.work-report.v1",source:"gentle-control-room",summary:"Report "+n,tasks:[],findings:[],recommendations:[]});
 local.set("gcrCodeAnalyzerLatestV1",{id:randomUUID(),raw:raw(0)});
 for(const n of [1,2,2])assert.equal((await make()({type:"codeAnalyzerStoreLatest",raw:raw(n)},panel)).ok,true);
 assert.deepEqual(local.get("gcrCodeAnalyzerArchiveV1").map(e=>e.raw),[raw(2),raw(1),raw(0)]);
 for(let n=3;n<25;n++)await make()({type:"codeAnalyzerStoreLatest",raw:raw(n)},panel);
 assert.equal(local.get("gcrCodeAnalyzerArchiveV1").length,20);
 assert.equal(local.get("gcrCodeAnalyzerArchiveV1")[0].raw,raw(24));
 await make()({type:"codeAnalyzerClearLatest"},panel);
 assert.equal(local.has("gcrCodeAnalyzerArchiveV1"),false);assert.equal(local.has("gcrCodeAnalyzerLatestV1"),false);
});
test("archive replay targets only the requesting authorized tab and preserves newest-first JSON",async()=>{
 const start=background.indexOf("const CODEANALYZER_ORIGIN ="),end=background.indexOf("chrome.runtime.onMessage.addListener",start);
 const url="https://codeanalyzerboto.lovable.app/dashboard",local=new Map(),calls=[];
 const raw=n=>JSON.stringify({schema:"codeanalyzer.work-report.v1",source:"gentle-control-room",summary:"Report "+n,tasks:[],findings:[],recommendations:[]});
 const latest={id:randomUUID(),raw:raw(2)},older={id:randomUUID(),raw:raw(1)};
 local.set("gcrCodeAnalyzerLatestV1",latest);local.set("gcrCodeAnalyzerArchiveV1",[latest,older]);
 const chrome={runtime:{getURL:p=>"chrome-extension://test/"+p},storage:{local:{get:async k=>({[k]:local.get(k)})}},tabs:{get:async()=>({id:42,url})},scripting:{executeScript:async details=>{calls.push(details);return [{result:{status:"accepted",id:latest.id}}]}}};
 const sync=new Function("chrome","TextEncoder",background.slice(start,end)+"\nreturn codeAnalyzerSync;")(chrome,TextEncoder);
 const msg={type:"codeAnalyzerReplayArchive",requestId:latest.id},sender={tab:{id:42},frameId:0,url};
 assert.equal((await sync(msg,{...sender,frameId:1})).ok,false);
 assert.equal((await sync({...msg,requestId:"old"},sender)).status,"superseded");
 assert.equal((await sync(msg,sender)).status,"accepted");
 assert.equal(calls.length,1);assert.deepEqual(calls[0].args,[new URL(url).origin,latest.id,[latest.raw,older.raw]]);
});

test("standalone sidebar renders saved audit without a dashboard",async()=>{
 const dom=new JSDOM(markup);
 try{
 const doc=dom.window.document,report={id:"saved",url:"https://example.com/",createdAt:"2026-12-09T00:00:00Z",summary:"Saved structural findings",observations:[],metrics:{h1:1}};
 vm.runInNewContext(panelSource,{URL,document:doc,setInterval(){},clearInterval(){},chrome:{runtime:{sendMessage:async m=>m.type==="activeAuditReadHistory"?{ok:true,reports:[report]}:{ok:true,allowed:false,running:false,status:"Open a ChatGPT conversation."}},tabs:{query:async()=>[{id:9,url:"https://example.com/"}],onActivated:{addListener(){}},onUpdated:{addListener(){}}}}});
 await tick();
 assert.equal(doc.getElementById("audit-history-section").hidden,false);
 assert.equal(doc.getElementById("audit-report-controls").hidden,false);
 assert.match(doc.getElementById("audit-report").textContent,/Saved structural findings/);
 }finally{dom.window.close();}
});

test("one trusted audit click captures and approves the same snapshot; failures stop submission",async()=>{
 for(const scenario of ["success","denied","capture-failed","tab-changed","untrusted"]){
  const dom=new JSDOM(markup),doc=dom.window.document,messages=[];
  let url="https://example.com/";
  try{
   const ctx=vm.createContext({URL,document:doc,setInterval(){},clearInterval(){},chrome:{permissions:{request:async()=>scenario!=="denied"},tabs:{query:async()=>[{id:9,url}],onActivated:{addListener(){}},onUpdated:{addListener(){}}},runtime:{sendMessage:async m=>{
    if(m.type==="activeAuditPreview"){
     messages.push(JSON.parse(JSON.stringify(m)));
     if(scenario==="tab-changed")url="https://example.com/other";
     return scenario==="capture-failed"?{ok:false,error:"Capture failed."}:{ok:true,id:"single-use-snapshot"};
    }
    if(m.type==="activeAuditAnalyze"){messages.push(JSON.parse(JSON.stringify(m)));return {ok:true,reports:[]};}
    if(m.type==="activeAuditReadHistory")return {ok:true,reports:[]};
    return {ok:true,allowed:false,running:false,status:"Open a ChatGPT conversation."};
   }}}});
   vm.runInContext(panelSource,ctx);await tick();
   assert.equal(doc.getElementById("active-audit-capture").disabled,false);
   assert.equal(doc.getElementById("active-audit-send"),null);
   await ctx.auditCurrentPage({isTrusted:scenario!=="untrusted"});
   if(scenario==="success"){
    assert.equal(messages.length,2);
    assert.deepEqual(messages[1],{type:"activeAuditAnalyze",id:"single-use-snapshot",approved:true,localOnly:true});
    assert.match(doc.getElementById("active-audit-status").textContent,/Audit complete/);
   }else{
    assert.ok(!messages.some(m=>m.type==="activeAuditAnalyze"));
   }
  }finally{dom.window.close();}
 }
});

test("successful analysis saves the exact conversation association, preserves it on resend, and clears it with reports",async()=>{
 const start=background.indexOf("const CODEANALYZER_ORIGIN ="),end=background.indexOf("chrome.runtime.onMessage.addListener",start);
 const local=new Map(),session=new Map(),area=map=>({get:async k=>({[k]:map.get(k)}),set:async obj=>{for(const [k,v] of Object.entries(obj))map.set(k,v)},remove:async k=>map.delete(k)});
 const chrome={runtime:{getURL:p=>"chrome-extension://test/"+p},storage:{local:area(local),session:area(session)}};
 const a="a".repeat(64),b="b".repeat(64);
 const {storeAnalyzedReport,readConversationAnalysis,codeAnalyzerSync}=new Function("chrome","crypto","TextEncoder","REPOSITORY","autoAnalysisKey",sharedReport+"\n"+background.slice(start,end)+"\nreturn {storeAnalyzedReport,readConversationAnalysis,codeAnalyzerSync};")(chrome,{randomUUID},TextEncoder,/^[a-z0-9-]+\/[a-z0-9_.-]+$/i,async url=>url.endsWith("/a")?a:b);
 const raw=summary=>JSON.stringify({schema:"codeanalyzer.work-report.v1",source:"gentle-control-room",summary,tasks:[],findings:[],recommendations:[]});
 const urlA="https://chatgpt.com/c/a",urlB="https://chatgpt.com/c/b";
 const checkpoint={version:1,goal:"Project A",constraints:"Local only",done:"",inProgress:"",blocked:"",decisions:"",nextSteps:"",criticalContext:""};
 const saved=await storeAnalyzedReport(raw("A"),true,async()=>true,{key:a,repositories:["owner/alpha"],projectCheckpoint:checkpoint,capturedAt:"2026-12-13T00:00:00Z"});
 assert.equal((await readConversationAnalysis(urlA)).id,saved.id);
 assert.equal((await readConversationAnalysis(urlA)).projectCheckpoint.goal,"Project A");
 assert.equal(JSON.parse((await readConversationAnalysis(urlA)).raw).projectCheckpoint,undefined);
 assert.equal(await readConversationAnalysis(urlB),null);
 await storeAnalyzedReport(raw("B"),true,async()=>true,{key:b,repositories:["owner/beta"]});
 assert.equal(JSON.parse((await readConversationAnalysis(urlA)).raw).summary,"A");
 assert.equal(JSON.parse((await readConversationAnalysis(urlB)).raw).summary,"B");
 assert.equal((await readConversationAnalysis(urlB)).projectCheckpoint,undefined);
 const panel={url:"chrome-extension://test/sidepanel.html"};
 assert.equal((await codeAnalyzerSync({type:"codeAnalyzerResendLatest"},panel)).ok,true);
 assert.equal((await readConversationAnalysis(urlA)).id,saved.id);
 await codeAnalyzerSync({type:"codeAnalyzerClearLatest"},panel);
 assert.equal(await readConversationAnalysis(urlA),null);
});

test("analysis reader retains assistant commit evidence in mixed paired and standalone layouts",async()=>{
 const href="https://github.com/example/repo/commit/"+HASH;
 const dom=new JSDOM('<div data-turn-key="paired"><div data-content-search-unit-key="paired:user">Fix checkout</div></div><article data-testid="conversation-turn-2" data-turn="assistant"><div data-markdown-text-tone="assistant-message">Checkout fixed. <a href="'+href+'">Changes saved</a></div></article>',{url:"https://chatgpt.com/c/mixed"});
 const doc=dom.window.document,ctx=vm.createContext({document:doc,location:{pathname:"/c/mixed"},Date,setTimeout});
 vm.runInContext(liveReader,ctx);
 for(const result of [ctx.GcrLiveArchiverReader.autoRead(),await ctx.GcrLiveArchiverReader.testRead()]){
  assert.equal(result.ok,true);
  assert.deepEqual(Array.from(result.messages,m=>m.role),["user","assistant"]);
  assert.equal(result.messages[1].github.commits[0].sha,HASH.toLowerCase());
 }
 dom.window.close();
});
test("passive reader reports actual wait reason and never captures an actively generating reply",()=>{
 const dom=new JSDOM('<article data-turn="user">Fix checkout</article>',{url:"https://chatgpt.com/c/reasons"});
 const doc=dom.window.document,ctx=vm.createContext({document:doc,location:{pathname:"/c/reasons"},Date,setTimeout});
 vm.runInContext(liveReader,ctx);
 const read=()=>ctx.GcrLiveArchiverReader.autoRead();
 assert.equal(read().reason,"no-assistant");
 doc.body.innerHTML='<article data-turn="assistant">Checkout fixed.</article><button data-testid="stop-button">Stop</button>';
 doc.querySelector("button").checkVisibility=()=>true;
 assert.equal(read().reason,"generating");
 doc.querySelector("button").remove();
 const scrolling={scrollHeight:2000,clientHeight:500,scrollTop:0};
 Object.defineProperty(doc,"scrollingElement",{value:scrolling});
 assert.equal(read().reason,"scroll-position");
 scrolling.scrollTop=1500;
 assert.equal(read().ok,true);
 doc.body.innerHTML='';
 assert.equal(read().reason,"no-messages");
 dom.window.close();
});
test("reader ignores hidden retained conversations when analyzing visible mixed turns",()=>{
 const dom=new JSDOM('<div data-turn-key="visible"><div data-chatgpt-search-unit-key="visible:user">Fix checkout</div><div data-markdown-text-tone="assistant-message">Checkout fixed.</div></div><div hidden><article data-turn="user">Other conversation</article></div>',{url:"https://chatgpt.com/c/visible"});
 const doc=dom.window.document,ctx=vm.createContext({document:doc,location:{pathname:"/c/visible"},Date,setTimeout});
 vm.runInContext(liveReader,ctx);
 const result=ctx.GcrLiveArchiverReader.autoRead();
 assert.equal(result.ok,true);
 assert.deepEqual(Array.from(result.messages,m=>m.role),["user","assistant"]);
 assert.equal(result.messages[1].text,"Checkout fixed.");
 dom.window.close();
});

test("current automatic status remains visible beside a recent manual result",()=>{
 const start=panelSource.indexOf("function analysisStatus("),end=panelSource.indexOf("\nlet displayedAuditTab",start);
 const status=new Function(panelSource.slice(start,end)+"\nreturn analysisStatus;")();
 const tab={id:9,url:"https://chatgpt.com/c/project"};
 const manual={tabId:9,url:tab.url,text:"Analysis failed: no source patches.",until:61000};
 const result={running:false,status:"New commits detected · waiting for the reply to settle."};
 assert.equal(status(result,tab,manual,1000),result.status+"\nLast manual analysis: "+manual.text);
 assert.equal(status({...result,running:true},tab,manual,1000),"Analysis in progress…\nLast manual analysis: "+manual.text);
 assert.equal(status(result,tab,manual,61000),result.status);
 assert.equal(status(result,{...tab,id:10},manual,1000),result.status);
 assert.equal(status(result,{...tab,url:"https://chatgpt.com/c/other"},manual,1000),result.status);
 assert.equal(status(result,tab,null,1000),result.status);
});

test("Codex CLI failure categories give actionable diagnostics without exposing stderr",()=>{
 const start=sharedReport.indexOf("function codexResponseProblem(result) {");
 const responseProblem=new Function(sharedReport.slice(start)+"\nreturn codexResponseProblem;")();
 const failure={ok:false,error:"Codex exited unsuccessfully.",stderr:"PRIVATE_TOKEN"};
 for(const [errorCode,expected] of [["cli-not-found",/codex --version/],["authentication",/codex login status/],["usage-or-rate-limit",/usage or rate limit/],["cli-exit",/exited unsuccessfully/]]){
  const message=responseProblem({...failure,errorCode});
  assert.match(message,expected);
  assert.ok(!message.includes("PRIVATE_TOKEN"));
 }
 assert.equal(responseProblem({...failure,errorCode:"unknown"}),failure.error);
 assert.equal(responseProblem({ok:true,output:"Valid analysis"}),null);
});

test("audit button sequentially visits only explicitly queued same-origin public pages and stops on redirect",async()=>{
 for(const scenario of ["success","redirect","foreign","private","too-many","stop"]){
  const dom=new JSDOM(markup),doc=dom.window.document,messages=[],visits=[];
  let url="https://example.com/",ctx;
  try{
   ctx=vm.createContext({URL,document:doc,setInterval(){},clearInterval(){},setTimeout,chrome:{permissions:{request:async()=>true},tabs:{query:async()=>[{id:9,url,status:"complete"}],update:async(id,details)=>{
    assert.equal(id,9);visits.push(details.url);url=scenario==="redirect"?"https://other.example/":details.url;return {id,url,status:"complete"};
   },onActivated:{addListener(){}},onUpdated:{addListener(){}}},runtime:{sendMessage:async m=>{
    if(m.type==="activeAuditPreview"){messages.push(JSON.parse(JSON.stringify(m)));return {ok:true,id:"capture-"+messages.length};}
    if(m.type==="activeAuditAnalyze"){messages.push(JSON.parse(JSON.stringify(m)));if(scenario==="stop")await ctx.auditCurrentPage({isTrusted:true});return {ok:true,reports:[]};}
    if(m.type==="activeAuditReadHistory")return {ok:true,reports:[]};
    return {ok:true,allowed:false,running:false,status:""};
   }}}});
   vm.runInContext(panelSource,ctx);await tick();
   doc.getElementById("active-audit-page-queue").value=scenario==="foreign"?"https://other.example/a":scenario==="private"?"https://example.com/account":scenario==="too-many"?Array.from({length:5},(_,i)=>"https://example.com/"+i).join("\n"):"https://example.com/a\nhttps://example.com/b\nhttps://example.com/a";
   await ctx.auditCurrentPage({isTrusted:true});
   const previews=messages.filter(m=>m.type==="activeAuditPreview").map(m=>m.url);
   if(scenario==="success"){
    assert.deepEqual(visits,["https://example.com/a","https://example.com/b"]);
    assert.deepEqual(previews,["https://example.com/","https://example.com/a","https://example.com/b"]);
    assert.match(doc.getElementById("active-audit-status").textContent,/3 of 3/);
   }else if(scenario==="redirect"){
    assert.deepEqual(visits,["https://example.com/a"]);assert.deepEqual(previews,["https://example.com/"]);
    assert.match(doc.getElementById("active-audit-status").textContent,/redirected/);
   }else if(scenario==="stop"){
    assert.deepEqual(visits,[]);assert.deepEqual(previews,["https://example.com/"]);
    assert.match(doc.getElementById("active-audit-status").textContent,/Audit stopped/);
   }else{assert.deepEqual(visits,[]);assert.deepEqual(previews,[]);}
  }finally{dom.window.close();}
 }
});

test("automatic public page discovery uses same-origin anchors and bounded conservative robots rules",()=>{
 const dom=new JSDOM('<a href="/a">A</a><a href="/a">dup</a><a href="/b?token=1">query</a><a href="/c#part">fragment</a><a href="https://other.example/x">external</a><a href="/download" download>download</a><a href="/skip" rel="nofollow">skip</a><a href="/onclick" onclick="return false">control</a><form><a href="/submit">form</a></form><a href="/b">B</a>',{url:"https://example.com/"});
 try{
 const document=dom.window.document;Object.defineProperty(document,"readyState",{value:"complete"});
 const start=panelSource.indexOf("function discoverAuditLinks("),end=panelSource.indexOf("async function readAuditRobots(",start);
 const ctx=vm.createContext({URL,document,location:dom.window.location,window:dom.window});
 vm.runInContext(panelSource.slice(start,end),ctx);
 const r=ctx.discoverAuditLinks("https://example.com/");
 assert.deepEqual(Array.from(r.urls),["https://example.com/a","https://example.com/b"]);
 assert.equal(ctx.discoverAuditLinks("https://example.com/other").status,"unavailable");
 assert.equal(ctx.auditRobotsAllows("User-agent: *\nDisallow: /private*\n","https://example.com/private/data"),false);
 assert.equal(ctx.auditRobotsAllows("User-agent: *\nDisallow: /private$\n","https://example.com/private/other"),true);
 assert.equal(ctx.auditRobotsAllows("User-agent: *\nDisallow: /private\nAllow: /private/public","https://example.com/private/public"),false);
 assert.equal(ctx.auditRobotsAllows("User-agent: *\nCrawl-delay: 5","https://example.com/a"),false);
 assert.equal(ctx.auditRobotsAllows("User-agent: *\nDisallow:","https://example.com/a"),true);
 }finally{dom.window.close();}
});
test("empty page queue discovers eligible links once and audits at most five pages automatically",async()=>{
 for(const scenario of ["success","robots-unavailable","robots-blocked"]){
 const dom=new JSDOM(markup),doc=dom.window.document,visits=[],previews=[],requests=[];
 let url="https://example.com/";
 try{
 const ctx=vm.createContext({URL,document:doc,setInterval(){},clearInterval(){},setTimeout,AbortSignal:{timeout:()=>null},fetch:async (address,options)=>{
  requests.push(address);assert.equal(options.credentials,"omit");assert.equal(options.redirect,"error");
  if(scenario==="robots-unavailable")throw Error("unavailable");
  return {ok:true,status:200,headers:{get:k=>k==="content-type"?"text/plain":null},text:async()=>scenario==="robots-blocked"?"User-agent: *\nDisallow: /":"User-agent: *\nDisallow: /blocked"};
 },chrome:{permissions:{request:async()=>true},scripting:{executeScript:async options=>{
  assert.equal(options.target.tabId,9);assert.equal(options.func.name,"discoverAuditLinks");
  return [{result:{status:"completed",urls:["https://example.com/blocked","https://other.example/a","https://example.com/account","https://example.com/a","https://example.com/a","https://example.com/b","https://example.com/c","https://example.com/d","https://example.com/e"]}}];
 }},tabs:{query:async()=>[{id:9,url,status:"complete"}],update:async(id,details)=>{visits.push(details.url);url=details.url;},onActivated:{addListener(){}},onUpdated:{addListener(){}}},runtime:{sendMessage:async m=>{
  if(m.type==="activeAuditPreview"){previews.push(m.url);return {ok:true,id:"p"+previews.length};}
  if(m.type==="activeAuditAnalyze")return {ok:true,reports:[]};
  if(m.type==="activeAuditReadHistory")return {ok:true,reports:[]};
  return {ok:true,allowed:false,running:false,status:""};
 }}}});
 vm.runInContext(panelSource,ctx);await tick();
 await ctx.auditCurrentPage({isTrusted:true});
 assert.deepEqual(requests,["https://example.com/robots.txt"]);
 if(scenario==="success"){
  assert.deepEqual(visits,["https://example.com/a","https://example.com/b","https://example.com/c","https://example.com/d"]);
  assert.equal(previews.length,5);assert.match(doc.getElementById("active-audit-status").textContent,/5 of 5/);
 }else{assert.deepEqual(visits,[]);assert.equal(previews.length,1);assert.match(doc.getElementById("active-audit-status").textContent,/1 of 1/);}
 }finally{dom.window.close();}
 }
});

test("hidden current address is resolved by optional tab metadata permission without manual input or automatic site access",async()=>{
 for(const scenario of ["granted","denied","changed","ineligible"]){
  const dom=new JSDOM(markup),doc=dom.window.document,requests=[],audits=[];
  let tab={id:9};
  try{
   const ctx=vm.createContext({URL,document:doc,setInterval(){},clearInterval(){},chrome:{permissions:{request:async value=>{
     requests.push(JSON.parse(JSON.stringify(value)));
     if(value.permissions){
      if(scenario==="denied")return false;
      tab={id:scenario==="changed"?10:9,url:scenario==="ineligible"?"https://chatgpt.com/":"https://example.com/",status:"complete"};
     }
     return true;
   }},tabs:{query:async()=>[tab],onActivated:{addListener(){}},onUpdated:{addListener(){}}},runtime:{sendMessage:async m=>{
     if(m.type==="activeAuditPreview"){audits.push(m);return {ok:true,id:"p"};}
     if(m.type==="activeAuditAnalyze")return {ok:true,reports:[]};
     if(m.type==="activeAuditReadHistory")return {ok:true,reports:[]};
     return {ok:true,allowed:false,running:false,status:""};
   }}}});
   vm.runInContext(panelSource,ctx);await tick();
   assert.equal(doc.getElementById("active-audit-url"),null);
   await ctx.auditCurrentPage({isTrusted:true});await tick();
   assert.deepEqual(requests,[{permissions:["tabs"]}]);
   assert.equal(audits.length,0);
   if(scenario==="granted"){
     assert.equal(doc.getElementById("active-audit-address").textContent,"https://example.com/");
     await ctx.auditCurrentPage({isTrusted:true});
     assert.deepEqual(requests,[{permissions:["tabs"]},{origins:["https://example.com/*","https://dns.google/*"]}]);
     assert.equal(audits.length,1);assert.equal(audits[0].url,"https://example.com/");assert.equal(audits[0].publicDns,true);
   }
  }finally{dom.window.close();}
 }
});

test("recent completed exact-page audit is reused without new captures; refresh bypasses reuse",async()=>{
 for(const scenario of ["cached","refresh","old","other","incomplete","dns-missing","dns-disabled"]){
  const dom=new JSDOM(markup),doc=dom.window.document,previews=[],analyses=[];
  const report={id:"cached",mode:"active-tab",source:"local-automated-checks",scope:"security",url:scenario==="other"?"https://example.com/other":"https://example.com/",createdAt:new Date(Date.now()-(scenario==="old"?90000000:1000)).toISOString(),headers:{status:scenario==="incomplete"?"not-captured":"completed"},security:{status:"completed"},summary:"Saved report",observations:[]};
  try{
   const ctx=vm.createContext({URL,document:doc,setInterval(){},clearInterval(){},chrome:{permissions:{request:async()=>true},tabs:{query:async()=>[{id:9,url:"https://example.com/"}],onActivated:{addListener(){}},onUpdated:{addListener(){}}},runtime:{sendMessage:async m=>{
    if(m.type==="activeAuditReadHistory")return {ok:true,reports:[report]};
    if(m.type==="activeAuditPreview"){previews.push(m);return {ok:true,id:"new"};}
    if(m.type==="activeAuditAnalyze"){analyses.push(m);return {ok:true,reports:[report]};}
    return {ok:true,allowed:false,running:false,status:""};
   }}}});
   vm.runInContext(panelSource,ctx);await tick();
   if(scenario!=="dns-missing"&&scenario!=="dns-disabled")report.publicDnsEvidence={source:"google-public-dns-json",hostname:"example.com",checkedAt:new Date().toISOString(),status:"completed",checks:Object.fromEntries(["spf","dmarc","mx","mtaSts","smtpTlsReporting"].map(id=>[id,{status:"record-observed",count:1,dnssec:"not-reported-authenticated"}]))};
   doc.getElementById("active-audit-public-dns").checked=scenario!=="dns-disabled";
   doc.getElementById("active-audit-force-refresh").checked=scenario==="refresh";
   await ctx.auditCurrentPage({isTrusted:true});
   if(scenario==="cached"||scenario==="dns-disabled"){assert.equal(previews.length,0);assert.equal(analyses.length,0);assert.match(doc.getElementById("active-audit-status").textContent,/Reused/);}
   else{assert.equal(previews.length,1);assert.equal(analyses[0].localOnly,true);}
  }finally{dom.window.close();}
 }
});

test("robots literal exclusions escape punctuation and retain conservative denial rules",()=>{
 const start=panelSource.indexOf("function auditRobotsAllows("),end=panelSource.indexOf("async function readAuditRobots(",start);
 const ctx=vm.createContext({URL});vm.runInContext(panelSource.slice(start,end),ctx);
 const base="https://example.com";
 for(const [rule,blocked,allowed] of [
  ["/private.txt$","/private.txt","/privateXtxt"],
  ["/folder(1)*","/folder(1)/item","/folder1/item"],
  ["/docs+old$","/docs+old","/docsold"],
  ["/archive/*/draft$","/archive/2026/draft","/archive/2026/final"]
 ]){
  const policy="User-agent: *\nDisallow: "+rule+"\n";
  assert.equal(ctx.auditRobotsAllows(policy,base+blocked),false,rule);
  assert.equal(ctx.auditRobotsAllows(policy,base+allowed),true,rule);
 }
 for(const policy of ["User-agent: *\nDisallow: /\nAllow: /public\n","User-agent: OtherCrawler\nDisallow: /public\nUser-agent: *\nDisallow:\n","User-agent: *\nCrawl-delay: 5\n","User-agent: *\nRequest-rate: 1/60\n"])assert.equal(ctx.auditRobotsAllows(policy,base+"/public"),false);
});
