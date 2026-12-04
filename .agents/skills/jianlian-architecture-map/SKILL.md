---
name: jianlian-architecture-map
description: >-
  Codebase GPS and module boundary map for Jianlian Shop (~165k LOC Next.js 15 + Supabase).
  Activate this skill first whenever locating files, investigating cross-page bugs, or
  planning feature changes so you jump directly to the owning files without broad repo scans.
---

# Jianlian Shop Architecture Map

Use this map to jump directly to the owning files instead of scanning the whole repo.

## 1. Directory Ownership

- `app/` (~66.8k LOC): Next.js 15 App Router pages & API Route Handlers.
  - Storefront: `app/page.tsx`, `app/products/*`, `app/checkout/page.tsx`, `app/payment/page.tsx`, `app/account/*`, `app/tutorials/page.tsx`, `app/promotion/page.tsx`.
  - Admin UI (23 modules): `app/admin/**/page.tsx`.
  - APIs: `app/api/orders/*`, `app/api/payments/*`, `app/api/recharges/*`, `app/api/admin/*`, `app/api/v1/*` (Open Agent API), `app/api/internal/*` (cron/workers).
- `lib/` (~50.7k LOC): Pure domain & server logic (prefer editing here before UI).
  - Orders & Fulfillment: `lib/orders/order-queries.ts`, `lib/orders/delivery-attention.ts`, `lib/orders/refund-closure.ts`, `lib/delivery/delivery-service.ts`.
  - Payments & Chains: `lib/payments/payment-callback-service.ts`, `lib/payments/payment-session-service.ts`, `lib/payments/bep20-chain-service.ts`, `lib/payments/trc20-chain-service.ts`.
  - Risk & Security: `lib/risk/risk-service.ts`, `lib/security/rate-limit.ts`, `lib/security/internal-secret.ts`, `lib/security/auto-delivery-circuit-breaker.ts`.
  - Auth & Admin: `lib/auth/require-admin.ts`, `lib/auth/agent-v1-auth.ts`, `lib/admin/guest-email.ts`, `lib/admin/display-labels.ts`, `lib/admin/dashboard-summary-cache.ts`.
  - Suppliers: `lib/providers/daju/*`, `lib/providers/didipifa/*`, `lib/providers/xingxuan/*`, `lib/providers/bitrefill/*`.
- `components/` (~48.2k LOC): Shared React 18 UI (`components/layout/PublicLayout.tsx`, `PublicSidebar.tsx`, `PublicTopInfoBar.tsx`, `components/admin/*`, `components/products/*`, `components/payment/PaymentCountdown.tsx`).
- `supabase/migrations/`: PostgreSQL DDL & RPCs (files on disk != executed on prod).
- `tests/`: 201 Node regression & contract tests (`*.test.mjs`).

## 2. Largest Files (Read Targeted Line Ranges Only)

Never load these whole files into context unless actively refactoring them — grep symbols first and read 100–250 line slices:

| File | Approx. LOC | Primary Responsibility |
| :--- | ---: | :--- |
| `app/checkout/page.tsx` | 4,523 | Storefront checkout, coupon/balance/channel selection |
| `app/admin/page.tsx` | 2,836 | Admin dashboard KPIs, charts, attention queues |
| `app/payment/page.tsx` | 2,815 | Order & Recharge cashier (CNY gateway + BEP20/TRC20) |
| `app/admin/products/page.tsx` | 2,488 | Admin product/SKU editor |
| `app/admin/categories/page.tsx` | 1,966 | Admin category tree editor |
| `components/products/SupabaseMallContent.tsx` | 1,951 | Storefront catalog listing & filters |
| `app/account/orders/page.tsx` | 1,947 | Customer order list, query token & delivery viewer |
| `components/products/details/SimTopupServiceProductDetails.tsx` | 1,795 | SIM topup rich detail module |
| `lib/payments/bep20-chain-service.ts` | 1,734 | BSC BEP20 pricing/verification/settlement |
| `lib/payments/trc20-chain-service.ts` | 1,542 | TRON TRC20 pricing/verification/settlement |

## 3. Fast Lookup Strategy (Save Tokens)

1. Start with targeted symbol search in `lib/` or `app/api/` before opening large `page.tsx` files.
2. Before modifying any file, grep `tests/` for that filename to see which source-contract tests assert on its exact strings or exports.
3. Prefer reading `docs/HANDOFF_20261203.md` (Section 1) for current live SHA and recent changes instead of digging through old handoffs.
