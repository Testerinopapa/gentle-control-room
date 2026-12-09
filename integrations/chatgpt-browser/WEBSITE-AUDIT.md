# Website Audit pilot
Uses the existing signed-in Windows Codex CLI; no separate API key. Install a supported Node LTS and Chrome. Configure the dedicated MCP server in your existing `%USERPROFILE%\.codex\config.toml` (do not replace unrelated settings):

```toml
[mcp_servers.codeanalyzer_website]
command = "cmd.exe"
args = ["/d", "/c", "npx", "-y", "chrome-devtools-mcp@latest", "--isolated", "--no-usage-statistics"]
enabled = false
required = true
startup_timeout_sec = 60
enabled_tools = ["new_page", "list_pages", "take_snapshot", "list_console_messages", "list_network_requests"]
```

Review upstream dependencies and pin a reviewed package version for production. The native audit invocation enables only this named server relative to existing configuration; other configured MCP tools are not automatically disabled. Use a trusted Codex configuration without unrelated sensitive MCP servers for this pilot. The browser is a fresh isolated profile, not your signed-in browser. Rebuild/reinstall the native host using the existing installer and reload the unpacked extension, then refresh the updated dashboard. Start with a public page you are authorized to audit. This is an agent-reported, one-page diagnostic, not a site-wide crawl, verified performance benchmark, or penetration test. No bypass, cookie sharing, form submission, or write actions. URL validation and prompt constraints do not enforce network egress or independently verify tool provenance; before production add a browser origin/egress policy and verified tool-call artifacts. No reports are sent to the existing code analysis archive. 

## Active tab structural audit (0.9.67)
On an authorized public page, click the Edge toolbar extension icon, choose Audit current page, review numeric evidence and approve. No automatic navigation, form submission, challenge handling, cookies, screenshots, raw page text or new host permissions. Stop if access is restricted; this is not a way to defeat anti-bot controls. Only the approved numeric metrics are sent to Codex; the URL is kept in the local report. The report is saved locally in extension storage and displayed in CodeAnalyzer when open. One-page structural observations only; does not test links, contrast, functional journeys or network errors. Rebuild the native host and reload Edge. The existing URL audit and its MCP configuration are unchanged.

### Site-specific access (0.9.69)
The sidebar does not depend on activeTab access being granted by the toolbar. When Edge withholds the active tab URL, enter the current authorized site's HTTPS address and click Audit current page. The extension requests only that exact HTTPS origin using optional host permissions. It verifies that the same tab is active and matches the approved origin before the existing one-shot structural capture. Denial or mismatch stops collection. The browser may retain this permission; revoke it in the extension's site-access settings when no longer needed. No changes to website restrictions or challenge handling.

### Standalone website auditing (0.9.71)
The extension displays each completed report directly in the sidebar and retains the latest 20 reports locally. The previous latest report is included automatically. Select an older report or download its JSON without visiting the dashboard. Website audit reports are no longer synchronized to the web app. Existing coding analysis synchronization is unchanged. Site-specific permission, capture review, and native Codex analysis remain required.

### Evidence-based audits (0.9.72)
The extension bundles axe-core 4.10.3 (MPL-2.0; verified against upstream SRI SHA-256 iAlwwIFwc2DmTzTOol/5GJL1vJVnWwd2kluXCd2KaLs=). It runs WCAG-tagged checks in the authorized top-level page's isolated extension world, without fetching a CDN or scanning iframes. The report records rule IDs, affected-node counts, severity and remediation guidance; raw HTML, text, selectors and field values are not exported. Local SEO checks, possible layout overlap/overflow, image loading signals and session navigation/paint timing supplement accessibility checks. Review signals are not confirmed defects. No link fetching, crawling, site-wide score or Core Web Vitals claims. Existing Codex metrics commentary is supplementary; the native protocol is unchanged. Reports remain local and prior reports remain readable.

### Developer-ready findings (0.9.73)
Accessibility violations include up to eight unambiguous positional CSS paths per rule, plus the total affected-node count. Paths omit site-specific IDs/classes and attribute values, and may become stale as a page changes. Unresolved and shadow-DOM targets are not invented. Common axe rules include static illustrative fixes; these are not automatically applied. Additional checks identify duplicate metadata, invalid canonical declarations and same-page fragment links needing review without fetching any URLs. Optional Codex commentary records completed, unavailable, failed or invalid-output status. The existing native protocol and local history are unchanged.

### Codex diagnostics (0.9.74)
The report and sidebar retain a safe `codexError` object (stage, code, message, optional exitCode). It distinguishes handshake/native execution/response parsing and common CLI failure categories. No raw stderr, stdout, browser errors or exception text is exported. Unclassified errors remain explicitly unclassified. The existing local audit remains available if Codex fails. Install the updated Windows native host for the more precise CLI error codes.

### Report intelligence (0.9.75)
Inspired by Website-Audit-Suite's Issue/Impact/Fix methodology, Ally's evidence validation and ai-seo-audit-agent's deterministic/LLM separation. No upstream code or dependencies imported. Updated native host advertises activeTabAuditReportVersion:1 and accepts protocol v2: original numeric metrics, four nullable performance timings, and up to 12 prioritized rule IDs with severity, detected/review classification and affected-node count. Native validation excludes raw page text, HTML, selectors and URL from the model input. Codex returns a plain-English executive summary and rule-linked impact, provisional effort, implementation and verification guidance. The extension rejects missing, duplicate or unknown rule IDs and retains all original local observations unchanged. Older hosts continue using numeric-only commentary. Reinstall the native host to enable the new report. AI suggestions are not verified fixes, nor do they establish business loss, compliance or a site-wide audit.
