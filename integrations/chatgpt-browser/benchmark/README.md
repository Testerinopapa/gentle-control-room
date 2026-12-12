# OWASP Benchmark integration: vulnerability-first roadmap

This development-only baseline uses **OWASP Benchmark Java 1.2** at [pinned upstream revision](https://github.com/OWASP-Benchmark/BenchmarkJava/tree/1357c9b0250a5d39558e1ded1dac609d63b18318). The inventory is derived from its actual [expected results](https://github.com/OWASP-Benchmark/BenchmarkJava/blob/1357c9b0250a5d39558e1ded1dac609d63b18318/expectedresults-1.2.csv), not a new benchmark. Only aggregate label counts are committed. The upstream file remains the authority. The existing 97 upstream rule-regression cases remain separate and must continue passing.

## Run the inventory

From the repository root:

```powershell
node integrations/chatgpt-browser/benchmark/baseline.mjs
```

To independently verify the inventory against upstream, obtain the pinned expected-results file (not a newer revision or an Excel export) and run:

```powershell
node integrations/chatgpt-browser/benchmark/baseline.mjs --expected "C:\path\to\expectedresults-1.2.csv"
```

The verifier checks the Git blob digest, validates the label schema and compares all category counts. Preserve the original line endings. No network access, application installation or scanner execution occurs in this command.

## Initial capability gap

Only CWE-614 (Secure cookie flag) is a candidate mapping for the existing extension's zap:cookie-secure rule. Upstream positive and negative cases include behavior in HTTP POST responses, not just the initial page load. All other benchmark categories lack a corresponding vulnerability detector in the current extension. This is a scope comparison, not a judgment about effectiveness of unrelated passive checks. All 2,740 cases are unexecuted; there is no recall, false-positive rate, or score.

## Next milestone: actual lab execution

Use a dedicated, owner-controlled, loopback-only isolated OWASP Benchmark instance; keep the public-site audit preflight unchanged. No test targets may be inferred from the current browser tab, arbitrary URLs or production audit reports. The existing public audit deliberately excludes local/private destinations, so a separate development-only runner must exercise the actual rule using lab response evidence. Record case identity and execution completeness separately from findings. Do not generate detections from expected labels. First validate the 67 secure-cookie cases, including negatives, on real lab responses. Keep raw cookie values out of persisted artifacts. For broader assessment use the established ZAP scanner in that isolated lab and the official [BenchmarkUtils scorecard generator](https://github.com/OWASP-Benchmark/BenchmarkUtils), not a new scoring framework. Compare measured results on the same case set, with unsupported and unexecuted cases disclosed. Do not submit incomplete scan results as a full-suite score.

No changes to the extension, native host, public-site permissions, live audit UI or runtime requests are included in this commit.

## ZAP-native isolated smoke gate

The separate [GitHub Actions workflow](../../../.github/workflows/vulnerability-lab.yml) now invokes the actual ZAP 2.17.0 engine against the pinned upstream application in two disposable containers. The upstream WAR is built unchanged; Tomcat uses the upstream remote configuration with a lab certificate. The scan-time network is internal, without published ports or host networking. Only the fixed lab target and two case paths are accepted. The build uses network access to resolve upstream dependencies. The ZAP version tag and Tomcat/Maven tags are not immutable digests; the ZAP image ID is captured at execution and used for the run. No external application is scanned.

ZAP's [requestor job](https://www.zaproxy.org/docs/desktop/addons/automation-framework/job-requestor/) makes the normal lab POST requests, and its [native alert assertions](https://www.zaproxy.org/docs/desktop/addons/automation-framework/test-alert/) require alert 10011 for BenchmarkTest00087 and require its absence for BenchmarkTest00016. Both must return successful cookie-bearing responses before a result is accepted. The official ZAP passive rule handles detection; no new scanner or synthetic response generator is introduced. This is a two-case smoke gate, **not** a full suite score or a browser extension end-to-end test. No results are claimed until CI executes successfully. The next expansion is the 67-case cookie category and an extension-versus-ZAP comparison; use BenchmarkUtils for full benchmark scoring. Active vulnerability probes are not enabled by this gate.

Run in GitHub Actions (Isolated vulnerability lab). No Windows extension update or host install is needed.

## Reuse-first reset (2026-12-11)

The custom Docker/Tomcat and two-case ZAP plan is paused after four failed lab runs. Its original workflow is preserved as `legacy-vulnerability-lab.yml.disabled` for reference; it is no longer executed by GitHub Actions. Existing extension tests remain unchanged.

The active workflow now checks out the Apache-2.0 licensed official [zaproxy/action-af at c41784dfded31e10c69d78896700f48e5fd5fa3a](https://github.com/zaproxy/action-af/tree/c41784dfded31e10c69d78896700f48e5fd5fa3a) and reproduces the upstream Check run steps with unchanged upstream plans. The reference [run 25556105119](https://github.com/zaproxy/action-af/actions/runs/25556105119) succeeded. The plans request localhost nginx only and test request execution, environment variable passing, intentional failure handling and SARIF creation. They are not vulnerability detection benchmarks. The upstream action uses its default stable image tag, as in the reference workflow; this is not an immutable image digest. The checkout is the upstream action repository, not this product's checkout.

The official ZAP-maintained [OWASP Benchmark workflow](https://github.com/zapbot/zap-mgmt-scripts/blob/94dd7b5e50daba3db4bea4ae469825195f571ed9/.github/workflows/zap-vs-owasp-benchmark.yml) has a verified successful [run 48657615890](https://github.com/zapbot/zap-mgmt-scripts/actions/runs/48657615890). It uses the official owasp/benchmark image and upstream startup script, rather than a custom Tomcat build. It also has host networking, mutable image tags, publication credentials and active scanning; do not blindly copy those aspects. Reuse the official lab deployment and plans only after verifying isolated execution and source/version provenance, without upstream publishing steps. No full benchmark score or product detection result is claimed by this reset.

Follow the repository-root AGENTS.md reuse-first policy for subsequent changes.

### Phase 02: official Benchmark deployment

The upstream Action reproduction passed in [our run 48877848769](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48877848769). The next job reuses the official `owasp/benchmark` image by the exact manifest digest observed in the successful [upstream run 48657615890](https://github.com/zapbot/zap-mgmt-scripts/actions/runs/48657615890), its `runRemoteAccessibleBenchmark.sh` entrypoint, and upstream readiness check. The only deployment adaptations are binding the published port to loopback on a disposable GitHub-hosted runner and requiring a successful HTTPS readiness response. The service has ordinary Docker bridge networking during this readiness-only phase (not an egress-isolated scan lab); no active scan, third-party targets, host networking, secrets, or publication steps are included. Before active scanning, verify a separate egress-isolated runtime.

Record the actual source revision and expected-results blob inside the image. The pinned image is not assumed to contain the previously pinned source revision. A matching label blob is necessary, not sufficient, for equivalence of benchmark runs. Do not score detections until the source and labels are reconciled and the upstream plans actually execute. The existing smoke and browser regressions remain independent.

### Phase 02B: isolated-runtime verification

Both the upstream action smoke and official Benchmark readiness passed in [run 48878663862](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48878663862); browser regressions passed in [run 48878663851](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48878663851). The next run retains the exact official image and startup command, with no published ports. Boot may resolve dependencies over an ordinary bridge; after readiness, disconnect that bridge and verify the app is attached solely to an internal Docker network with no port bindings. Repeat readiness from the pinned official ZAP image on that network. No scanner plan is invoked. The ZAP image digest is from the successful upstream run cited above. Print actual image/source/label identifiers both to logs and the summary so the next turn can reconcile them. This proves readiness and Docker network configuration only, not detection. This stage remains unverified until CI completes.

Next objective after this gate: choose and validate one existing upstream lab plan against the verified image provenance and internal-only runtime; do not import a batch of unverified plans.

### Phase 02C: exact runtime provenance gate

[Run 48887984305](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48887984305) verified the internal-only runtime and HTTP 200 readiness; [run 48887984135](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48887984135) passed browser regression checks. The official image contains BenchmarkJava revision [00bcf97075c409b6762d343496e75046b6a64716](https://github.com/OWASP-Benchmark/BenchmarkJava/tree/00bcf97075c409b6762d343496e75046b6a64716), 538 commits behind the inventory source revision. The expected-results file was independently fetched at the actual runtime revision: its Git blob is exactly f23eeced4626da5597a1e182942d43e874c3a53f (2,740 cases). Thus the labels match, but the two source revisions are not interchangeable. Future measured results must identify the actual runtime revision. The inventory's original source citation remains valid for its labels.

The provenance step now fails if either the runtime revision or expected-results blob changes. The new gate has not yet run. Next: adopt a single existing upstream lab plan, scoped to the internal-only target and its verified runtime. No vulnerability detection result has been produced.

### Phase 03A: first upstream detection plan

[Run 48888977313](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48888977313) passed the exact source and label provenance gate, and [run 48888977113](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48888977113) passed browser regression checks. The first detection plan selected is the official XSS benchmark: its vulnerable-case list exactly matches the verified runtime's 246 positive labels among 455 XSS cases. The upstream reference run reported 455 scored entries for this plan, versus 295 entries for 268 path traversal cases; XSS is the clearer first candidate, but entry counts alone do not prove unique case coverage.

The workflow checks out the pinned zapbot repository, reuses its XSS plan, variant, scorer and result display, and substitutes only the internal service hostname in the plan and scorer. The same pinned ZAP image runs only on the already verified internal Docker network, after the source and label assertions pass; no user-supplied target, external site, publishing credential or host network is introduced. The job retains the original upstream result file and requires a nonempty reported test count. This is an initial engine benchmark, not extension accuracy or a full benchmark score. Do not interpret raw scorer accuracy as a validated result until case identifiers, uniqueness, coverage and labels have been reconciled. The added scan has not yet run. Next: inspect actual upstream output and reconcile coverage.

### Recovery after repository rollback

The first XSS workflow [run 48896031521](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48896031521) failed before any job started. Inspection of its committed YAML showed the cleanup block duplicated inside the shell command that checks for a nonzero test count, leaving a stray unindented shell fragment. No detection results exist from that attempt. The subsequent repository-wide rollback to 64fba2d also removed the previously verified lab isolation and provenance gate. This recovery restores only the benchmark workflow and documentation, using the previously passing workflow as the base, and reinserts the first upstream plan with the broken command repaired and cleanup defined once. No Auto Run or extension changes are restored. CI must verify this recovery before further work.

### Phase 03B: first verified detection baseline

[Run 48927410767](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48927410767) completed successfully, including the official upstream XSS plan and artifact upload. [Browser regressions 48927410745](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48927410745) also passed. Independently reconciled every reported case in the job log against the expected-results CSV at runtime revision 00bcf97075c409b6762d343496e75046b6a64716: 455 entries, 455 unique known cases, zero missing, duplicates, malformed entries or label mismatches. True positives 186, true negatives 209, false positives 0, false negatives 60. Accuracy 395/455 = 86.81%; recall 186/246 = 75.61%; false-positive rate 0/209 = 0% on this particular benchmark. These are engine results for reflected XSS in the isolated lab, not production findings, browser extension results, or full-suite accuracy. No real external website has been actively scanned. Next objective: determine the safe, authorized integration boundary between the existing passive audit and separately authorized lab/active engine testing, without changing public audit consent or permissions.

### Phase 04A: SQL injection benchmark and HUNT review boundary
[Bugcrowd HUNT](https://github.com/bugcrowd/HUNT) describes its parameter scanner as passive manual-review guidance, not a vulnerability detector. Do not equate its alerts with confirmed findings or import its heuristics into the live extension. The existing pinned upstream ZAP Benchmark workflow also provides a SQL injection plan, variant and scorer under scans/benchmark/sqli. Reuse these unchanged except for the same internal lab hostname substitution used by XSS. The fixed matrix now runs XSS and SQL injection in separate disposable, internal-only labs, with the existing image/source/label gates and distinct artifacts. There is no arbitrary target input, extension change, HUNT rule import, new production request or permission. The 30-minute scan-step timeout and 45-minute job timeout are CI bounds, not completeness guarantees. The verified runtime ground truth has 504 SQL injection cases (272 positive, 232 negative). No SQL injection detection result is claimed until CI executes and all reported identities, labels, uniqueness and coverage are independently reconciled. XSS retains its earlier verified baseline; the new runs remain unverified at commit time.

### Phase 04B: reconcile benchmark results
[Run 48944464395](https://github.com/Testerinopapa/gentle-control-room/actions/runs/48944464395) completed all three jobs successfully. Independently compared every logged result against the pinned runtime expected-results CSV. XSS again yielded exactly 455 unique cases, with TP 186, TN 209, FP 0, FN 60 and no missing, unknown, malformed or label-mismatched rows. SQL injection yielded 552 entries for 504 unique expected case identities, all 504 represented, with 48 duplicate entries and 31 duplicates conflicting with the first recorded classification for their case. No unknown, malformed or ground-truth-label-mismatched rows were observed. The upstream row-based summary is 435 passes out of 552 (79% rounded); it is not a validated case-level accuracy score. Do not compute or advertise SQL injection accuracy until the upstream result semantics and an official case-level reconciliation method have been verified. No changes to live scanning or extension behavior. Next step: review the official scorer's duplicate handling and available upstream scoring guidance rather than choosing an arbitrary deduplication policy.
