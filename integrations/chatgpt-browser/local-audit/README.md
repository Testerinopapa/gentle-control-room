# Offline security review

A fresh **Audit current page** sends the SHA-256 digest of the normalized HTTPS origin to the allowlisted native host after approval. This is a lookup key, not anonymization. The same files apply to every page on that exact origin. Use Refresh saved audit after changing them. Cached reports never imply a new execution.

Only use trusted, locally supplied files you have permission to assess. Files stay on disk until you remove them. No document, raw diagnostic, text excerpt, credentials or vector is sent to Codex. Local checks run in sequence, separate from optional Codex commentary and the optional public DNS request. No new browser permissions or background service.

## Install on Windows

Run in this directory in a trusted checkout with root npm dependencies already installed, Node 22, .NET 8 and Python 3.11. Keep the checkout private and under your control. The host executes the helper from this directory on fresh audits. Rebuild after dependency changes.

~~~powershell
npm.cmd ci --ignore-scripts --no-audit
node build.cjs
# Optional Presidio support
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --only-binary=:all: -r requirements.txt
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

The Node old-space limit is 192 MiB. Presidio has a 90-second timeout, the native helper 110 seconds and the browser request 120 seconds. Missing input is unassessed. A missing host or dependency, malformed file or timeout yields no pass. A whole-process failure can lose all three summaries. A completed check with zero matches is limited to that input.

## Inventory and remaining gaps

| Area | Provenance and boundaries |
|---|---|
| HTTP, CSP | MDN Observatory response-only adaptations and bundled CSP Evaluator 1.1.1. Existing matching-response capture, tab checks and limits retained. |
| Cookies, mixed content, media type, disclosure | Adapted ZAP checks only. Raw response messages are discarded before native analysis. Full ZAP passive parity would need a separate authorized message source. The existing ZAP CI lab and OWASP Benchmark inventory are independent of public page results. |
| Dependencies | Bundled Retire.js 6.1.2, database revision d85a8a0ca29f81360362993101c5072ef7556a51. Script URL hints only. No script downloads or invented CVSS vectors. |
| DNS and mail | Optional Google Public DNS presence and checkdmarc 6.0.4 shape import. Full checkdmarc would make additional network requests outside that permission. |
| TLS | No SSLyze execution. Separate server connections are outside passive browser consent. No certificate assessment inferred from HTTPS. |
| Business logic | No controlled accounts, isolated crAPI or Juice Shop deployment. Docker unavailable. No active validation or new benchmark score. |
| Reporting | Existing rule grouping, 20-report history, manual Spectral and mail imports, JSON and printable export retained. Saved site coverage groups browser observations only. Local supplements appear in engine coverage. No replacement met parity for removal. |
| Other paths | Legacy structural metrics, SEO, layout, timing and axe-core checks, Codex commentary, separate URL pilot and authorized CodeQL workflow preserved. None count as engine verification here. |

For an existing DefectDojo installation, run `node defectdojo.cjs saved-report.json new-import.json` and select [Generic Findings Import](https://github.com/DefectDojo/django-DefectDojo/blob/master/dojo/tools/generic/json_parser.py). The offline projection emits only unverified browser review signals with rule identifiers and review priority. Use a separate test per page to avoid conflating pages. No automatic upload, tracking, deduplication or import verification. The [upstream deployment](https://docs.defectdojo.com/en/open_source/installation/running-in-production/) needs a web application, workers, broker and database. No existing service or Docker runtime was available to measure this stack on the dual-core machine. No local server was provisioned.

## Test evidence

Run from this directory after installation.

~~~powershell
dotnet build ..\native-host
node --test --test-concurrency=1 review.test.cjs native.test.cjs
node --test --test-concurrency=1 ../tests/*.test.mjs
~~~

On Windows with Node 22.12.0, Python 3.11.1 and .NET SDK 8.0.419 the browser suite passed 419 tests after fixing four incomplete browser-runtime fixtures. Four offline engine tests passed without skips. Synthetic positive and negative OpenAPI and CVSS cases matched direct library results. Presidio matched the synthetic email and card and returned zero for clean text. An initial 15-second timeout failed during startup. The revised native test completed in about 15 seconds including host validation. Separate small fixture runs measured approximately 68 MiB peak Node working set and 98 MiB peak Python working set. These samples do not bound worst-case memory or cold startup. Node reported a transitive punycode deprecation warning.

The installed Windows host also returned zero documentation diagnostics, a 9.8 synthetic vector score and one synthetic email through framed native messaging. The extension tests use simulated browser APIs. A live Edge click, actual DefectDojo import and isolated application tests remain unverified.
