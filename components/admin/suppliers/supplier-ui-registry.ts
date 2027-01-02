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
    code: "tigeracc",
    name: "老虎网（主力货盘）",
    capabilities: ["Dujiao-Next 1.0 签名", "余额读取（< ¥50 TG 预警）", "全站 3,100+ 商品与 SKU 目录", "自动采购履约（已启用 · 单笔 ¥500 熔断）", "商品与 SKU 绑定"],
    adminEndpoint: "/api/admin/suppliers/tigeracc",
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
    code: "xiamuid",
    name: "下木供应链",
    capabilities: ["Dujiao-Next 1.0 签名", "余额读取", "Apple ID 目录与 SKU", "自动采购门禁（默认关闭）", "成本上限熔断与自动退余额"],
    adminEndpoint: "/api/admin/suppliers/xiamuid",
    supportsProducts: true,
  },
  {
    code: "bitrefill",
    name: "Bitrefill",
    capabilities: ["余额读取", "商品目录", "商品详情", "生产采购代码已接入（受服务端门禁控制）", "独立目录后台"],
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
    code: "esimaccess",
    name: "eSIM Access（红茶）",
    capabilities: ["余额读取（< $20 TG 告警）", "套餐底价查询 & 一键导入（+30%）", "红茶 vs Bitrefill eSIM 比价", "未安装撤单核验", "自动采购门禁（默认关闭）"],
    adminEndpoint: "/api/admin/suppliers/esimaccess",
    supportsProducts: true,
  },
];

export function getSupplierUiDefinition(code: string | null | undefined) {
  return supplierUiRegistry.find((supplier) => supplier.code === code);
}
