// Execute actual TS delivery/router implementations in Node without Next runtime.
// No external supplier, email or Telegram calls are allowed in this fixture.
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
  router = router.replace('import { fulfillDajuOrderWithSupabase } from "../daju/fulfillment";',
    'const fulfillDajuOrderWithSupabase = async () => ({ handled: 0, fulfilled: 0, failed: 0, uncertain: 0, needsInput: 0 });');
  router = router.replaceAll('"./supplier-router-core.mjs"', JSON.stringify(moduleUrl("lib/providers/core/supplier-router-core.mjs")));
  router = router.replaceAll('"../bitrefill/pin-runtime.mjs"', JSON.stringify(moduleUrl("lib/providers/bitrefill/pin-runtime.mjs")));
  router = router.replace('import { ensureBitrefillProductionRuntime } from "../bitrefill/production-server";', 'const ensureBitrefillProductionRuntime = () => {}; // closed production composition; synthetic handler injected below');
  for (const [provider, path] of [
    ["Didipifa", "didipifa/fulfillment"], ["Xingxuan", "xingxuan/fulfillment"],
    ["Fivemail", "fivemail/fulfillment"], ["Fivesim", "fivesim/fulfillment"],
    ["BitrefillLive", "bitrefill/live-fulfillment"],
  ]) {
    const fn = "fulfill" + provider + "OrderWithSupabase";
    router = router.replace(`import { ${fn} } from "../${path}";`,
      `const ${fn} = async () => { throw new Error("LIVE_SUPPLIER_FORBIDDEN"); };`);
  }
  const routerUrl = compile(router);
  const breaker = readFileSync(resolve(root, "lib/security/auto-delivery-circuit-breaker.ts"), "utf8")
    .replace('import "server-only";', "")
    .replace('"@/lib/payments/online-payment-policy.mjs"', JSON.stringify(moduleUrl("lib/payments/online-payment-policy.mjs")))
    .replace('import { notifyPaymentSecurityAlert } from "@/lib/security/payment-security-alert";',
      'const notifyPaymentSecurityAlert = async () => {};');
  let delivery = readFileSync(resolve(root, "lib/delivery/delivery-service.ts"), "utf8");
  delivery = delivery.replace('"@/lib/providers/core/supplier-router"', JSON.stringify(routerUrl))
    .replace('"./local-stock-priority.mjs"', JSON.stringify(moduleUrl("lib/delivery/local-stock-priority.mjs")));
  delivery = delivery.replace('"@/lib/security/auto-delivery-circuit-breaker"', JSON.stringify(compile(breaker)))
    .replace('import { sendOrderDeliveryEmail } from "@/lib/email/order-delivery-email";',
      'const sendOrderDeliveryEmail = async () => {};')
    .replace('import { checkAndNotifyTelegramLowStockForOrder } from "@/lib/notifications/telegram";',
      'const checkAndNotifyTelegramLowStockForOrder = async () => {};');
  return import(compile(delivery));
}
