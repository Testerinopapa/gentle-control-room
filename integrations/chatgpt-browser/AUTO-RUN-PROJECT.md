# Auto Run — Project Tracker

**Updated:** 2026-12-13  
**Status:** Live ordinary continuation and Beads restart/update verified; terminal stop and independent report require live observation  
**Owner goal:** Continue an existing ChatGPT coding project automatically when independent work remains, and stop when the project is complete or genuinely needs a person.

## Current baseline

| Item | Verified state |
| --- | --- |
| Extension version | 0.9.131 |
| Source baseline | [8b57b66](https://github.com/Testerinopapa/gentle-control-room/commit/8b57b669df29d10a20e5f9935106e045cb65cc2a) |
| Latest restoration | [c532836](https://github.com/Testerinopapa/gentle-control-room/commit/c532836f79dce183d938d1f75e80b7c3b695d321), verified to have the exact baseline Git tree |
| Automated validation | [Run 49066788100](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49066788100): passed |
| Live evidence | After restoration, Auto Run submitted a generated continuation request to the active conversation; the assistant received it and returned a terminal status. Multiple successive live turns and automatic stopping were not independently observed. |
| Native host | No changes to the host in the reverted range; reinstalling it is not required solely for the extension rollback. |

The restoration deliberately retains the existing generated-prompt workflow. The simplified literal-`proceed` experiment is no longer in the active source. This is a verified rollback baseline, not proof that every long-running Auto Run scenario works.

## Intended behavior

1. Read the latest reply in the selected conversation.
2. Determine whether another concrete, in-scope action can be performed independently.
3. Continue only when that action is justified; the desired message is as short as practicable.
4. Stop for genuine human input, approval, manual testing, completion, or an unresolved blocker.
5. Keep CodeAnalyzer's collection and reporting independent of continuation. Do not make a new report, repository lookup, or Codex analysis a prerequisite for the next turn.
6. Preserve existing scope boundaries, draft protection, generation checks, receipt confirmation, and duplicate-submission protection.

A literal `proceed` message remains a desired outcome, not a requirement to discard working message tracking. Any replacement of the existing request marker must be separately understood and justified.

## Why the previous approach failed

The first simplified implementation ([68c807e](https://github.com/Testerinopapa/gentle-control-room/commit/68c807e8aac8ee1f9fb32df50465a1666c25b04e)) created a parallel continuation engine instead of making a narrow prompt-generation change.

- Removing the request ID changed how the extension recognized its own submissions.
- Additional reply-completion gates depended on controls or status wording that were not reliably detected in the live interface.
- Keyword matching confused descriptions of human-intervention features with actual requests for human intervention.
- Subsequent fallbacks increased complexity without establishing a reliable live result.
- Passing simulated tests was repeatedly mistaken for adequate evidence of real browser behavior. The owner had to perform repeated manual checks.

Observed symptoms: zero continued steps, indefinite "Reading the latest reply" / "Waiting for a finished reply" messages, and false "Human needed before continuing" stops.

The repeated failure does not establish that every individual change was defective. It establishes that the redesign did not achieve the required live behavior.

## Standing engineering rules

Follow the repository's [reuse-first policy](../../AGENTS.md), plus these project-specific lessons.

- Preserve working systems. Change only what the request requires.
- Trace the existing working flow and its dependencies before editing.
- Reuse the current execution engine instead of creating a parallel engine.
- Treat a request to shorten a prompt as a prompt change, not permission to redesign submission, session tracking, or reply reading.
- Make one small, reversible change at a time. Explain any additional necessary dependency change before making it.
- When a fix fails repeatedly, return to the verified baseline and reconsider the underlying approach. Do not stack speculative workarounds.
- Use tests to protect existing behavior, not to manufacture confidence. Report automated and live evidence separately.
- Minimize the owner's manual testing burden. Request a focused live check only when it is needed and cannot be performed independently.
- Do not count recommendations, continuation messages, or test success alone as completed project work.

**Principle: simplify the message, not rebuild the messenger.**

## Work queue

Baseline verification, documentation, lifecycle tracing, and compact-prompt delivery across successive live turns are completed. The remaining items are proposed future work, not automatic authorization to edit.

| ID | Work | Status | Acceptance criterion |
| --- | --- | --- | --- |
| AR-01 | Restore last functioning baseline | Done | Git tree matches the selected commit; restored continuation request reaches ChatGPT. |
| AR-02 | Record baseline and lessons | Done | This tracker exists in the repository. |
| AR-03 | Trace original prompt and submission lifecycle | Done | Identify every dependency on the request ID, response status, prior reply, and analysis data. No behavior change. |
| AR-04 | Shorten generated message with the existing engine | Done | Remove only unnecessary text; retain all fields needed by current submission and acknowledgement logic. |
| AR-05 | Evaluate literal `proceed` compatibility | Done — retain compact prompt | Determine whether existing receipt tracking can support it with a small change. If not, retain the compact compatible message and document the tradeoff. |
| AR-06 | Verify independent continuation and stopping | Ordinary continuation verified; terminal observation pending | Multiple distinct live continuation turns, one submission per eligible reply, no send during generation, no false human stops, and no send after a real stop. |
| AR-07 | Confirm reporting remains independent | Planned | Existing CodeAnalyzer capture and reporting remain functional without delaying continuation. |
| AR-08 | Remove copied context from prompt | Delivered live; successive continuation verified | Normal prompt under 1,000 characters regardless of saved evidence size; existing execution engine retained. |
| AR-09 | Reuse Pi's structured context checkpoint | Open defect AR-BUG-01; automated checks passed | Existing history analysis produces a bounded local checkpoint covering goals, constraints, progress and next steps; no new analysis job or continuation gate. |

| AR-BUG-01 | Locate and resolve missing project checkpoint | Open — latest run rate-limited | Trace the live checkpoint from analysis eligibility through generation, validation, persistence, retrieval and submission; identify the first failing stage with evidence before fixing it. |

| AR-10 | Reduce redundant Codex analysis | Automated checks passed; live savings unmeasured | Avoid repeat model calls for identical validated evidence without weakening report coverage or independent repository review. |

| AR-11 | Integrate Beads persistent project memory | CI passed; live restart and updated readback verified | Store a bounded project checkpoint after each eligible completed Auto Run turn without a Codex request, and recall it on the next turn. |

| AR-BUG-02 | First memory-enabled reply stalls before completion recognition | Resolved in observed live progression; original DOM unavailable | Establish why the live reader does not recognize the final status/control; retain exact-request ownership and generation protection. |

### Next action

AR-06/AR-11: ordinary continuation and restart/update readback verified. Return Human testing needed for the remaining genuine live checks: confirm Auto Run pauses without another submission, then inspect the exact-chat coding report or analyze once Codex access is restored. Do not send endless continuation checks or create code changes solely to generate commit evidence. AR-BUG-02: CI and live progression passed; original DOM was unavailable, so exact original rendering mismatch remains unconfirmed. No further reader or memory changes justified by current evidence. AR-10: automated checks passed for both cache changes; actual usage savings remain unmeasured. AR-BUG-01: allow Codex access to recover before retrying the interrupted history analysis once. Reuse existing session batch checkpoints when available. No additional installation is justified by the latest usage/rate-limit message; AR-10 separately addresses source-confirmed repeated work on retry. Check the eventual completed report and subsequent normal continuation for a valid project checkpoint.

## AR-03 — Original message lifecycle (verified from source)

Inspected the restored implementation at [8b57b66](https://github.com/Testerinopapa/gentle-control-room/blob/8b57b669df29d10a20e5f9935106e045cb65cc2a/integrations/chatgpt-browser/extension/project-loop.js) and the corresponding [automatic reporting code](https://github.com/Testerinopapa/gentle-control-room/blob/8b57b669df29d10a20e5f9935106e045cb65cc2a/integrations/chatgpt-browser/extension/auto-analyze.js). No runtime code changed.

### How a message travels

1. Auto Run pins the chosen tab and conversation, checks generation, approval and draft state, and observes a stable reply.
2. The original engine reads optional saved evidence for this conversation, creates a UUID, and assembles the continuation message.
3. It stores the UUID, exact prompt, and reply fingerprint before attempting the Send click. The existing composer mechanism checks the draft and conversation again before clicking once.
4. The reader recognizes the submitted user message by its UUID. Only after that receipt is confirmed does the loop enter its waiting state. An unconfirmed click is not automatically retried.
5. The assistant's final nonempty line is interpreted only for the matching request. A recognized final status or turn-local completion control allows processing after stabilization.
6. The state machine sends another request, schedules a bounded dependency check, asks once for clarification, or stops. Repeated no-progress actions are bounded.
7. CodeAnalyzer independently locates the exact UUID in structured history and captures the completed prefix before the next request; it does not delay the continuation engine.

### Prompt dependency map

| Element | Why it exists | AR-04 treatment |
| --- | --- | --- |
| First line: `Request ID: <UUID>` | Submission receipt, current-request status association, exclusion from saved human excerpts, completed-history reporting boundary and deduplication. Reporting requires the exact first line. | Preserve exactly. |
| Project identity and step number | Model context; step number is also asserted in existing regression checks. Neither controls receipt identity. | Retain concise project/step header. |
| Scope, progress and verification prose | Helps the assistant select authorized unfinished work, avoid busywork and report real results. | Condense repeated wording without changing obligations. |
| Optional saved analysis | Supplemental exact-chat context; absence is not a blocker. | Keep data and provenance; shorten surrounding instructions only. |
| Saved human excerpts | Bounded historical context; not a complete specification or independent authorization. | Keep data and its qualification. |
| Previous reply and suggested objective | Supply the last action, scheduled dependency check or alternative to a repeated action. | Keep payload and special cases; shorten surrounding text. |
| `Do not perform any new work in this clarification.` | Literal substring used by the composer to apply the stricter clarification-completion check. | Preserve exact phrase and recovery behavior. |
| `Progress: None.` | No-progress tracking; repeated identical replies also contribute to loop detection. | Preserve. |
| Final line: `Next: ...`, `Wait: ...`, `Project complete.`, `Human testing needed.`, `Blocked.` | Machine-readable continuation, dependency scheduling or stop. Next/Wait descriptions must contain 3–500 characters. | Preserve all five formats and require a standalone final line. |
| Verified commit link before final status | Enables evidence-linked CodeAnalyzer reporting; the label is presentation, the full commit URL is evidence. | Preserve existing link convention and placement. |

### Decision

Literal `proceed` is not a drop-in replacement: it would remove the shared identity used by both Auto Run and reporting. The first reduction should keep the UUID and existing response protocol, and shorten only repetitive instruction text. Do not remove context blocks or introduce a new classifier during that change. The size of optional saved evidence may still dominate long messages; reducing that payload is a separate decision requiring evidence of its usefulness.

**Verification:** Source inspection completed; the runtime baseline remains unchanged. No new automated execution or live browser test was needed for this documentation-only step. Prior baseline validation remains the recorded evidence.

## AR-04 — Compact prompt (implemented)

Only three prose lines in `projectLoopPrompt()` were shortened: the continuation instructions, concrete-work rules, and reply-format instructions. For the same inputs, the normal generated message is 1247 characters shorter (excluding source-syntax differences, which are unchanged). The clarification message is also shorter. Request identity, all five final statuses, the clarification discriminator, context blocks, prior objective, wait/repeat handling, and verified commit-link convention are preserved. Existing regression assertions were retained unchanged. No version bump, reader, sender, receipt, reporting, or native-host change.

**Verification:** Checked the source diff and preserved prompt-contract assertions. The compact prompt was received in the live ChatGPT conversation after the change, including its request ID, context blocks and final-status instructions. A second compact continuation request with a distinct UUID, incremented continuation step, and the first step's actual reply and next action was then received in the same live conversation. This demonstrates receipt acknowledgement and progression across successive turns. Terminal stopping, exhaustive duplicate protection and reporting publication have not yet been independently observed. [Automated validation](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49068653597) was completed (success) at the time of this update. Optional evidence may still make an individual prompt long. Literal `proceed` is not implemented by this change.

## AR-05 — Literal proceed compatibility (decision)

Reviewed the actual compact-prompt source at [bfe6247](https://github.com/Testerinopapa/gentle-control-room/commit/bfe62471ac34290570387f76d799ea47a5f7a45a), including the existing structured reader.

- **Receipt and reply ownership:** `projectLoopPage()` matches the UUID in the latest user text; its fingerprint contains text, not unique message identity. Repeated identical `proceed` text cannot establish ownership or distinguish a manual send, stale receipt, or a new automatic request.
- **Reporting:** `completedLoopHistory()` requires exactly one matching first-line UUID and uses it to capture the completed history prefix and deduplicate reporting. A text-only replacement would remove this boundary.
- **Human context:** `projectStateMerge()` and the visible human-request collection exclude generated requests by their UUID header. Plain `proceed` cannot be reliably distinguished from actual owner instructions.
- **Potential future reuse:** The structured reader already returns a stable role/message-ID key. A future identity migration could use that existing capability, but would need reliable correlation with the actual send, persisted receipt ownership, compatible reporting boundaries, and a way to retain the response-status and recovery instructions. The restored engine does not currently provide that correlation. Do not infer it from equal text or add a parallel classifier.

**Decision:** A literal `proceed` is not a safe isolated prompt edit. Keep the verified compact prompt. No runtime changes or new dependency. AR-05 is complete as a compatibility evaluation, not as implementation of literal proceed. If the owner requires that exact text, explain the dependency change and seek direction before altering the identity mechanism. No new live test was required for this source-only decision.

## AR-08 — Remove copied conversation context (owner requested)

Replaced only `projectLoopPrompt()` output with a 893-character normal message (36-character UUID, first continuation step). The prompt no longer serializes prior replies, user excerpts, saved analysis, or suggested-objective JSON. Retains UUID, scope, action/verification instructions, progress and commit evidence, exact terminal status lines and the literal clarification discriminator. Dependency waits and repeated-action redirection still carry their short targeted instruction. Local evidence collection, optional report retrieval and independent reporting are unchanged. Existing report and persistence tests now verify those capabilities independently of outgoing prompt contents; tests for the execution engine are retained. Added a regression for bounded normal prompt size and absence of copied context. Older AR-04 evidence applies to the prior prompt, not this revision. The tradeoff is that automatic messages now rely on the active conversation's context instead of re-injecting saved analysis/excerpts.

**Verification:** Source diff restricted to the prompt function, associated tests and tracker. [Automated checks passed](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49069172913). The first minimal continuation request reached the live ChatGPT conversation with its UUID and status contract intact and no copied evidence. Successive continuation, terminal stop and independent report publication are not yet verified for this revision.

## AR-09 — Pi-inspired structured project checkpoint

Upstream reference: [Pi compaction implementation](https://github.com/earendil-works/pi/blob/fa1dfe54714cb1f59a5d53d2fc84cbf3d9735e00/packages/coding-agent/src/core/compaction/compaction.ts), [MIT license](https://github.com/earendil-works/pi/blob/fa1dfe54714cb1f59a5d53d2fc84cbf3d9735e00/LICENSE). Verified the pinned upstream source and license. Reused its structured checkpoint and update semantics in the existing Codex history batch/reduction pipeline; no Pi runtime dependency or separate model call. The JSON adaptation is original, not a port of Pi's entire session engine. Upstream live compaction was not executed here.

The native Codex report prompt now requests eight compact fields alongside the existing report. Chronological consolidation retains earlier relevant requirements and updates progress from later evidence. Each field is bounded (160 characters; total content <=850), optional and validated. Only checkpoint output covering all completed history batches is saved locally with the exact conversation report and capture time. It is not included in dashboard report exports. Existing history caches are versioned to avoid silently using pre-checkpoint batch results.

Auto Run uses only the available historical checkpoint, marked untrusted and subordinate to current user instructions. It does not use raw copied replies, task reports, ratings or saved request excerpts. Missing/invalid checkpoint and old native hosts fall back to the existing minimal prompt; the submission, acknowledgement, wait/stop and reporting scheduler remain unchanged. The existing source-backed Codex eligibility and permissions still apply, so a checkpoint is not guaranteed on the first turn or before a qualifying analysis completes. This is asynchronous compaction through cached chronological batch synthesis, not Pi's exact token-window/session implementation.

**Deployment:** Pull, reinstall the native host with `install-host.ps1` because its Codex prompt changed, reload the extension and restart Edge as appropriate. [Latest automated checks passed](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49070025190) for [4387acf](https://github.com/Testerinopapa/gentle-control-room/commit/4387acf65aef270c351513f61c3852ef87d245fd), following the failed initial implementation run. A minimal fallback continuation reached the live conversation without a checkpoint. The owner subsequently supplied successful native host installation output (build, self-check and registration). This does not verify the installed binary's exact source revision or checkpoint generation. Post-install continuation messages still lacked the checkpoint. See AR-BUG-01 for investigation.

## AR-BUG-01 — Project checkpoint missing from live Auto Run prompts

**State:** OPEN — a concrete blocker in the latest manual analysis is established (reported Codex usage/rate limit); earlier missing-checkpoint cause and successful end-to-end publication remain unverified.  
**Priority:** Current primary defect.  
**Expected:** Once a qualifying full-history Codex analysis produces and retains a valid project checkpoint, subsequent normal Auto Run messages for that exact conversation include it, preserving the original goal, current constraints and unfinished work.  
**Observed:** Live normal continuation messages contain only the minimal instructions, without the historical project checkpoint. The fallback itself is intentional; its repeated appearance is a symptom, not proof of which upstream stage failed. The underlying owner concern is loss of whole-project context and drift toward recent replies.

### Evidence ledger — 2026-12-13

| Stage | Evidence | Status |
| --- | --- | --- |
| Implementation | [Checkpoint integration and follow-up](https://github.com/Testerinopapa/gentle-control-room/commit/4387acf65aef270c351513f61c3852ef87d245fd). Latest [CI run 49070025190](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49070025190) passed; the initial run failed. | Automated validation only |
| Native installation | Owner supplied installer output: .NET build completed, native host self-check passed, Edge native messaging registration succeeded. | Installation observed; exact installed source revision not independently established |
| Continuation delivery | Distinct live normal requests reached this conversation before and after the reported installation; the post-install requests both showed continuation step 1 and lacked the historical checkpoint. | Missing checkpoint observed; successive progression and automatic stop not established by these messages |
| Analysis eligibility / start | In `pollAutoAnalysis()`, automatic reporting requires fresh explicit commit references not already in the seen set; absent fresh references it returns without running a new analysis. Existing consent, capture and retry gates also apply. | Source verified; actual local eligibility and job state unknown |
| History input / model output | `runFullHistoryAnalysis()` uses complete history and source-backed eligibility. Owner reports reaching batch 3, followed by Codex usage/rate-limit error. | Manual job reached batch processing; full completion and returned checkpoint not established |
| Validation / reduction | `formatActionableReport()` drops invalid optional checkpoints; `normalizeProjectCheckpoint()` enforces field and serialized size limits. Final publication requires checkpoint presence in every batch and a valid final checkpoint with a nonempty goal. | Source verified; actual rejection or missing batch unknown |
| Local persistence | `storeAnalyzedReport()` indexes the checkpoint by exact conversation key, with capture time, separately from the exported dashboard report. | Source verified; local stored entry unknown |
| Retrieval / prompt generation | `projectLoopContext()` reads the exact-chat entry; `projectLoopPrompt()` includes a valid checkpoint for normal continuation, otherwise falls back. | Source verified; actual lookup result unknown |

The owner now reports that manual analysis reached history batch 3 and then displayed: `Automatic analysis: scroll to the latest reply, or click Analyze coding activity to scan manually. Last manual analysis: Codex usage or rate limit reached. Retry when access is restored.` This establishes a reported interruption at the analysis stage, not a successful consolidated report or a checkpoint validation/storage failure. The scroll-position advisory concerns automatic analysis separately; it does not explain the reported manual Codex error. The native bridge classifies usage/rate-limit CLI errors; the precise limit and reset time are unknown. Source inspection confirms that full history review and consolidation must finish before publishing a new project checkpoint. Earlier missing-checkpoint events are not retrospectively diagnosed by this observation.

### Investigation procedure

1. Inspect existing eligibility, history capture, model output validation, batch reduction, storage and lookup paths. Record source-confirmed conditions separately from local runtime facts.
2. Determine what existing status or local state can distinguish the first failing stage, using the least intrusive evidence available. If the automatic-analysis fresh-commit gate or any other condition is implicated, establish that it actually applied to the affected run before claiming it caused the symptom.
3. If source inspection cannot establish the runtime cause, obtain one targeted observation covering the relevant boundary; use a narrowly scoped diagnostic only if existing evidence cannot distinguish the stages. Do not export raw conversation, secrets, prompts or source patches for diagnosis.
4. Make a minimal correction only after establishing the failure condition. Preserve consent, receipt tracking, stopping, independent reporting and the minimal fallback. Do not introduce a new orchestration engine or make continuation wait for Codex.
5. Validate the correction with relevant automated regression coverage and an actual completed analysis followed by a normal live continuation containing a valid, relevant checkpoint. Verify that the checkpoint reflects the original task and later corrections, not merely the latest reply. Verify automatic stopping and independent reporting separately.

### Investigation log

| Date | Action | Outcome / next evidence |
| --- | --- | --- |
| 2026-12-13 | Installed host; observed live requests. | Installation output successful; checkpoint absent. No root cause established. |
| 2026-12-13 | Reviewed automatic analysis scheduler. | Fresh-commit eligibility is a real source condition, not proof of the live cause. |
| 2026-12-13 | Owner requested evidence-led tracking. | Created this defect and stage ledger. Next: locate the first unverified runtime boundary using existing code and evidence. Documentation only; no speculative fix. |

| 2026-12-13 | Owner supplied batch-3 interruption and exact UI status. | Confirmed reported manual-analysis usage/rate-limit blocker; no proof of a checkpoint storage or retrieval defect. Existing session-only history cache retains eligible completed batches by exact digest, subject to storage, eviction, complete patch retrieval and unchanged inputs. Retry after access returns; do not clear cache or restart unnecessarily. No runtime changes. |

**Closure rule:** Do not close AR-BUG-01 on a successful build, a documentation commit, a new fallback prompt, or a proposed explanation. Record the established cause, correction, actual test results and live checkpoint evidence. If inaccessible runtime evidence is indispensable, state precisely what observation is missing instead of repeating installation or generic tests.

## AR-10 — Reduce redundant Codex analysis

Owner requested eliminating redundant analysis without breaking functionality. Existing history analysis already caches completed batches and synthesis nodes. Source inspection identified a smaller uncovered boundary: oversized history batches split into text-only and patch-pack submissions, but their cache entry is written only after the entire batch succeeds. If a later submission fails (including a Codex rate limit), earlier successful submissions within that batch are repeated on retry.

**Change:** Reuse the existing session-only checkpoint storage and digest mechanism for individual validated split submissions. Cache by exact outbound evidence JSON, not merely commit or file name. Recheck consent before reuse, retain original coverage accounting and source-backed eligibility, and never cache failed/invalid model results. Completed-batch and synthesis caches are unchanged. Ordinary unsplit batches continue to use the existing batch cache. No extra model requests, native host change, UI change, or reporting-schema change.

**Boundary:** Repository review includes repository-only evidence and targeted reassessment of prior concerns; it is not necessarily interchangeable with conversation analysis. Do not skip that review merely because a commit SHA appears in a conversation report. No evidence establishes how many duplicate calls the owner actually incurred. This change addresses a source-confirmed retry inefficiency, not the Codex allowance itself or all redundant model work.

**Verification:** Added a focused regression simulating an interrupted split batch, then checking that only previously uncompleted exact submissions are sent and the complete report retains coverage. [CI run 49079590882](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49079590882) passed for [16d5abf](https://github.com/Testerinopapa/gentle-control-room/commit/16d5abf0dc82292150a0a30c4334eb4bd75bd904). Live usage savings remain unmeasured.

**Second source-confirmed duplication boundary:** The session cache previously stored a single conversation key. Switching to another conversation and saving a batch replaced all cached work for the previous conversation, even within the same browser session. Retain entries from multiple exact conversation keys within the same 1.5 MB global session budget, migrate legacy entries, and evict oldest entries as before. Identical digests in distinct conversations cannot reuse each other's outputs. No new durable storage, no raw inputs or additional model calls, and no scheduler change. Added regression for legacy migration, conversation isolation, retention, consent and the unchanged global size limit. CI pending for this change. AR-BUG-01 remains open; these improvements reduce repeated work but do not restore Codex quota or establish live checkpoint publication.

## AR-11 — Beads persistent project memory

Owner explicitly chose Beads to avoid reconstructing the entire project state via Codex. Reuse the upstream MIT-licensed [Beads v1.4.0](https://github.com/gastownhall/beads/tree/v1.4.0) CLI's [remember/recall implementation](https://github.com/gastownhall/beads/blob/v1.4.0/cmd/bd/memory.go), not a custom issue database. The release has a Windows AMD64 zip; the opt-in installer verifies its SHA-256 against GitHub's release metadata, initializes a dedicated local-only store, disables Git hooks/agent setup, and runs a real remember/recall/forget smoke check before enabling the bridge. Upstream binary execution has not yet been verified in this environment.

The optional bridge accepts only read/write for a hashed exact-conversation key and bounded eight-field checkpoint. It uses fixed local paths and argument lists, no shell, no Codex call, no remote repository changes or raw transcript persistence. When enabled, normal Auto Run requests ask ChatGPT to emit a single bounded Memory JSON line before its existing final status. A stable owned response saves it before normal continuation or terminal handling. Readback takes precedence over the historical Codex checkpoint; absent or unavailable Beads retains existing fallback. Memory is untrusted evidence, not authority or proof of completion. No additional model job, no change to receipt/status protocol, independent reporting or permission rules. This uses Beads memory primitives, not its task dependency graph. The first memory is created by the first eligible response; prior projects are not silently imported. Actual local persistence is opt-in and requires the updated host plus `install-beads.ps1`. The checkpoint is still a model-authored compact summary; it cannot guarantee full historical recall.

**Verification:** Added native request-validation self-tests and extension tests for memory creation, readback, invalid data, terminal handling and absence of Codex calls. [CI run 49153457184](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49153457184) passed for [6e566e1](https://github.com/Testerinopapa/gentle-control-room/commit/6e566e16d59a6de9c793294e2eae8cbe8583d729). [AR-10 cross-chat cache CI run 49152045490](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49152045490) also passed. Live request 9b4b13f9-3971-4cb9-b411-de22340093ab contains the Memory instruction without an existing checkpoint. In the shipped source, this instruction is gated by a successful native Beads read; therefore this is evidence of the enabled read path, not proof of write/readback, installation self-test logs or memory accuracy. Next verify that this response's bounded memory is saved and appears in a distinct subsequent request. No additional Codex invocation or runtime edit is needed for this observation. AR-BUG-01 remains open for the independent Codex history checkpoint path.

## AR-BUG-02 — First Beads-enabled continuation stalls before reply recognition

**State:** RESOLVED in observed live progression. Original owner report: `Waiting for the completed reply controls or final project status… · 0 continued steps` after request `9b4b13f9-3971-4cb9-b411-de22340093ab`. The assistant's response included a bounded Memory JSON line and ended with `Next: Verify Beads memory readback in the next continuation.`

**Source-confirmed boundary:** In `projectLoopTick()`, that exact status is set only when phase is waiting, the current user request was recognized, the reader reports a nonempty assistant reply and no active generation, and both `snap.status` and `snap.replyComplete` are false. This return precedes `projectMemorySave()`, terminal handling, and subsequent submission. The observation does not establish a Beads write error. The source recognizes only the final nonempty text line of the selected reply, or visible turn-local completion controls for a clarification. The Beads change added Memory extraction but did not change the recognition condition.

**Evidence gap:** The actual rendered reply text selected by the reader and its DOM boundaries are not available remotely. Tests of the initial Beads implementation supplied a synthetic already-recognized snapshot, so CI did not establish that the live rendered multi-paragraph reply is parsed correctly. Do not claim a JSON parsing, storage, quota, or renderer root cause without evidence. Do not weaken the completion or ownership gates.

**Source-confirmed parser weakness:** The Auto Run reader previously used `innerText ?? textContent` on markdown containers, unlike the existing `live-archiver-reader.js` extraction. A textContent fallback concatenates separate paragraph nodes, and markdown-embedded UI labels can occupy the final line. Both prevent an otherwise valid final status from matching. The existing Live Archiver approach explicitly separates block nodes and excludes UI. Reused that approach for the selected assistant body only, without changing transcript selection, request ownership, status grammar, completion controls, generation/approval checks, or the state machine. Added a rendered-DOM regression for separate progress, commit link, Memory and Next paragraphs with trailing UI; also verifies actual trailing prose, mismatched ownership and generation cannot authorize submission. The previous parser cannot recognize this fixture. This is a concrete source weakness, not yet proof that the owner's rendered reply had this exact layout.

**Verification:** [CI run 49155856780](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49155856780) completed successfully for [521fbfd](https://github.com/Testerinopapa/gentle-control-room/commit/521fbfd0902631586aa684b2fc03d71388d447cc). Live request `83a1bdd4-63da-409a-a0e1-9fbc4b117963` requested Memory and received a bounded checkpoint with a Wait status. Distinct request `f513ef6b-2c88-4b41-9ac3-f89d2c49fcea` arrived as continuation step 2, with the requested dependency and an exact readback of that checkpoint captured at 2026-12-13T19:52:50.657Z. This verifies recognition, dependency continuation and the memory write/readback path for this turn, without needing a separate Codex analysis. Original affected DOM unavailable; this is live resolution of the symptom, not proof of the original rendering mechanism. No independent reporting success or terminal stop is established. Next verify ordinary continuation and stopping; keep AR-BUG-01 separate.

### Subsequent live verification (AR-06 / AR-11)

After a manual interruption, distinct request `497a8713-daa0-47cf-93a3-9ca338b61382` arrived at step 1 with the previously stored checkpoint from 19:52:50.657Z. Its response updated the checkpoint and ended in Next, not Wait. Request `9d3fa484-f8b1-4cbf-a4b1-a2db4ccb1adf` arrived at step 2 without a dependency instruction and with an exact readback of the updated checkpoint captured at 20:03:05.631Z. This demonstrates persistence across Auto Run sessions and ordinary continuation with a new checkpoint, in addition to the earlier dependency-wait test. It does not demonstrate a full browser restart or independent report publication. [Latest CI run 49156325778](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49156325778) succeeded for the existing main commit. Existing automated stop and ownership tests passed; terminal live observation remains outstanding.

The remaining live observations cannot be made from the GitHub connection. The next reply will use Human testing needed rather than generate more artificial progress. Owner should confirm the extension pauses without submitting another message and check whether the independent coding report has refreshed. If it has not and Codex access is restored, run Analyze coding activity once and provide the resulting status. No reinstall or new runtime change is justified by the current evidence.

## AR-12 — Automatic Codex analysis disabled

Owner requested disabling automatic analysis to conserve Codex usage. Removed the shared alarm dispatch that previously ran automatic full-history conversation analysis and independent repository/correction-watch reviews. Clear only that alarm on worker load, installation and startup. Retain dormant polling algorithms and their tests, manual Analyze, saved reports/sync, existing remediation and audit options, Auto Run and Beads; no native host change. The UI now reports automatic analysis off and manual availability. Added regression for stale alarm removal, no dispatch, unrelated alarm preservation and manual availability. Automated checks and local reload verification pending. This supersedes earlier plans to verify automatic independent reporting; manual reporting still needs verification when Codex access is available.

## Change log

| Date | Evidence | Outcome |
| --- | --- | --- |
| 2026-12-13 | [48ccddb](https://github.com/Testerinopapa/gentle-control-room/commit/48ccddbe73a4de800152095c08df1cd93e8eeffd) | Independent reporting capture during Auto Run, before project-state tracking. |
| 2026-12-13 | [8b57b66](https://github.com/Testerinopapa/gentle-control-room/commit/8b57b669df29d10a20e5f9935106e045cb65cc2a) | Pre-simplification baseline with bounded local project-state evidence. |
| 2026-12-13 | [68c807e](https://github.com/Testerinopapa/gentle-control-room/commit/68c807e8aac8ee1f9fb32df50465a1666c25b04e) through [5b1eea7](https://github.com/Testerinopapa/gentle-control-room/commit/5b1eea7a87ae6efeeb7c93dede75f68f608515f1) | Simplified continuation experiment and subsequent fixes; reverted after live failures. |
| 2026-12-13 | [a99f22e](https://github.com/Testerinopapa/gentle-control-room/commit/a99f22eac8bed8b17d002850b8c417a928cb3009) | Briefly restored an intermediate experimental version at the owner's request. |
| 2026-12-13 | [c532836](https://github.com/Testerinopapa/gentle-control-room/commit/c532836f79dce183d938d1f75e80b7c3b695d321) | Restored the exact pre-simplification source; automated checks passed and a live continuation was received. |

| 2026-12-13 | AR-03 | Traced the restored submission, response-status and independent reporting contracts. Identified the narrow prompt-only change for AR-04. |

| 2026-12-13 | [bfe6247](https://github.com/Testerinopapa/gentle-control-room/commit/bfe62471ac34290570387f76d799ea47a5f7a45a) | Shortened prompt prose only; original continuation engine retained. Compact prompt delivered in two successive live turns; automated validation passed. Terminal stopping and reporting still unverified. |

| 2026-12-13 | AR-05 | Evaluated literal proceed against receipt, reporting and human-context contracts; retained working compact prompt. |

## Update this tracker after each meaningful change

Record the task ID, actual change, commit link, automated result, live result (or **not verified**), any blocker, and next necessary action. For AR-BUG-01, append each meaningful investigation finding to its evidence ledger or investigation log, distinguishing confirmed source conditions, observed runtime facts and hypotheses. Do not convert an unknown into a confirmed cause without evidence. Update the current baseline only when the new version is verified at the appropriate level. Do not label the entire project complete after a single milestone.

Keep this file factual and concise. It records engineering context, not a grant of authorization to perform new work.
