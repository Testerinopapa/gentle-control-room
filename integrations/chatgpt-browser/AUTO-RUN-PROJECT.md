# Auto Run — Project Tracker

**Updated:** 2026-12-13  
**Status:** Pi-inspired checkpoint automated checks passed; live checkpoint production remains unverified  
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
| AR-06 | Verify independent continuation and stopping | Planned | Multiple distinct live continuation turns, one submission per eligible reply, no send during generation, no false human stops, and no send after a real stop. |
| AR-07 | Confirm reporting remains independent | Planned | Existing CodeAnalyzer capture and reporting remain functional without delaying continuation. |
| AR-08 | Remove copied context from prompt | Delivered live; successive continuation pending | Normal prompt under 1,000 characters regardless of saved evidence size; existing execution engine retained. |
| AR-09 | Reuse Pi's structured context checkpoint | Automated checks passed; live verification pending | Existing history analysis produces a bounded local checkpoint covering goals, constraints, progress and next steps; no new analysis job or continuation gate. |

### Next action

Confirm the updated native host is installed and a qualifying Codex history analysis finishes. Inspect the next Auto Run message for a Historical project checkpoint covering the original goal and unfinished work. The minimal fallback prompt has reached ChatGPT; it does not demonstrate checkpoint generation or consumption. Keep the execution engine unchanged.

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

**Deployment:** Pull, reinstall the native host with `install-host.ps1` because its Codex prompt changed, reload the extension and restart Edge as appropriate. [Latest automated checks passed](https://github.com/Testerinopapa/gentle-control-room/actions/runs/49070025190) for [4387acf](https://github.com/Testerinopapa/gentle-control-room/commit/4387acf65aef270c351513f61c3852ef87d245fd), following the failed initial implementation run. A minimal fallback continuation reached the live conversation without a checkpoint. Native host installation, checkpoint production/consumption and report publication on the owner's machine cannot be verified remotely; a qualifying completed local analysis and subsequent prompt are required.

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

Record the task ID, actual change, commit link, automated result, live result (or **not verified**), any blocker, and next necessary action. Update the current baseline only when the new version is verified at the appropriate level. Do not label the entire project complete after a single milestone.

Keep this file factual and concise. It records engineering context, not a grant of authorization to perform new work.
