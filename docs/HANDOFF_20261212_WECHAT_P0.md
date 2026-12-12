# WeChat (SNPay) payment P0 handoff · 2026-12-12

All times are Beijing time. This document covers only the WeChat callback incident (`ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY`) and order JL202612090735459309. Other work from the same period (customer service, inventory, production release `415ff679`) is recorded in the parallel session's local `docs/HANDOFF_20261212.md`.

## Root cause

- Since 12-06/07 the site charges a **1.5% site fee** on WeChat (`WECHAT_SITE_FEE_RATE = 0.015`, `payment_channels.wechat.fee_rate = 0.015`), with a principal cap of ¥1000 (admin override ¥2000; Alipay invoice +5% ⇒ maximum payable ¥2100).
- The SNPay branch of the database RPC `public.complete_payment_session` (from `20261201210000_alipay_invoice_channel_and_limits.sql`) still required WeChat `fee_amount = 0`, `payable_amount = total_amount`, and `payable_amount <= 500`.
- Result: every WeChat order (payable ≥ ¥0.34) and every SNPay order over ¥500 was rejected with `ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY` after the customer had paid. The order then expired automatically and its card returned to available.
- Side issue: `release_order_inventory` released digital inventory without calling `sync_product_available_stock`, so `products.stock` stayed at 0 after an expiry (ChatGPT Go `507f316b` currently shows stock 0 while 1 card is actually available).

## Delivered (origin/main `8ffa5f5`)

| File | Purpose |
| --- | --- |
| `supabase/migrations/20261209170000_wechat_site_fee_completion_and_stock_sync.sql` | ① `complete_payment_session`: Alipay 0%; WeChat 0% (legacy sessions) or exactly `round(total*0.015,2)`; Alipay invoice unchanged at 5%; payable cap 500 → 2100; marker `WECHAT_SITE_FEE_BOUNDARY_V1`. ② `release_order_inventory(uuid,text)`: re-syncs `products.stock` after releasing digital inventory; marker `STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1`. Idempotent, anchor-count checked, ACL / SECURITY DEFINER / search_path preserved, zero business rows changed. SHA-256 `23B7DF2F284E61473E65B74DBDF156C710A8629E7658F0CC21B80F3AB5BEE6C8` |
| `scripts/ops/recover-JL202612090735459309.sql` | One-off atomic recovery: re-reserves the original card → restores the coupon → reopens order/session → completes payment via the canonical RPC (`2026120915354820383`, ¥39.48, `2026-12-09T07:36:44Z`). Aborts with zero changes on any state drift. |
| `tests/unit/wechat-site-fee-completion-migration.test.mjs` | Rebuilds the live function from the migration chain and checks anchor uniqueness; covers the incident amounts (38.90 + 0.58 = 39.48), the legacy 0% case, tampered fees, and the cap boundaries. |

## Production status (read-only check, 2026-12-12 16:40)

- According to the parallel session's notes: **the WeChat rule in `complete_payment_session` was fixed directly in the production DB** (1.5% / 2100). It is not confirmed whether this migration file's marker was used, or whether the `release_order_inventory` stock sync was applied as well.
- **JL202612090735459309 is still `expired / failed`, not delivered**; the recovery script has not been run. ChatGPT Go `products.stock = 0` (1 card actually available).
- 12-11 SNPay WeChat orders `JL202612111447493630` (11 sessions) and `JL202612110928373272` both have `status = failed` (failed at session creation, not a callback rejection). The parallel session is handling this under "SNPay uncertain-response duplicate-submission guard"; root cause to be confirmed separately.

## Next steps (in order)

1. In the SQL Editor, check whether production `pg_get_functiondef('public.complete_payment_session(uuid,text,numeric,text,timestamptz)'::regprocedure)` contains `WECHAT_SITE_FEE_BOUNDARY_V1`:
   - If it does not (it was hand-fixed with different wording): adjust the recovery script's first precondition to match the actual live rule before running it; **do not** re-run the fee part of the migration on top (it will abort with `WECHAT_FEE_ANCHOR_DRIFT`, which is safe).
   - Check whether `release_order_inventory` contains `STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1`; if not, the stock-sync part can be applied on its own.
2. Before recovering, check the channel statement, refunds, and any off-site fulfilment for orders ending 59309 and 06457 to avoid double delivery (consistent with the parallel session's note).
3. Once confirmed: run `scripts/ops/recover-JL202612090735459309.sql` → admin panel order → "重试自动发货" (sends the card and the email).
4. Do the same for order 06457 after checking its channel status (a dedicated recovery script still needs to be generated).

## Constraints

- Migrations are applied only by hand in the Supabase SQL Editor; `supabase db push / migration repair / db reset` are forbidden.
- Never show internal exchange rates to customers; never output card contents or secrets.
