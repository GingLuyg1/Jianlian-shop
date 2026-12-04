---
name: jianlian-refactor-slimming
description: >-
  Safe dead-code cleanup and mega-file refactoring workflow for Jianlian Shop.
  Use when running Knip/cloc, removing unused files or dependencies, or splitting
  large pages/modules (checkout, payment, admin) without breaking tests or builds.
---

# Safe Refactoring & Codebase Slimming Playbook

## 1. Zero-Token Dead-Code Scan (Knip)

Run Knip in read-only mode using the repo's tuned `knip.json`:

```powershell
npx.cmd knip --no-progress
```

**NEVER blindly delete Knip output.** Before deleting any flagged file:
1. Verify it is NOT a companion type file (`*.d.mts` / `*.d.ts`), PM2 config (`ecosystem*.cjs`), ops worker (`scripts/ops/*`), relay server (`infra/*`), or test fixture (`tests/*`).
2. Grep the full repo (including `tests/` and `scripts/`) for the file basename and every exported symbol.
3. Delete in small batches (3–5 files max), then run the full verification gate below.

## 2. Splitting Mega-Files Safely (`checkout`, `payment`, `admin`)

Many tests in `tests/**/*.test.mjs` are **source-contract tests** that `fs.readFileSync("app/payment/page.tsx")` or `app/checkout/page.tsx` and assert specific regexes exist in that file!

Before extracting a component or helper out of a mega-file:
1. **Check contract tests first**:
   `Get-ChildItem tests -Recurse -Include *.mjs | Select-String "<filename>"`
2. **Extract pure helpers & sub-panels incrementally**:
   - Move pure formatters/types/constants first into `lib/<domain>/` or `components/<domain>/`.
   - Keep `lib/products/detail-matchers.ts` zero-JSX so `next/dynamic()` chunks are never pulled statically into `/checkout` or `/products/[id]`.
   - Keep `lib/payments/payment-callback-service.ts` free of extra `@/lib/security/*` imports unless updating its custom test harnesses simultaneously.
3. **Update affected source-contract tests only when the contract intentionally moves** — never weaken assertions.
4. Keep each refactoring PR/commit scoped to ONE module so rollback is trivial.

## 3. Mandatory Verification Gate (Windows PowerShell 5.1)

PowerShell may block `npm.ps1`; invoke binaries directly:

```powershell
# 1. Type check (must be 0 errors)
node .\node_modules\typescript\bin\tsc --noEmit

# 2. All unit/contract tests (must be 100% pass)
node --test tests\*.test.mjs tests\unit\*.test.mjs tests\integration\*.test.mjs

# 3. Clean production build (must generate all pages cleanly)
node .\node_modules\next\dist\bin\next build
```
