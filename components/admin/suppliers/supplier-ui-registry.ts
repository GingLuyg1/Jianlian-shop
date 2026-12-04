export type SupplierUiDefinition = {
  code: string;
  name: string;
  capabilities: readonly string[];
  adminEndpoint: string;
};

// Display-only registry. Fulfillment routing authority remains in lib/providers/core.
export const supplierUiRegistry: readonly SupplierUiDefinition[] = [
  {
    code: "daju",
    name: "大橘AI",
    capabilities: ["余额读取", "商品目录", "商品详情", "自动采购履约（Canary 门禁）", "商品绑定"],
    adminEndpoint: "/api/admin/suppliers/daju",
  },
  {
    code: "bitrefill",
    name: "Bitrefill",
    capabilities: ["余额读取", "商品目录", "商品详情", "生产采购代码已接入（发布门禁关闭）", "独立目录后台"],
    adminEndpoint: "/api/admin/suppliers/bitrefill",
  },
  {
    code: "kuajingzy",
    name: "跨境资源网",
    capabilities: ["余额读取", "有界商品搜索", "商品详情", "SKU 绑定", "自动采购履约（已启用）"],
    adminEndpoint: "/api/admin/suppliers/kuajingzy",
  },
  {
    code: "didipifa",
    name: "滴滴批发网",
    capabilities: ["余额读取（< ¥20 邮件预警）", "商品目录", "商品详情", "自动采购履约（已启用 · 方案C成本熔断）", "商品与 SKU 绑定"],
    adminEndpoint: "/api/admin/suppliers/didipifa",
  },
  {
    code: "xingxuan",
    name: "星选AI",
    capabilities: ["Dujiao-Next 1.0 签名", "余额读取", "商品与 SKU 目录", "自动采购履约（已启用）"],
    adminEndpoint: "/api/admin/suppliers/xingxuan",
  },
];

export function getSupplierUiDefinition(code: string | null | undefined) {
  return supplierUiRegistry.find((supplier) => supplier.code === code);
}
