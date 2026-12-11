# Engineering policy: reuse first

Owner direction (2026-12-11): We will not reinvent the wheel. Leverage things that already exist.

- Before implementing a capability, search for existing maintained upstream libraries, engines, applications, tests and deployment workflows.
- Prefer official tooling and proven upstream integrations over custom rewrites. Verify licensing, compatibility, pinned revisions and actual test evidence.
- Reproduce the working reference before introducing project-specific changes. Keep adaptations minimal and explain their necessity.
- Do not build duplicate detectors, benchmark scorers, orchestration frameworks or infrastructure when suitable established implementations exist.
- If no suitable implementation is available, document the gap and seek owner direction rather than silently inventing a replacement.
- Separate upstream smoke tests, product integration tests and measured benchmark results. Never treat a successful build or unexecuted case as vulnerability detection.
- Security testing remains scoped to explicitly authorized targets; automated active tests belong in isolated owner-controlled labs. Do not weaken public audit consent or privacy boundaries.

## Focused execution protocol

- Each owner "proceed" authorizes one coherent, independently verifiable objective on the established roadmap.
- Recover the latest CI evidence first. Investigate one objective or root cause in depth; avoid unrelated changes and speculative multi-fix batches.
- Use atomic commits and record the verified outcome, unresolved blocker and next objective in project documentation. Do not advance past an unverified gate.
- Only request owner intervention when a genuine local or access-dependent action is required; state **ACTION REQUIRED FROM YOU** and exact instructions. Otherwise report the next objective and stop.
