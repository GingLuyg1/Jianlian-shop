---
name: jianlian-security-and-db-invariants
description: >-
  Hard-won production security, Supabase RLS/column-ACL, payment anti-abuse, and
  business-logic invariants for Jianlian Shop. Always activate before editing
  orders, order_deliveries, payments, risk rules, admin APIs, or SQL migrations.
---

# Security & Database Invariants ("举一反三" Guardrails)

## 1. `order_deliveries` Column-Level ACL (CRITICAL)

Per `supabase/migrations/20260720_digital_delivery_security_hardening.sql`:
- `authenticated` role ONLY has `SELECT` on: `id, order_id, order_item_id, user_id, delivery_type, delivery_status, failure_reason, delivered_at, created_at, updated_at`.
- `delivery_note`, `delivery_content`, `encrypted_content`, `inventory_id`, `viewed_at`, `product_id`, `sku_id` are **`service_role` ONLY**.
- **Rule**:
  - User-facing queries (`listUserOrders`, `getUserOrderByNo`) MUST use `userOrderSelect` (no `delivery_note`, no `failure_reason`).
  - Admin routes reading `order_deliveries` (`app/api/admin/orders/route.ts`, `relations`, `reports`, `users/[userId]`, `dashboard/*`) MUST verify admin via `getServerAdminContext()` FIRST, then query using `getSupabaseServiceRoleClient()` (with fallback omitting `delivery_note` if `service_role` is unavailable).

## 2. Guest Synthetic Email Isolation

- Never leak internal `guest_*@guest.jianlian.shop` addresses in admin UI, global search, exports, or emails.
- Always resolve real contact email via `lib/admin/guest-email.ts`.

## 3. Payment, Anti-Abuse & UX Balance

- Never touch frozen 2026-07 BEP20 automatic settlement migrations/functions (see `AGENTS.md`).
- Security & anti-channel-death limits (`lib/risk/risk-service.ts`, `lib/security/rate-limit.ts`) must protect payment channels without false-positiving normal buyers (preserve calibrated thresholds).
- All internal cron/worker endpoints must compare secrets with `timingSafeEqual` (`lib/security/internal-secret.ts`) and fail closed when unconfigured.
- Open Agent API (`/api/v1/*`) uses `lib/auth/agent-v1-auth.ts`: validate `Authorization: Bearer` + `X-Merchant-Id`, check `agent_ip_whitelists` column `ip` (NOT `ip_address`) with CIDR support, fail closed.

## 4. Supabase Migration & RPC Discipline

- Never run `supabase db push`, `migration up`, `migration repair`, or `db reset --linked` — production migrations are applied manually via SQL Editor with precheck/postcheck blocks.
- `SECURITY DEFINER` RPCs called via `sb_secret_` must check both `current_setting('request.jwt.claim.role', true)` and `current_setting('role', true)` for `service_role`.
- Never fabricate or infer production DB state from local migration files; confirm via read-only audit.

## 5. Storefront UI Invariants

- Never apply CSS `transform: scale(...)` to full cashier containers (`app/payment/page.tsx`) — it causes visual zoom jumps and scrollbar reflow.
- Always keep `hotLinks` and `categoryCards` in `app/page.tsx` guarded by `!categoriesConfirmed || visibleCategoryHrefs.has(...)` so SSR/initial paint never renders blank sections.
