# Codex usage — current inventory and reduction opportunities

**Snapshot:** December 13, 2026  
**Reviewed source:** [2223edfcf6825657e93dc654101c476a0c80bd9b](https://github.com/Testerinopapa/gentle-control-room/commit/2223edfcf6825657e93dc654101c476a0c80bd9b)  
**Scope:** Gentle Control Room / ChatGPT browser extension, its native host, and reporting/remediation/audit call paths. This is a source audit, not a measurement of account token usage. No runtime changes are included.

## Current policy change — automatic analysis OFF

Owner instruction (December 13, 2026): stop automatic Codex analysis because of excessive usage. The shared automatic conversation/repository review alarm is removed and cleared on extension load, installation and startup. Manual Analyze, explicitly requested remediation/audit commentary, existing report sync, Auto Run and Beads remain available. The inventory below describes the previously enabled scheduler and retained review algorithms, not current automatic activity. No scheduled review should launch after reloading the updated extension. Existing CLI processes may already have consumed usage; actual Windows runtime and usage savings are not verified.

## 1. Executive summary

The largest structural multiplier is automatic cumulative conversation analysis: each eligible refresh can review the entire conversation in batches and then call Codex again to consolidate the batch outputs. A second, independent repository review can analyze some of the same commits. Neither feature is replaced by Beads. Beads now supplies persistent Auto Run memory without requiring a separate Codex call, but the older Pi-inspired checkpoint remains in the reporting prompts.

The exact number of tokens or amount of account allowance used per feature is **unknown**. The native host does not persist usage counters or read a structured token-usage response. Do not confuse a native messaging request, a CLI invocation, an input byte limit, a model request, or a subscription usage unit.

## 2. Every identified model-consuming path

| Path | Trigger | CLI invocations per eligible operation | Payload |
| --- | --- | ---: | --- |
| Automatic conversation report | Background polling of named ChatGPT conversations; unseen explicit commit links and retrieved source evidence | N leaf reviews + N−1 synthesis calls on a cold successful run | Complete visible-text history, references, source patches and then child reports |
| Manual Analyze coding activity | Side-panel button | Same cumulative pipeline as automatic analysis | Same complete-history evidence |
| Independent repository review | Archived report identifies a repository or correction watch becomes due; changed head and reviewable source patches | 1 per attempted model review | Commit patches, repository window and relevant prior observations |
| Prepare Fix | Explicit remediation request and native approval | 1 per eligible attempt | Current tracked source, selected issues and cited evidence |
| Active-tab audit with optional Codex commentary | User checks optional commentary and runs the audit; validated findings/metrics | 0 or 1 per visited page | Numeric metrics, up to 12 local finding IDs, severity, counts and timing; no raw page text or HTML |
| Dashboard website audit (separate older route) | Approved website-audit message to extension | 1 per eligible attempt | Public URL plus fixed instructions; website MCP enabled |
| Legacy nonautomatic bounded conversation review | Internal runBackgroundAnalysis(false) branch | 1 if invoked with eligible evidence | Bounded snapshot and patches; not the current manual button route |

N = number of leaf reports, including any extra split submissions. Cache hits reduce actual new invocations. A failed CLI process or rejected output can still consume usage; an invocation is not guaranteed to equal one underlying model request.

**Source:** [extension/auto-analyze.js (L163-L451)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/auto-analyze.js#L163-L451); [extension/repository-review.js (L108-L168)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/repository-review.js#L108-L168); [native-host/RemediationBridge.cs (L165-L205)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/native-host/RemediationBridge.cs#L165-L205); [extension/active-tab-audit.js (L380-L465)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/active-tab-audit.js#L380-L465); [extension/background.js (L1395-L1430)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/background.js#L1395-L1430).

## 3. Why conversation analysis costs so much

### Trigger and scheduling

- Automatic analysis is enabled with the extension, and a one-minute alarm scans eligible named ChatGPT conversations (deduplicated by URL). No unseen commit links means no model review.
- Normal passive capture waits for a stable candidate for 60 seconds. During Auto Run, an eligible verified completed prefix may bypass that settle interval.
- Unsuccessful automatic batches can be attempted twice, with a five-minute retry delay for the same fresh-commit batch. A changed fresh-commit set can establish a new batch; this is not a global usage budget.
- The manual Analyze button invokes the full-history pipeline directly, rather than merely refreshing the saved report.
- Successful source-backed review marks analyzed commit keys as seen. The persisted seen list is bounded to 160 keys per history entry, with up to 50 history entries.
- Conversation and repository analysis share an in-flight job lock; that serializes model work but does not make it cheaper or impose a daily limit.

### Input construction and fan-out

1. Retrieve verified complete visible-text conversation history, or an exact completed Auto Run prefix.
2. Plan chronological batches, at most 40,000 UTF-8 bytes of planned records per batch, 4,000 characters per text fragment and eight distinct commit references per batch.
3. Retrieve linked patches and require a source-backed assistant commit link before sending history.
4. Submit a combined evidence JSON (up to 150,000 bytes). If too large, submit the text-only batch and separately pack source files into bounded patch submissions. This can create several CLI calls for a single batch.
5. Reduce all successful leaf reports into one consolidated report with balanced pairwise synthesis. Each uncached pair requires a new Codex invocation; the synthesis JSON also has a 150,000-byte cap.
6. Attach GitHub verification and publish only after the pipeline has completed. Source retrieval and verification are not model calls.

The full-history payload retains original text fragments **and** bounded request/reply excerpts for correlation. These can contain duplicate text within a submission. Explicit references are deduplicated per message, not globally across all history batches; the same commit can be included in more than one batch where it is referenced.

The history includes generated Auto Run messages, their embedded historical checkpoints, and assistant Memory lines as ordinary text records; the planner does not strip repeated protocol prose. Beads makes this text unnecessary for memory recovery, but the full-history reporting contract still includes it.

### Cold-run call arithmetic

| Leaf reports N | Leaf calls | Synthesis calls | Total CLI invocations |
| ---: | ---: | ---: | ---: |
| 1 | 1 | 0 | 1 |
| 3 | 3 | 2 | 5 |
| 5 | 5 | 4 | 9 |
| 10 | 10 | 9 | 19 |
| 20 | 20 | 19 | 39 |

These are illustrative successful cold runs, **not observed token usage or a prediction of the actual number of batches**. For N leaves, a complete binary reduction has N−1 internal nodes, so cold-run cost is 2N−1 invocations. For example, two automatic attempts at a ten-leaf run could repeat some or all work if outputs cannot be reused; one should not assume 38 calls actually happened.

**Source:** [extension/auto-analyze.js (L163-L414)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/auto-analyze.js#L163-L414); [extension/auto-analyze.js (L470-L549)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/auto-analyze.js#L470-L549); [extension/codex-evidence.js (L153-L278)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/codex-evidence.js#L153-L278); [extension/codex-report.js (L212-L245)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/codex-report.js#L212-L245).

## 4. What already reduces redundant work

- **Exact batch cache:** validated full-history batch results are keyed by exact conversation and batch digest. A complete batch with unavailable commit retrieval is not treated as fully cacheable.
- **Split cache:** validated text/patch-pack submissions from an oversized batch are individually reusable after interruption.
- **Synthesis cache:** a validated reduction output is reusable when the exact synthesized input matches.
- **Multiple chats:** the cache now retains separate conversation namespaces rather than replacing the previous chat on every switch.
- **Budget:** 1,500,000 serialized bytes across the session cache. Oldest entries are evicted; cache is browser-session storage, not durable across browser restarts. Cache failures are optional and do not block analysis.
- **Seen commits:** the automatic scanner avoids launching analysis without new eligible references.
- **Beads:** the actual pinned local CLI remembers/recalls bounded project state per hashed conversation. No Codex execution is needed. Readback was verified in successive live Auto Run requests, including an Auto Run restart.
- **Audit:** local rules remain the default; the optional Codex checkbox starts unchecked. The ordinary local-only route can reuse a completed exact-page audit from the last 24 hours.

The savings have not been measured. The cache stores normalized outputs, not a token ledger. History coverage's `submissions` includes reused reports and therefore must not be treated as a count of new model calls.

**Source:** [extension/auto-analyze.js (L116-L315)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/auto-analyze.js#L116-L315); [extension/project-loop.js (L84-L123)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/project-loop.js#L84-L123); [native-host/ProjectMemoryBridge.cs](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/native-host/ProjectMemoryBridge.cs); [extension/sidepanel.js (L219-L285)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/sidepanel.js#L219-L285); [Auto Run tracker](AUTO-RUN-PROJECT.md).

## 5. Independent repository analysis

This is separate from conversation analysis and intentionally does not infer conversation attribution or user delivery. It takes an initial or fallback window of up to 12 commits; if the previous reviewed head remains in range, it reviews the newer commits. Patch selection has a 95,000-byte budget; the final evidence JSON is capped at 150,000 bytes.

- Repository polling is called after the one-minute conversation alarm. Ordinary due time is 15 minutes per repository, not one Codex call every minute.
- Up to six repositories are discovered from archived evidence; the combined repository/correction-watch candidates are capped at 12.
- An unchanged previously reviewed head ordinarily produces no model call.
- Correction watches can become due every minute for one hour. A changed head and relevant patch are needed before model review.
- Failed reviews use 30, 60, 120 and 240 minute retry delays. The attempt counter saturates at four, **not** a hard retry cap. A failed head can keep becoming eligible.
- A new commit can be reviewed once in the conversation pipeline and again in this repository pipeline. Their coverage and objectives differ, so same SHA alone does not prove redundant analysis. A reusable, validated common patch assessment could reduce duplication while retaining both reports, but that has not been implemented.

Even documentation-only commits can change a repository head and initiate eligibility checks. A window with no reviewable source patches is rejected before the model; a mixed window may still cause review. Avoid manufacturing progress commits merely to exercise reporting.

**Source:** [extension/repository-review.js (L1-L260)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/repository-review.js#L1-L260).

## 6. Other call sizes and defaults

| Control | Current implementation |
| --- | --- |
| Common native CLI | `codex exec --sandbox read-only --ephemeral --skip-git-repo-check -` |
| Website dashboard route | Same command, with website MCP explicitly enabled |
| Model/reasoning effort | Not explicitly pinned by this bridge; effective CLI configuration and account access determine behavior |
| Common analysis evidence validation | Up to 300,000 UTF-8 bytes at native validation; normal extension review payloads are limited to 150,000 bytes |
| Prepare Fix | At most eight files, 150,000 bytes per file and 200,000 bytes combined source; encoded correction context limit 350,000 bytes |
| Native timeout | Three minutes per common CLI invocation |
| Native output validation | Maximum 50,000 characters accepted; not an enforced model generation-token limit |
| Optional active-tab audit | At most one call per eligible page; default discovery includes start page and up to four additional eligible pages; no call for local-only or security review with no selected findings |

The common runner sends the full fixed instruction plus evidence through stdin each time. `--ephemeral` does not establish free requests or guarantee provider-side prompt caching. CLI stdout is validated as a report; stderr is used to classify errors, including usage/rate-limit failures, not exposed as a token ledger. Input and output character/byte limits cannot be translated exactly into token usage.

**Source:** [native-host/CodexBridge.cs (L11-L35)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/native-host/CodexBridge.cs#L11-L35); [native-host/CodexBridge.cs (L294-L372)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/native-host/CodexBridge.cs#L294-L372); [native-host/RemediationBridge.cs (L14-L18)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/native-host/RemediationBridge.cs#L14-L18); [native-host/ActiveTabAuditBridge.cs (L17-L111)](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/native-host/ActiveTabAuditBridge.cs#L17-L111); [extension/sidepanel.html](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/sidepanel.html).

## 7. What does NOT directly spend Codex usage

- Auto Run's ordinary continuation messages: these use ChatGPT, not the signed-in Codex CLI. They still have their own ChatGPT processing cost and enlarge history.
- Beads read/write: the shared JavaScript native messaging helper is named `requestNativeCodex`, but the host dispatches `project_memory_read` and `project_memory_write` to the local Beads executable, not Codex.
- Native health/capability handshakes, browser observations, GitHub patch retrieval, CI status lookup and local evidence processing.
- Reading, exporting, resending or syncing an already generated report; local audit rules and cached audit reports.
- Existing prepared-fix publication/push: Git operations rather than another model-generated correction (subsequent automatic reviews can be triggered by the new commit).
- Local Codex activity hooks observe metadata from existing sessions; the collector itself does not start an analysis session.

External Codex use, such as a developer independently working in the CLI, is outside this extension's model-call inventory.

**Source:** [native-host/Program.cs](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/native-host/Program.cs); [native-host/ProjectMemoryBridge.cs](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/native-host/ProjectMemoryBridge.cs); [extension/project-loop.js](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/project-loop.js); [extension/remediation.js](https://github.com/Testerinopapa/gentle-control-room/blob/2223edfcf6825657e93dc654101c476a0c80bd9b/integrations/chatgpt-browser/extension/remediation.js); [Codex hook integration](../codex/README.md).

## 8. Prioritized opportunities — proposed, not implemented

| ID | Opportunity | Priority | Guardrail |
| --- | --- | --- | --- |
| CU-01 | Measure per-feature CLI launches, input bytes, success/failure, cache hits and available actual token counters; use the CLI's documented structured usage events after verifying the installed version | First | Keep only aggregate numeric metadata, no prompts, source or raw private logs; distinguish missing counters from zero |
| CU-02 | Make ordinary report refresh incremental: retain validated prior coverage and review only genuinely new evidence, then merge it into the existing report | Highest structural saving | Preserve original goal, historical tasks, patch attribution, prior findings and correction reassessment; full rebuild remains explicit fallback |
| CU-03 | Separate Beads memory from reporting: remove redundant project-checkpoint generation only when Beads coverage and fallback behavior are verified; avoid repeatedly reviewing generated protocol/checkpoint text where semantically safe | High | Keep human requests, later corrections, progress, blockers, commit links and coverage; do not silently discard evidence or claim omitted text was reviewed |
| CU-04 | Reuse validated patch evidence/assessments across conversation and repository reports where exact patch, instructions and review purpose permit | High | Same SHA alone is insufficient; preserve distinct report roles and targeted reassessment |
| CU-05 | Coalesce fresh commits and avoid full-history review after every eligible reply; use a measured cadence or explicit refresh policy | High | Keep Auto Run independent and report freshness visible; do not silently disable reporting |
| CU-06 | Apply shared usage-limit backoff/budget instead of independent retries after a known rate-limit failure | High | Preserve completed cached work, display deferred state, allow intentional retry; do not guess reset time |
| CU-07 | Keep a bounded durable cache of validated reviews if the session-cache eviction/restart cost proves material | Medium | Exact-input and conversation scoping, explicit retention policy, no raw transcript or patches |
| CU-08 | Reduce repeated fixed prompt/schema overhead or use a verified lower-cost model/effort for routine reporting | After measurement | Benchmark report quality and verify CLI/account support before changing model settings |

Do not remove repository reviews, disable reporting, weaken evidence requirements, or change the Auto Run engine just to obtain a lower call count. No optimization in this section is authorized by the existence of this document.

## 9. Measurement checklist and next decision

To produce a real usage baseline, collect per feature: attempted CLI launches, completed launches, cache hits by kind, serialized input bytes, input/cached-input/output/reasoning token counts **when available**, and failure category. Separate manual full rebuilds from automatic incremental refreshes, and report the observation window. Actual account allowance consumption must be checked against the user's own usage information; no unsupported conversion from tokens to subscription quota.

Suggested baseline: one normal multi-step Auto Run session with reporting enabled, one unchanged-history refresh, and one eligible changed-head repository review. Compare against the same workloads after each approved optimization. Do not deliberately burn additional quota merely to gather measurements when it is already exhausted.

**Current evidence:** a manual run previously reached history batch 3 and reported a Codex usage/rate limit. Exact usage, reset time, current remaining allowance and which feature dominates real account usage are unknown. The two cache improvements and Beads readback passed their recorded automated/live checks. This inventory is not a claim that independent report publication has been verified.

**Decision needed:** prioritize incremental reporting and measured call attribution before further changes to memory or continuation. Review CU-01/CU-02 first; keep the current Beads and Auto Run engine intact.
