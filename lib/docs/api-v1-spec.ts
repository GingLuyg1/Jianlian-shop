// Single source of truth for Jianlian Open Platform live API contracts.
// Powers /api-docs UI, /api-docs/openapi.json (OpenAPI 3.1), and /api-docs/llms.txt.
// Every JSON example here MUST be 100% valid JSON (no comments, no trailing commas)
// and strictly use synthetic placeholder values (never real merchant/order/tracking data).

export const API_DOCS_BASE_URL = "https://www.jianlian.shop";
export const API_DOCS_VERSION = "1.0.0";

export type ApiCodeLang = "curl" | "node" | "python" | "php";

export type ApiFieldDoc = {
  name: string;
  type: string;
  required?: boolean;
  description: string;
  descriptionEn?: string;
};

export type ApiEndpointDoc = {
  id: string;
  method: "GET";
  path: string;
  title: string;
  titleEn?: string;
  summary: string;
  summaryEn?: string;
  authMode: "merchant_bearer" | "public_token";
  namingStyle: "camelCase" | "snake_case";
  queryParams?: ApiFieldDoc[];
  pathParams?: ApiFieldDoc[];
  responseFields: ApiFieldDoc[];
  responseExampleJson: string;
  secondaryResponseTitle?: string;
  secondaryResponseTitleEn?: string;
  secondaryResponseExampleJson?: string;
  codeSamples: Record<ApiCodeLang, string>;
};

export type ApiErrorCodeDoc = {
  httpStatus: string;
  bodyCode: string;
  meaning: string;
  meaningEn?: string;
  action: string;
  actionEn?: string;
};

export type ApiRateLimitLayerDoc = {
  layer: string;
  layerEn?: string;
  policy: string;
  quota: string;
  quotaEn?: string;
  scope: string;
  scopeEn?: string;
  notes: string;
  notesEn?: string;
};

export type ApiPitfallRule = {
  id: string;
  title: string;
  titleEn?: string;
  detail: string;
  detailEn?: string;
};

export type AcgSharedEndpointDoc = {
  id: string;
  method: "POST";
  path: string;
  title: string;
  titleEn?: string;
  summary: string;
  summaryEn?: string;
  businessParams: Array<{ name: string; required: boolean; description: string; descriptionEn?: string }>;
  responseExampleJson: string;
};

export const ACG_PREFLIGHT_CHECKLIST = [
  {
    step: "01",
    title: "货源网址别加 /api/v1 后缀",
    titleEn: "Do not append /api/v1 to the base URL",
    detail: "在异次元后台填写 https://www.jianlian.shop，协议选「异次元(V3.1.2 重构后全新版)」。",
    detailEn: "Enter https://www.jianlian.shop in your ACG-Faka admin and choose protocol \"ACG-Faka (V3.1.2 Refactored)\".",
  },
  {
    step: "02",
    title: "服务器公网 IP 必须加白名单",
    titleEn: "Server egress IP must be whitelisted",
    detail: "所有 /shared/* 请求严格 Fail-Closed 校验来源 IP，未加白名单会返回 code=403。",
    detailEn: "All /shared/* requests enforce fail-closed source IP checks and return code=403 if not whitelisted.",
  },
  {
    step: "03",
    title: "支持自动发货与受控表单类商品",
    titleEn: "Automatic & controlled form products supported",
    detail: "开放自动发货商品（单笔上限 50 件）及受控表单类商品（实体手机卡、话费代充、人工 eSIM，单笔上限 10 件）；高定制/KYC 与接码类不经 /shared/* 开放。",
    detailEn: "Supports instant automatic products (max 50/order) and controlled form products (physical SIM, airtime recharge, manual eSIM, max 10/order). High-custom/KYC and OTP items are excluded from /shared/*.",
  },
  {
    step: "04",
    title: "统一 HTTP 200 封包 & 失败自动退余额",
    titleEn: "Unified HTTP 200 envelope & auto-refund",
    detail: "余额不足/库存不足均返回 HTTP 200 + 明文中文 msg；确定性发货失败自动全额退回余额，已发货与待确认单严禁自动退。",
    detailEn: "Business errors (insufficient balance/stock) return HTTP 200 with clear msg. Deterministic delivery failures auto-refund to balance; delivered or pending supplier orders are never auto-refunded.",
  },
] as const;

export const LIVE_ACG_SHARED_ENDPOINTS: readonly AcgSharedEndpointDoc[] = [
  {
    id: "acg-connect",
    method: "POST",
    path: "/shared/authentication/connect",
    title: "连通校验与余额查询",
    titleEn: "Connectivity check & balance query",
    summary: "验证 app_id、app_key、MD5 签名与 IP 白名单，返回店铺名称与实时 CNY 余额。",
    summaryEn: "Verifies app_id, app_key, MD5 signature, and IP whitelist; returns shop name and real-time CNY balance.",
    businessParams: [],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        msg: "success",
        data: { shopName: "Jianlian", balance: 500, currency_code: "CNY" },
      },
      null,
      2
    ),
  },
  {
    id: "acg-items",
    method: "POST",
    path: "/shared/commodity/items",
    title: "拉取分类与自动发货商品树",
    titleEn: "Fetch category & product tree",
    summary: "返回已完成脱敏的可分销分类与商品列表（多规格以 INI [category] 表达，单笔上限 50 件）。",
    summaryEn: "Returns sanitized resellable categories and products (multi-SKU variants encoded in INI [category], max 50/order for auto items).",
    businessParams: [],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        msg: "success",
        data: [
          {
            id: 1001,
            name: "礼品卡 / 充值卡",
            sort: 0,
            status: 1,
            children: [
              {
                id: 2001,
                category_id: 1001,
                name: "Google Play 礼品卡（日本区）",
                code: "00000000-0000-4000-8000-000000000101",
                price: "23.96",
                user_price: "23.96",
                factory_price: 0,
                stock: 99,
                minimum: 1,
                maximum: 50,
                config: "[category]\n500 JPY=23.96\n[category_factory]\n500 JPY=23.96",
              },
            ],
          },
        ],
      },
      null,
      2
    ),
  },
  {
    id: "acg-item",
    method: "POST",
    path: "/shared/commodity/item",
    title: "获取单个商品详情",
    titleEn: "Get single product details",
    summary: "按商品 UUID/slug 返回单个商品详情，多规格商品 config 返回解析后的 JSON 对象。",
    summaryEn: "Returns product details by UUID/slug. For multi-SKU products, config is returned as a parsed JSON object.",
    businessParams: [
      { name: "code", required: true, description: "商品对接代码（兼容 sharedCode 参数名）", descriptionEn: "Product code (also accepts sharedCode)" },
    ],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        msg: "success",
        data: {
          id: 2001,
          code: "00000000-0000-4000-8000-000000000101",
          name: "Google Play 礼品卡（日本区）",
          price: "23.96",
          user_price: "23.96",
          factory_price: 0,
          stock: 99,
          minimum: 1,
          maximum: 50,
          config: {
            category: { "500 JPY": "23.96" },
            category_factory: { "500 JPY": "23.96" },
          },
        },
      },
      null,
      2
    ),
  },
  {
    id: "acg-inventory-state",
    method: "POST",
    path: "/shared/commodity/inventoryState",
    title: "下单前库存预检",
    titleEn: "Pre-order inventory check",
    summary: "校验指定商品、规格（race）与数量（1~50）当前是否可购买。",
    summaryEn: "Checks whether the specified product, variant (race), and quantity (1–50) are currently purchasable.",
    businessParams: [
      { name: "shared_code", required: true, description: "商品对接代码（兼容 code）", descriptionEn: "Product code (also accepts code)" },
      { name: "num", required: true, description: "购买数量（1~50）", descriptionEn: "Quantity (1–50)" },
      { name: "race", required: false, description: "多规格商品必填种类名（对应 [category] 键名）", descriptionEn: "Required variant name for multi-SKU products ([category] key)" },
    ],
    responseExampleJson: JSON.stringify({ code: 200, msg: "success", data: [] }, null, 2),
  },
  {
    id: "acg-inventory",
    method: "POST",
    path: "/shared/commodity/inventory",
    title: "读取库存与 INI 规格价格",
    titleEn: "Fetch stock & INI variant pricing",
    summary: "返回实时可售库存数量、售价与 INI 格式规格配置。",
    summaryEn: "Returns real-time available stock count, unit price, and INI-formatted variant config.",
    businessParams: [
      { name: "sharedCode", required: true, description: "商品对接代码（兼容 shared_code / code）", descriptionEn: "Product code (also accepts shared_code / code)" },
      { name: "race", required: false, description: "可选，按指定规格读取库存", descriptionEn: "Optional variant name to scope stock count" },
    ],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        msg: "success",
        data: {
          count: 99,
          delivery_way: 0,
          draft_status: 0,
          price: "23.96",
          user_price: "23.96",
          config: "[category]\n500 JPY=23.96\n[category_factory]\n500 JPY=23.96",
          factory_price: 0,
          is_category: true,
        },
      },
      null,
      2
    ),
  },
  {
    id: "acg-stock",
    method: "POST",
    path: "/shared/commodity/stock",
    title: "快捷库存读数",
    titleEn: "Quick stock count",
    summary: "轻量级接口，返回指定商品或规格的实时库存整数。",
    summaryEn: "Lightweight endpoint returning the real-time integer stock count for a product or variant.",
    businessParams: [
      { name: "code", required: true, description: "商品对接代码（兼容 sharedCode）", descriptionEn: "Product code (also accepts sharedCode)" },
      { name: "race", required: false, description: "可选，指定规格名称", descriptionEn: "Optional variant name" },
    ],
    responseExampleJson: JSON.stringify({ code: 200, msg: "success", data: { stock: 99 } }, null, 2),
  },
  {
    id: "acg-valuation",
    method: "POST",
    path: "/shared/commodity/valuation",
    title: "实时计价询价",
    titleEn: "Real-time price quote",
    summary: "按站内实时售价与数量（1~50）返回应扣金额（CNY）。",
    summaryEn: "Computes total payable amount (CNY) from live pricing and quantity (1–50).",
    businessParams: [
      { name: "code", required: true, description: "商品对接代码（兼容 shared_code）", descriptionEn: "Product code (also accepts shared_code)" },
      { name: "num", required: true, description: "购买数量（1~50）", descriptionEn: "Quantity (1–50)" },
      { name: "race", required: false, description: "多规格商品必填种类名", descriptionEn: "Required variant name for multi-SKU products" },
    ],
    responseExampleJson: JSON.stringify(
      { code: 200, msg: "success", data: { price: 23.96, currency_code: "CNY" } },
      null,
      2
    ),
  },
  {
    id: "acg-trade",
    method: "POST",
    path: "/shared/commodity/trade",
    title: "余额自动扣款下单发货",
    titleEn: "Create balance-paid order & fulfill",
    summary: "按 request_no 幂等防重，CAS 原子锁库存并扣余额秒发卡密；确定性发货失败自动全额退回余额。",
    summaryEn: "Idempotent via request_no with atomic CAS stock lock and balance deduction. Deterministic delivery failures auto-refund in full to balance.",
    businessParams: [
      { name: "shared_code", required: true, description: "商品对接代码（兼容 code）", descriptionEn: "Product code (also accepts code)" },
      { name: "num", required: true, description: "购买数量（1~50）", descriptionEn: "Quantity (1–50)" },
      { name: "request_no", required: false, description: "下游唯一请求号（强烈建议必传，防重扣）", descriptionEn: "Unique downstream request ID (strongly recommended to prevent duplicate charges)" },
      { name: "race", required: false, description: "多规格商品必填种类名", descriptionEn: "Required variant name for multi-SKU products" },
      { name: "contact", required: false, description: "可选买家联系备注", descriptionEn: "Optional buyer contact note" },
    ],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        msg: "success",
        data: {
          tradeNo: "JL202601010000000001",
          amount: 23.96,
          secret: "EXAMPLE-PIN-XXXX-YYYY",
          url: null,
          stock: 98,
          delivery_status: 1,
          leave_message: "",
        },
      },
      null,
      2
    ),
  },
  {
    id: "acg-query",
    method: "POST",
    path: "/shared/commodity/query/{tradeNo}",
    title: "按平台订单号查单",
    titleEn: "Query order by platform orderNo",
    summary: "严格校验商户归属，返回脱敏交付卡密与履约状态。",
    summaryEn: "Verifies merchant ownership and returns sanitized delivered secrets and fulfillment status.",
    businessParams: [],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        msg: "success",
        data: {
          secret: "EXAMPLE-PIN-XXXX-YYYY",
          widget: null,
          status: 1,
          delivery_status: 1,
          request_no: "REQ20260101001",
          files: null,
        },
      },
      null,
      2
    ),
  },
  {
    id: "acg-query-by-request",
    method: "POST",
    path: "/shared/commodity/queryByRequest",
    title: "按下游请求号查单",
    titleEn: "Query order by downstream request_no",
    summary: "网络超时未拿到下单响应时，按原 request_no 安全找回订单避免重复下单。",
    summaryEn: "Safely recovers an order after a network timeout using the original request_no to avoid duplicate purchases.",
    businessParams: [
      { name: "request_no", required: true, description: "下单时传入的下游唯一请求号", descriptionEn: "Original unique downstream request_no passed at order creation" },
    ],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        msg: "success",
        data: {
          found: true,
          trade_no: "JL202601010000000001",
          secret: "EXAMPLE-PIN-XXXX-YYYY",
          widget: null,
          status: 1,
          delivery_status: 1,
          request_no: "REQ20260101001",
          files: null,
        },
      },
      null,
      2
    ),
  },
];

export const API_NOT_PUBLIC_ENDPOINTS = [
  {
    method: "POST",
    path: "/api/v1/orders/create",
    name: "REST v1 服务端余额自动扣费下单",
    nameEn: "REST v1 Balance Auto-Order",
    status: "已公网在线 · 审核开通即可用",
    statusEn: "Live · Available after approval",
    note: "已上线生产环境。完成商户 API 审核与公网出口 IP 加白后即可使用 Bearer 双头直接调用（支持 request_no 幂等防重与失败自动退余额）；异次元站长亦可直接使用 /shared/commodity/trade。",
    noteEn: "Live in production. Once merchant approval and egress IP whitelisting are completed, call directly with Bearer dual headers (idempotent via request_no, auto-refund on deterministic failure). ACG-Faka operators can also use /shared/commodity/trade.",
  },
  {
    method: "POST",
    path: "/api/v1/upstream/*",
    name: "独角兽 (Dujiao-Next) 原生上游网关",
    nameEn: "Dujiao-Next Native Upstream Gateway",
    status: "已公网在线 · 审核开通即可用",
    statusEn: "Live · Available after approval",
    note: "HMAC-SHA256 签名上游网关（±300 秒时钟窗口）已上线生产环境。完成商户 API 审核与出口 IP 加白后即可接入 5 个原生上游接口。",
    noteEn: "HMAC-SHA256 signed upstream gateway (±300s clock skew window) is live in production. All 5 native upstream endpoints are available after merchant approval and IP whitelisting.",
  },
  {
    method: "WEBHOOK",
    path: "order.delivered / order.refunded",
    name: "Webhook 异步回调推送",
    nameEn: "Async Webhook Delivery",
    status: "已公网在线 · 控制台自助配置",
    statusEn: "Live · Self-service at /account/api",
    note: "可在 /account/api 自助配置 HTTPS 回调地址与签名密钥，支持 order.delivered、order.refunded、webhook.test 事件及自动重试。",
    noteEn: "Configure HTTPS callback URLs and signing secrets directly at /account/api. Supports order.delivered, order.refunded, and webhook.test events with automatic retries.",
  },
] as const;

export const API_CUSTOM_ONBOARDING_STEPS = [
  {
    step: "01",
    titleZh: "官网提交 API 商户申请",
    titleEn: "Submit Merchant API Application",
    detailZh: "登录官网前往「个人中心 → API 开放平台 (/account/api)」，填写承接网站 / 对接平台（名称及网址）、预计调用场景与至少 1 个拟加白的服务器公网 IP / CIDR（必填，支持后续联系客服增删）。",
    detailEn: "Sign in and submit your target website / platform (name and URL), integration scenario, and at least one server public IP / CIDR to whitelist (required) at /account/api.",
  },
  {
    step: "02",
    titleZh: "平台后台审核与凭证签发",
    titleEn: "Admin Review & Credential Issuance",
    detailZh: "平台管理员完成审核后启用商户权限；前往 /account/api 重置并保存一次性 AppID 与 AppSecret，先完成已开放 REST v1 连通校验。",
    detailEn: "Once approved by admins, generate your AppID and one-time AppSecret at /account/api and verify live connectivity immediately.",
  },
  {
    step: "03",
    titleZh: "全渠道 30 接口就绪 · 按需联系客服支持",
    titleEn: "All 30 Endpoints Ready · Support On Demand",
    detailZh: "审核通过并绑定公网出口 IP 后，即可直接调用全部 30 个生产接口（含异次元 /shared/*、REST v1、独角兽上游网关、全球手机/邮箱接码与自助 Webhook）；如需调整 IP 白名单或对接协助，请联系官网在线客服或官方 Telegram 客服。",
    detailEn: "After approval and IP whitelisting, all 30 production endpoints (ACG-Faka /shared/*, REST v1, Dujiao-Next upstream, Phone/Email OTP APIs, and self-service Webhooks) are ready to call. Contact Live Support or official Telegram support for IP updates or integration help.",
  },
] as const;

export const API_POLLING_RECOMMENDATIONS = [
  {
    scenario: "自动发货订单查询 (delivery_type = automatic)",
    scenarioEn: "Automatic delivery order polling (delivery_type = automatic)",
    endpoint: "GET /api/v1/orders/{orderNo}",
    interval: "每 3 ~ 5 秒",
    intervalEn: "Every 3–5s",
    stopRule: "status 进入 delivered / completed / cancelled / expired / refunded / failed 立即停止；单单建议最长轮询 2 分钟转人工核查。",
    stopRuleEn: "Stop immediately when status hits delivered / completed / cancelled / expired / refunded / failed. Escalate to manual review after 2 minutes.",
  },
  {
    scenario: "人工 / 代充订单查询 (delivery_type = manual / shipping)",
    scenarioEn: "Manual / shipping order polling (delivery_type = manual / shipping)",
    endpoint: "GET /api/v1/orders/{orderNo}",
    interval: "每 30 ~ 60 秒",
    intervalEn: "Every 30–60s",
    stopRule: "切勿高频空轮询消耗 60 次/分商户配额；建议低频定时任务同步直至终态。",
    stopRuleEn: "Avoid high-frequency empty polls that burn the 60/min merchant quota. Use a low-frequency cron until terminal status.",
  },
  {
    scenario: "商品目录、SKU 与库存同步",
    scenarioEn: "Catalog, SKU & stock sync",
    endpoint: "GET /api/v1/products & /products/{identifier}",
    interval: "每 5 ~ 15 分钟",
    intervalEn: "Every 5–15 min",
    stopRule: "优先分页拉取列表；仅对 has_skus === true 或变更商品增量拉取详情，避免并发突刺触发 429。",
    stopRuleEn: "Paginate the list endpoint first; fetch detail endpoints only when has_skus === true or changed to avoid 429 bursts.",
  },
  {
    scenario: "API 邮箱接码短链取码",
    scenarioEn: "Email OTP shortlink polling",
    endpoint: "GET /api/otp/{token}",
    interval: "每 3 秒（严格 > 2.5s 冷却）",
    intervalEn: "Every 3s (strict > 2.5s cooldown)",
    stopRule: "status === \"done\" 或 HTTP 410 (status === \"expired\") 时立即停止；服务端对终态缓存 60 秒。",
    stopRuleEn: "Stop immediately on status === \"done\" or HTTP 410 (status === \"expired\"). Terminal states are cached for 60s.",
  },
] as const;

export type DujiaoFieldMappingRow = {
  jianlianField: string;
  sourceEndpoint: string;
  dujiaoTarget: string;
  noteZh: string;
  noteEn: string;
};

export const DUJIAO_NEXT_FIELD_MAPPINGS: readonly DujiaoFieldMappingRow[] = [
  {
    jianlianField: "data[].id",
    sourceEndpoint: "GET /api/v1/products",
    dujiaoTarget: "upstream_product_id (UUID)",
    noteZh: "商品全局唯一主键（UUID），建议作为下游绑定主键持久化。",
    noteEn: "Global product UUID; persist as the primary upstream product binding key.",
  },
  {
    jianlianField: "data[].slug",
    sourceEndpoint: "GET /api/v1/products",
    dujiaoTarget: "external_slug",
    noteZh: "已脱敏标准化短标识，可用于 /api/v1/products/{identifier} 查询详情。",
    noteEn: "Sanitized public slug usable with /api/v1/products/{identifier}.",
  },
  {
    jianlianField: "data[].name / description / image_url",
    sourceEndpoint: "GET /api/v1/products",
    dujiaoTarget: "title / description / cover_image",
    noteZh: "已完成品牌脱敏的展示标题、简介与 HTTPS 图片地址，可直接入库展示。",
    noteEn: "Sanitized display title, description, and HTTPS image URL ready for storefront sync.",
  },
  {
    jianlianField: "data[].delivery_type",
    sourceEndpoint: "GET /api/v1/products",
    dujiaoTarget: "fulfillment_type (automatic | manual | shipping)",
    noteZh: "automatic 映射自动发卡，manual 映射人工代充，shipping 映射实物物流。",
    noteEn: "Maps automatic -> instant cards, manual -> manual fulfillment, shipping -> physical logistics.",
  },
  {
    jianlianField: "data[].has_skus",
    sourceEndpoint: "GET /api/v1/products",
    dujiaoTarget: "has_variants (boolean)",
    noteZh: "为 true 时必须请求详情接口同步完整 skus[]，不可直接把父商品当作单一 SKU 售卖。",
    noteEn: "When true, fetch detail endpoint to sync skus[]; do not sell parent row as a single SKU.",
  },
  {
    jianlianField: "data.skus[].id",
    sourceEndpoint: "GET /api/v1/products/{identifier}",
    dujiaoTarget: "upstream_sku_id (UUID)",
    noteZh: "子规格唯一 UUID，多规格发卡网商品务必以 sku.id 建立精确一对一映射。",
    noteEn: "Unique SKU UUID; bind multi-variant storefront SKUs 1-to-1 using sku.id.",
  },
  {
    jianlianField: "data.skus[].sku_code / sku_title",
    sourceEndpoint: "GET /api/v1/products/{identifier}",
    dujiaoTarget: "sku_code (JL-*) / variant_name",
    noteZh: "标准化平台规格编码与规格展示名（如 500 JPY）。",
    noteEn: "Normalized platform SKU code (JL-*) and customer-facing variant title.",
  },
  {
    jianlianField: "data.skus[].price & data.currency",
    sourceEndpoint: "GET /api/v1/products/{identifier}",
    dujiaoTarget: "cost_price (CNY, 2 decimals)",
    noteZh: "CNY 成本基准价；下游加价计算务必使用 Decimal 或整数分，禁止浮点直接运算。",
    noteEn: "CNY unit cost (2 decimals); compute storefront markup with Decimal or integer cents.",
  },
  {
    jianlianField: "data.skus[].stock & status",
    sourceEndpoint: "GET /api/v1/products/{identifier}",
    dujiaoTarget: "stock_quantity & is_active (active | sold_out)",
    noteZh: "status 为 sold_out 时 stock 固定返回 0，下游同步时应联动下架或置售罄。",
    noteEn: "When status is sold_out, stock is guaranteed 0; mark downstream variant out-of-stock.",
  },
] as const;

export const DUJIAO_NEXT_SIGNING_SPEC = {
  headers: [
    {
      name: "Dujiao-Next-Api-Key",
      format: "string",
      descriptionZh: "商户审核通过并加白 IP 后签发的上游 API Key（与 REST v1 的 X-Merchant-Id 相互独立）。",
      descriptionEn: "Merchant upstream API key issued after approval & IP whitelisting (separate from REST v1 X-Merchant-Id).",
    },
    {
      name: "Dujiao-Next-Timestamp",
      format: "10-digit Unix seconds",
      descriptionZh: "请求发起时的 UTC 秒级时间戳（整数秒），服务端严格校验 ±300 秒时钟窗口。",
      descriptionEn: "UTC Unix timestamp in seconds (10-digit integer); strict ±300s clock skew window.",
    },
    {
      name: "Dujiao-Next-Signature",
      format: "64-char lowercase hex",
      descriptionZh: "使用 apiSecret 对规范化签名串计算的 HMAC-SHA256 小写十六进制摘要。",
      descriptionEn: "Lowercase hex HMAC-SHA256 digest of the canonical signing string using apiSecret.",
    },
  ],
  emptyBodyMd5: "d41d8cd98f00b204e9800998ecf8427e",
  maxSkewSeconds: 300,
  callbackSignPath: "/api/v1/upstream/callback",
  formula: 'METHOD + "\\n" + PATH + "\\n" + TIMESTAMP + "\\n" + body_md5',
  nodeExample: `import crypto from "node:crypto";

const EMPTY_BODY_MD5 = "d41d8cd98f00b204e9800998ecf8427e";

/**
 * Dujiao-Next 1.0 canonical request signature (live upstream gateway)
 * sign_string = METHOD + "\\n" + PATH + "\\n" + TIMESTAMP + "\\n" + body_md5
 */
export function signDujiaoNextRequest({ method, path, timestamp, rawBody = "", apiSecret }) {
  const normalizedMethod = String(method || "GET").trim().toUpperCase();
  const normalizedPath = String(path || "/").split("?")[0] || "/";
  const ts = String(timestamp).trim();
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ""), "utf8");
  const bodyMd5 =
    bodyBuf.length === 0
      ? EMPTY_BODY_MD5
      : crypto.createHash("md5").update(bodyBuf).digest("hex");

  const signString = \`\${normalizedMethod}\\n\${normalizedPath}\\n\${ts}\\n\${bodyMd5}\`;
  const signature = crypto
    .createHmac("sha256", String(apiSecret))
    .update(signString, "utf8")
    .digest("hex");

  return {
    "Dujiao-Next-Api-Key": process.env.JIANLIAN_UPSTREAM_API_KEY,
    "Dujiao-Next-Timestamp": ts,
    "Dujiao-Next-Signature": signature,
  };
}

/**
 * Callback verification: POST + fixed path "/api/v1/upstream/callback" + ±300s window + timingSafeEqual
 */
export function verifyCallback({ apiKey, timestamp, signature, rawBody, expectedKey, apiSecret }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const tsNum = Number(timestamp);
  if (!Number.isSafeInteger(tsNum) || Math.abs(nowSec - tsNum) > 300) return false;
  if (!/^[0-9a-f]{64}$/i.test(String(signature || ""))) return false;

  const keyA = Buffer.from(String(apiKey || ""), "utf8");
  const keyB = Buffer.from(String(expectedKey || ""), "utf8");
  if (keyA.length !== keyB.length || !crypto.timingSafeEqual(keyA, keyB)) return false;

  const expected = signDujiaoNextRequest({
    method: "POST",
    path: "/api/v1/upstream/callback",
    timestamp,
    rawBody,
    apiSecret,
  })["Dujiao-Next-Signature"];

  return crypto.timingSafeEqual(
    Buffer.from(String(signature).toLowerCase(), "hex"),
    Buffer.from(expected, "hex")
  );
}`,
  phpExample: `<?php
// Dujiao-Next 1.0 canonical request signature (live upstream gateway)
function signDujiaoNextRequest(
    string $method,
    string $pathWithQuery,
    string $timestamp,
    string $rawBody,
    string $apiSecret
): string {
    $normalizedMethod = strtoupper(trim($method));
    $pathOnly = explode("?", $pathWithQuery, 2)[0] ?: "/";
    $bodyMd5 = $rawBody === ""
        ? "d41d8cd98f00b204e9800998ecf8427e"
        : strtolower(md5($rawBody));

    $signString = $normalizedMethod . "\\n" . $pathOnly . "\\n" . trim($timestamp) . "\\n" . $bodyMd5;
    return strtolower(hash_hmac("sha256", $signString, $apiSecret));
}

function verifyDujiaoCallback(
    string $apiKey,
    string $timestamp,
    string $signature,
    string $rawBody,
    string $expectedKey,
    string $apiSecret
): bool {
    if (!ctype_digit($timestamp) || abs(time() - (int)$timestamp) > 300) {
        return false;
    }
    if (!preg_match('/^[0-9a-f]{64}$/i', $signature)) {
        return false;
    }
    if (!hash_equals($expectedKey, $apiKey)) {
        return false;
    }
    $expectedSig = signDujiaoNextRequest("POST", "/api/v1/upstream/callback", $timestamp, $rawBody, $apiSecret);
    return hash_equals($expectedSig, strtolower($signature));
}`,
} as const;

export const API_HARD_PITFALL_RULES: ApiPitfallRule[] = [
  {
    id: "dual-headers",
    title: "1. 必须同时携带双请求头，绝无 Cookie 降级",
    titleEn: "1. Always send dual auth headers (no cookie fallback)",
    detail:
      "所有 /api/v1/* 接口强制要求同时携带 Authorization: Bearer <AppSecret> 与 X-Merchant-Id: <AppID>。缺少任意一项、使用旧密钥或仅携带浏览器会话均直接返回 401。",
    detailEn:
      "Every /api/v1/* endpoint requires both Authorization: Bearer <AppSecret> and X-Merchant-Id: <AppID>. Missing headers, revoked secrets, or browser-only cookies always return 401.",
  },
  {
    id: "naming-style",
    title: "2. 区分 camelCase 与 snake_case 响应风格",
    titleEn: "2. Mind camelCase vs snake_case response styles",
    detail:
      "GET /api/v1/user/assets 的 data 字段使用 camelCase（如 userId、appId、accountStatus、ipWhitelistEnforced、rateLimit.limitPerMinute）；商品目录、详情与查单接口统一使用 snake_case（如 delivery_type、has_skus、order_no、payment_status）。",
    detailEn:
      "GET /api/v1/user/assets returns camelCase inside data (userId, appId, accountStatus, ipWhitelistEnforced, rateLimit.limitPerMinute); catalog, detail, and order endpoints use snake_case (delivery_type, has_skus, order_no, payment_status).",
  },
  {
    id: "timestamp-ms",
    title: "3. timestamp 为 13 位毫秒级 Unix 时间戳",
    titleEn: "3. timestamp is 13-digit Unix milliseconds",
    detail:
      "全部 /api/v1/* 成功响应中的 timestamp 来自服务端 Date.now()（例如 1767225600000），请勿按 10 位秒级解析。",
    detailEn:
      "All /api/v1/* success responses emit server Date.now() timestamps (e.g. 1767225600000). Do not parse them as 10-digit Unix seconds.",
  },
  {
    id: "multi-sku-detail",
    title: "4. 多规格商品务必拉取详情同步 skus[]，禁止探测上游前缀",
    titleEn: "4. Fetch detail endpoint for multi-SKU items; never probe upstream prefixes",
    detail:
      "列表接口已自动聚合多规格商品在售 SKU 库存与最低价；当 has_skus === true 时，必须调用 GET /api/v1/products/{identifier} 获取完整 skus[] 并以 sku.id (UUID) 为主键。禁止传内部上游前缀 slug（如 supplier-* 等非公开前缀），此类探测请求固定返回 404。",
    detailEn:
      "The list endpoint aggregates active SKU stock and lowest price. Whenever has_skus === true, call GET /api/v1/products/{identifier} to sync full skus[] keyed by sku.id (UUID). Internal upstream slug prefixes are rejected with 404.",
  },
  {
    id: "whitelist-three-states",
    title: "5. 牢记 IP 白名单三态与 Fail-Closed 拦截原则",
    titleEn: "5. Respect the 3-state IP whitelist & fail-closed policy",
    detail:
      "态 A（已绑定有效 IP）：仅放行列表内公网 IPv4 单 IP / CIDR (/24~/32) 或 IPv6 单 IP / CIDR (/64~/128)；态 B（从未配置白名单 · Fail-Closed）：服务端强制要求至少绑定 1 条有效公网 IP / CIDR，未配置时直接返回 403；态 C（历史白名单被全部停用 · Fail-Closed）：拒绝全部调用返回 403。",
    detailEn:
      "State A (active IPs configured): only listed public IPv4 (/24–/32) or IPv6 (/64–/128) entries pass. State B (no whitelist configured · Fail-Closed): returns 403 until at least one valid public IP/CIDR is bound. State C (all entries disabled · Fail-Closed): rejects all calls with 403.",
  },
  {
    id: "security-redaction",
    title: "6. 重置密钥无过渡期，生产日志必须脱敏",
    titleEn: "6. Secret rotation is immediate; redact production logs",
    detail:
      "在 /account/api 重置 AppSecret 会立刻作废旧密钥（无双密钥窗口）；生产日志与监控告警必须对 Authorization、AppSecret、cards[] 与 deliveries[].content 脱敏，严禁明文落盘。",
    detailEn:
      "Resetting AppSecret at /account/api immediately invalidates the old key (no grace window). Always redact Authorization, AppSecret, cards[], and deliveries[].content from logs and alerts.",
  },
];

export const API_RATE_LIMIT_LAYERS: ApiRateLimitLayerDoc[] = [
  {
    layer: "第 1 层 · 目录同步 IP 防护",
    layerEn: "Layer 1 · Catalog Sync IP Guard",
    policy: "v1_catalog_read_ip / v1_merchant_catalog_sync",
    quota: "600 次 / 分钟",
    quotaEn: "600 req / min",
    scope: "按来源 IP / 商户维度统计",
    scopeEn: "Per source IP / merchant",
    notes: "专为商品目录与 SKU 同步放宽，避免批量同步误触 429。",
    notesEn: "Relaxed allowance for bulk catalog and SKU synchronization to avoid spurious 429s.",
  },
  {
    layer: "第 2 层 · B2B 下单独立 IP 防护",
    layerEn: "Layer 2 · B2B Order Create IP Guard",
    policy: "v1_order_create_ip",
    quota: "120 次 / 分钟",
    quotaEn: "120 req / min",
    scope: "按来源 IP 统计（独立于 C 端 12 次/分）",
    scopeEn: "Per source IP (isolated from storefront 12/min)",
    notes: "覆盖 POST /api/v1/orders/create、/api/v1/temp-phone/orders、/api/v1/email-otp/orders，高于商户级 60/min 配额。",
    notesEn: "Covers POST /api/v1/orders/create, /api/v1/temp-phone/orders, and /api/v1/email-otp/orders, above the 60/min merchant cap.",
  },
  {
    layer: "第 3 层 · 鉴权失败熔断",
    layerEn: "Layer 3 · Auth Failure Circuit Breaker",
    policy: "v1_auth_fail",
    quota: "15 次 / 5 分钟",
    quotaEn: "15 fails / 5 min",
    scope: "按来源 IP 共享计数（跨所有 AppID）",
    scopeEn: "Shared per source IP across all AppIDs",
    notes: "无效 AppID 与错误 Secret 返回完全一致的 401 文案并共享同一 IP 失败桶，防止暴力枚举。",
    notesEn: "Invalid AppID and wrong Secret return identical 401 responses and share one failure bucket to prevent enumeration.",
  },
  {
    layer: "第 4 层 · 商户级调用配额",
    layerEn: "Layer 4 · Merchant Quota",
    policy: "v1_merchant_api",
    quota: "60 次 / 分钟",
    quotaEn: "60 req / min",
    scope: "按商户 AppID 统计（跨全部出口 IP）",
    scopeEn: "Per merchant AppID across all egress IPs",
    notes: "防止旋转多出口 IP 绕过限流；每次 200 响应头均附带 X-RateLimit-Limit / Remaining / Reset。",
    notesEn: "Prevents IP-rotation bypass. Every 200 response includes X-RateLimit-Limit / Remaining / Reset headers.",
  },
  {
    layer: "独立短链 · OTP 接码限流",
    layerEn: "Public Shortlinks · OTP Relay Limit",
    policy: "otp_proxy_ip / catalog_read",
    quota: "60 次 / 分钟 / IP（单码冷却 2.5s）",
    quotaEn: "60 req / min / IP (2.5s cooldown per token)",
    scope: "仅作用于 GET /api/otp/{token} 与 GET /api/tg-code/{token}",
    scopeEn: "Applies only to GET /api/otp/{token} and GET /api/tg-code/{token}",
    notes: "建议脚本每 3 秒轮询一次；已出码或已失效终态由服务端缓存 60 秒秒回。",
    notesEn: "Poll every 3 seconds from scripts. Delivered or expired terminal states are cached for 60s.",
  },
];

export const API_ERROR_CODES: ApiErrorCodeDoc[] = [
  {
    httpStatus: "400",
    bodyCode: "400",
    meaning: "请求参数不合法（如 page / limit / delivery_type / identifier / orderNo 格式错误）",
    meaningEn: "Invalid request parameters (page / limit / delivery_type / identifier / orderNo format).",
    action: "检查查询参数范围（limit 1~200）及路径参数格式，切勿无修改重试。",
    actionEn: "Validate query bounds (limit 1–200) and path formats before retrying.",
  },
  {
    httpStatus: "401",
    bodyCode: "401",
    meaning: "缺失双请求头、AppID 无效、商户已吊销或 AppSecret 错误",
    meaningEn: "Missing dual auth headers, invalid AppID, revoked merchant, or wrong AppSecret.",
    action: "核对环境变量 JIANLIAN_APP_ID / JIANLIAN_APP_SECRET 是否最新（是否刚被重置）。",
    actionEn: "Check that JIANLIAN_APP_ID and JIANLIAN_APP_SECRET match your latest active key.",
  },
  {
    httpStatus: "403",
    bodyCode: "403",
    meaning: "来源 IP 不在白名单、名下白名单被全部停用（fail-closed）或商户账号受限",
    meaningEn: "Source IP not whitelisted, all whitelist entries disabled (fail-closed), or account restricted.",
    action: "核对服务器公网出口 IP 是否已加白，或联系在线客服确认白名单与账户状态。",
    actionEn: "Verify your server egress IP is whitelisted, or contact Live Support to check account status.",
  },
  {
    httpStatus: "404",
    bodyCode: "404",
    meaning: "商品不存在 / 已隐藏 / 使用上游前缀探测、订单不属于当前商户、或访问了不存在的路由",
    meaningEn: "Product not found/hidden/probed with upstream prefix, order not owned by merchant, or unknown route.",
    action: "确认商品 UUID / 脱敏 slug、订单归属与请求路径拼写是否正确。",
    actionEn: "Confirm product UUID/sanitized slug, order ownership, and exact request path.",
  },
  {
    httpStatus: "410",
    bodyCode: "status: \"expired\"",
    meaning: "仅 GET /api/otp/{token}：订单退款/取消（revoked）、超 7 天取码窗（poll_window_expired）或超 30 天有效期（link_expired）",
    meaningEn: "GET /api/otp/{token} only: revoked (refunded/cancelled), poll_window_expired (>7d), or link_expired (>30d).",
    action: "立即停止轮询该接码链接，根据 reason 字段做业务标记。",
    actionEn: "Stop polling immediately and update your local status according to the reason field.",
  },
  {
    httpStatus: "429",
    bodyCode: "429",
    meaning: "触发外层 IP、鉴权失败或商户 60 次/分限流（含 retryAfter 字段）",
    meaningEn: "Rate limit triggered on IP, auth failure breaker, or 60/min merchant quota (includes retryAfter).",
    action: "严格读取 Retry-After 响应头（或 body.retryAfter）等待后再做带抖动的指数退避重试。",
    actionEn: "Wait for Retry-After (or body.retryAfter) before retrying with jittered exponential backoff.",
  },
  {
    httpStatus: "500 / 503",
    bodyCode: "500 / 503",
    meaning: "服务端内部异常或依赖查询暂不可用",
    meaningEn: "Internal server error or upstream dependency temporarily unavailable.",
    action: "对只读接口做有限次指数退避重试（建议最多 3 次，带超时控制），持续失败联系客服。",
    actionEn: "Retry read-only endpoints with bounded exponential backoff (max 3 attempts); contact support if persistent.",
  },
];

export const LIVE_V1_ENDPOINTS: ApiEndpointDoc[] = [
  {
    id: "v1-user-assets",
    method: "GET",
    path: "/api/v1/user/assets",
    title: "查询商户资产、余额与限流配额",
    titleEn: "Query merchant assets, balance & quota",
    summary: "校验双请求头与白名单连通性，读取商户当前 CNY 可用余额、账号状态、IP 白名单生效状态及分钟级限流余量。",
    summaryEn: "Verifies dual auth headers and IP whitelist; returns available CNY balance, account status, whitelist enforcement, and remaining minute quota.",
    authMode: "merchant_bearer",
    namingStyle: "camelCase",
    responseFields: [
      { name: "data.userId", type: "string (UUID)", required: true, description: "商户关联平台用户唯一 ID", descriptionEn: "Unique platform user UUID linked to the merchant" },
      { name: "data.email", type: "string | null", required: true, description: "商户注册邮箱", descriptionEn: "Registered merchant email" },
      { name: "data.appId", type: "string | null", required: true, description: "商户专属 AppID（如 MCH_EXAMPLE001）", descriptionEn: "Merchant AppID (e.g. MCH_EXAMPLE001)" },
      { name: "data.balance", type: "number", required: true, description: "当前可用账户余额（保留 2 位小数，CNY）", descriptionEn: "Available balance (2 decimals, CNY)" },
      { name: "data.currency", type: "\"CNY\"", required: true, description: "固定结算币种 CNY", descriptionEn: "Fixed settlement currency CNY" },
      { name: "data.accountStatus", type: "string", required: true, description: "账户状态（正常为 \"active\"）", descriptionEn: "Account status (\"active\" when healthy)" },
      { name: "data.ipWhitelistEnforced", type: "boolean", required: true, description: "当前商户是否已启用 IP 白名单校验", descriptionEn: "Whether IP whitelist checks are enforced" },
      { name: "data.rateLimit.limitPerMinute", type: "integer", required: true, description: "单商户每分钟最大请求数（默认 60）", descriptionEn: "Max requests per minute per merchant (default 60)" },
      { name: "data.rateLimit.remaining", type: "integer", required: true, description: "当前时间窗口剩余请求次数", descriptionEn: "Remaining requests in the current window" },
    ],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        message: "success",
        timestamp: 1767225600000,
        data: {
          userId: "00000000-0000-4000-8000-000000000001",
          email: "merchant@example.com",
          appId: "MCH_EXAMPLE001",
          balance: 500.0,
          currency: "CNY",
          accountStatus: "active",
          ipWhitelistEnforced: true,
          rateLimit: {
            limitPerMinute: 60,
            remaining: 59,
          },
        },
      },
      null,
      2
    ),
    codeSamples: {
      curl: `curl -sS --max-time 10 "${API_DOCS_BASE_URL}/api/v1/user/assets" \\
  -H "Authorization: Bearer \${JIANLIAN_APP_SECRET}" \\
  -H "X-Merchant-Id: \${JIANLIAN_APP_ID}" \\
  -H "Accept: application/json"`,
      node: `const BASE_URL = "${API_DOCS_BASE_URL}";

async function fetchWithRetry(path, maxRetries = 3) {
  const appId = process.env.JIANLIAN_APP_ID;
  const appSecret = process.env.JIANLIAN_APP_SECRET;
  if (!appId || !appSecret) throw new Error("Missing JIANLIAN_APP_ID or JIANLIAN_APP_SECRET");

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(\`\${BASE_URL}\${path}\`, {
      method: "GET",
      headers: {
        Authorization: \`Bearer \${appSecret}\`,
        "X-Merchant-Id": appId,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (res.status === 429 && attempt < maxRetries) {
      const waitSec = Math.max(1, Number(res.headers.get("retry-after") || 2));
      await new Promise((r) => setTimeout(r, waitSec * 1000));
      continue;
    }

    const payload = await res.json();
    if (!res.ok || payload.code !== 200) {
      // Never log raw AppSecret or Authorization headers
      throw new Error(\`Jianlian API error HTTP \${res.status}: \${payload.message || "unknown"}\`);
    }
    return payload;
  }
  throw new Error("Exceeded retry limit");
}

const assets = await fetchWithRetry("/api/v1/user/assets");
console.log({
  appId: assets.data.appId,
  balance: assets.data.balance,
  whitelistEnforced: assets.data.ipWhitelistEnforced,
  remainingQuota: assets.data.rateLimit.remaining,
});`,
      python: `import os
import time
import requests

BASE_URL = "${API_DOCS_BASE_URL}"
APP_ID = os.environ["JIANLIAN_APP_ID"]
APP_SECRET = os.environ["JIANLIAN_APP_SECRET"]

def request_v1(path: str, params: dict | None = None, max_retries: int = 3) -> dict:
    headers = {
        "Authorization": f"Bearer {APP_SECRET}",
        "X-Merchant-Id": APP_ID,
        "Accept": "application/json",
    }
    for attempt in range(max_retries + 1):
        resp = requests.get(f"{BASE_URL}{path}", headers=headers, params=params, timeout=10)
        if resp.status_code == 429 and attempt < max_retries:
            wait_sec = max(1, int(resp.headers.get("Retry-After", "2")))
            time.sleep(wait_sec)
            continue
        payload = resp.json()
        if resp.status_code != 200 or payload.get("code") != 200:
            raise RuntimeError(f"Jianlian API failed ({resp.status_code}): {payload.get('message')}")
        return payload
    raise RuntimeError("Rate limit retries exhausted")

assets = request_v1("/api/v1/user/assets")["data"]
print(f"Merchant={assets['appId']} Balance={assets['balance']} {assets['currency']}")`,
      php: `<?php
$baseUrl = "${API_DOCS_BASE_URL}";
$appId = getenv("JIANLIAN_APP_ID");
$appSecret = getenv("JIANLIAN_APP_SECRET");

function jianlianGet(string $path, int $maxRetries = 3): array {
    global $baseUrl, $appId, $appSecret;
    for ($attempt = 0; $attempt <= $maxRetries; $attempt++) {
        $ch = curl_init($baseUrl . $path);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => true,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_HTTPHEADER => [
                "Authorization: Bearer " . $appSecret,
                "X-Merchant-Id: " . $appId,
                "Accept: application/json",
            ],
        ]);
        $raw = curl_exec($ch);
        $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $headerSize = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        curl_close($ch);

        $headers = substr($raw ?: "", 0, $headerSize);
        $body = json_decode(substr($raw ?: "", $headerSize), true) ?: [];

        if ($status === 429 && $attempt < $maxRetries) {
            $retryAfter = (int)($body["retryAfter"] ?? 2);
            if (preg_match('/^Retry-After:\s*(\d+)/im', $headers, $m)) {
                $retryAfter = max(1, (int)$m[1]);
            }
            sleep(max(1, $retryAfter));
            continue;
        }
        if ($status !== 200 || ($body["code"] ?? 0) !== 200) {
            throw new RuntimeException("Jianlian API HTTP {$status}: " . ($body["message"] ?? "error"));
        }
        return $body;
    }
    throw new RuntimeException("Retry exhausted");
}

$assets = jianlianGet("/api/v1/user/assets")["data"];
echo "AppID: {$assets['appId']} Balance: {$assets['balance']} CNY\\n";`,
    },
  },
  {
    id: "v1-products-list",
    method: "GET",
    path: "/api/v1/products",
    title: "获取在售商品目录（支持分页与筛选）",
    titleEn: "List active product catalog (paginated)",
    summary:
      "返回已去上游化脱敏的在售商品目录。多规格商品已批量聚合真实在售 SKU 总库存与最低价；不传 page/limit 时向后兼容返回全量（最多 500 条）。",
    summaryEn:
      "Returns the sanitized product catalog. Multi-SKU items aggregate active SKU stock and lowest price. Omitting page/limit returns up to 500 items for backward compatibility.",
    authMode: "merchant_bearer",
    namingStyle: "snake_case",
    queryParams: [
      { name: "page", type: "integer (≥ 1)", required: false, description: "页码（传入 page 或 limit 时开启分页模式）", descriptionEn: "Page number (enables pagination when page or limit is passed)" },
      { name: "limit", type: "integer (1..200)", required: false, description: "每页条数（上限 200；仅传 page 时默认 50；都不传默认 500）", descriptionEn: "Items per page (max 200; defaults to 50 with page, or 500 without)" },
      { name: "delivery_type", type: "\"automatic\" | \"manual\" | \"shipping\"", required: false, description: "按商品交付类型筛选", descriptionEn: "Filter by fulfillment delivery type" },
      { name: "include_sold_out", type: "\"1\" | \"true\"", required: false, description: "是否包含售罄（sold_out）商品，默认仅返回 active", descriptionEn: "Include sold_out products (defaults to active only)" },
    ],
    responseFields: [
      { name: "data[].id", type: "string (UUID)", required: true, description: "商品唯一 ID", descriptionEn: "Unique product UUID" },
      { name: "data[].name", type: "string", required: true, description: "商品名称（已完成品牌脱敏）", descriptionEn: "Sanitized product title" },
      { name: "data[].slug", type: "string", required: true, description: "标准化商品短标识（可用于查详情）", descriptionEn: "Normalized public slug usable for detail lookup" },
      { name: "data[].price", type: "number", required: true, description: "CNY 售价（多规格商品自动取在售 SKU 最低价）", descriptionEn: "CNY price (lowest active SKU price for multi-SKU items)" },
      { name: "data[].original_price", type: "number | null", required: true, description: "划线参考原价（可为 null）", descriptionEn: "Optional reference original price" },
      { name: "data[].currency", type: "\"CNY\"", required: true, description: "结算币种", descriptionEn: "Settlement currency" },
      { name: "data[].stock", type: "integer", required: true, description: "实时可售库存（多规格商品聚合全部 active SKU 库存）", descriptionEn: "Real-time sellable stock (sum of active SKUs)" },
      { name: "data[].status", type: "\"active\" | \"sold_out\"", required: true, description: "商品状态", descriptionEn: "Product status" },
      { name: "data[].delivery_type", type: "\"automatic\" | \"manual\" | \"shipping\"", required: true, description: "交付方式：自动发货 / 人工交付 / 实物物流", descriptionEn: "Fulfillment mode: automatic / manual / shipping" },
      { name: "data[].has_skus", type: "boolean", required: true, description: "是否多规格；为 true 时请再调用详情接口同步 skus[]", descriptionEn: "True when multi-SKU; call detail endpoint to sync skus[]" },
      { name: "data[].image_url", type: "string | null", required: true, description: "商品展示图完整 HTTPS URL（已剥离外部上游图床）", descriptionEn: "Sanitized HTTPS cover image URL" },
      { name: "data[].description", type: "string | null", required: true, description: "商品简介（已剥离外部链接与上游词）", descriptionEn: "Sanitized product description" },
      { name: "pagination", type: "object", required: true, description: "分页元数据：page、limit、total、total_pages、has_more", descriptionEn: "Pagination metadata: page, limit, total, total_pages, has_more" },
    ],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        message: "success",
        timestamp: 1767225600000,
        data: [
          {
            id: "00000000-0000-4000-8000-000000000101",
            name: "Google Play 礼品卡（日本区）",
            slug: "google-play-japan",
            price: 23.96,
            original_price: null,
            currency: "CNY",
            stock: 149,
            status: "active",
            delivery_type: "automatic",
            has_skus: true,
            image_url: "https://www.jianlian.shop/assets/giftcard-example.png",
            description: "日本区数字礼品卡，付款后系统自动秒发兑换码。",
          },
        ],
        pagination: {
          page: 1,
          limit: 50,
          total: 1,
          total_pages: 1,
          has_more: false,
        },
      },
      null,
      2
    ),
    codeSamples: {
      curl: `curl -sS --max-time 10 "${API_DOCS_BASE_URL}/api/v1/products?page=1&limit=50&delivery_type=automatic" \\
  -H "Authorization: Bearer \${JIANLIAN_APP_SECRET}" \\
  -H "X-Merchant-Id: \${JIANLIAN_APP_ID}" \\
  -H "Accept: application/json"`,
      node: `const res = await fetch(
  "${API_DOCS_BASE_URL}/api/v1/products?page=1&limit=50&delivery_type=automatic",
  {
    headers: {
      Authorization: \`Bearer \${process.env.JIANLIAN_APP_SECRET}\`,
      "X-Merchant-Id": process.env.JIANLIAN_APP_ID,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
  }
);
const { data: products, pagination } = await res.json();
console.log(\`Synced \${products.length}/\${pagination.total} products\`);`,
      python: `payload = request_v1(
    "/api/v1/products",
    params={"page": 1, "limit": 50, "delivery_type": "automatic"},
)
for item in payload["data"]:
    print(item["slug"], item["price"], item["stock"], "multi-sku=" + str(item["has_skus"]))`,
      php: `$resp = jianlianGet("/api/v1/products?page=1&limit=50&delivery_type=automatic");
foreach ($resp["data"] as $product) {
    echo "{$product['slug']} | ¥{$product['price']} | stock={$product['stock']}\\n";
}`,
    },
  },
  {
    id: "v1-product-detail",
    method: "GET",
    path: "/api/v1/products/{identifier}",
    title: "查询单个商品详情与全部子规格 SKU",
    titleEn: "Get product details & full SKU variants",
    summary:
      "按商品 UUID 或脱敏 slug 获取详情与全部子规格 skus[]（含规格 ID、脱敏编码、实时售价与库存）。禁止使用原始上游前缀 slug 探测。",
    summaryEn:
      "Fetches product details and all skus[] by UUID or sanitized slug (ID, normalized code, live price, stock). Upstream slug prefixes return 404.",
    authMode: "merchant_bearer",
    namingStyle: "snake_case",
    pathParams: [
      { name: "identifier", type: "string", required: true, description: "商品 UUID（推荐）或列表返回的脱敏 slug（最长 160 字符）", descriptionEn: "Product UUID (recommended) or sanitized slug from catalog (max 160 chars)" },
    ],
    responseFields: [
      { name: "data.*", type: "B2bProduct", required: true, description: "包含与商品列表完全一致的主商品字段", descriptionEn: "Same core product fields as the catalog list response" },
      { name: "data.skus[]", type: "array", required: true, description: "全部在售与售罄子规格列表（按 sort_order 升序）", descriptionEn: "All active and sold_out variants ordered by sort_order ASC" },
      { name: "data.skus[].id", type: "string (UUID)", required: true, description: "子规格唯一主键（强烈建议下游系统绑定此 ID）", descriptionEn: "Unique SKU UUID (recommended downstream binding key)" },
      { name: "data.skus[].sku_code", type: "string | null", required: true, description: "标准化平台规格编码（已替换上游前缀为 JL-*）", descriptionEn: "Normalized platform SKU code (JL-*)" },
      { name: "data.skus[].sku_title", type: "string", required: true, description: "规格名称（如 500 JPY）", descriptionEn: "Variant display title (e.g. 500 JPY)" },
      { name: "data.skus[].price", type: "number", required: true, description: "该规格 CNY 单价", descriptionEn: "Unit price in CNY" },
      { name: "data.skus[].stock", type: "integer", required: true, description: "该规格实时库存（非 active 状态固定输出 0）", descriptionEn: "Real-time stock (guaranteed 0 when not active)" },
      { name: "data.skus[].status", type: "\"active\" | \"sold_out\"", required: true, description: "子规格上架状态", descriptionEn: "Variant availability status" },
      { name: "data.skus[].sort_order", type: "integer", required: true, description: "展示排序权重", descriptionEn: "Display sort order" },
    ],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        message: "success",
        timestamp: 1767225600000,
        data: {
          id: "00000000-0000-4000-8000-000000000101",
          name: "Google Play 礼品卡（日本区）",
          slug: "google-play-japan",
          price: 23.96,
          original_price: null,
          currency: "CNY",
          stock: 99,
          status: "active",
          delivery_type: "automatic",
          has_skus: true,
          image_url: "https://www.jianlian.shop/assets/giftcard-example.png",
          description: "日本区数字礼品卡，付款后系统自动秒发兑换码。",
          skus: [
            {
              id: "00000000-0000-4000-8000-000000000201",
              sku_code: "JL-GC-GOOGLE-PLAY-JAPAN-500",
              sku_title: "500 JPY",
              price: 23.96,
              stock: 99,
              status: "active",
              sort_order: 1,
            },
            {
              id: "00000000-0000-4000-8000-000000000202",
              sku_code: "JL-GC-GOOGLE-PLAY-JAPAN-3000",
              sku_title: "3000 JPY",
              price: 143.87,
              stock: 0,
              status: "sold_out",
              sort_order: 2,
            },
          ],
        },
      },
      null,
      2
    ),
    codeSamples: {
      curl: `curl -sS --max-time 10 "${API_DOCS_BASE_URL}/api/v1/products/google-play-japan" \\
  -H "Authorization: Bearer \${JIANLIAN_APP_SECRET}" \\
  -H "X-Merchant-Id: \${JIANLIAN_APP_ID}" \\
  -H "Accept: application/json"`,
      node: `const detail = await fetchWithRetry("/api/v1/products/google-play-japan");
for (const sku of detail.data.skus ?? []) {
  if (sku.status === "active" && sku.stock > 0) {
    console.log(sku.id, sku.sku_title, sku.price, sku.stock);
  }
}`,
      python: `detail = request_v1("/api/v1/products/google-play-japan")["data"]
active_skus = [s for s in detail.get("skus", []) if s["status"] == "active" and s["stock"] > 0]
print(f"Product={detail['name']} active_skus={len(active_skus)}")`,
      php: `$detail = jianlianGet("/api/v1/products/google-play-japan")["data"];
foreach ($detail["skus"] ?? [] as $sku) {
    if ($sku["status"] === "active" && $sku["stock"] > 0) {
        echo "{$sku['id']} {$sku['sku_title']} ¥{$sku['price']} ({$sku['stock']})\\n";
    }
}`,
    },
  },
  {
    id: "v1-order-detail",
    method: "GET",
    path: "/api/v1/orders/{orderNo}",
    title: "查询订单履约状态、已交付卡密与实物物流",
    titleEn: "Query order status, cards & logistics",
    summary:
      "按平台订单号（兼容大小写）查询本商户订单明细、已交付数字卡密与实物物流单号。仅在已支付或部分退款且未取消/未全额退款时返回交付凭据。",
    summaryEn:
      "Looks up a merchant-owned order by orderNo (case-insensitive), returning sanitized cards and tracking info only when paid/partially_refunded and not blocked.",
    authMode: "merchant_bearer",
    namingStyle: "snake_case",
    pathParams: [
      { name: "orderNo", type: "string", required: true, description: "平台订单号（如 JL202601010000000001，最长 80 字符，支持小写自动匹配大写）", descriptionEn: "Platform order number (e.g. JL202601010000000001, max 80 chars, case-insensitive)" },
    ],
    responseFields: [
      { name: "data.id", type: "string (UUID)", required: true, description: "平台订单唯一 ID", descriptionEn: "Unique order UUID" },
      { name: "data.order_no", type: "string", required: true, description: "平台订单编号", descriptionEn: "Platform order number" },
      { name: "data.status", type: "string", required: true, description: "订单状态：pending_payment / paid / processing / delivered / completed / cancelled / expired / refunded / failed", descriptionEn: "Order status: pending_payment / paid / processing / delivered / completed / cancelled / expired / refunded / failed" },
      { name: "data.payment_status", type: "string", required: true, description: "支付状态：unpaid / paid / partially_refunded / refunded", descriptionEn: "Payment status: unpaid / paid / partially_refunded / refunded" },
      { name: "data.fulfillment_status", type: "string", required: true, description: "履约状态：pending / processing / delivered / failed", descriptionEn: "Fulfillment status: pending / processing / delivered / failed" },
      { name: "data.total_amount", type: "number", required: true, description: "订单实付总额（CNY）", descriptionEn: "Total paid amount (CNY)" },
      { name: "data.currency", type: "string", required: true, description: "结算币种（默认 CNY）", descriptionEn: "Settlement currency (CNY)" },
      { name: "data.paid_at / created_at / updated_at", type: "string (ISO-8601) | null", required: true, description: "支付、创建与更新时间（带时区）", descriptionEn: "Paid, created, and updated ISO-8601 timestamps" },
      { name: "data.items[]", type: "array", required: true, description: "订单商品明细（含 product_id、sku_id、product_name、sku_title、quantity、unit_price、line_total、delivery_type、delivery_status）", descriptionEn: "Order line items (product_id, sku_id, product_name, sku_title, quantity, unit_price, line_total, delivery_type, delivery_status)" },
      { name: "data.cards[]", type: "string[]", required: true, description: "已交付卡密内容数组（已二次清洗剥离上游链接与品牌词；阻断状态固定返回 []）", descriptionEn: "Sanitized delivered card array (always [] for blocked statuses)" },
      { name: "data.deliveries[]", type: "array", required: true, description: "逐条交付记录（id、order_item_id、delivery_status、content、delivery_note、delivered_at）", descriptionEn: "Per-item delivery records (id, order_item_id, delivery_status, content, delivery_note, delivered_at)" },
      { name: "data.logistics", type: "object | null", required: true, description: "实物发货物流（carrier、tracking_no、shipped_at、shipping_note），不含收件人手机号与地址 PII", descriptionEn: "Shipping tracking info (carrier, tracking_no, shipped_at, shipping_note) with no recipient PII" },
    ],
    responseExampleJson: JSON.stringify(
      {
        code: 200,
        message: "success",
        timestamp: 1767225600000,
        data: {
          id: "00000000-0000-4000-8000-000000000301",
          order_no: "JL202601010000000001",
          status: "delivered",
          payment_status: "paid",
          fulfillment_status: "delivered",
          total_amount: 23.96,
          currency: "CNY",
          paid_at: "2026-01-01T00:00:30+00:00",
          created_at: "2026-01-01T00:00:00+00:00",
          updated_at: "2026-01-01T00:00:45+00:00",
          items: [
            {
              id: "00000000-0000-4000-8000-000000000401",
              product_id: "00000000-0000-4000-8000-000000000101",
              sku_id: "00000000-0000-4000-8000-000000000201",
              product_name: "Google Play 礼品卡（日本区）",
              sku_title: "500 JPY",
              quantity: 1,
              unit_price: 23.96,
              line_total: 23.96,
              delivery_type: "automatic",
              delivery_status: "delivered",
            },
          ],
          cards: ["EXAMPLE-PIN-XXXX-YYYY"],
          deliveries: [
            {
              id: "00000000-0000-4000-8000-000000000501",
              order_item_id: "00000000-0000-4000-8000-000000000401",
              delivery_status: "delivered",
              content: "EXAMPLE-PIN-XXXX-YYYY",
              delivery_note: null,
              delivered_at: "2026-01-01T00:00:40+00:00",
            },
          ],
          logistics: null,
        },
      },
      null,
      2
    ),
    secondaryResponseTitle: "实物物流商品（delivery_type = \"shipping\"）发货后的 logistics 结构示例",
    secondaryResponseTitleEn: "Example logistics object after shipping (delivery_type = \"shipping\")",
    secondaryResponseExampleJson: JSON.stringify(
      {
        carrier: "顺丰速运",
        tracking_no: "SF0000000000000",
        shipped_at: "2026-01-02T08:30:00.000Z",
        shipping_note: null,
      },
      null,
      2
    ),
    codeSamples: {
      curl: `curl -sS --max-time 10 "${API_DOCS_BASE_URL}/api/v1/orders/JL202601010000000001" \\
  -H "Authorization: Bearer \${JIANLIAN_APP_SECRET}" \\
  -H "X-Merchant-Id: \${JIANLIAN_APP_ID}" \\
  -H "Accept: application/json"`,
      node: `const order = (await fetchWithRetry("/api/v1/orders/JL202601010000000001")).data;
// Redact card contents before writing application logs
console.log({
  orderNo: order.order_no,
  status: order.status,
  deliveredCount: order.cards.length,
  trackingNo: order.logistics?.tracking_no ?? null,
});`,
      python: `order = request_v1("/api/v1/orders/JL202601010000000001")["data"]
print(
    f"order={order['order_no']} status={order['status']} "
    f"cards_count={len(order['cards'])} has_logistics={order['logistics'] is not None}"
)`,
      php: `$order = jianlianGet("/api/v1/orders/JL202601010000000001")["data"];
echo "Order: {$order['order_no']} Status: {$order['status']} Cards: " . count($order["cards"]) . "\\n";`,
    },
  },
];

export const OTP_PROXY_ENDPOINT: ApiEndpointDoc = {
  id: "api-otp-proxy",
  method: "GET",
  path: "/api/otp/{token}",
  title: "API 邮箱接码短链取码（免鉴权）",
  titleEn: "Email OTP proxy shortlink (public token)",
  summary:
    "在「API 接码专区」购买原生 Gmail 后，每条邮箱附带独立高熵短链。支持标准 JSON 与 ?format=text 纯文本模式，内置 2.5s 防刷冷却与 60s 终态缓存。",
  summaryEn:
    "Each mailbox purchased in Email OTP includes a high-entropy public shortlink. Supports JSON and ?format=text plain mode with a 2.5s cooldown and 60s terminal cache.",
  authMode: "public_token",
  namingStyle: "snake_case",
  pathParams: [
    { name: "token", type: "string (24..64 hex)", required: true, description: "发货行中的公开接码凭证（常规 32 位十六进制字符串）", descriptionEn: "Public OTP token from order delivery (typically 32 hex chars)" },
  ],
  queryParams: [
    { name: "format", type: "\"text\"", required: false, description: "传入 format=text 时返回 text/plain：已出码直接返回验证码，等待中返回 WAITING，失效返回 EXPIRED", descriptionEn: "Pass format=text for text/plain output: raw code when done, WAITING, or EXPIRED" },
  ],
  responseFields: [
    { name: "ok", type: "boolean", required: true, description: "waiting / done 时为 true；expired / invalid / not_found / error 时为 false", descriptionEn: "true for waiting/done; false for expired/invalid/not_found/error" },
    { name: "status", type: "\"waiting\" | \"done\" | \"expired\" | \"invalid\" | \"not_found\" | \"error\"", required: true, description: "当前取码状态（注意等待中为 \"waiting\"，纯文本模式为 \"WAITING\"）", descriptionEn: "Current polling status (\"waiting\" in JSON, \"WAITING\" in plain text)" },
    { name: "email", type: "string", required: false, description: "分配的原生 Gmail 邮箱地址", descriptionEn: "Assigned mailbox email address" },
    { name: "service", type: "string", required: false, description: "接码服务名称（如 Claude、OpenAI、AnyMail）", descriptionEn: "Target OTP service (e.g. Claude, OpenAI, AnyMail)" },
    { name: "code", type: "string", required: false, description: "提取到的验证码（仅 status === \"done\" 时返回）", descriptionEn: "Extracted verification code (present only when status === \"done\")" },
    { name: "received_at", type: "string (ISO-8601)", required: false, description: "首次收到验证码的 UTC 时间（仅 status === \"done\" 时返回）", descriptionEn: "UTC time when the code was first received" },
    { name: "subject / from / snippet / verify_url", type: "string (optional)", required: false, description: "收件箱型项目（如 AnyMail）在 JSON 模式下可选附带最新邮件主题、发件人、摘要与验证链接", descriptionEn: "Optional latest email subject, sender, snippet, and verify URL for inbox-style services" },
    { name: "reason", type: "\"revoked\" | \"poll_window_expired\" | \"link_expired\"", required: false, description: "HTTP 410 expired 时的具体失效原因：订单退款/取消、超过 7 天取码窗口、超过 30 天链接有效期", descriptionEn: "Reason for HTTP 410 expired: revoked, poll_window_expired (>7d), or link_expired (>30d)" },
    { name: "message", type: "string", required: false, description: "面向调用方的中文状态或失败说明", descriptionEn: "Human-readable status or error message" },
  ],
  responseExampleJson: JSON.stringify(
    {
      ok: true,
      status: "done",
      email: "example.mailbox@gmail.com",
      service: "Claude",
      code: "482910",
      received_at: "2026-01-01T00:02:15.000Z",
      subject: "Your verification code",
      from: "no-reply@example.com",
      snippet: "Your login code is 482910.",
      verify_url: "https://example.com/verify?token=example",
    },
    null,
    2
  ),
  secondaryResponseTitle: "等待中（HTTP 200）与已失效（HTTP 410）响应示例",
  secondaryResponseTitleEn: "Waiting (HTTP 200) and expired (HTTP 410) examples",
  secondaryResponseExampleJson: JSON.stringify(
    {
      waiting_example: {
        ok: true,
        status: "waiting",
        email: "example.mailbox@gmail.com",
        service: "Claude",
        message: "暂未收到验证码，请 3 秒后重试",
      },
      expired_example: {
        ok: false,
        status: "expired",
        reason: "poll_window_expired",
        email: "example.mailbox@gmail.com",
        service: "Claude",
        message: "该接码邮箱已超过取码窗口",
      },
    },
    null,
    2
  ),
  codeSamples: {
    curl: `# 1) JSON 模式（含可选邮件摘要字段）
curl -sS --max-time 10 "${API_DOCS_BASE_URL}/api/otp/0123456789abcdef0123456789abcdef"

# 2) 纯文本模式（出码直接返回验证码，等待中返回 WAITING，失效返回 EXPIRED）
curl -sS --max-time 10 "${API_DOCS_BASE_URL}/api/otp/0123456789abcdef0123456789abcdef?format=text"`,
    node: `async function pollOtp(token, maxAttempts = 30) {
  const url = \`${API_DOCS_BASE_URL}/api/otp/\${encodeURIComponent(token)}\`;
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (res.status === 429) {
      const waitSec = Math.max(3, Number(res.headers.get("retry-after") || 3));
      await new Promise((r) => setTimeout(r, waitSec * 1000));
      continue;
    }
    const body = await res.json();
    if (res.status === 200 && body.status === "done" && body.code) {
      return body;
    }
    if (res.status === 410 || body.status === "expired") {
      throw new Error(\`OTP link expired: \${body.reason || body.message || "expired"}\`);
    }
    if (res.status === 400 || res.status === 404) {
      throw new Error(\`Invalid OTP token (\${res.status})\`);
    }
    // 遵守 2.5s 冷却，推荐每 3 秒轮询一次
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error("Timed out waiting for OTP code");
}`,
    python: `import time
import requests

def poll_otp(token: str, max_attempts: int = 30) -> dict:
    url = f"${API_DOCS_BASE_URL}/api/otp/{token}"
    for _ in range(max_attempts):
        resp = requests.get(url, timeout=10)
        if resp.status_code == 429:
            retry_after = max(3, int(resp.headers.get("Retry-After", "3")))
            time.sleep(retry_after)
            continue
        if resp.status_code in (400, 404):
            raise ValueError(f"Invalid OTP token: HTTP {resp.status_code}")
        data = resp.json()
        if resp.status_code == 200 and data.get("status") == "done" and data.get("code"):
            return data
        if resp.status_code == 410 or data.get("status") == "expired":
            raise RuntimeError(f"OTP expired ({data.get('reason', 'unknown')}): {data.get('message')}")
        # Respect 2.5s cooldown; poll every 3s on waiting or transient 503
        time.sleep(3)
    raise TimeoutError("Timed out waiting for OTP code")`,
    php: `<?php
function pollOtp(string $token, int $maxAttempts = 30): array {
    $url = "${API_DOCS_BASE_URL}/api/otp/" . rawurlencode($token);
    for ($i = 0; $i < $maxAttempts; $i++) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10]);
        $raw = curl_exec($ch);
        $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        $data = json_decode($raw ?: "{}", true) ?: [];
        if ($status === 200 && ($data["status"] ?? "") === "done" && !empty($data["code"])) {
            return $data;
        }
        if ($status === 410 || ($data["status"] ?? "") === "expired") {
            throw new RuntimeException("OTP expired: " . ($data["reason"] ?? "expired"));
        }
        if ($status === 400 || $status === 404) {
            throw new InvalidArgumentException("Invalid OTP token");
        }
        sleep(3);
    }
    throw new RuntimeException("OTP polling timed out");
}`,
  },
};

export const DELIVERY_TYPE_GUIDE = [
  {
    type: "automatic",
    label: "automatic · 自动秒发",
    labelEn: "automatic · Instant delivery",
    badge: "卡密 / 礼品卡 / 成品账号",
    badgeEn: "Codes / Gift Cards / Accounts",
    flow: "paid → delivered / completed",
    extraction: "读取 data.cards[] 或 data.deliveries[].content，已完成去上游链接与品牌脱敏。",
    extractionEn: "Read data.cards[] or data.deliveries[].content (sanitized of upstream links and brand words).",
    advice: "下单支付后通常数秒内出货；若暂为 processing，每 3~5 秒轮询 GET /api/v1/orders/{orderNo}。",
    adviceEn: "Usually fulfilled in seconds. If still processing, poll GET /api/v1/orders/{orderNo} every 3–5s.",
  },
  {
    type: "manual",
    label: "manual · 人工 / 代充交付",
    labelEn: "manual · Operator fulfillment",
    badge: "AI 会员代充 / 定制开通",
    badgeEn: "Top-ups / Assisted activation",
    flow: "paid → processing → delivered / completed",
    extraction: "人工交付完成后在 data.deliveries[] 返回交付结果与 delivery_note 说明。",
    extractionEn: "Results and delivery_note appear in data.deliveries[] once fulfilled by operators.",
    advice: "切勿因短时未出货重复下单；建议使用低频轮询（30~60 秒）直至 status 进入终态。",
    adviceEn: "Never reorder while pending. Poll at low frequency (30–60s) until status reaches a terminal state.",
  },
  {
    type: "shipping",
    label: "shipping · 实物物流寄送",
    labelEn: "shipping · Physical logistics",
    badge: "海外实体 SIM 卡 / 硬件",
    badgeEn: "Physical SIM cards / Hardware",
    flow: "paid → processing → delivered / completed",
    extraction: "寄出后读取 data.logistics（carrier、tracking_no、shipped_at、shipping_note），绝不泄露收件人敏感 PII。",
    extractionEn: "Read data.logistics (carrier, tracking_no, shipped_at, shipping_note) with zero recipient PII.",
    advice: "未发货前 logistics 为 null；发货后可直接把运单号同步给下游客户追踪物流。",
    adviceEn: "logistics is null before dispatch; once shipped, sync tracking_no to your buyer.",
  },
] as const;

export const LIVE_BATCH10_ENDPOINTS = [
  {
    id: "v1-orders-list",
    method: "GET" as const,
    path: "/api/v1/orders",
    tag: "Merchant REST v1",
    summary: "批量分页查询当前商户订单列表（支持按状态、支付状态、订单号、时间范围筛选）",
    summaryEn: "Paginated merchant order list with status, payment_status, order_no, and date filters",
    auth: "merchant_bearer" as const,
    params: [
      { name: "page", in: "query", description: "页码（1..1000，默认 1）" },
      { name: "page_size", in: "query", description: "每页条数（1..50，默认 20）" },
      { name: "status", in: "query", description: "订单状态筛选（如 delivered / paid / refunded）" },
      { name: "payment_status", in: "query", description: "支付状态筛选（unpaid / paid / partially_refunded / refunded）" },
      { name: "order_no", in: "query", description: "精确订单号过滤" },
      { name: "created_from", in: "query", description: "起始 ISO 时间戳" },
      { name: "created_to", in: "query", description: "结束 ISO 时间戳" },
      { name: "include_deliveries", in: "query", description: "是否附带脱敏卡密与交付内容（默认 true）" },
    ],
    example: {
      code: 200,
      message: "success",
      timestamp: 1735280000000,
      data: {
        page: 1,
        page_size: 20,
        total: 1,
        total_pages: 1,
        has_more: false,
        items: [
          {
            order_no: "JL202612270001",
            request_no: "EXT-20261227-001",
            status: "delivered",
            payment_status: "paid",
            total_amount: 23.96,
            currency: "CNY",
            cards: ["DEMO-CODE-XXXX"],
          },
        ],
      },
    },
  },
  {
    id: "v1-orders-create",
    method: "POST" as const,
    path: "/api/v1/orders/create",
    tag: "Merchant REST v1",
    summary: "REST 自动扣站内余额下单（幂等防重扣、限 1~50 件、仅自动发货白标商品、失败自动退余额）",
    summaryEn: "Idempotent balance-paid REST order creation (qty 1–50, auto/controlled products, auto-refund on deterministic failure)",
    auth: "merchant_bearer" as const,
    params: [
      { name: "product_id", in: "body", description: "商品 UUID 或 slug（必填）" },
      { name: "sku_id", in: "body", description: "规格名或 SKU UUID（多规格商品必填）" },
      { name: "quantity", in: "body", description: "购买数量（1..50，默认 1）" },
      { name: "request_no", in: "body", description: "商户唯一幂等请求号（必填，1..64 字符）" },
      { name: "contact", in: "body", description: "可选备注/联系方式" },
    ],
    example: {
      code: 200,
      message: "success",
      timestamp: 1735280000000,
      data: {
        order_no: "JL202612270002",
        request_no: "EXT-20261227-002",
        status: "delivered",
        payment_status: "paid",
        delivery_status: 1,
        total_amount: 23.96,
        currency: "CNY",
        cards: ["DEMO-CODE-YYYY"],
        remaining_stock: 98,
      },
    },
  },
  {
    id: "dujiao-upstream-ping",
    method: "POST" as const,
    path: "/api/v1/upstream/ping",
    tag: "Dujiao-Next 1.0 Upstream",
    summary: "独角兽 Dujiao-Next 1.0 连通性校验与余额查询（HMAC-SHA256 签名）",
    summaryEn: "Dujiao-Next 1.0 connectivity check & balance query (HMAC-SHA256 signed)",
    auth: "dujiao_hmac" as const,
    params: [],
    example: {
      ok: true,
      site_name: "Jianlian",
      balance: "500.00",
      currency: "CNY",
      protocol_version: "1.0",
      member_level: "agent",
    },
  },
  {
    id: "dujiao-upstream-products",
    method: "GET" as const,
    path: "/api/v1/upstream/products",
    tag: "Dujiao-Next 1.0 Upstream",
    summary: "拉取独角兽原生自动发货商品目录（与异次元共用同一白标商品池）",
    summaryEn: "Fetch Dujiao-Next native automatic-delivery product catalog",
    auth: "dujiao_hmac" as const,
    params: [
      { name: "page", in: "query", description: "页码（默认 1）" },
      { name: "page_size", in: "query", description: "每页条数（1..100，默认 50）" },
    ],
    example: {
      ok: true,
      page: 1,
      page_size: 50,
      total: 1,
      items: [{ id: 2001, title: { "zh-CN": "Google Play 礼品卡" }, price_amount: "23.96", currency: "CNY", fulfillment_type: "auto" }],
    },
  },
  {
    id: "dujiao-upstream-product-detail",
    method: "GET" as const,
    path: "/api/v1/upstream/products/{id}",
    tag: "Dujiao-Next 1.0 Upstream",
    summary: "获取单个独角兽上游商品详情与 SKU 列表",
    summaryEn: "Get single Dujiao-Next upstream product details and SKU list",
    auth: "dujiao_hmac" as const,
    params: [{ name: "id", in: "path", description: "稳定整数商品 ID 或商品 UUID/slug" }],
    example: {
      ok: true,
      product: { id: 2001, title: { "zh-CN": "Google Play 礼品卡" }, currency: "CNY", fulfillment_type: "auto", skus: [] },
    },
  },
  {
    id: "dujiao-upstream-orders-create",
    method: "POST" as const,
    path: "/api/v1/upstream/orders",
    tag: "Dujiao-Next 1.0 Upstream",
    summary: "独角兽原生扣余额自动下单（支持可选 HTTPS callback_url，严防 SSRF）",
    summaryEn: "Dujiao-Next native balance order creation (optional HTTPS callback_url with SSRF protection)",
    auth: "dujiao_hmac" as const,
    params: [
      { name: "sku_id", in: "body", description: "稳定整数 SKU ID（必填）" },
      { name: "quantity", in: "body", description: "购买数量（1..50）" },
      { name: "downstream_order_no", in: "body", description: "下游唯一订单号（幂等键）" },
      { name: "callback_url", in: "body", description: "可选 HTTPS 回调地址（禁内网 IP）" },
    ],
    example: {
      ok: true,
      order_id: 90001,
      order_no: "JL202612270003",
      downstream_order_no: "DJ-20261227-001",
      status: "delivered",
      total_amount: "23.96",
      currency: "CNY",
      fulfillment: { type: "auto", status: "delivered", payload: "DEMO-CODE", cards: ["DEMO-CODE"] },
      stock: 97,
    },
  },
  {
    id: "dujiao-upstream-orders-get",
    method: "GET" as const,
    path: "/api/v1/upstream/orders/{id}",
    tag: "Dujiao-Next 1.0 Upstream",
    summary: "按 order_no / downstream_order_no / 稳定整数 order_id 查询独角兽上游订单",
    summaryEn: "Query Dujiao-Next upstream order by order_no, downstream_order_no, or integer order_id",
    auth: "dujiao_hmac" as const,
    params: [{ name: "id", in: "path", description: "order_no、downstream_order_no 或整数 order_id" }],
    example: {
      ok: true,
      order: { order_id: 90001, order_no: "JL202612270003", status: "delivered", payment_status: "paid", fulfillment: { type: "auto", status: "delivered", cards: ["DEMO-CODE"] } },
    },
  },
] as const;

export const LIVE_BATCH11_OTP_ENDPOINTS = [
  {
    id: "v1-temp-phone-catalog",
    method: "GET" as const,
    path: "/api/v1/temp-phone/catalog",
    tag: "Global Phone OTP API",
    summary: "获取全球手机接码实时报价、库存与接码成功率（白标脱敏，并发上限 50）",
    summaryEn: "Live global phone OTP quotes, stock & success rates (white-label, max 50 concurrent)",
    auth: "merchant_bearer" as const,
    example: {
      code: 200,
      message: "success",
      data: { available: true, product: "telegram", max_active_concurrent: 50, total_offers: 1, offers: [] },
    },
  },
  {
    id: "v1-temp-phone-orders-list",
    method: "GET" as const,
    path: "/api/v1/temp-phone/orders",
    tag: "Global Phone OTP API",
    summary: "分页查询当前商户的全球手机接码订单列表（支持按状态筛选）",
    summaryEn: "Paginated global phone OTP orders for the current merchant (status filterable)",
    auth: "merchant_bearer" as const,
    example: {
      code: 200,
      message: "success",
      data: { page: 1, page_size: 20, total: 0, has_more: false, items: [] },
    },
  },
  {
    id: "v1-temp-phone-orders-create",
    method: "POST" as const,
    path: "/api/v1/temp-phone/orders",
    tag: "Global Phone OTP API",
    summary: "余额实时买号（单商户并发上限 50 个、幂等防重扣、无号自动全额退余额）",
    summaryEn: "Buy phone OTP number from balance (max 50 active, idempotent, auto-refund if unavailable)",
    auth: "merchant_bearer" as const,
    example: {
      code: 200,
      message: "success",
      data: { order_no: "JL202612270010", request_no: "TP-001", status: "processing", payment_status: "paid", total_amount: 2.5, currency: "CNY" },
    },
  },
  {
    id: "v1-temp-phone-orders-poll",
    method: "GET" as const,
    path: "/api/v1/temp-phone/orders/{id}",
    tag: "Global Phone OTP API",
    summary: "轮询同步单笔全球手机接码最新短信与验证码（带 2.5s 缓存与超时自动退款）",
    summaryEn: "Poll latest SMS & code for a phone OTP order (2.5s cache & timeout auto-refund)",
    auth: "merchant_bearer" as const,
    example: {
      code: 200,
      message: "success",
      data: { activation: { status: "received", latest_code: "123456" }, auto_refunded: false },
    },
  },
  {
    id: "v1-temp-phone-orders-cancel",
    method: "POST" as const,
    path: "/api/v1/temp-phone/orders/{id}/cancel",
    tag: "Global Phone OTP API",
    summary: "取消尚未收到短信的号码并原子全额退回站内余额（已收短信或已完结严格拒绝）",
    summaryEn: "Cancel a pending phone OTP number and atomically refund balance (rejected if SMS received)",
    auth: "merchant_bearer" as const,
    example: {
      code: 200,
      message: "success",
      data: { refunded: true, refund_amount: 2.5 },
    },
  },
  {
    id: "v1-email-otp-catalog",
    method: "GET" as const,
    path: "/api/v1/email-otp/catalog",
    tag: "Email OTP API",
    summary: "获取邮箱接码服务实时库存与 CNY 售价目录（白标脱敏）",
    summaryEn: "Fetch email OTP services with real-time stock and CNY pricing (white-label)",
    auth: "merchant_bearer" as const,
    example: {
      code: 200,
      message: "success",
      data: { available: true, total: 1, items: [] },
    },
  },
  {
    id: "v1-email-otp-orders-create",
    method: "POST" as const,
    path: "/api/v1/email-otp/orders",
    tag: "Email OTP API",
    summary: "余额采购邮箱接码（严格整数 1~50 件、幂等防重扣、失败自动全额退余额）",
    summaryEn: "Purchase email OTP mailboxes from balance (qty 1–50, idempotent, auto-refund on failure)",
    auth: "merchant_bearer" as const,
    example: {
      code: 200,
      message: "success",
      data: { order_no: "JL202612270020", request_no: "EM-001", status: "delivered", payment_status: "paid", total_amount: 1.5, currency: "CNY", lines: [] },
    },
  },
] as const;

export function buildOpenApi31Spec() {
  const rateLimitHeaders = {
    "X-RateLimit-Limit": {
      description: "Maximum requests allowed in the current 60s merchant window.",
      schema: { type: "integer", example: 60 },
    },
    "X-RateLimit-Remaining": {
      description: "Remaining requests in the current 60s window.",
      schema: { type: "integer", example: 59 },
    },
    "X-RateLimit-Reset": {
      description: "Unix epoch timestamp (seconds) when the current rate-limit window resets.",
      schema: { type: "integer", example: 1767225660 },
    },
  };

  return {
    openapi: "3.1.0",
    info: {
      title: "Jianlian Open Platform API",
      version: API_DOCS_VERSION,
      summary: "30 live production endpoints covering ACG-Faka V3.1.2, Bearer REST v1, Dujiao-Next upstream gateway, Phone/Email OTP APIs, and public OTP proxies.",
      description:
        "Single source of truth for Jianlian Open Platform live endpoints. All 30 production endpoints (10 ACG-Faka /shared/*, 6 Bearer REST v1, 5 Dujiao-Next /api/v1/upstream/*, 5 Global Phone OTP, 2 Email OTP, and 2 tokenized OTP/TG code relays) plus self-service HTTPS Webhooks are live in production.",
    },
    servers: [
      {
        url: API_DOCS_BASE_URL,
        description: "Production",
      },
    ],
    tags: [
      { name: "Merchant", description: "Authenticated merchant account & quota queries (/api/v1/user/*)" },
      { name: "Catalog", description: "Sanitized B2B product & SKU catalog (/api/v1/products*)" },
      { name: "Orders", description: "Merchant-scoped order & delivery lookup (/api/v1/orders/*)" },
      { name: "OTP Proxy", description: "Public tokenized email OTP polling (/api/otp/*)" },
    ],
    components: {
      securitySchemes: {
        MerchantBearer: {
          type: "http",
          scheme: "bearer",
          description: "Merchant AppSecret issued via /account/api (format: jl_live_...)",
        },
        MerchantIdHeader: {
          type: "apiKey",
          in: "header",
          name: "X-Merchant-Id",
          description: "Approved Merchant AppID (format: MCH_...)",
        },
      },
      schemas: {
        V1Error: {
          type: "object",
          required: ["code", "message"],
          properties: {
            code: { type: "integer", example: 401 },
            message: { type: "string", example: "Invalid or revoked merchant credentials" },
            retryAfter: { type: "integer", description: "Present on HTTP 429 responses (seconds)", example: 42 },
          },
        },
        B2bSku: {
          type: "object",
          required: ["id", "sku_code", "sku_title", "price", "stock", "status", "sort_order"],
          properties: {
            id: { type: "string", format: "uuid" },
            sku_code: { type: ["string", "null"] },
            sku_title: { type: "string" },
            price: { type: "number" },
            stock: { type: "integer", minimum: 0 },
            status: { type: "string", enum: ["active", "sold_out"] },
            sort_order: { type: "integer" },
          },
        },
        B2bProduct: {
          type: "object",
          required: [
            "id",
            "name",
            "slug",
            "price",
            "original_price",
            "currency",
            "stock",
            "status",
            "delivery_type",
            "has_skus",
            "image_url",
            "description",
          ],
          properties: {
            id: { type: "string", format: "uuid" },
            name: { type: "string" },
            slug: { type: "string" },
            price: { type: "number" },
            original_price: { type: ["number", "null"] },
            currency: { type: "string", const: "CNY" },
            stock: { type: "integer", minimum: 0 },
            status: { type: "string", enum: ["active", "sold_out"] },
            delivery_type: { type: "string", enum: ["automatic", "manual", "shipping"] },
            has_skus: { type: "boolean" },
            image_url: { type: ["string", "null"] },
            description: { type: ["string", "null"] },
          },
        },
        B2bProductDetail: {
          allOf: [
            { $ref: "#/components/schemas/B2bProduct" },
            {
              type: "object",
              required: ["skus"],
              properties: {
                skus: { type: "array", items: { $ref: "#/components/schemas/B2bSku" } },
              },
            },
          ],
        },
        Pagination: {
          type: "object",
          required: ["page", "limit", "total", "total_pages", "has_more"],
          properties: {
            page: { type: "integer", minimum: 1 },
            limit: { type: "integer", minimum: 1, maximum: 500 },
            total: { type: "integer", minimum: 0 },
            total_pages: { type: "integer", minimum: 1 },
            has_more: { type: "boolean" },
          },
        },
        B2bLogistics: {
          type: "object",
          required: ["carrier", "tracking_no", "shipped_at", "shipping_note"],
          properties: {
            carrier: { type: ["string", "null"] },
            tracking_no: { type: ["string", "null"] },
            shipped_at: { type: ["string", "null"] },
            shipping_note: { type: ["string", "null"] },
          },
        },
        B2bOrderItem: {
          type: "object",
          required: [
            "id",
            "product_id",
            "sku_id",
            "product_name",
            "sku_title",
            "quantity",
            "unit_price",
            "line_total",
            "delivery_type",
            "delivery_status",
          ],
          properties: {
            id: { type: "string" },
            product_id: { type: ["string", "null"] },
            sku_id: { type: ["string", "null"] },
            product_name: { type: "string" },
            sku_title: { type: ["string", "null"] },
            quantity: { type: "integer", minimum: 1 },
            unit_price: { type: "number" },
            line_total: { type: "number" },
            delivery_type: { type: "string", enum: ["automatic", "manual", "shipping"] },
            delivery_status: { type: "string" },
          },
        },
        B2bOrderDelivery: {
          type: "object",
          required: ["id", "order_item_id", "delivery_status", "content", "delivery_note", "delivered_at"],
          properties: {
            id: { type: "string" },
            order_item_id: { type: ["string", "null"] },
            delivery_status: { type: "string", const: "delivered" },
            content: { type: ["string", "null"] },
            delivery_note: { type: ["string", "null"] },
            delivered_at: { type: ["string", "null"] },
          },
        },
      },
    },
    paths: {
      "/api/v1/user/assets": {
        get: {
          tags: ["Merchant"],
          operationId: "getMerchantAssets",
          summary: "Get merchant balance, account status, whitelist flag, and rate limit quota",
          security: [{ MerchantBearer: [], MerchantIdHeader: [] }],
          responses: {
            "200": {
              description: "Merchant asset summary (camelCase data object)",
              headers: rateLimitHeaders,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["code", "message", "timestamp", "data"],
                    properties: {
                      code: { type: "integer", const: 200 },
                      message: { type: "string", const: "success" },
                      timestamp: { type: "integer", description: "13-digit Unix epoch ms" },
                      data: {
                        type: "object",
                        required: [
                          "userId",
                          "email",
                          "appId",
                          "balance",
                          "currency",
                          "accountStatus",
                          "ipWhitelistEnforced",
                          "rateLimit",
                        ],
                        properties: {
                          userId: { type: "string", format: "uuid" },
                          email: { type: ["string", "null"] },
                          appId: { type: ["string", "null"] },
                          balance: { type: "number" },
                          currency: { type: "string", const: "CNY" },
                          accountStatus: { type: "string" },
                          ipWhitelistEnforced: { type: "boolean" },
                          rateLimit: {
                            type: "object",
                            required: ["limitPerMinute", "remaining"],
                            properties: {
                              limitPerMinute: { type: "integer" },
                              remaining: { type: "integer" },
                            },
                          },
                        },
                      },
                    },
                  },
                  example: JSON.parse(LIVE_V1_ENDPOINTS[0].responseExampleJson),
                },
              },
            },
            "401": { description: "Invalid or missing merchant credentials", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "403": { description: "IP not whitelisted, whitelist disabled (fail-closed), or account restricted", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "429": { description: "Rate limit exceeded", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
          },
        },
      },
      "/api/v1/products": {
        get: {
          tags: ["Catalog"],
          operationId: "listProducts",
          summary: "List active sanitized products with real aggregated SKU stock",
          security: [{ MerchantBearer: [], MerchantIdHeader: [] }],
          parameters: [
            { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1 } },
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 200 } },
            {
              name: "delivery_type",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["automatic", "manual", "shipping"] },
            },
            {
              name: "include_sold_out",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["1", "true"] },
            },
          ],
          responses: {
            "200": {
              description: "Sanitized product list with pagination metadata",
              headers: rateLimitHeaders,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["code", "message", "timestamp", "data", "pagination"],
                    properties: {
                      code: { type: "integer", const: 200 },
                      message: { type: "string", const: "success" },
                      timestamp: { type: "integer" },
                      data: { type: "array", items: { $ref: "#/components/schemas/B2bProduct" } },
                      pagination: { $ref: "#/components/schemas/Pagination" },
                    },
                  },
                  example: JSON.parse(LIVE_V1_ENDPOINTS[1].responseExampleJson),
                },
              },
            },
            "400": { description: "Invalid query parameter", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "403": { description: "Forbidden", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "429": { description: "Rate limit exceeded", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
          },
        },
      },
      "/api/v1/products/{identifier}": {
        get: {
          tags: ["Catalog"],
          operationId: "getProductDetail",
          summary: "Get single product details and all child SKUs by UUID or sanitized slug",
          security: [{ MerchantBearer: [], MerchantIdHeader: [] }],
          parameters: [
            {
              name: "identifier",
              in: "path",
              required: true,
              description: "Product UUID or sanitized slug (upstream supplier prefixes are rejected with 404)",
              schema: { type: "string", maxLength: 160 },
            },
          ],
          responses: {
            "200": {
              description: "Product detail with child skus[]",
              headers: rateLimitHeaders,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["code", "message", "timestamp", "data"],
                    properties: {
                      code: { type: "integer", const: 200 },
                      message: { type: "string", const: "success" },
                      timestamp: { type: "integer" },
                      data: { $ref: "#/components/schemas/B2bProductDetail" },
                    },
                  },
                  example: JSON.parse(LIVE_V1_ENDPOINTS[2].responseExampleJson),
                },
              },
            },
            "400": { description: "Invalid product identifier", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "403": { description: "Forbidden", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "404": { description: "Product not found", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "429": { description: "Rate limit exceeded", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
          },
        },
      },
      "/api/v1/orders/{orderNo}": {
        get: {
          tags: ["Orders"],
          operationId: "getOrderByOrderNo",
          summary: "Get merchant-owned order status, delivered cards, and physical logistics",
          security: [{ MerchantBearer: [], MerchantIdHeader: [] }],
          parameters: [
            {
              name: "orderNo",
              in: "path",
              required: true,
              description: "Platform order number (case-insensitive fallback to uppercase)",
              schema: { type: "string", maxLength: 80, pattern: "^[A-Za-z0-9._:-]+$" },
            },
          ],
          responses: {
            "200": {
              description: "Order details, sanitized cards[], deliveries[], and logistics",
              headers: rateLimitHeaders,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["code", "message", "timestamp", "data"],
                    properties: {
                      code: { type: "integer", const: 200 },
                      message: { type: "string", const: "success" },
                      timestamp: { type: "integer" },
                      data: {
                        type: "object",
                        required: [
                          "id",
                          "order_no",
                          "status",
                          "payment_status",
                          "fulfillment_status",
                          "total_amount",
                          "currency",
                          "paid_at",
                          "created_at",
                          "updated_at",
                          "items",
                          "cards",
                          "deliveries",
                          "logistics",
                        ],
                        properties: {
                          id: { type: "string" },
                          order_no: { type: "string" },
                          status: { type: "string" },
                          payment_status: { type: "string" },
                          fulfillment_status: { type: "string" },
                          total_amount: { type: "number" },
                          currency: { type: "string" },
                          paid_at: { type: ["string", "null"] },
                          created_at: { type: ["string", "null"] },
                          updated_at: { type: ["string", "null"] },
                          items: { type: "array", items: { $ref: "#/components/schemas/B2bOrderItem" } },
                          cards: { type: "array", items: { type: "string" } },
                          deliveries: { type: "array", items: { $ref: "#/components/schemas/B2bOrderDelivery" } },
                          logistics: {
                            oneOf: [{ $ref: "#/components/schemas/B2bLogistics" }, { type: "null" }],
                          },
                        },
                      },
                    },
                  },
                  example: JSON.parse(LIVE_V1_ENDPOINTS[3].responseExampleJson),
                },
              },
            },
            "400": { description: "Invalid order number", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "403": { description: "Forbidden", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "404": { description: "Order not found", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
            "429": { description: "Rate limit exceeded", content: { "application/json": { schema: { $ref: "#/components/schemas/V1Error" } } } },
          },
        },
      },
      "/api/otp/{token}": {
        get: {
          tags: ["OTP Proxy"],
          operationId: "pollEmailOtp",
          summary: "Poll email verification code by public 32-char hex token (no merchant headers required)",
          security: [],
          parameters: [
            {
              name: "token",
              in: "path",
              required: true,
              schema: { type: "string", pattern: "^[a-f0-9]{24,64}$" },
            },
            {
              name: "format",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["text"] },
              description: "Optional plain-text mode: returns code, WAITING, or EXPIRED",
            },
          ],
          responses: {
            "200": {
              description: "OTP received (status=done) or still waiting (status=waiting)",
              content: {
                "application/json": {
                  example: JSON.parse(OTP_PROXY_ENDPOINT.responseExampleJson),
                },
                "text/plain": {
                  schema: { type: "string", example: "482910" },
                },
              },
            },
            "400": { description: "Invalid token format (INVALID_TOKEN)" },
            "404": { description: "Token not found (NOT_FOUND)" },
            "410": {
              description: "Expired or revoked (reason: revoked | poll_window_expired | link_expired)",
              content: {
                "application/json": {
                  example: JSON.parse(OTP_PROXY_ENDPOINT.secondaryResponseExampleJson!).expired_example,
                },
                "text/plain": {
                  schema: { type: "string", const: "EXPIRED" },
                },
              },
            },
            "429": { description: "Rate limit exceeded (60 req/min/IP)" },
            "503": { description: "Transient mail service error (retry after 3s)" },
          },
        },
      },
      "/api/tg-code/{token}": {
        get: {
          tags: ["OTP Proxy"],
          operationId: "pollTgCodeProxy",
          summary: "Poll white-label TG API verification code by public token (no merchant headers required)",
          security: [],
          parameters: [
            {
              name: "token",
              in: "path",
              required: true,
              schema: { type: "string", pattern: "^[a-f0-9]{24,64}$" },
            },
            {
              name: "format",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["json", "text"] },
            },
          ],
          responses: {
            "200": { description: "Verification code payload or plain-text code" },
            "400": { description: "Invalid token format" },
            "404": { description: "Token not found" },
            "429": { description: "Rate limit exceeded" },
          },
        },
      },
      ...Object.fromEntries(
        LIVE_ACG_SHARED_ENDPOINTS.map((ep) => [
          ep.path,
          {
            post: {
              tags: ["ACG-Faka Shared V3.1.2"],
              operationId: ep.id.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase()),
              summary: ep.summary,
              description:
                "Native ACG-Faka V3.1.2 /shared/* protocol. Always returns HTTP 200 with envelope { code, msg, data }. Verify MD5 signature using app_key.",
              requestBody: {
                required: true,
                content: {
                  "application/x-www-form-urlencoded": {
                    schema: {
                      type: "object",
                      required: ["app_id", "app_key", "sign"],
                      properties: {
                        app_id: { type: "string", description: "Merchant AppID" },
                        app_key: { type: "string", description: "Merchant AppSecret" },
                        sign: { type: "string", description: "Lowercase 32-char MD5 signature" },
                        ...Object.fromEntries(
                          ep.businessParams.map((bp) => [
                            bp.name,
                            { type: "string", description: bp.description },
                          ])
                        ),
                      },
                    },
                  },
                },
              },
              responses: {
                "200": {
                  description: "Protocol envelope ({ code: 200 | 0 | 401 | 403 | 429, msg, data })",
                  content: {
                    "application/json": {
                      example: JSON.parse(ep.responseExampleJson),
                    },
                  },
                },
              },
            },
          },
        ])
      ),
      ...Object.fromEntries(
        LIVE_BATCH10_ENDPOINTS.map((ep) => [
          ep.path,
          {
            [ep.method.toLowerCase()]: {
              tags: [ep.tag],
              operationId: ep.id.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase()),
              summary: ep.summary,
              responses: {
                "200": {
                  description: "Success",
                  content: {
                    "application/json": {
                      example: ep.example,
                    },
                  },
                },
              },
            },
          },
        ])
      ),
      ...Object.fromEntries(
        ["/api/v1/temp-phone/catalog", "/api/v1/temp-phone/orders", "/api/v1/temp-phone/orders/{id}", "/api/v1/temp-phone/orders/{id}/cancel", "/api/v1/email-otp/catalog", "/api/v1/email-otp/orders"].map((routePath) => {
          const ops = LIVE_BATCH11_OTP_ENDPOINTS.filter((ep) => ep.path === routePath);
          return [
            routePath,
            Object.fromEntries(
              ops.map((ep) => [
                ep.method.toLowerCase(),
                {
                  tags: [ep.tag],
                  operationId: ep.id.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase()),
                  summary: ep.summary,
                  responses: {
                    "200": {
                      description: "Success",
                      content: {
                        "application/json": {
                          example: ep.example,
                        },
                      },
                    },
                  },
                },
              ])
            ),
          ];
        })
      ),
    },
  };
}

export function buildAiIntegrationMarkdown(): string {
  const sharedSections = LIVE_ACG_SHARED_ENDPOINTS.map((ep) => {
    const paramsLine = ep.businessParams.length
      ? ep.businessParams
          .map((p) => `- \`${p.name}\` (${p.required ? "required" : "optional"}): ${p.description}`)
          .join("\n")
      : "- (No extra business parameters; auth fields `app_id`, `app_key`, `sign` only)";
    return [
      `### ${ep.method} ${ep.path}`,
      `- **Summary**: ${ep.summary}`,
      paramsLine,
      "```json",
      ep.responseExampleJson,
      "```",
    ].join("\n");
  }).join("\n\n");

  const endpointSections = [...LIVE_V1_ENDPOINTS, OTP_PROXY_ENDPOINT]
    .map((ep) => {
      const fieldsTable = ep.responseFields
        .map((f) => `| \`${f.name}\` | \`${f.type}\` | ${f.description} |`)
        .join("\n");
      const querySection = ep.queryParams?.length
        ? `\nQuery Parameters:\n${ep.queryParams
            .map((p) => `- \`${p.name}\` (\`${p.type}\`, ${p.required ? "required" : "optional"}): ${p.description}`)
            .join("\n")}\n`
        : "";
      return [
        `### ${ep.method} ${ep.path}`,
        `- **Summary**: ${ep.summary}`,
        `- **Auth**: ${ep.authMode === "merchant_bearer" ? "Required: `Authorization: Bearer <AppSecret>` + `X-Merchant-Id: <AppID>`" : "Public tokenized URL (no merchant headers required)"}`,
        `- **Field Naming**: \`${ep.namingStyle}\``,
        querySection,
        "| Field | Type | Description |",
        "| --- | --- | --- |",
        fieldsTable,
        "",
        "```json",
        ep.responseExampleJson,
        "```",
      ]
        .filter((line) => line !== "")
        .join("\n");
    })
    .join("\n\n");

  return [
    "# Jianlian Open Platform API — AI Integration Context",
    "",
    `> Base URL: \`${API_DOCS_BASE_URL}\` | Spec Version: \`${API_DOCS_VERSION}\``,
    `> OpenAPI 3.1 JSON: \`${API_DOCS_BASE_URL}/api-docs/openapi.json\``,
    `> Human Docs: \`${API_DOCS_BASE_URL}/api-docs\``,
    "",
    "## LIVE PRODUCTION ENDPOINTS (30 Endpoints)",
    "- **ACG-Faka V3.1.2 Native Shared Protocol (10 POST endpoints under `/shared/*`)**:",
    ...LIVE_ACG_SHARED_ENDPOINTS.map((ep, idx) => `  ${idx + 1}. \`POST ${ep.path}\` — ${ep.title}`),
    "- **Bearer REST API v1 (6 endpoints)**:",
    "  11. `GET /api/v1/user/assets`",
    "  12. `GET /api/v1/products`",
    "  13. `GET /api/v1/products/{identifier}`",
    "  14. `GET /api/v1/orders` (paginated order list with filters & optional deliveries)",
    "  15. `GET /api/v1/orders/{orderNo}`",
    "  16. `POST /api/v1/orders/create` (idempotent balance auto-order, qty 1..50, auto-refund on deterministic failure)",
    "- **Dujiao-Next 1.0 Native Upstream Protocol (5 HMAC-SHA256 endpoints under `/api/v1/upstream/*`)**:",
    "  17. `POST /api/v1/upstream/ping`",
    "  18. `GET /api/v1/upstream/products`",
    "  19. `GET /api/v1/upstream/products/{id}`",
    "  20. `POST /api/v1/upstream/orders`",
    "  21. `GET /api/v1/upstream/orders/{id}`",
    "- **Global Phone OTP Open API (5 Bearer endpoints, max 50 concurrent active per merchant)**:",
    "  22. `GET /api/v1/temp-phone/catalog`",
    "  23. `GET /api/v1/temp-phone/orders`",
    "  24. `POST /api/v1/temp-phone/orders`",
    "  25. `GET /api/v1/temp-phone/orders/{id}`",
    "  26. `POST /api/v1/temp-phone/orders/{id}/cancel`",
    "- **Email OTP Open API (2 Bearer endpoints)**:",
    "  27. `GET /api/v1/email-otp/catalog`",
    "  28. `POST /api/v1/email-otp/orders`",
    "- **Public OTP & TG Code Proxies (2 GET endpoints)**:",
    "  29. `GET /api/otp/{token}` (email OTP shortlink, no merchant headers)",
    "  30. `GET /api/tg-code/{token}` (neutral brand-free white-label TG API code relay, `?format=json|text`, 2.5s cooldown; browser UI at `/tg-code/{token}` with zero platform branding or storefront links)",
    "- **Async Webhooks (Self-service at `/account/api`)**:",
    "  - Events: `order.delivered`, `order.refunded`, `webhook.test`.",
    "  - Signature header: `X-Jianlian-Signature: sha256=<HMAC_SHA256(webhook_secret, \"${X-Jianlian-Timestamp}.${rawBody}\")>`.",
    "  - Strict HTTPS-only + DNS/IP SSRF guard; up to 3 automatic retries (+1m, +5m) + manual redelivery.",
    "- **Never hardcode credentials**. Read `JIANLIAN_APP_ID` and `JIANLIAN_APP_SECRET` from server environment variables only.",
    "- **Never log** `Authorization`, `AppSecret`, `app_key`, `data.cards`, `data.secret`, or `data.deliveries[].content` in plaintext.",
    "",
    "## Native ACG-Faka V3.1.2 Shared Supply Protocol (`/shared/*` — LIVE)",
    `- Base URL: \`${API_DOCS_BASE_URL}\` (do NOT append \`/api/v1\`).`,
    "- Content-Type: `application/x-www-form-urlencoded` (also accepts JSON).",
    "- Protocol errors always return **HTTP 200** with `{ \"code\": 0 | 401 | 403 | 429, \"msg\": \"...\", \"data\": null }` so ACG-Faka Guzzle clients never misreport WAF errors.",
    "- Signature (`sign`): remove `sign`, remove strictly empty strings `\"\"` (keep `\"0\"`), sort keys ASCII ascending, join `k=v` with `&`, append `&key=<app_key>`, compute lowercase 32-char UTF-8 MD5.",
    "- Eligibility: automatic-delivery products (max quantity **50** per order) + controlled form-based items via ACG `/shared/*` and REST `POST /api/v1/orders/create`: physical SIM cards (`shipping_address`), airtime recharge (`phone_recharge`), and manual eSIM (`esim_manual`), max quantity **10** per order. High-custom/KYC items and Dujiao upstream remain automatic-only.",
    "- Safety: idempotent via `request_no`, CAS stock reservation, balance deduction via canonical payment RPC, deterministic delivery failure auto-refunds full amount to balance, delivered & uncertain supplier orders NEVER auto-refund.",
    "",
    sharedSections,
    "",
    "## 6 Hard Integration Rules",
    ...API_HARD_PITFALL_RULES.map((r) => `- **${r.title}**: ${r.detail}`),
    "",
    "## Rate Limits, Polling Recommendations & Error Handling",
    ...API_RATE_LIMIT_LAYERS.map((l) => `- **${l.layer}** (\`${l.policy}\`): ${l.quota} (${l.scope}) — ${l.notes}`),
    "- **Polling Intervals**:",
    ...API_POLLING_RECOMMENDATIONS.map(
      (p) => `  - ${p.scenario} (\`${p.endpoint}\`): ${p.interval} — ${p.stopRule}`
    ),
    "- All `/api/v1/*` 429 responses return `{ \"code\": 429, \"message\": \"...\", \"retryAfter\": <seconds> }` plus headers `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Cache-Control: no-store`.",
    "- Always inspect `Retry-After` before retrying 429; use a 10s request timeout.",
    "",
    "## Onboarding & Activation Flow (商户申请与开通流程)",
    "All 30 production endpoints (`POST /api/v1/orders/create`, `/api/v1/upstream/*`, `/shared/*`, Phone/Email OTP APIs) and self-service Webhooks are LIVE in production. Complete merchant approval and IP whitelisting at `/account/api` before calling authenticated endpoints.",
    ...API_CUSTOM_ONBOARDING_STEPS.map(
      (s) => `${s.step}. **${s.titleZh} / ${s.titleEn}**: ${s.detailZh} (${s.detailEn})`
    ),
    "",
    "## Dujiao-Next (独角兽) / Card-Storefront Integration Guide (Bilingual)",
    "- **Mode A (Public REST API v1)**: Sync catalog via `GET /api/v1/products`, fetch multi-SKU variants via `GET /api/v1/products/{identifier}`, place orders via `POST /api/v1/orders/create`, and pull sanitized cards/logistics via `GET /api/v1/orders` & `GET /api/v1/orders/{orderNo}`.",
    "- **Mode B (Native Upstream Gateway — LIVE)**: Apply at `/account/api` -> complete admin review & IP whitelisting -> connect directly to the 5 HMAC-SHA256 endpoints under `/api/v1/upstream/*`.",
    "",
    "### Field Mapping (Jianlian REST v1 -> Dujiao-Next / Storefront)",
    "| Jianlian Field | Source Endpoint | Target Model Field | Notes (ZH / EN) |",
    "| --- | --- | --- | --- |",
    ...DUJIAO_NEXT_FIELD_MAPPINGS.map(
      (m) => `| \`${m.jianlianField}\` | \`${m.sourceEndpoint}\` | \`${m.dujiaoTarget}\` | ${m.noteZh} / ${m.noteEn} |`
    ),
    "",
    "### Dujiao-Next Native Upstream Signature Specification (Live)",
    "- Required headers: `Dujiao-Next-Api-Key`, `Dujiao-Next-Timestamp` (10-digit Unix seconds, ±300s max skew), `Dujiao-Next-Signature` (64-char lowercase hex HMAC-SHA256).",
    `- Empty body MD5 constant: \`${DUJIAO_NEXT_SIGNING_SPEC.emptyBodyMd5}\`.`,
    "- Canonical string: `METHOD\\nPATH\\nTIMESTAMP\\nbody_md5` (`METHOD` uppercase, `PATH` without query string, `body_md5 = lowercase_hex(MD5(rawBodyBytes))`).",
    "- Signature: `lowercase_hex(HMAC_SHA256(apiSecret, sign_string))`.",
    `- Callback verification: verify \`POST\` against fixed path \`${DUJIAO_NEXT_SIGNING_SPEC.callbackSignPath}\`, check timestamp skew <= ${DUJIAO_NEXT_SIGNING_SPEC.maxSkewSeconds}s, and compare key & signature with constant-time \`timingSafeEqual\`.`,
    "",
    "## Live Endpoint Contracts",
    endpointSections,
    "",
    "## Reference Client (Node.js ESM)",
    "```javascript",
    LIVE_V1_ENDPOINTS[0].codeSamples.node,
    "```",
    "",
    "## Reference OTP Poller (Python)",
    "```python",
    OTP_PROXY_ENDPOINT.codeSamples.python,
    "```",
  ].join("\n");
}
