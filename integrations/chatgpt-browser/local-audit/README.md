# Offline security review

A fresh **Audit current page** sends the SHA-256 digest of the normalized HTTPS origin to the allowlisted native host after approval. This is a lookup key, not anonymization. The same files apply to every page on that exact origin. Use Refresh saved audit after changing them. Cached reports never imply a new execution.

Only use trusted, locally supplied files you have permission to assess. Use sanitized recordings. A tls.json file explicitly authorizes a separate loopback-only lab connection on each fresh review. Files stay on disk until you remove them. No document, raw diagnostic, text excerpt, credentials or vector is sent to Codex. Local checks run in sequence, separate from optional Codex commentary and the optional public DNS request. No new browser permissions or background service. The browser contact and saved report remain separate from the optional loopback test.

## Install on Windows

Run in this directory in a trusted checkout with root npm dependencies already installed, Node 22, .NET 8 and Python 3.11. Keep the checkout private and under your control. The host executes the helper from this directory on fresh audits. Rebuild after dependency changes.

~~~powershell
npm.cmd ci --ignore-scripts --no-audit
node build.cjs
# Optional Presidio, checkdmarc and SSLyze support
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --only-binary=:all: -r requirements.txt
# Optional ZAP and Temurin archives, verified against release digests
.\install-zap.ps1
# Existing Edge installation reuses its registered extension ID.
..\install-host.ps1
[Environment]::SetEnvironmentVariable('GCR_LOCAL_AUDIT', $PWD.Path, 'User')
[Environment]::SetEnvironmentVariable('GCR_AUDIT_NODE', (Get-Command node.exe).Source, 'User')
~~~

Restart Edge so it inherits the environment and reload the unpacked extension. For a first install pass the existing extension ID to install-host.ps1. To disable offline execution clear both user variables and restart Edge. The browser checks continue without the helper.

## Supply evidence

Use the browser's exact HTTPS origin including any nondefault port. For example, in this directory run

~~~powershell
$key = node -e "console.log(require('crypto').createHash('sha256').update(new URL(process.argv[1]).origin).digest('hex'))" https://example.test
New-Item -ItemType Directory -Force -Path "inputs\$key"
~~~

Place only the applicable files in that folder. The folder, Python environment, Node modules and generated CVSS bundle are ignored by Git.

| File | Actual execution | Limits |
|---|---|---|
| openapi.json | Spectral core 1.24.1 (Apache-2.0), Stoplight OWASP 2.0.1 (MIT), json-ref-resolver 3.1.6 (Apache-2.0) | OpenAPI 3.0/3.1 JSON up to 512,000 bytes. Local fragment references only. No external resolvers. Counts by OWASP API category. No API calls, schema certification or runtime verification. |
| vectors.json | @pandatix/js-cvss 0.4.4 (MIT) | Object keyed by CVE or GHSA ID with CVSS 3.1 vector strings. Up to 100 entries and 512,000 bytes. Only matching Retire.js advisory IDs surface in the report. Supplied vector provenance is unverified. Root esbuild bundles the upstream extensionless imports for Node. |
| evidence.txt | Microsoft Presidio analyzer and anonymizer 2.2.366 (MIT) | UTF-8 up to 16,384 bytes. Built-in English email and credit card recognizers, redact operator and bundled suffix list. Only counts retained. No NLP model or page text collection. Other sensitive data may be missed. This does not scrub other report fields such as the page URL. |
| script.js | Bundled Retire.js 6.1.2 scanFileContent | One supplied script up to 512,000 bytes. The script is never executed. Existing upstream patterns and hash lookup run in upstream order. Counts distinguish hash and pattern matches. File identity does not verify what a deployed site actually loads. |
| mail.json | checkdmarc 6.0.4 (Apache-2.0) | Supply {"origin":"https://example.test","spf":"v=spf1 -all","dmarc":"v=DMARC1; p=reject"}. The origin must match the directory digest. The upstream SPF and DMARC parsers check supplied values. Network-dependent checks are marked partial. Syntax validity alone establishes neither publication nor email security. |
| tls.json | SSLyze 7.0.1 (AGPL-3.0), separate Python process | Only for an owner-controlled local TLS fixture. Explicit consent requires {"authorizedLoopback":true,"port":8443}. No target override. Connections go to 127.0.0.1 with localhost SNI. Optional labCA contains a public PEM test CA. Only the detected protocol and certificate deployment and trust counts are reported. No full cipher matrix or public TLS check. |
| traffic.har | [ZAP 2.17.1](https://github.com/zaproxy/zaproxy/releases/tag/v2.17.1) (Apache-2.0) and Temurin 17.0.21.1+2 JRE (GPLv2 with Classpath Exception) | Supply 1–40 sanitized entries, 512,000 bytes maximum, for the exact approved HTTPS origin. The [official HAR importer](https://www.zaproxy.org/docs/desktop/addons/import-export/automation/) runs with sendRequests false, followed by passiveScan-wait and the traditional JSON report. No spider, active rules or proxy daemon. ZAP uses a temporary private working directory for its session and unredacted intermediate report. Normal completion and handled errors remove it. A crash can leave temporary files. Only numeric rule IDs, risks and instance counts reach the report. |

The Node old-space limit is 192 MiB. ZAP has a 512 MiB Java heap cap and a 450-second timeout. Presidio, checkdmarc and SSLyze have 90, 30 and 45 seconds respectively. The outer native limit is 680 seconds and the browser waits up to 700 seconds. No process starts for a missing input except the short-lived Node helper. Missing input is unassessed. A missing host or dependency, malformed file or timeout yields no pass. A whole-process failure can lose all summaries. A completed check with zero matches is limited to that input.

## Inventory and remaining gaps

| Area | Provenance and boundaries |
|---|---|
| HTTP, CSP | MDN Observatory response-only adaptations and bundled CSP Evaluator 1.1.1. Existing matching-response capture, tab checks and limits retained. |
| Cookies, mixed content, media type, disclosure | Browser capture still discards raw messages and runs adapted rules. Full ZAP runs separately on supplied HAR. A recorded sample cannot replace the browser capture or establish parity across all rules. The existing ZAP CI lab and OWASP Benchmark inventory are independent of public page results. |
| Dependencies | Bundled Retire.js 6.1.2, database revision d85a8a0ca29f81360362993101c5072ef7556a51. Browser URL hints and optional supplied file analysis. No script downloads or invented CVSS vectors. |
| DNS and mail | Optional Google Public DNS presence, offline checkdmarc SPF and DMARC parsing, and independent checkdmarc 6.0.4 report import. Full checkdmarc would make additional network requests outside that permission. |
| TLS | SSLyze only runs on an explicitly configured loopback lab. Separate public server connections are outside passive browser consent. No certificate assessment inferred from HTTPS. |
| Business logic | No controlled accounts, isolated crAPI or Juice Shop deployment. No Windows Docker CLI or configured test environment found. No active validation or new benchmark score. |
| Reporting | Existing rule grouping, 20-report history, manual Spectral and mail imports, JSON and printable export retained. Saved site coverage groups browser observations only. Local supplements appear in engine coverage. No replacement met parity for removal. |
| Other paths | Legacy structural metrics, SEO, layout, timing and axe-core checks, Codex commentary, separate URL pilot and authorized CodeQL workflow preserved. None count as engine verification here. |

For an existing DefectDojo installation, run `node defectdojo.cjs saved-report.json new-import.json` and select [Generic Findings Import](https://github.com/DefectDojo/django-DefectDojo/blob/master/dojo/tools/generic/json_parser.py). The offline projection emits only unverified browser review signals with rule identifiers and review priority. Use a separate test per page to avoid conflating pages. No automatic upload, tracking, deduplication or import verification. The [upstream production recommendation](https://docs.defectdojo.com/en/open_source/installation/running-in-production/) is 2 vCPUs, 8 GB RAM and 10 GB disk with a separate database. This would occupy both CPU cores and two thirds of the target RAM before the database. A managed instance would require a configured endpoint and approved data transfer. [GitHub code scanning](https://docs.github.com/en/code-security/concepts/code-scanning/sarif-files) can track source alerts but requires uploading repository-linked SARIF. It cannot replace private local browser reports. No existing service or Docker runtime was available to measure this stack on the dual-core machine. No local server was provisioned.

## Recorded traffic and lab evidence

The ZAP 2.17.1 cross-platform release includes the exim 0.22.0 importer, passive scanner 0.6.0 and release passive rules 79. ZAP warned that its update check was stale. Silent runs use the pinned release set without updating. Validate only permitted, sanitized recordings. Never place customer data, authentication headers or session cookies here.

A direct Automation Framework run on the synthetic fixture produced eight alerts. The integrated positive matched all eight rule IDs. Adding Secure, HttpOnly and SameSite=Strict cleared 10010, 10011 and 10054 and left the other five unchanged. This is cookie fixture evidence only. The two sequential runs took about 568 seconds combined on a busy machine. A Java process reached about 364 MiB working set. Keep HAR optional on this hardware.

The built-in Retire.js content extractor matched the jQuery 1.6.1 synthetic banner and returned seven advisories. The 3.7.1 banner matched without advisories. Neither banner establishes a deployed version. The checkdmarc tests cover syntax errors, warnings, a policy that needs DNS, and a mismatched origin. TLS tests generate a temporary localhost certificate with OpenSSL from Git for Windows. SSLyze negotiated TLS 1.3. The certificate failed trust validation without the fixture authority and passed with that authority. The adapter matched both direct results. SSLyze emitted a cryptography deprecation warning about a legacy trust-store serial number. No trust store was changed.

These checks cannot establish object ownership, permission enforcement or business-logic integrity. No crAPI cases ran and no detection rate is available. Existing browser adaptations and the DNS presence check address different evidence sources. No detector has been removed.

## Test evidence

Run from this directory after installation.

~~~powershell
dotnet build ..\native-host
node --test --test-concurrency=1 review.test.cjs native.test.cjs offline.test.cjs recorded.test.cjs
.\.venv\Scripts\python.exe -I tls_test.py
node --test --test-concurrency=1 ../tests/*.test.mjs
~~~

At checkpoint 9c811bd on Windows with Node 22.12.0, Python 3.11.1 and .NET SDK 8.0.419 the browser suite passed 419 tests after fixing four incomplete browser-runtime fixtures. Four offline engine tests passed without skips. Synthetic positive and negative OpenAPI and CVSS cases matched direct library results. Presidio matched the synthetic email and card and returned zero for clean text. An initial 15-second timeout failed during startup. The revised native test completed in about 15 seconds including host validation. Separate small fixture runs measured approximately 68 MiB peak Node working set and 98 MiB peak Python working set. These samples do not bound worst-case memory or cold startup. Node reported a transitive punycode deprecation warning.

The installed Windows host also returned zero documentation diagnostics, a 9.8 synthetic vector score and one synthetic email through framed native messaging. The extension tests use simulated browser APIs. A live Edge click, actual DefectDojo import and crAPI validation remain unverified.

### Follow-up verification

On the same Windows checkout, all 419 browser regressions, eight local engine and native tests, the two-run ZAP comparison and the TLS trust fixture passed when run sequentially. A concurrent attempt exhausted multiple timeouts. The live GitHub fallback test previously assumed the saved payload included a previous filename. Both pinned commits contain modifications without renames, so the assertion now uses the current filename if the previous name was omitted and still compares the exact hunk. The browser tests simulate extension APIs. These counts are separate from application vulnerability detection and do not establish general coverage.
