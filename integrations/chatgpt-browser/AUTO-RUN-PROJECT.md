# Auto Run — Project Tracker

**Updated:** 2026-12-13  
**Status:** Restored baseline; further implementation not started  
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

Only the documentation and baseline verification are completed. The remaining items are proposed future work, not automatic authorization to edit.

| ID | Work | Status | Acceptance criterion |
| --- | --- | --- | --- |
| AR-01 | Restore last functioning baseline | Done | Git tree matches the selected commit; restored continuation request reaches ChatGPT. |
| AR-02 | Record baseline and lessons | Done | This tracker exists in the repository. |
| AR-03 | Trace original prompt and submission lifecycle | Next | Identify every dependency on the request ID, response status, prior reply, and analysis data. No behavior change. |
| AR-04 | Shorten generated message with the existing engine | Planned | Remove only unnecessary text; retain all fields needed by current submission and acknowledgement logic. |
| AR-05 | Evaluate literal `proceed` compatibility | Planned | Determine whether existing receipt tracking can support it with a small change. If not, retain the compact compatible message and document the tradeoff. |
| AR-06 | Verify independent continuation and stopping | Planned | Multiple distinct live continuation turns, one submission per eligible reply, no send during generation, no false human stops, and no send after a real stop. |
| AR-07 | Confirm reporting remains independent | Planned | Existing CodeAnalyzer capture and reporting remain functional without delaying continuation. |

### Next action

Inspect the restored engine in `extension/project-loop.js` and the existing reporting integration in `extension/auto-analyze.js`. Trace the original working message lifecycle before proposing a minimal prompt change. Do not start another rewrite.

## Change log

| Date | Evidence | Outcome |
| --- | --- | --- |
| 2026-12-13 | [48ccddb](https://github.com/Testerinopapa/gentle-control-room/commit/48ccddbe73a4de800152095c08df1cd93e8eeffd) | Independent reporting capture during Auto Run, before project-state tracking. |
| 2026-12-13 | [8b57b66](https://github.com/Testerinopapa/gentle-control-room/commit/8b57b669df29d10a20e5f9935106e045cb65cc2a) | Pre-simplification baseline with bounded local project-state evidence. |
| 2026-12-13 | [68c807e](https://github.com/Testerinopapa/gentle-control-room/commit/68c807e8aac8ee1f9fb32df50465a1666c25b04e) through [5b1eea7](https://github.com/Testerinopapa/gentle-control-room/commit/5b1eea7a87ae6efeeb7c93dede75f68f608515f1) | Simplified continuation experiment and subsequent fixes; reverted after live failures. |
| 2026-12-13 | [a99f22e](https://github.com/Testerinopapa/gentle-control-room/commit/a99f22eac8bed8b17d002850b8c417a928cb3009) | Briefly restored an intermediate experimental version at the owner's request. |
| 2026-12-13 | [c532836](https://github.com/Testerinopapa/gentle-control-room/commit/c532836f79dce183d938d1f75e80b7c3b695d321) | Restored the exact pre-simplification source; automated checks passed and a live continuation was received. |

## Update this tracker after each meaningful change

Record the task ID, actual change, commit link, automated result, live result (or **not verified**), any blocker, and next necessary action. Update the current baseline only when the new version is verified at the appropriate level. Do not label the entire project complete after a single milestone.

Keep this file factual and concise. It records engineering context, not a grant of authorization to perform new work.
