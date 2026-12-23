export type FaqCategoryId =
  | "all"
  | "order-delivery"
  | "sim-esim"
  | "gift-cards"
  | "ai-membership"
  | "payment"
  | "refund-support";

export interface FaqCategoryMeta {
  id: Exclude<FaqCategoryId, "all">;
  label: string;
  description: string;
}

export interface FaqItem {
  id: string;
  category: Exclude<FaqCategoryId, "all">;
  question: string;
  answer: string;
  relatedHref?: string;
  relatedLabel?: string;
}

export const FAQ_SEO_TITLE =
  "常见问题（FAQ）| 下单发货 · SIM 卡 · 礼品卡 · AI 会员 · 售后说明";

export const FAQ_SEO_DESCRIPTION =
  "Jianlian Shop 常见问题中心，集中解答自动发货与查单、国际 SIM 卡与 eSIM 激活保号、Apple/Google Play/Steam 礼品卡兑换申诉、ChatGPT/Claude/Gemini/Muse AI 会员充值、支付方式与退款售后问题。";

export const FAQ_CATEGORIES: ReadonlyArray<FaqCategoryMeta> = [
  {
    id: "order-delivery",
    label: "下单与发货",
    description: "游客下单、自动发卡时效、查单与邮箱收件说明",
  },
  {
    id: "sim-esim",
    label: "实体 SIM / eSIM",
    description: "漫游收短信、防扣费、话费 PIN 与空白 SIM 区别",
  },
  {
    id: "gift-cards",
    label: "礼品卡兑换与申诉",
    description: "区服核对、兑换失败排查与官方申诉配合",
  },
  {
    id: "ai-membership",
    label: "AI 会员充值",
    description: "ChatGPT / Claude / Gemini / Muse 订阅与成品号说明",
  },
  {
    id: "payment",
    label: "支付与充值",
    description: "支付宝、微信、USDT（BEP20/TRC20）及账户余额规则",
  },
  {
    id: "refund-support",
    label: "退款与售后",
    description: "质保边界、不可退换范围与提交工单所需凭证",
  },
];

export const FAQ_ITEMS: ReadonlyArray<FaqItem> = [
  {
    id: "guest-checkout",
    category: "order-delivery",
    question: "没有注册账号可以直接下单吗？游客限额和查单怎么操作？",
    answer:
      "支持游客免登录直接下单。下单时请填写可正常收件的常用邮箱，支付完成后系统会立即在订单成功页展示交付内容并同步发送到该邮箱。后续随时可前往「订单查询」凭订单号与下单邮箱复查卡密或物流进度；若涉及大额订单或余额结算，建议先注册登录账户。",
    relatedHref: "/account/orders",
    relatedLabel: "前往订单查询",
  },
  {
    id: "delivery-speed",
    category: "order-delivery",
    question: "支付成功后多久发货？自动发货、人工发货和物流发货有何区别？",
    answer:
      "自动发货类商品（官方礼品卡 PIN、海外话费 PIN、现货成品账号等）在支付确认后通常数秒至 1 分钟内自动出货；人工发货类商品（如指定渠道 AI 订阅代充、eSIM 人工发码或定制账号）按商品详情页标注的服务时效由客服处理；实体 SIM 卡在确认收货地址后通常 48 小时内寄出并同步快递单号。",
    relatedHref: "/products/all",
    relatedLabel: "浏览全部商品",
  },
  {
    id: "missing-email",
    category: "order-delivery",
    question: "已付款但没收到发卡邮件，或填错了接收邮箱怎么办？",
    answer:
      "请先检查邮箱垃圾箱/推广邮件夹，同时可直接打开「订单查询」页输入订单号查看交付内容。如果下单时填错了邮箱或页面仍显示待支付，请保留支付成功凭证截图与订单号，前往工单中心提交工单或联系在线客服核对补发。",
    relatedHref: "/tickets",
    relatedLabel: "前往工单中心",
  },
  {
    id: "sim-pin-vs-blank",
    category: "sim-esim",
    question: "国际话费充值卡（PIN 卡密）和空白实体 SIM 卡有什么区别？",
    answer:
      "话费充值卡（PIN 卡密）仅用于为已有海外手机号充值余额、续期保号或兑换套餐，不包含新的手机号码；如果您还没有海外号码，请先在「国际 SIM 卡」分类下选择目标国家选购空白或预付实体 SIM 卡 / eSIM。",
    relatedHref: "/products/sim-cards",
    relatedLabel: "查看国际 SIM 卡",
  },
  {
    id: "sim-roaming-charges",
    category: "sim-esim",
    question: "海外实体 SIM 卡在中国大陆漫游收短信会扣费吗？",
    answer:
      "多数海外原生保号卡（如英国 Giffgaff、新西兰 One NZ、香港 Haha SIM 等）在国内漫游接收短信免费，但插卡前务必先在手机设置中关闭该卡的「数据漫游」和蜂窝移动数据，避免手机后台自动联网触发按 MB 计费的高额国际漫游流量费。",
    relatedHref: "/tutorials",
    relatedLabel: "查看 SIM 卡保号教程",
  },
  {
    id: "sim-esim-device",
    category: "sim-esim",
    question: "购买 eSIM 之前需要确认哪些手机兼容性条件？",
    answer:
      "eSIM 仅支持具备 eSIM 硬件功能且无运营商网络锁的设备（例如非国行带 eSIM 的 iPhone、Pixel 或支持 eSIM 的安卓/外接 eSIM 贴片方案）。请在下单前确认手机型号与无锁状态，eSIM 二维码一经生成或绑定即不可回收二次销售。",
    relatedHref: "/products/sim-cards",
    relatedLabel: "选购 SIM / eSIM",
  },
  {
    id: "sim-carrier-mismatch",
    category: "sim-esim",
    question: "英国或美国不同运营商的话费充值卡可以混用吗？",
    answer:
      "不可以。英国的 Giffgaff、Vodafone、EE、Three、Lebara、Lyca Mobile 与美国的 T-Mobile、AT&T、Verizon 等运营商充值卡严格按运营商、国家与币种（GBP / USD）隔离，跨运营商或跨地区均无法兑换，下单前请务必核对号码归属运营商。",
    relatedHref: "/products/sim-cards",
    relatedLabel: "核对运营商充值卡",
  },
  {
    id: "gift-card-region",
    category: "gift-cards",
    question: "Apple / Google Play / Steam 等礼品卡兑换前最重要核对什么？",
    answer:
      "务必核对「账号所属国家/地区」与「礼品卡币种区服」完全一致（例如美区 Apple ID 只能兑换 USD 美区卡、土区只能兑换 TRY 土区卡、日区只能兑换 JPY 日区卡）。跨区兑换会直接被官方拒绝，且礼品卡卡密一经发出无法跨区调换。",
    relatedHref: "/products/gift-cards",
    relatedLabel: "查看全球礼品卡",
  },
  {
    id: "gift-card-apple-failed",
    category: "gift-cards",
    question: "Apple 礼品卡充值后提示「你的购买无法完成」或风控无法消费怎么办？",
    answer:
      "该提示属于苹果官方账户安全风控（并非卡密无效），常见于新注册 Apple ID、频繁切换节点或未完善账单地址时。请参考站内「Apple ID 礼品卡订阅失败解决」教程，通过 Apple 官方英文 Live Chat 联系客服刷新账户购买权限即可恢复正常使用。",
    relatedHref: "/tutorials?topic=apple-id&guide=giftcard-purchase-failed",
    relatedLabel: "查看 Apple 申诉解锁教程",
  },
  {
    id: "gift-card-code-error",
    category: "gift-cards",
    question: "礼品卡兑换提示「代码无效」或「已被使用」该如何申诉排查？",
    answer:
      "请第一时间停止重试，切勿向第三方泄露完整卡密。请完整截取包含兑换时间、账号地区、具体报错原文的屏幕截图，并附上本站订单号前往「工单中心」提交售后工单，我们将协助向官方直供渠道核查兑换记录并按核验结果处理。",
    relatedHref: "/tickets",
    relatedLabel: "提交礼品卡核查工单",
  },
  {
    id: "ai-brands-available",
    category: "ai-membership",
    question: "目前平台在售哪些 AI 会员与服务？代充与成品号有什么区别？",
    answer:
      "当前「AI 会员充值」分类稳定在售 ChatGPT（Go / Plus / Pro 订阅代充及成品号）、Claude（Pro 成品号及 KYC / 门户验证协助）、Gemini（Plus / Pro / Ultra 正价渠道订阅卡密及排查服务）与 Muse（高额 Token 成品号及自动助力）。代充是将权益充入您已有账号，成品号则是交付独立可用账号；具体质保周期以各商品详情页说明为准。",
    relatedHref: "/products/ai-membership",
    relatedLabel: "查看 AI 会员充值",
  },
  {
    id: "ai-network-ban",
    category: "ai-membership",
    question: "使用 ChatGPT / Claude / Gemini 时如何降低封号或地区不可用风险？",
    answer:
      "建议使用纯净、稳定的海外住宅或独享节点，避免高频切换多国 IP 或多人共享同一设备环境；登录成品号后，请先按商品说明验号，再按照站内对应教程完成密码修改或 2FA 安全验证绑定。如遇 Gemini 地区报错或 ChatGPT 异常，可直接参考站内教程逐项排查。",
    relatedHref: "/tutorials?topic=chatgpt-guide",
    relatedLabel: "查看 AI 账号保号教程",
  },
  {
    id: "ai-warranty",
    category: "ai-membership",
    question: "AI 会员订阅掉订阅或成品号首次登录异常怎么售后？",
    answer:
      "凡商品标题或详情页标注了「质保订阅」「30 天质保」「首登质保」的商品，在质保期内如遇非人为违规导致的初始登录失败或掉订阅，请保留订单号与完整报错截图提交工单，客服核实后将按详情页约定为您补发、换新或按比例退款。",
    relatedHref: "/tickets",
    relatedLabel: "提交 AI 售后工单",
  },
  {
    id: "payment-methods",
    category: "payment",
    question: "支持哪些支付方式？为什么不同通道会有手续费差异？",
    answer:
      "本站支持账户余额支付（0 手续费）、USDT（BEP20 / TRC20 链上自动到账）以及支付宝、微信等法币通道。第三方支付通道可能会产生通道服务费，结算页会在您点击支付前清晰展示本金、通道费与最终应付金额，完全透明无隐藏扣费。",
    relatedHref: "/products/account-recharge",
    relatedLabel: "查看账户余额充值",
  },
  {
    id: "usdt-underpaid-expired",
    category: "payment",
    question: "USDT 支付时少转了手续费或超过支付倒计时才到账怎么办？",
    answer:
      "发起 USDT 转账时请务必核对网络类型（BEP20 或 TRC20）并确保实际到账金额与页面展示的精确小数金额一致（交易所提现手续费需由转出方额外承担）。若不慎少转、多转或超时到账，请勿慌张，保留交易哈希（TxHash）与订单号在工单中心联系客服人工核对处理。",
    relatedHref: "/tutorials?topic=binance",
    relatedLabel: "查看 USDT 充值教程",
  },
  {
    id: "refund-policy-boundary",
    category: "refund-support",
    question: "哪些情况可以申请退款？为什么数字卡密一般不支持无理由退换？",
    answer:
      "数字卡密、官方礼品卡 PIN、话费 PIN、已交付成品账号及已激活 eSIM 均属于一次性数字商品，一经系统发放即存在泄露与消费风险，因此发出后不支持无理由退换。但若出现订单超时未发货、库存异常无法履约，或经平台核实确属发货卡密/首登账号本身存在质量问题，我们将按《退款政策》为您免费换新或退款处理。",
    relatedHref: "/refund",
    relatedLabel: "阅读完整退款政策",
  },
  {
    id: "ticket-materials",
    category: "refund-support",
    question: "提交售后工单时准备哪些资料可以最快解决？",
    answer:
      "为方便客服一次性定位问题，请在工单中附上：① 订单号（如 JL 开头编号）；② 联系邮箱；③ 清晰的完整报错截图或支付凭证（支持直接上传图片或 PDF/表格附件）；④ 问题简述。提交后客服通常会在 12 小时内回复，并在站内与右下角客服气泡同步提醒。",
    relatedHref: "/tickets?compose=1",
    relatedLabel: "立即提交新工单",
  },
  {
    id: "bulk-api-support",
    category: "refund-support",
    question: "有批量采购需求、库存为 0 或需要接入 API 自动化服务怎么联系？",
    answer:
      "如需企业/团队批量拿货、补货咨询或 API 对接，可直接在工单中心留言，或点击页面右下角在线客服 / 侧边栏「联系我们」通过 Telegram 官方客服沟通；技术对接文档也可直接访问「API 文档」页查看。",
    relatedHref: "/api-docs",
    relatedLabel: "查看 API 接口文档",
  },
];

export function buildFaqPageJsonLd(siteUrl: string) {
  const breadcrumbList = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "首页",
        item: siteUrl,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "常见问题",
        item: `${siteUrl}/faq`,
      },
    ],
  };

  const faqPage = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: "zh-CN",
    url: `${siteUrl}/faq`,
    name: FAQ_SEO_TITLE,
    description: FAQ_SEO_DESCRIPTION,
    mainEntity: FAQ_ITEMS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };

  return [breadcrumbList, faqPage];
}
