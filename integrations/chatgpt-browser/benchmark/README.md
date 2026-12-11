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
