---
description: Execute the current roadmap wave (multiple packages back-to-back) per ROADMAP_PROGRESS.md
---

Read `ROADMAP_PROGRESS.md` and `ROADMAP.md` in full, then execute roadmap work in batch mode following the **batch session protocol** in `ROADMAP_PROGRESS.md`. Summary of what that means:

1. Run the ledger's resume protocol first: check the working tree (`git status --short`), inspect current tracked and untracked changes, and run the focused regression set before editing anything.
2. If a completed prior package is still uncommitted (see the ledger's Current checkpoint), commit it first as its own commit.
3. Identify the **current wave** in the ledger's wave plan (the one marked current, or the first wave containing a package that is not done). Work through its packages **in the listed order**.
4. For each package: implement to its acceptance summary (use `ROADMAP.md` for product scope), write or extend focused tests, then pass every gate — focused tests, `npm run verify`, `npm run test:e2e`, `git diff --check` — and self-review the full package diff against the founding constraints.
5. After each package passes all gates: update the ledger (status, dated verification-log rows, decisions, exact next resume point, wave status) and **commit that package** (implementation + tests + ledger update) as one descriptive commit. One commit per package.
6. Continue immediately to the next package in the wave. Do not stop to ask for confirmation between packages, and do not end the session just because one package finished.
7. Stop only when the wave is complete, a package fails its gates twice after genuine repair attempts, or you cannot safely continue. On any stop, record the exact resume point in the ledger frontmatter (`next_package`) and Current checkpoint so the next session resumes mid-wave, and commit the ledger update.
8. Non-negotiable at all times: browser-local with zero backend, CSP-safe same-origin-bundled dependencies only, strictly bounded imports, advisory-only framing for compliance features, one unified document format. Never discard or commit unrelated user changes; preserve `ROADMAP.md` scope and `.opencode/`.

$ARGUMENTS
