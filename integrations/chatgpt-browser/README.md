## Compact side panel (0.9.43)

The report card uses a short sync message; analysis summaries, draft groups and limitations remain accessible in collapsed details. Core scanning, report JSON, archive retention and automatic delivery are unchanged.

## Persistent report archive (0.9.42)

The extension now retains up to 20 distinct minimized analysis reports, subject to a 2 MB serialized archive limit, newest first. The existing latest report is included on upgrade. Both authorized standalone dashboards automatically merge the archive into their local history when opened; older builds retain latest-only compatibility. No raw chats, patches or drafts are added to the archive. Reports previously stored only in a website are not read back into the extension. Clear saved CodeAnalyzer reports (or Delete stored evidence) clears the extension archive and latest copy; dashboard history must be cleared separately. No new permissions or server storage.

## Passive saved-report replay (0.9.41)

Opening or refreshing either authorized standalone dashboard replays the existing persistent latest report through the same direct validated receiver used after analysis. No new Codex run, focus change, storage rewrite or user action is needed. The older postMessage route remains a compatibility fallback. Only the exact authorized top-level dashboard can request replay into its own tab. The extension retains the latest report, not an archive; historical reports remain origin-local in the dashboard.

## Published dashboard support (0.9.40)

The exact published CodeAnalyzer domain is now authorized alongside its standalone preview. Open CodeAnalyzer targets the published dashboard, and Analyze prefers a published tab when available. Both origins may receive the latest minimized report; local history remains separate by origin. No wildcard Lovable permissions are granted.

## Direct receiver delivery (0.9.39)

The extension now prefers CodeAnalyzer's validated main-world receiver before attempting postMessage or reinjecting the isolated script. The existing exact origin/path and receipt restrictions remain. The persistent report is unchanged; no new permissions, accounts or remote storage are introduced.

## Automatic standalone delivery (0.9.38)

Analyze saves the minimized report and activates or opens the fixed-origin standalone dashboard, retries delivery during app startup, and uses a same-origin main-world receipt fallback when the isolated receiver is not ready. Both paths require the dashboard's persisted-report acknowledgement. Recovery controls remain under Advanced options, not part of the normal workflow. No new site permissions or server uploads.

## Recovery controls (0.9.37)

Restore saved report resends the identical persisted JSON with a new receipt ID to the allowlisted standalone CodeAnalyzer dashboard, without repeating the AI analysis. Download saved report exports the retained copy for manual import. Only the extension side panel may initiate restore or export; the origin-limited top-frame receiver retains read-only access. Automatic delivery and the initial download now share the same serialized report and creation timestamp.

## Durable report delivery (0.9.36)

The latest explicitly generated minimized CodeAnalyzer report is now stored in extension local storage instead of session storage. It survives browser and extension restarts and is replaced by the next report or removed using the extension's clear-latest/clear-evidence controls. The dashboard retains its separate history; clearing the collector's latest report does not delete dashboard history. No raw chats, patches or draft code are added to the persistent copy. Use both clear controls to remove both copies. Previously expired session reports cannot be recovered automatically; import a previously downloaded JSON if needed.

## Reader refresh (0.9.35)

The previous speed change shared the normal scanner's 35% step and 1600/650ms settling, but already-open ChatGPT tabs could retain an older reader because injection returned whenever the global existed. Version-aware injection replaces outdated readers and preserves same-revision instances. Reload the unpacked extension and refresh the ChatGPT tab once to clear old injected contexts. The Analyze scan remains bounded and restores its starting scroll position at the end.

## Matched scan speed (0.9.34)

Analyze coding activity now shares the normal conversation scanner's 35% viewport steps (minimum 120px), 1600ms initial settle delay and 650ms rechecks, including extra checks for missing replies. It remains a bounded backward scan rather than a full two-pass archive; no storage behavior changes.

## Public patch fallback (0.9.33)

When an explicitly requested public commit lookup receives HTTP 403 or 429, the isolated Analyze action pauses REST requests according to rate-limit headers (or a conservative one-minute pause) and attempts GitHub's standard public commit .patch URL. Only exact-SHA mail-format patches with unambiguous safe paths and valid bounded unified hunks are accepted. Binary, unsupported, sensitive, and inaccessible patches are not invented. The fallback uses no cookies or tokens; it requires the additional github.com host permission and does not bypass private repository access. CI/PR data may remain unavailable until REST access resumes. No new native host installation is needed. The backoff is in service-worker memory and is not a guarantee across browser restarts.

## Report delivery acknowledgement (0.9.32)

The Analyze action stores the local report, reinjects the idempotent receiver into an already-open exact-origin dashboard, and checks the acknowledgement for the saved report ID. If no dashboard tab is open, it opens the known dashboard in an inactive tab; actual delivery remains pending until the receiver accepts the schema. The status distinguishes saved, accepted, rejected, waiting and permission/navigation errors. No report data is sent to any other site or network service. The dashboard must be opened as a top-level tab, not the embedded Lovable editor preview. This uses existing permissions and session storage; native host installation is unchanged.

## GitHub verification (0.9.31)

The explicit Analyze workflow retrieves up to 10 GitHub Actions runs for each exact retrieved public commit SHA and up to 10 associated pull requests. It distinguishes incomplete/unavailable lookups from an empty result, filters mismatched SHAs, and exports metadata separately from model-generated findings. No logs, artifacts or actor details are exported. A success conclusion means GitHub reported a successful workflow, not proof of deployment, live functionality, authorship or complete test coverage. PR association and merged_at are not proof of current branch ancestry. No new permission, token or native host installation is necessary for this addition; public API limits apply. The report requires the updated CodeAnalyzer dashboard; old reports remain supported.

## Evidence-first task analysis (0.9.30)

Reuses the friction and effective-pattern taxonomy from MIT-licensed Code Insights (melagiri/code-insights@4177d3c496a4a517ff72aa2f4a813dd69865371c, cli/src/analysis/prompt-constants.ts; see third_party/CodeInsights-LICENSE). Adapts Agent Insight's indexed evidence and bounded-context principles (tt-a1i/agent-insight@26e33cc092de463924ae044b4a75caa672c60322, src/protocol.mjs and test/semantic-chunk-evidence.test.mjs) using original browser-compatible code; no Agent Insight package or runtime is installed. The browser adapter preserves beginning and end with explicit omission markers, not full multi-chunk analysis. Each explicitly referenced retrieved commit is a separate code-change work item; one user goal can produce multiple commits. Unlinked troubleshooting remains context, not a code-change delivery. Unknown outcomes are not silently promoted. Existing automatic local report sync is unchanged. Reinstall the native host to use the improved prompt. No new provider keys, packages or services.

## Automatic CodeAnalyzer display (0.9.29)

The verified CodeAnalyzer Lovable preview is the fixed destination. Reload the extension once and accept the narrow site permission if Edge requests it. Analyze a coding conversation normally; the latest minimized work report is saved in extension session storage, and the dashboard receives it automatically when open or reopened. No per-tab connection or login. Clearing the latest report or ending the browser session removes it. The extension does not upload the report to a backend. Optional JSON download remains available for other deployments. There is no manual Send button or transfer checkbox. The fixed preview origin is https://id-preview--61bac7b4-3733-42bd-b6db-4b02173d15f2.lovable.app.



## Portable improvement assets (v0.9.25)

The existing single analysis button produces categorized cards for automations,
reusable skills, preventative measures and better prompts. Each draft has its
own Copy and Download controls; evidence, draft preview and validation are
expandable. Downloads are inert UTF-8 text with sanitized, draft-suffixed
filenames and never overwrite or apply project files automatically. Review
generated code before running it. The revised native-host prompt prioritizes
complete reusable assets when supported by evidence; it does not manufacture
scripts or skills to fill empty categories. Reinstall the native host to use
the revised prompt. Existing version-1 reports remain compatible with the UI.

## Actionable development retrospective (v0.9.24)

One-click **Analyze coding activity with Codex** now requests evidence-grounded
findings and prioritized, copyable improvement drafts, rather than a generic
history summary. It uses the existing Stage 2 retrieval checks and the signed-in
local Codex bridge; no additional LLM provider, server, database or API key.

This is a lightweight original adapter informed by:
- [Code Insights](https://github.com/melagiri/code-insights), especially
  [friction/wins and artifact synthesis](https://github.com/melagiri/code-insights/blob/main/server/src/llm/reflect-prompts.ts)
  (MIT, Srikanth Rao M). Separate observations from likely causes; turn
  supported findings into specific reusable instructions or automation.
- [Retro Skill](https://github.com/netresearch/retro-skill), particularly its
  [friction catalog](https://github.com/netresearch/retro-skill/blob/main/skills/retro/references/friction-catalog.md)
  and [destination taxonomy](https://github.com/netresearch/retro-skill/blob/main/skills/retro/references/destination-taxonomy.md)
  (Netresearch DTT GmbH, CC BY-SA 4.0 reference documents). Route lessons
  to the appropriate reusable project rule, skill, test, script, prompt,
  CI check or documentation. No upstream code or documents are bundled.

The browser validates the returned report structure and reference membership
before displaying it as plain text; this does not prove the model's semantic
claims are correct. Drafts are never applied, executed or saved automatically.
The native bridge must advertise actionableReportVersion 1, so reinstall it
with install-host.ps1 after pulling this release. UTF-8 is explicitly configured
for the Codex subprocess. Historical notes below describe prior versions.

# Gentle Control Room — standalone Edge coding evidence extension (v0.9.23)

**The Windows application is not required.** A native messaging host is optional and is used only for explicitly initiated Codex analysis.
This extension works on its own in Microsoft Edge (and compatible Chromium-based
browsers with side-panel support). It keeps activity evidence in
`chrome.storage.local`, not on a remote server. Existing legacy Windows
`.jsonl` files do not automatically migrate into this storage.

## Current release: one-click Codex analysis (v0.9.23)

**Analyze coding activity with Codex** is the only coding-analysis button. It scans
the active ChatGPT conversation for full GitHub commit URLs, retrieves public
GitHub file patches, and checks that at least one actual source patch is
explicitly linked from an assistant reply to a user request. If that check
passes, it probes the installed Windows bridge and submits bounded evidence to
your signed-in Codex CLI. Clicking the button is the explicit authorization
to send that evidence to OpenAI; there is no second approval checkbox,
preview screen, or separate test button. Do not use it on conversations whose
excerpts or patches you do not want to submit.

Recording is not required for this analysis. It does not use another
conversation's saved history, invent fallback commits, or save the isolated
Codex report to normal history. If a required patch or request association is
missing, nothing is sent to Codex. The bounded DOM scan can miss unloaded
messages; scroll to the relevant request and implementation reply and retry.
Public GitHub API failures and unavailable patches are reported separately.

### Final live acceptance test on Edge

1. Pull `main`, reload the unpacked extension at `edge://extensions`, and
   confirm version **0.9.23**. Refresh the ChatGPT tab.
2. Use a conversation with a user coding request followed by an assistant
   reply containing a complete real public GitHub commit URL (40-character SHA).
3. Click **Analyze coding activity with Codex** once, without starting recording.
4. Confirm the panel reports retrieved commits, source files and candidate
   request matches, then displays a substantive Codex report grounded in the
   actual changes. No separate approval action should appear.
5. As a negative control, repeat in a separate conversation with no commit
   links; confirm the panel explains the missing evidence and does not send
   anything to Codex.

GitHub Actions run [#412](https://github.com/Testerinopapa/gentle-control-room/actions/runs/45720739902)
passed the browser tests, real public GitHub retrieval against a simulated
ChatGPT DOM, native-host self-test and Windows build. It did not exercise a
signed-in Edge session or live Codex account. The acceptance test above is
still required on the installed browser.

The older version sections below are historical release notes; their review
checkbox and preview instructions are superseded by this release.

## Evidence recovery and chat-first reports (v0.9.19)

A GitHub patch is not guaranteed merely because ChatGPT talks about coding.
This version makes the reason for missing patch evidence visible and improves
recovery from previously captured conversations:

- Recovers explicit GitHub commit URLs (including URLs without an https scheme)
  and labeled `Repo: owner/name` / `Repository: owner/name` references from
  locally saved conversation text even when the original capture had no
  structured GitHub metadata.
- Retries failed public commit retrievals on the next consented conversation
  rescan without adding duplicate evidence events. Successful and binary-only
  results remain cached. A repo-history rescan can retry previously failed
  patches without repeating a cached repository-history lookup.
- Shows distinct diagnostics for no GitHub repository in saved chat, failed
  API retrieval, metadata without safe source patches, or no recorded reference.
- Supports **conversation-only Codex analysis** even without a recorded
  coding task or retrieved GitHub patch. The Codex report must distinguish
  requests and assistant-reported actions from verifiable GitHub diffs and
  explicitly explain missing evidence.
- Prevents the panel from accidentally loading the most recently captured
  transcript when the active browser tab is a different conversation.

**To test:** Pull `main`, reload the extension at `edge://extensions`,
reload the ChatGPT conversation, and click **Start & read this conversation**
or **Advanced options → Re-scan conversation** if recording is active.
Check the GitHub evidence count and the **Analyze coding activity** preview.
No GitHub URL/repository identity means no API evidence can be fetched;
a plain statement like "pushed to main" is not enough.

Because the Codex report instructions in the Windows native host were
also updated, run `.\\integrations\\chatgpt-browser\\install-host.ps1` from
the repository root and restart Edge if you want the new chat-first report
format. The extension's capture/retry improvements work without this reinstall.
Public GitHub API access is unauthenticated; private repositories and some
rate-limited requests cannot yield patches, and GitHub success does not
verify test execution, authorship, or deployment.

## Conversation-to-commit suggestions (v0.9.18)

The existing **Analyze coding activity** review now combines two locally retained
sources before approval: the captured conversation for the current ChatGPT tab,
and retrieved GitHub commit patches. No extra controls or bridge reinstall are needed.

- An explicit full commit link in an assistant reply is labeled
  **commit_link_in_assistant_reply** (a reference, **not** proof of authorship).
- A full link supplied by the user is labeled **commit_link_in_user_request**.
- Requests without links may receive **request_to_commit_topic_overlap**
  suggestions only when at least two distinctive terms overlap GitHub commit
  summary and changed-file paths. These are always **possible_only**, never
  automatic attributions. Ambiguous and unmatched requests remain unmatched.
- Codex receives a bounded, reviewable list of request snippets, truncated
  assistant statements and candidate commit SHAs alongside patch evidence.
  Test results, completion and authorship are explicitly **unverified**.
- Captured conversation text is **not** added to the ordinary evidence export.
  It is included only in the on-screen Codex review, and sent only after the
  existing explicit approval. If there is no saved conversation for the tab,
  patch-only analysis still works.

GitHub commit summaries are stored for newly fetched commits. Old cached
patches still work, but topic suggestions based on titles improve after
fresh commit capture. History scans do not contain verified original message
timestamps, so timing is not used to assert a request-to-commit connection.
Only accessible public repositories and existing retention limits are supported.

## Native Codex bridge version check (v0.9.17)

A previously installed Windows native host may accept activity events but return
`{"ok":false}` for `codex_analyze`, which produced the ambiguous "rejected the
request without details" error. The Edge extension now first sends a read-only
`codex_capabilities` probe, **without coding evidence**. The updated native
host responds with `codexAnalyze: true` and `protocolVersion: 1`.
If the installed host does not support this protocol, the panel explains that
the **Windows native host must also be updated**. The approved evidence is not
transmitted to a host that fails this check.

From the repository root in PowerShell, install the rebuilt host:

```powershell
git pull --ff-only origin main
.\integrations\chatgpt-browser\install-host.ps1
codex --version
codex login status
```

For an existing installation, the script securely reuses the 32-character
Edge extension ID from the old native host's manifest. On a first install or
when that manifest is unavailable, run
`install-host.ps1 -ExtensionId YOUR_EDGE_EXTENSION_ID` using the ID shown at
`edge://extensions`. Reopen Edge after reinstalling the host. The
installer builds and self-tests the host, then registers it in the current
Windows user's Edge native-messaging registry. This still requires the .NET 8
SDK on Windows. No new UI buttons, background Codex calls, or additional
permissions are introduced.

## Conversation-to-GitHub evidence capture (v0.9.16)

**Start & read this conversation** now preserves structured GitHub repositories and
full commit links found during the two-pass browser scan, including hrefs hidden
behind link labels. These references are saved with the corresponding message in
`gcrBrowserConversationV1` and included in downloaded conversation text.

After saving the conversation, the extension processes only the extracted GitHub
addresses through the existing public commit-patch collector. Existing/historical
links may now be fetched after an explicit full conversation capture; passive
recording alone still treats historical references conservatively.

When the captured conversation names a repository but contains **no full commit
link for that repository**, the extension checks up to **two** identified public
repositories, retrieving up to **three recent default-branch commits each**.
Successful lookups are cached for 12 hours; failed requests can retry. The
extension never scans every commit or accesses private repos without credentials.

The repository-history commits are marked **unattributed**; they prove the public
repository changed, not that ChatGPT authored the code or that a particular
request was completed. Captured commit links are also unattributed unless
separate workflow evidence establishes a connection.

The existing **Analyze coding activity** action can now send retrieved patches to
Codex for review and explicit user approval even if no structured coding task was
recorded. No new buttons, ChatGPT internal endpoints or remote backend were added.
Saved conversation text is included only as bounded excerpts in the explicit Codex review; sending requires approval.

## Codex bridge failure diagnostics (v0.9.15)

If a native messaging host replies with `ok: true` but no `output`,
the extension now explains that the installed Windows host may be outdated.
It also distinguishes a missing native result, an unrecognized response,
an empty Codex report, and host-reported errors. This replaces the generic
"Codex could not analyze the evidence" message. No new buttons.

**Updating the Edge extension does not update the installed Windows host.**
In the repository root on Windows, run:

```powershell
git pull --ff-only origin main
.\integrations\chatgpt-browser\install-host.ps1 -ExtensionId YOUR_32_CHARACTER_EDGE_EXTENSION_ID
codex --version
codex login status
```

Find the exact extension ID under `edge://extensions`. The installer needs
the .NET 8 SDK and updates the native host registered for that Edge extension;
restart Edge before retrying `Analyze coding activity`.

The native host still deliberately suppresses raw stderr and command output
from failed Codex calls because they could contain sensitive source material.
The updated error messages identify safe next steps, not a guaranteed cause.

## Simplified coding-analysis controls (v0.9.14)

The main panel retains three actions: Start/Stop, Download conversation,
and **Analyze coding activity**. Coding insights now use **one context-aware
button** throughout the flow, rather than displaying an initial Analyze
button and a second confirmation button together.

- First click: prepare a local, inspectable JSON evidence preview.
- Before approval: that same button reads **Cancel review**, and cancelling
  sends nothing.
- When the approval checkbox is explicitly checked: the same button reads
  **Run approved Codex analysis**, and sends only the reviewed package through
  the existing optional native Codex bridge.
- After running or cancelling: the primary button returns to Analyze coding
  activity. Failed analysis can be retried without silently granting consent.

Manual commit import, evidence JSON download and evidence deletion remain
available in a nested, collapsed **Advanced options → Coding evidence tools**
section. No coding pipeline was removed, and raw browser conversations are
still excluded from automatic evidence export, but bounded chat excerpts can be included in the approved Codex review.

## Capture completeness diagnostics and first-pass preservation (v0.9.13)

ChatGPT can mount a user prompt before its assistant text, and a reply seen
on an upward scan can disappear from the DOM on the downward scan.
Gentle Control Room now:

- Rechecks windows containing unmatched user messages for longer before
  moving away.
- Retains first-pass user turns and assistant replies, attaching them to
  canonical downward-pass turns when stable user-message anchors agree.
  Unanchored first-pass replies are retained with uncertain placement;
  no chronology is claimed when anchors are missing.
- Keeps previous locally saved replies when a new scan doesn't render them.
  All capture data remains in `gcrBrowserConversationV1`; raw conversation
  text is not added to the Codex evidence payload.
- Stores scan diagnostics (observed windows, disconnected windows,
  first-pass recovery counts, uncertain placements, and whether the
  ChatGPT tab was backgrounded) and includes them in the side panel and
  downloaded text transcript.

**A scan reaching the top and bottom of the scrollbar is not proof that
every ChatGPT message was loaded.** The extension explicitly reports
this limitation and continues to label possible reply gaps. There are
no new buttons, site permissions, remote API requests, or AI calls.

## Extra-slow history capture (v0.9.12)

A real Edge transcript from November 23 showed **two possible reply gaps**,
down from eight in the earlier scan, but missing early assistant replies
still warranted more time for lazy-loaded content.

The DOM reader now waits **1,600 ms** on each downward move and **650 ms**
between content-stability checks (previously 650/300 ms), waits **900 ms**
at the top, and advances in **35% viewport** increments rather than 50%.
The limit is expanded to 340 downward steps to preserve coverage for
the smaller scroll hops.

No additional UI buttons or browser permissions are required. Captures
will take longer; slower scrolling cannot recover messages that ChatGPT
never renders. Retained local snapshots still help recover older replies.

## Slower browser history scanning (v0.9.11)

The Live Archiver-derived DOM collector now pauses longer after each scroll
(650 ms on the downward pass plus 300 ms between stability checks, compared
with 160 ms and 125 ms previously). It advances by half a viewport instead
of 70%, gives the top-of-history loading pass more time, and permits up to
220 downward steps so the smaller hops do not reduce coverage.

This deliberately makes capture take longer, giving ChatGPT more time to
render replies before leaving each section. It is still limited to
browser-rendered messages; slower scanning alone does not guarantee a
complete history.

## Browser history ordering and reply retention (v0.9.10)

A real Edge export on November 23 showed eight possible reply gaps and user
prompts out of chronological order. This release fixes two underlying causes:

- ChatGPT's `fallback-turn-N` numbers are relative to the currently rendered
  window. They must **not** be used to globally sort a virtualized transcript.
  The reader now rebuilds a fresh top-to-bottom DOM pass on each capture,
  follows scroll direction for passive observations, and restores the prior
  scroll position.
- Previously the background worker merged arbitrary individual message
  windows, sometimes prepending newer user turns ahead of older ones.
  Snapshots now merge **by user turn**, using stable message identifiers or
  unambiguous matching prompt text. When the new DOM scan reaches both ends,
  its observed user-turn order takes precedence, while old assistant replies
  are retained under their matching prompts.

The DOM reader also pauses until each scroll window's message units settle
before advancing, reducing the chance of capturing a prompt before its reply
has appeared.

A complete DOM pass does not guarantee that ChatGPT loaded every historical
reply. Missing texts that were **already erased from Edge storage** cannot be
reconstructed from the browser alone; previously downloaded transcript files
remain separate backups. The sidebar still reports potential gaps and capture
limits. No remote ChatGPT API or new permission was added.

## Browser transcript duplicate cleanup (v0.9.9)

Following a real Edge export on November 23, the browser reader now prefers
actual assistant Markdown content instead of a longer wrapper that can include
tool-progress/activity labels. When the same assistant reply appears twice
with different markup, saved snapshots are cleaned **on read**, as well as
during the next capture. The deduplicator uses substantial overlapping
five-word sequences and only collapses adjacent assistant messages; unrelated
answers remain separate. If one rendering is only progress notes plus the
final response, the cleaner final response is preferred.

This does **not** imply the five reported possible reply gaps are fixed.
Messages not loaded by ChatGPT's DOM remain unavailable to the extension.
The side panel continues to report possible gaps and incomplete coverage.

## Simple side panel (v0.9.8)

The main view has just **three actions**: **Start & read this conversation**
(or **Stop recording** while active), **Download conversation**, and **Analyze
with Codex**. Start also performs the first browser conversation capture
automatically. Analyze still opens an explicit evidence review and approval
step before contacting the optional local Codex bridge.

Manual re-scan, deletion, evidence JSON export, commit import, raw message
counts and the older metadata-based summary remain available in the collapsed
**Advanced options** section. No data or functionality is removed; only the
initial interface is simplified.

## Install / update

1. Update your checkout: `git pull --ff-only origin main`.
2. Open `edge://extensions`, switch on **Developer mode**, and use **Load unpacked**
   to select `integrations/chatgpt-browser/extension` (only if not already loaded).
3. For an existing unpacked extension, click **Reload**. Version must read
   **0.9.23**. Reload the ChatGPT tab itself as well.
4. Open a ChatGPT conversation, open the extension side panel, and select
   **Start for this conversation**. This one explicit action automatically
   tags the session as coding-related and enables local workflow classification,
   task-boundary detection, and public GitHub commit evidence collection.
   No extra coding-work or workflow toggles are needed. Start also classifies
   already-rendered requests and assistant replies as historical evidence
   (up to 60 historical request boundaries). The explicitly labeled Start
   button also saves currently rendered message text locally in Edge as a
   separate browser conversation snapshot.
5. The extension recognizes complete GitHub commit URLs in assistant HTML
   links **or visible plain text**. If ChatGPT renders only a link label
   with no accessible URL, paste the complete GitHub commit URL in the
   **Evidence → GitHub commit URL** field and click **Import commit evidence**.
   This is a manual fallback, not automatic access to hidden ChatGPT tool calls.
6. Use **Export evidence JSON** in the extension panel. No Windows steps required.

For recording, the extension is standalone. The optional Codex integration uses
`nativeMessaging` to contact a user-installed local host; it does not require
opening the Windows dashboard.

The extension's network host permissions are restricted to ChatGPT and
`https://api.github.com/*`; no blanket access to GitHub webpages or the
computer's filesystem is used.


## Optional Codex analysis — in the Edge side panel

The extension can analyze its already recorded tasks, recurring patterns, and
retrieved GitHub patches using **your signed-in local Codex CLI**. There is no
DeepSeek key, Windows dashboard, backend, or auto-analysis timer.

1. Install and sign in to Codex CLI. Confirm `codex --version` and
   `codex login status` both work in PowerShell.
2. Install the optional native bridge (requires .NET 8 SDK to publish it).
   In the repository root, run:

   ```powershell
   git pull --ff-only origin main
   .\\integrations\\chatgpt-browser\\install-host.ps1 -ExtensionId YOUR_32_CHARACTER_EDGE_EXTENSION_ID
   ```

   Copy the exact ID from `edge://extensions`. The installer publishes a
   standalone host under `%LOCALAPPDATA%\\GentleControlRoom\\BrowserNativeHost`
   and registers it for that Edge extension ID only. **Do not** launch the
   Windows desktop application. Restart Edge if you installed Codex CLI after
   opening the browser, so its PATH is refreshed.
3. Reload the unpacked extension from `edge://extensions` (v0.9.23).
4. Open a ChatGPT conversation with actual public commit links. Click
   **Analyze coding activity with Codex** once. No preview or approval checkbox
   is required. The extension first checks the patches and bridge.
5. Codex runs once with `codex exec --sandbox read-only --ephemeral`, using
   bounded evidence. The isolated report appears in the panel without changing
   the normal stored history.

The package contains retrieved public GitHub file patches and bounded
request/reply excerpts from this tab. Raw browser event chronology is excluded.
Chat excerpts and even public patches can contain sensitive information.
Clicking the analysis button authorizes sending the bounded evidence through
the local Codex CLI to OpenAI. Neither Start recording nor loading the side
panel sends anything to Codex automatically. The host does not accept
user-supplied shell commands or update the repository. If Codex is missing,
the bridge is not installed, or analysis fails, local recording remains
available.

## What is captured

- Opted-in session start/stop timestamps with a fresh random local session ID.
- Visible message counts and code-block counts, where available.
- An automatic coding-work tag when you start recording, plus locally classified
  workflow stages. User text is inspected transiently only while recording is ON
  and is never saved in coding evidence. The separate browser conversation
  snapshot stores message text only after the explicitly labeled Start/capture action.
- The **complete currently rendered assistant response** is inspected
  transiently for GitHub links and code-block structure, including links outside
  nested text wrappers, late-streamed content, and URLs beyond 12,000 characters.
  Multiple distinct commit links in one response are sent as a bounded batch,
  with independent per-link acknowledgement and retries on future scans.
  Links observed during streaming remain counted even if a later render removes
  them. GitHub references are reduced to `owner/repo` plus the 40-character SHA.
- Per-response `assistant_evidence` contains **only structured metadata**:
  `observedCharacters`, `observedCodeBlocks`, `observedCommitLinks`,
  whitelisted `mentionedStages` and `commandFamilies`, and opaque
  response/task IDs. A single snapshot is updated during streaming; the raw
  assistant response, source code and exact shell commands are never saved
  by this scanner.
- While recording is ON, the extension can fetch a matching public
  commit's changed file patch hunks directly from GitHub's public API. It stores
  bounded, filtered patch data locally along with the link's session ID.
- A downloadable `gentle-control-room-evidence.json` including recorded
  chronology, commit references and available exact patches.

The live message observer detects commit URLs in rendered ChatGPT markup.
The separate two-pass transcript scan also retains hidden href destinations and
repository names. If only a repository is known, bounded public GitHub history
discovery supplies recent, explicitly unattributed commits; no private
repository or hidden ChatGPT tool call is accessed.

The v0.9.5 capture cleanup also removes ChatGPT's accessible
speaker-prefix label ("ChatGPT said:") even when the label is alone or not
followed by a newline. Empty label-only assistant placeholders are excluded
from new captures and older stored snapshots. This does not reconstruct
missing assistant messages that were never exposed in the browser DOM.

## Live Archiver reader integration (v0.9.6)

Gentle Control Room now uses a DOM-only, adapted reader based on
[Live Archiver](https://github.com/hexnod/live-archiver) by Mark West
(v1.2.10, Apache 2.0). The adapted source is
`extension/live-archiver-reader.js`, with the upstream license and copyright
notice under `extension/third_party/LiveArchiver-LICENSE` and
`extension/third_party/LiveArchiver-NOTICE`.

**What we reused:** Live Archiver's modern ChatGPT turn/message-unit selectors,
the paired user/assistant extraction model, the in-memory message cache, a
bounded two-pass history collection (go to the top, walk down), and scroll-position
restoration. We keep our pre-existing GitHub commit evidence collector,
workflow classifications, repeated-pattern detection, consent UI and local
per-conversation transcript persistence.

**What we deliberately did not import:** Live Archiver's authenticated requests
to ChatGPT's internal `/api/auth/session` or `/backend-api/conversation/...`
endpoints, token handling, attachment retrieval, external image downloads, or
its side-panel UI. Our reader reads only the currently displayed DOM and turns
loaded while scrolling. It makes **no network requests**. Long chats can still
be incomplete; the side panel reports whether both ends were reached, which
is **not proof that every message was loaded**. The older metadata-only
summary is unchanged; the actual chat text appears in **Conversation from
browser**, stored separately from Codex evidence.

Use the same existing unpacked Edge extension folder. No build, npm install,
additional API key, new permissions, or separate Live Archiver installation
is required.

### v0.9.9 response recovery

A regression in v0.9.6 could lose assistant replies even while user prompts
were present. The revised reader checks alternate assistant message units
rather than trusting an accessibility-label-only wrapper. At each history
window, the older observer also records compatible user/assistant nodes. When
the primary parser misses a reply, the two sources are merged by matching user
prompts; incomplete replies are replaced by longer, compatible ones without
duplicating them. The reader preserves paragraph breaks instead of flattening
the DOM's `textContent`.

The sidebar reports a **possible reply gap** when user messages appear
consecutively without a recorded assistant reply. This is a diagnostic, not
proof that an answer ever existed. The raw transcript and any recovered replies
remain solely in the local `gcrBrowserConversationV1` store, separately from
Codex evidence. Automated test fixtures cover sibling units and out-of-turn
assistant messages; a real Edge export is still necessary to verify coverage
against the live ChatGPT interface.

## Read the real conversation directly from the browser

The extension can now capture the **actual text of rendered ChatGPT messages**,
including user requests, assistant replies and visible code blocks.

1. Open the ChatGPT conversation and select **Start & read this conversation**.
   The extension uses a bounded Live Archiver-derived two-pass scan: first
   reach the earliest available browser-rendered turn, then walk forward
   collecting available replies, and restore your scroll position.
2. Read **Conversation from browser** or select **Download conversation (.txt)**.
3. To load more history, scroll upward in ChatGPT and select **Capture
   conversation from browser** again. The extension retains previously captured
   turns and merges newly seen messages rather than replacing the record.
4. To erase it, select **Delete captured conversation**. The global
   **Delete stored evidence** action also erases captured conversations.

The explicitly labeled **Start & read this conversation** button authorizes
reading rendered messages alongside coding metadata. Later **Capture
conversation from browser** clicks extend that snapshot with newly seen turns
and deduplicate repeated messages. Only these actions
transfer raw message text into the extension's **local Edge storage**,
under `gcrBrowserConversationV1`. Conversation snapshots are kept separate
from `gcrEvidenceV1`. It is not transmitted during capture or ordinary
evidence export. Limited excerpts may appear in the optional Codex payload and are sent to the model only after the explicitly initiated one-click analysis passes the evidence checks. Capture itself
does not contact any model or remote service.

The extension cannot fetch hidden conversation history through an API. It
remembers turns seen while scrolling and merges later captures using stable
message identifiers or normalized text. Newly captured windows with no shared
messages have **uncertain chronological order** and are flagged accordingly.
There is still no guarantee of a full history (ChatGPT can virtualize or unload
older turns). Each retained conversation is limited to 160 messages /
350,000 characters (8,000 per message); the middle is trimmed if necessary,
and truncation is reported. Up to six session snapshots are retained for
up to 30 days, subject to a storage-size limit.
The exported text may include secrets and other sensitive content; handle
downloaded files accordingly.

## Conversation summary

The **Conversation summary** section in the Edge side panel automatically shows
a readable overview of the current recording (or the most recently recorded one).
After **Start for this conversation**, it includes already-rendered historical
requests and new coding activity, dominant workflow themes, referenced GitHub
repositories, patch availability, and recurring evidence patterns. It refreshes
as new events are recorded. Click **Download summary** to save a local text copy.

The summary is generated deterministically from the existing structured
`gcrEvidenceV1` evidence in Edge's `chrome.storage.local`; it is recomputed
when the panel opens. Exports include
`analysis.conversationSummaries` with one bounded summary per recorded session.
No separate transcript store, remote server, AI call, or permission is needed.
**Delete stored evidence** removes the source records, and therefore the summaries.

This is a **coding activity summary, not a semantic recap of everything said**.
The separate opt-in browser capture saves a bounded subset of rendered
conversation text. It can describe requests and reported actions, but cannot
verify edits or outcomes without actual source or execution evidence. Messages ChatGPT has unloaded and unrelated conversations
are not included. Old links remain passive-only until an explicit conversation
capture, which can now collect their public GitHub patches.

## Coding tasks and repeated-workflow analysis (v0.8)

**Export evidence JSON** now includes a new top-level `analysis` object:
`analysis.tasks`, `analysis.patterns`, `analysis.coverage` and
`analysis.limitations`. The raw `events` and `commits` records remain
unchanged and available for auditing. No new interface, external API key,
DeepSeek request, or Windows software is required.

The analysis includes `tasks[].responseMetadata`, summarizing code-block
counts, observed commit-link counts, and the maximum rendered response length.
These are **observations of ChatGPT output, not evidence that tests ran, code
was edited, or deployment succeeded**. Assistant stage mentions and shell command
families (for example, `git` and `npm`) are reported only as whitelisted labels,
not as verified actions. Raw response text, commands, code blocks,
and non-GitHub links are not copied into the event log. GitHub patch capture
continues to use the existing filtered public-commit retrieval mechanism.

The local analysis now uses **observed user-request boundaries** first. A new
request appended after an observed turn gets a local task ID; subsequent assistant
responses and commit references carry that relationship. Multiple requests in one
conversation produce separate conservative tasks. These boundaries do not claim to
identify a semantic goal spanning several follow-up requests. Stage sequences can
include several categories observed in one request, in textual order. They are
request classifications, not verified actions.

Messages mounted when recording begins are scanned for historical request
boundaries, stages and assistant response metadata. Their existing commit
references are **historical** and do not trigger retrieval in the passive observer.
An explicit conversation capture can separately fetch their patches as
unattributed evidence. A new link streamed into an old response can be captured
as unattributed, since that response has no supported new-task boundary. Streaming text,
delayed link attributes and rerenders with stable message identities are observed
without requiring a working count detector. Raw DOM IDs stay in memory; only local
opaque IDs are saved. Missing identities, initially empty timelines and prepended
history produce **uncertain** boundaries rather than confident associations.

Each commit-reference event has one of four `attribution.state` values:
- `automatic`: a new assistant response is linked to a supported request boundary;
- `manual`: the user explicitly selected a task in the Evidence task selector;
- `unattributed`: no supported relationship exists (the default for manual imports);
- `historical`: the commit reference was already visible at workflow opt-in.

Unresolved references appear in `analysis.unattributedCommits` and in the Evidence
section. To associate one later, paste its full commit URL, select a task with an observed request boundary, and import
again. Legacy time-only episodes cannot be selected as explicit tasks. The original observation remains in chronology, with `resolved: true` in
analysis once supported association exists. Public patches are cached once per
repository/SHA, even across sessions. A commit reference is not proof of creation,
authorship, successful implementation, test execution or deployment.

The JSON analysis now includes `captureDiagnostics`: counts of GitHub reference
events by discovery (assistant/manual), attribution (automatic/manual/unattributed/
historical/unknown), and unique nonhistorical commits by retrieval status
(text patches/metadata only/unavailable/not cached). Historical references are
reported separately because they are intentionally not fetched. This is an
audit aid for determining whether capture and attribution actually succeeded;
it does not establish commit authorship or whether a task worked.

The exported `analysis.captureDiagnostics.workflow` also reports whether recorded
sessions actually produced coding evidence: `sessionsStarted`,
`sessionsWithRequestBoundaries`, `sessionsWithoutWorkflowEvidence`,
`requestBoundaries`, `assistantResponses`, `workflowStageEvents`,
`visibleCountUpdates`, and `automaticCodingTags`. A session with only
message counts and the automatic coding tag is reported as having **no workflow
evidence**. This identifies a missing request/commit capture signal, but does
not establish whether the user submitted a new coding request after opting in.

The export envelope remains version 1 with its existing `events` and `commits`.
`analysis.version` is now 2. Existing task fields remain, with additive `taskId`,
`requestId`, `responseIds`, `workflowStages`, `attribution`, `filesChanged`,
`lineChanges`, `completedAt` and `verification`. Completion and verification remain
unknown. Supporting event indices are computed against the current export, while
stored local request/response IDs preserve relationships through retention changes.
Patches remain solely in `commits`, never duplicated in task or pattern output.

Legacy stage/tag events still use the **45-minute inactivity fallback**, explicitly
marked uncertain. Legacy commits without an explicit relationship are exported as
unattributed, including old manual imports; time proximity alone does not attach them.

Patterns need **two distinct tasks** and list their supporting task IDs and commit
references where available. They include ordered request sequences, repository and
file-category recurrence, changes referenced after test-related requests, and files
changed in distinct commits. Code-change patterns require distinct commit SHAs;
repeated references to one commit never constitute repeated modifications. None of
these patterns verifies execution or success. No external AI service is contacted.

The first export may include historical tasks from already-rendered messages,
marked `historical: true`. Repeated historical stage classifications can support
metadata patterns, not proof of executed actions. Code-change patterns still
require attributed distinct commits with captured patches. Unrendered older
turns cannot be recovered; no undocumented ChatGPT API is used.

The extension does not inspect other tabs, cookies, session tokens,
conversation titles/URLs or any arbitrary local Git repositories. It does not
transmit private ChatGPT text or patches to DeepSeek or any AI service. Fetching
a public commit sends that public repository and SHA to GitHub. Export is a
local browser download.

## Data lifecycle / consent

Recording starts OFF. Clicking **Start for this conversation** enables both
local workflow analysis and an automatic coding-work tag, without extra switches.
**Stop recording** revokes collection for that conversation; changing conversations
also stops it. Each new conversation requires separate consent. **Delete stored evidence** in the
side panel removes recorded events and cached code patches. Deletion does not
stop an already active recording; use **Stop recording** separately.

Browser storage retains at most 30 days, 1,500 metadata events and 30 commit
records, with an approximate 3.5-million-character overall limit. Individual
file patches are bounded; dangerous filenames and some obvious token formats
are filtered. **Filtering is not a guarantee of removing every secret**;
review exported JSON before sending it to any model or person. Browser profile
data might be backed up by the operating system; no encryption-at-rest claim
is made beyond browser/OS protections.

## Scope and limits

The extension cannot read hidden ChatGPT connector activity, remotely executed
tool calls without a displayed commit link, or uncommitted local source files.
It does **not** automatically infer authorship, working results, testing,
successful implementation, or deployment. It does not prove that a visible
commit was created by ChatGPT. Private GitHub repos requiring credentials are
not supported. Large or binary patches are omitted. ChatGPT virtualized
message history may omit older rendered links and requests.

This is an **evidence collection and export MVP**, not a complete agent that
already learns entire jobs or runs DeepSeek automatically. The JSON is intended
for subsequent deliberate pattern analysis. For example, provide it in this
conversation for analysis after reviewing its contents.

## Debugging

If an export has `session_started` events but no `workflow_stage` events,
confirm that recording is ON and the ChatGPT page observer is connected.
If `github_commit_ref` is missing, confirm a complete 40-character
GitHub commit link appears **after recording begins** inside an assistant reply,
not just in a user message or in a historical assistant response. The scanner
does not recover links hidden behind inaccessible client-side actions or messages
that ChatGPT has unmounted from the DOM. In the exported JSON, `commits` entries describe available
GitHub patches or `status: unavailable` if the public API fetch failed.
Reload both the extension and ChatGPT after updating the source.

Install test dependencies with `npm ci --ignore-scripts`, then run the browser
regression tests without building the Windows app:

```powershell
node --check integrations/chatgpt-browser/extension/background.js
node --check integrations/chatgpt-browser/extension/analysis.js
node --check integrations/chatgpt-browser/extension/content.js
node --check integrations/chatgpt-browser/extension/sidepanel.js
node --test integrations/chatgpt-browser/tests/extension.test.mjs
```

## Verify v0.8 in Edge

1. Reload the unpacked extension and ChatGPT. Open a conversation with an existing
   assistant commit link. Click **Start for this conversation** once; both coding
   tagging and local workflow analysis begin automatically.
2. Export: that reference should be historical, with no new GitHub patch retrieval.
3. Submit a new coding request. When a subsequent assistant reply displays a full
   public commit URL, export again. Check its request/response IDs, task ID, automatic
   attribution, and retrieval status. Streaming or plain-text URLs also work.
4. Submit a separate coding request in the same chat. Check that it has another task
   ID. Multiple links in one assistant response should stay on the first task.
5. Import a public commit with the selector set to Unattributed. Verify it is absent
   from task commit lists. Select its intended task and import again to associate it.
6. Repeat a request sequence in another task; inspect supporting task IDs in patterns.
7. Stop recording or navigate away. No further evidence should arrive. For a slow
   retrieval, delete evidence while it is pending; the patch must not reappear.

Limitations: a newly mounted message is not necessarily newly authored. Unsupported
or virtualized markup may leave evidence uncertain, and unseen history cannot be
recovered. Identical requests without stable DOM IDs are conservatively deduplicated.
Each request is a candidate task, so semantic multi-request task merging is not claimed.

## Local code-pattern analysis

The existing Evidence section shows code patterns from `analysis.patterns`, with
supporting task counts and clickable commit references. JSON exports include the
same results plus `supportingEvidence` entries linking task IDs, commit keys and
file paths; no patch text is duplicated.

Three deterministic rules inspect retained GitHub patches:
- **Repeated file modifications:** changed source-file hunks for the same
  repository/path across tasks (existing `same_file_in_distinct_commits` type).
- **Repeated testing changes:** added or modified source files under test/spec
  directories or with common test/spec filenames (`test_file_changes`).
- **Repeated error-handling additions:** added catch/except, throw/raise, assert,
  Swift guard, or single-line conditional return/throw/raise syntax
  (`error_handling_additions`). Generic conditions alone are insufficient.

Every code pattern requires at least two distinct attributed tasks and two distinct
commits. Two commits on one task, repeated references to a single commit, missing
patches, metadata-only retrievals and unchanged context cannot establish recurrence.
Patch inspection stays local and bounded to captured evidence limits. These are
lexical observations, not a parser or proof of intent, quality, execution or success;
unrecognized languages, multiline guards and unusual test names may be missed.
Existing request-stage patterns remain separately labeled metadata observations.

To verify, reload the unpacked extension and open Evidence. A one-task/two-commit
recording should show no recurring code patterns. Once two attributed tasks have
matching patch evidence, the list shows the pattern, task count and commit links.
Export JSON to inspect `basis: "captured_patch_changes"`, supporting paths and
commit references. Run `node --test integrations/chatgpt-browser/tests/extension.test.mjs`
for the regression suite. No additional permissions, dependencies or APIs are needed.

### Approach quality
The native host optionally assesses five RigorBench-inspired workflow dimensions in the existing Codex analysis. The extension validates cited task/finding IDs and transfers the optional assessment to CodeAnalyzer. Update the web app before updating the extension and reinstall the Windows native host to use the updated prompt. Legacy reports remain supported by the updated web app. The result is an adapted evidence-limited rubric, not an official benchmark or employee performance rating. No separate AI call is made.


### Automatic CodeAnalyzer analysis (Edge)
Version 0.9.49 enables automatic analysis while the extension is enabled; there is no sidebar toggle. Only named ChatGPT conversation tabs are checked. Bounded mounted messages with explicit assistant GitHub commit links and real request-linked source patches can be sent to the signed-in Codex CLI after a stable completed reply. The sidebar has one manual Analyze button; reports persist and sync to the dashboard without opening or focusing tabs. A bounded local ledger retains conversation fingerprints and processed commit identifiers across reloads and restarts, including retry limits. No new transcript archive is created by this workflow. Disable the extension in Edge to stop automatic analysis. Normal Codex usage applies. Existing reports are retained, but manual archive controls and draft downloads are no longer in the sidebar. Old reports predating the new ledger may be analyzed again once. Background DOM scanning is bounded and can miss evidence in unmounted history.

### Repository history quality (0.9.50)
Known public repositories are discovered from saved report evidence. The background worker checks them on a bounded schedule, reviews up to 12 recent default-branch commits initially and only new commits when the previous reviewed head is in the window. Large or inaccessible patches are omitted with partial coverage recorded. This uses the existing Codex bridge and does not send conversation text for repository reviews. Historical reviews are stored separately by metadata in the normal archive; no fake request turns or completed task claims. At most six repositories are tracked; public GitHub rate limits apply. Private repositories cannot be backfilled by the unauthenticated browser fetch. Disable the extension to stop automatic reviews. Publish the dashboard version that supports projectReview before reloading 0.9.50.

### Phase 6: dashboard remediation (0.9.51)
Publish the matching CodeAnalyzer build and reinstall the Windows native host once before reloading the extension. Fix issue is available on mixed/weak code quality observations with real project evidence. The extension verifies the exact archived criterion, scopes the request to supported cited regular files, and the Windows host requires a local confirmation before retrieving current public files and sending them to the signed-in read-only Codex. No source checkout or repository commands are executed by the model. Full-file replacement proposals are checked against the approved paths, a Git diff whitespace check runs, and a separate local branch/commit is prepared without touching main. Review the complete diff in the dashboard. A second Windows confirmation is required to publish that branch and open a draft PR; this requires Git and authenticated GitHub CLI (`gh auth login`) with write access. No force push or merge. Normal GitHub Actions checks may run on the branch; no runtime tests are claimed by the host. A merged change is eligible for normal automatic repository reassessment. Public repositories only; maximum 8 supported existing files, 42 KB current source, 40 KB diff. Dependency manifests, hidden paths, workflow files and suspected credential paths are excluded. No new file creation in this stage. If already fixed or no supported correction exists, Codex can return no change. Local workspaces are retained under LocalAppData/GentleControlRoom/Remediation, limited to 20; prepared receipts and review diffs are retained separately in extension local storage (up to 8). Disable the extension to stop automatic analysis; remediation is never automatically triggered.

### Direct main corrections (0.9.53)
Supersedes draft PR publishing. Reinstall the native host, update CodeAnalyzer and reload the extension together. Prepare fix still creates an isolated local commit and reviewable diff. Push to main requires a separate Windows confirmation, GitHub CLI login and write access. Only repositories whose default branch is main are supported. The host proves the proposed commit has exactly one parent matching the prepared main HEAD, checks remote main again after approval, and uses an exact Git lease as an atomic expected-HEAD check. This permits only a one-commit fast-forward, never a history rewrite. Branch protection remains in force. If main moves, prepare again. No remote correction branch or pull request is created. A successful push is confirmed by reading the remote main ref; configured CI/deployments may start immediately, and local runtime tests have not run. Existing repository review scheduling handles subsequent reassessment; the score is not changed on push alone.

### Live fix progress (0.9.54)
The native host sends bounded stage events while a correction runs. The extension keeps the current stage available to the dashboard; intermediate frames never complete the native request. The progress bar counts completed stages, not model tokens or time estimates. Codex execution remains read-only and no raw terminal output is streamed. Reinstall the updated native host, reload the extension and publish the matching dashboard.

### Historical correction evidence (0.9.56)
Dashboard and extension report retention can diverge. Fix requests first match normalized archived observations; if the original report is missing, the extension independently retrieves the exact cited public commit patches and checks supported file membership before allowing a historical correction proposal. Historical descriptions are treated as untrusted observations and rechecked against current source. No new analysis report or native host upgrade is needed from 0.9.54+. Windows approval and direct-main safeguards remain unchanged. Inaccessible or omitted historical patches are reported explicitly, never accepted on a dashboard claim alone.

### Large source correction support (0.9.57)
Reinstall the native host and reload the extension. Preparation accepts up to 150 KB per source file and 200 KB combined (350 KB encoded context). Codex proposes up to 24 exact, unique, non-overlapping search-and-replace edits, at most 32 KB combined before/after text; the host applies them against the current source in memory and validates the resulting diff. Large files no longer need to be returned in full by Codex. The existing approval, scope, secret screening and direct-main protections remain unchanged. No local runtime tests are executed. If a request exceeds these limits, select individual issues.

### ChatGPT correction handoff (0.9.58)
From the dashboard's Send fix to ChatGPT dialog, open the extension review page. Choose an existing ChatGPT conversation and explicitly approve its exact prompt. The extension validates historical evidence or the saved local correction; it does not accept arbitrary dashboard messages. It uses the visible composer and Send button, preserves existing drafts, consumes each request once, and distinguishes a confirmed user message from an unconfirmed click. No native host is needed. ChatGPT executes any subsequent repository work separately. The manual copy option remains available.

### Direct ChatGPT delivery (0.9.61)
The dashboard's explicit Send directly to ChatGPT click now authorizes the structured correction without a separate review tab. The isolated content script requires a trusted click with the matching request scope. One open conversation is selected automatically; enter its exact URL if multiple chats are open. Existing drafts are preserved, and a session ledger suppresses replay and repeated identical submissions for five minutes. No native host changes.
