// Execute actual TS delivery/router implementations in Node without Next runtime.
// Only Daju's network handler is replaced with a zero-summary offline stub.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import ts from "typescript";

export async function loadActualLocalDeliveryEntry(root) {
  const moduleUrl = (path) => pathToFileURL(resolve(root, path)).href;
  const compile = (source) => "data:text/javascript;base64," + Buffer.from(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText).toString("base64");
  let router = readFileSync(resolve(root, "lib/providers/core/supplier-router.ts"), "utf8");
  router = router.replace('import { fulfillKuajingZyOrderWithSupabase } from "../kuajingzy/fulfillment";',
    'const fulfillKuajingZyOrderWithSupabase = async () => { throw new Error("KUAJINGZY_FORBIDDEN_IN_BITREFILL_FIXTURE"); };');
  router = router.replace('import { fulfillDidipifaOrderWithSupabase } from "../didipifa/fulfillment";',
    'const fulfillDidipifaOrderWithSupabase = async () => ({ handled: 0, fulfilled: 0, failed: 0, uncertain: 0, needsInput: 0 });');
  router = router.replace('import { fulfillXingxuanOrderWithSupabase } from "../xingxuan/fulfillment";',
    'const fulfillXingxuanOrderWithSupabase = async () => ({ handled: 0, fulfilled: 0, failed: 0, uncertain: 0, needsInput: 0 });');
  router = router.replace('import { fulfillFivemailOrderWithSupabase } from "../fivemail/fulfillment";',
    'const fulfillFivemailOrderWithSupabase = async () => ({ handled: 0, fulfilled: 0, failed: 0, uncertain: 0, needsInput: 0 });');
  router = router.replace('import { fulfillBitrefillLiveOrderWithSupabase } from "../bitrefill/live-fulfillment";',
    'const fulfillBitrefillLiveOrderWithSupabase = async () => ({ handled: 0, fulfilled: 0, failed: 0, uncertain: 0, needsInput: 0 });');
  router = router.replace('import { fulfillDajuOrderWithSupabase } from "../daju/fulfillment";',
    'const fulfillDajuOrderWithSupabase = async () => ({ handled: 0, fulfilled: 0, failed: 0, uncertain: 0, needsInput: 0 });');
  router = router.replaceAll('"./supplier-router-core.mjs"', JSON.stringify(moduleUrl("lib/providers/core/supplier-router-core.mjs")));
  router = router.replaceAll('"../bitrefill/pin-runtime.mjs"', JSON.stringify(moduleUrl("lib/providers/bitrefill/pin-runtime.mjs")));
  router = router.replace('import { ensureBitrefillProductionRuntime } from "../bitrefill/production-server";', 'const ensureBitrefillProductionRuntime = () => {}; // closed production composition; synthetic handler injected below');
  const routerUrl = compile(router);
  let delivery = readFileSync(resolve(root, "lib/delivery/delivery-service.ts"), "utf8");
  const safeDeliveryEmail = compile(`export async function sendOrderDeliveryEmail() { return undefined; }`);
  const safeTelegram = compile(`export async function checkAndNotifyTelegramLowStockForOrder() { return undefined; }`);
  const safeCircuitBreaker = compile(`export async function enforceAutoDeliveryCircuitBreaker() { return { allowed: true }; }`);
  delivery = delivery.replace('"@/lib/providers/core/supplier-router"', JSON.stringify(routerUrl))
    .replace('"@/lib/email/order-delivery-email"', JSON.stringify(safeDeliveryEmail))
    .replace('"@/lib/notifications/telegram"', JSON.stringify(safeTelegram))
    .replace('"@/lib/security/auto-delivery-circuit-breaker"', JSON.stringify(safeCircuitBreaker))
    .replace('"./local-stock-priority.mjs"', JSON.stringify(moduleUrl("lib/delivery/local-stock-priority.mjs")));
  return import(compile(delivery));
}
