// Execute actual TS delivery/router implementations in Node without Next runtime.
// Use the injected Bitrefill handler and keep provider and notification calls offline.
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
  for (const [handler, path] of [
    ["fulfillDidipifaOrderWithSupabase", "../didipifa/fulfillment"],
    ["fulfillXingxuanOrderWithSupabase", "../xingxuan/fulfillment"],
    ["fulfillFivemailOrderWithSupabase", "../fivemail/fulfillment"],
    ["fulfillFivesimOrderWithSupabase", "../fivesim/fulfillment"],
    ["fulfillBitrefillLiveOrderWithSupabase", "../bitrefill/live-fulfillment"],
  ]) {
    router = router.replace(
      `import { ${handler} } from "${path}";`,
      `const ${handler} = async () => { throw new Error("UNEXPECTED_LIVE_HANDLER_IN_BITREFILL_FIXTURE"); };`
    );
  }
  router = router.replaceAll('"./supplier-router-core.mjs"', JSON.stringify(moduleUrl("lib/providers/core/supplier-router-core.mjs")));
  router = router.replaceAll('"../bitrefill/pin-runtime.mjs"', JSON.stringify(moduleUrl("lib/providers/bitrefill/pin-runtime.mjs")));
  router = router.replace('import { ensureBitrefillProductionRuntime } from "../bitrefill/production-server";', 'const ensureBitrefillProductionRuntime = () => {}; // closed production composition; synthetic handler injected below');
  const routerUrl = compile(router);
  let delivery = readFileSync(resolve(root, "lib/delivery/delivery-service.ts"), "utf8");
  delivery = delivery.replace('"@/lib/providers/core/supplier-router"', JSON.stringify(routerUrl))
    .replace('"./local-stock-priority.mjs"', JSON.stringify(moduleUrl("lib/delivery/local-stock-priority.mjs")))
    .replace('import { sendOrderDeliveryEmail } from "@/lib/email/order-delivery-email";',
      'const sendOrderDeliveryEmail = async () => ({ sent: false });')
    .replace('import { checkAndNotifyTelegramLowStockForOrder } from "@/lib/notifications/telegram";',
      'const checkAndNotifyTelegramLowStockForOrder = async () => {};')
    .replace('import { enforceAutoDeliveryCircuitBreaker } from "@/lib/security/auto-delivery-circuit-breaker";',
      'const enforceAutoDeliveryCircuitBreaker = async () => ({ allowed: true });');
  return import(compile(delivery));
}
