---
name: jianlian-production-release
description: >-
  Production deployment and post-deploy verification runbook for Jianlian Shop on VPS.
  Use whenever releasing commits to production, rolling back, or diagnosing stale
  Next.js static assets / 404 CSS or JS chunks on www.jianlian.shop.
---

# Jianlian Shop Production Release Runbook

## 1. Golden Rule: Always Deploy Clean Worktrees via `production-release.sh`

NEVER build in-place over an existing `.next` directory on the server — Next.js 15 `.next/server/route-cache/APP_PAGE` can retain stale HTML referencing deleted CSS/webpack hashes (causing unstyled pages and broken hydration).

Always use the official script with TWO arguments (`<40-char-sha>` and `<rollback_release_path>`):

```bash
git -C /www/jianlian-shop fetch origin main
bash /www/jianlian-shop/scripts/production-release.sh prepare <40_CHAR_SHA> <ROLLBACK_RELEASE_PATH>
bash /www/jianlian-shop/scripts/production-release.sh switch  <40_CHAR_SHA>
```

- Rollback anchor must be an existing release under `/www/releases/jianlian-shop-<40-char-sha>` with a regular-file `.env.production.local` (chmod 600).
- On Windows PowerShell connecting via proxy, locate `python.exe` explicitly (e.g. `C:\Users\Administrator\AppData\Local\Programs\Python\Python312\python.exe`) for `-o ProxyCommand="<python> d:/Jian/.tools/ssh_proxy.py %h %p"`, and always use single-quoted `@' ... '@` here-strings for remote bash commands.

## 2. Mandatory Post-Deploy Verification

After `switch` succeeds, verify ALL THREE before reporting done:

1. **Health endpoint returns new `commit_sha`**:
   `curl -sS https://www.jianlian.shop/api/health`
2. **Zero stale CSS/JS 404s on homepage `/`**:
   Fetch `https://www.jianlian.shop/` HTML, extract every `/_next/static/css/*.css` and `/_next/static/chunks/webpack-*.js`, and verify **every single one returns HTTP 200**.
3. **Sync documentation**:
   Update `docs/HANDOFF_20261203.md` (or current handoff doc) with live SHA, `PM2_PID`, rollback anchor, and explicit staged files (`git add <files>`, never `git add -A`).
