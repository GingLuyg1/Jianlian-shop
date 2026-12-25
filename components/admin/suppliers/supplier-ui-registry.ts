export type SupplierUiDefinition = {
  code: string;
  name: string;
  capabilities: readonly string[];
  adminEndpoint: string;
  supportsProducts?: boolean;
};

// Display-only registry. Fulfillment routing authority remains in lib/providers/core.
export const supplierUiRegistry: readonly SupplierUiDefinition[] = [
  {
    code: "didipifa",
    name: "滴滴批发网",
    capabilities: ["余额读取（< ¥20 邮件预警）", "商品目录", "商品详情", "自动采购履约（已启用 · 方案C成本熔断）", "商品与 SKU 绑定"],
    adminEndpoint: "/api/admin/suppliers/didipifa",
    supportsProducts: true,
  },
  {
    code: "xingxuan",
    name: "星选AI",
    capabilities: ["Dujiao-Next 1.0 签名", "余额读取", "商品与 SKU 目录", "自动采购履约（已启用）"],
    adminEndpoint: "/api/admin/suppliers/xingxuan",
    supportsProducts: true,
  },
  {
    code: "kuajingzy",
    name: "跨境资源网",
    capabilities: ["余额读取", "有界商品搜索", "商品详情", "SKU 绑定", "自动采购履约（已启用）"],
    adminEndpoint: "/api/admin/suppliers/kuajingzy",
    supportsProducts: true,
  },
  {
    code: "bitrefill",
    name: "Bitrefill",
    capabilities: ["余额读取", "商品目录", "商品详情", "生产采购代码已接入（发布门禁关闭）", "独立目录后台"],
    adminEndpoint: "/api/admin/suppliers/bitrefill",
    supportsProducts: true,
  },
  {
    code: "fivemail",
    name: "5mail 接码邮箱",
    capabilities: ["只读余额查询", "只读商品目录", "API 接码邮箱履约"],
    adminEndpoint: "/api/admin/suppliers/fivemail",
    supportsProducts: true,
  },
  {
    code: "fivesim",
    name: "5SIM 全球接码",
    capabilities: ["只读余额与冻结额查询", "全球临时接码履约"],
    adminEndpoint: "/api/admin/suppliers/fivesim",
    supportsProducts: false,
  },
  {
    code: "daju",
    name: "大橘AI（历史受控）",
    capabilities: ["只读健康与余额查询", "只读目录查看", "历史渠道受控保留"],
    adminEndpoint: "/api/admin/suppliers/daju",
    supportsProducts: true,
  },
];

export function getSupplierUiDefinition(code: string | null | undefined) {
  return supplierUiRegistry.find((supplier) => supplier.code === code);
}
