# Gentle Control Room — v1 roadmap

**Objective:** A lightweight, automatic coding-activity collector that turns real GitHub changes into reliable project reports, quality assessments and actionable improvements in CodeAnalyzer.

**Baseline:** 30 November 2026; extension v0.9.50, source commit `65bab6fb44cf5fc8748b7b448e43a981ad3b2f01`.

**Scope:** The standalone Edge extension, Windows Codex native messaging bridge and its CodeAnalyzer integration. The legacy emergency alert application, desktop alert system and separate DeepSeek workflow are outside this release.

## Phase 1 — Evidence collection

- [x] Detect named ChatGPT conversations and explicit full-SHA GitHub commit references.
- [x] Retrieve actual public GitHub changed-file patches with exact commit validation.
- [x] Bound captured context and exclude sensitive or unsupported patch content.
- [x] Associate retrieved changes with visible requests when explicit evidence supports the link.
- [x] Retrieve exact-commit GitHub Actions and pull request verification metadata, distinguishing missing data from failures.

## Phase 2 — Analysis and useful reports

- [x] Connect the extension to the signed-in Windows Codex CLI through native messaging.
- [x] Generate structured work items, findings and actionable improvement proposals with validated evidence.
- [x] Produce concise business-facing descriptions separately from technical detail.
- [x] Implement five approach-quality and six code-quality criteria, including evidence validation and explicit unassessed states.
- [ ] Demonstrate a usable, evidence-backed code-quality rating for StockTrackDemo from the current installed extension and native bridge.

## Phase 3 — Persistent reports and dashboard delivery

- [x] Save minimized reports in persistent extension storage and retain a bounded archive.
- [x] Automatically deliver reports to the authorized published and standalone preview dashboards.
- [x] Replay saved reports when the dashboard opens, without repeating analysis.
- [x] Validate receiver acknowledgements and distinguish saved, accepted and rejected delivery.
- [ ] Verify historical and conversation reports survive a browser restart and sync to the published dashboard without losing quality data.

## Phase 4 — Automatic operation

- [x] Reduce the side panel to one manual Analyze button and automatic-analysis status.
- [x] Run background analysis after stable completed replies with new commit evidence.
- [x] Persist deduplication and bounded retry state across browser restarts; avoid opening or focusing dashboard tabs during background runs.
- [ ] Prove a fresh StockTrackDemo development commit automatically reaches the live dashboard without clicking Analyze or opening the side panel.
- [ ] Verify streaming, tab changes, native-host disconnects, worker restarts and disabling the extension do not cause unintended analysis, repeated charges or lost reports.

## Phase 5 — Cumulative project quality and release

- [x] Implement bounded historical repository patch retrieval and incremental review of new commits for known public projects.
- [ ] Diagnose and fix the missing live project rating; expose concise review failure reasons and verify actual historical Codex output, reference preservation, archive delivery and project selection.
- [ ] Verify cumulative project assessments survive newer unassessed reports, mixed-project conversations and archive retention; confirm historical coverage and stale ratings are labeled accurately.
- [ ] Complete a release acceptance run in signed-in Edge using two separate projects, including install/update, native-host compatibility, automatic reporting, quality scores, persistence, rate limits and privacy controls.
- [ ] Publish v1 release documentation and a reproducible installation/update checklist; record passing integration checks and live acceptance evidence.

## Phase 6 — Evidence-backed remediation

- [x] Offer Fix issue and batch correction actions on evidenced weak or mixed project criteria.
- [x] Validate requests against the saved extension archive and require local Windows authorization; prepare isolated local Git branches from bounded current public source.
- [x] Show the actual proposed diff and support explicitly approved branch publication and draft pull request creation without merging.
- [ ] Verify the real signed-in Codex correction, GitHub CLI authentication, draft pull request creation and CI on a test project.
- [ ] Verify a merged correction is automatically reassessed and update the displayed project quality without hiding failures.

## Execution order

1. **P0 — Restore reliable quality ratings.** Trace StockTrackDemo through patch retrieval, Codex output, validation, local persistence, dashboard acknowledgement and project display. Distinguish missing assessment, invalid assessment, inaccessible patches, insufficient coverage, native bridge failure and rejected schema. Fix the failing boundary rather than weakening evidence requirements or inventing a score.
2. **P0 — Prove the hands-free workflow.** Test a new public commit with the sidebar closed, then restart Edge and reopen the dashboard. Verify no unnecessary second analysis occurs.
3. **P1 — Reliable cumulative history.** Review all available earlier commits within documented limits, preserve supported observations, process new commits incrementally, label partial or stale coverage and test two-project isolation.
4. **P1 — Release hardening.** Exercise worker lifecycle, rate limits, native disconnects, failed saves, schema upgrades and duplicate delivery; document recovery through the one-button interface and normal extension management.
5. **P2 — v1 release.** Record acceptance results, publish versioned installation/update instructions and keep the interface minimal.

6. **P2 — Remediation acceptance.** Verify the separately approved local correction, draft PR, GitHub CI and post-merge reassessment before treating remediation as release-ready.

## Future / outside v1

- Authenticated private repository support with explicit repository permissions.
- Broader history pagination, large-repository batching and review coverage improvements.
- Optional deterministic static analysis to supplement AI assessment.
- Cross-device synchronization, team workspaces and remote storage only if explicitly required.
- Additional AI coding platforms beyond the currently supported ChatGPT workflow.

## Acceptance and progress rules

Checked items indicate implemented source-level functionality with available automated evidence where applicable; they do not imply all live workflows have passed. The six phases contain 30 equally weighted checklist items. The percentage represents checklist completion, not elapsed effort, code quality or launch readiness. Change an unchecked item only after recording relevant evidence. Quality scoring must remain distinct from completion and CI results.

A release requires the open live acceptance items to pass. Automatic analysis can consume ordinary Codex usage; public GitHub rate limits, missing patches, virtualized chat history and the Windows native bridge remain constraints. Automatic operation is controlled by enabling/disabling the extension in Edge. Do not claim authorship, deployment, security or verified behavior from commit links or AI-generated summaries alone.

## Evidence

- Current extension source: https://github.com/Testerinopapa/gentle-control-room/commit/65bab6fb44cf5fc8748b7b448e43a981ad3b2f01
- Automated Windows/browser integration checks: https://github.com/Testerinopapa/gentle-control-room/actions/runs/46462351493 (passed)
- Automatic analysis and simplified sidebar: https://github.com/Testerinopapa/gentle-control-room/commit/10ea0a92b86fea39e5f3b8968fa28bad9d130306
- Repository history review implementation: https://github.com/Testerinopapa/gentle-control-room/commit/7d5775229a980d50125737f02d8eee36bec235b6
- Dashboard project quality implementation: https://github.com/Testerinopapa/codeanalyzerboto/commit/8b1a7f1f3a06cb17df2cbe27f8a719a9390ee12d
- Live quality rating: user reported still missing after implementation; not accepted.
