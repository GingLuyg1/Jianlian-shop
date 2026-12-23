const routes = new Set(
  "/ /products/all /products/account-recharge /products/ai-membership /products/digital-accounts /products/gift-cards /products/sim-cards /products/sms-code /checkout /payment /order-success /order-query /order-tracking /account /account/orders /account/security /account/api /account/privacy /account/profile /account/refunds /login /register /forgot-password /reset-password /tutorials /terms /privacy /faq /tickets /api-docs /api-otp /temp-phone /tools /promotion /my-orders".split(
    " ",
  ),
);
export function cleanPath(input: unknown) {
  if (typeof input !== "string") return "";
  const path = input.split(/[?#]/)[0].replace(/^\/en(?=\/|$)/, "") || "/";
  if (routes.has(path)) return path;
  if (path.startsWith("/products/category/")) return "/products/category/:slug";
  if (path.startsWith("/products/")) return "/products/:id";
  if (path.startsWith("/account/orders/")) return "/account/orders/:id";
  if (path.startsWith("/tutorials/")) return "/tutorials/:slug";
  return "";
}
export function source(host: string) {
  const h = host.toLowerCase();
  if (!h || /(^|\.)jianlian\.shop$/.test(h)) return "直接或站内";
  return (
    [
      "google.com",
      "baidu.com",
      "bing.com",
      "t.co",
      "t.me",
      "youtube.com",
      "github.com",
      "facebook.com",
      "x.com",
      "zhihu.com",
      "bilibili.com",
      "chatgpt.com",
    ].find((d) => h === d || h.endsWith("." + d)) || "其他外部"
  );
}
export const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export const kinds = [
  "show",
  "click",
  "detail",
  "sku",
  "buy",
  "search",
  "empty",
  "payment_error",
] as const;
