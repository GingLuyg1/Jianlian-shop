import type { ParsedStructuredSimDetail } from "./structured-sim-detail-parser";

export type SimDetailLayoutVariant =
  | "global_iot_carbon"
  | "esim_aurora"
  | "data_ocean"
  | "registration_ledger"
  | "prepaid_obsidian";

export type SimShippingMode = "free" | "cod" | "standard";

export type StructuredSimFaqItem = {
  q: string;
  a: string;
};

export function resolvePhysicalShippingMode(
  productName: string,
  shippingLines: string[]
): SimShippingMode {
  const nameText = String(productName ?? "");
  const shippingText = (shippingLines ?? []).join(" ");

  const hasExplicitCod = shippingText.includes("到付") || nameText.includes("到付");
  const hasExplicitNotFree = shippingText.includes("不包邮") || nameText.includes("不包邮");
  if (hasExplicitCod) return "cod";
  if (hasExplicitNotFree) return "standard";

  if (nameText.includes("包邮") || shippingText.includes("包邮")) return "free";
  return "standard";
}

export function resolvePhysicalShippingBadge(
  productName: string,
  shippingLines: string[],
  prefix: "人工发货" | "实体流量卡" | "实体卡"
): string {
  const mode = resolvePhysicalShippingMode(productName, shippingLines);
  if (mode === "free") return `${prefix} · 包邮`;
  if (mode === "cod") return `${prefix} · 快递到付`;
  return `${prefix} · 实体物流`;
}

function pickSummaryLine(
  parsed: ParsedStructuredSimDetail,
  pattern: RegExp
): string | null {
  for (const m of parsed.metrics) {
    if (pattern.test(m.label)) {
      const value = m.value?.trim();
      const sub = m.sub?.trim();
      if (value && sub && sub !== "以运营商最新规则为准") {
        return `${value}（${sub}）`;
      }
      if (value) return value;
    }
  }
  for (const row of parsed.tariffs) {
    if (pattern.test(row.label) || pattern.test(row.value)) {
      const clean = `${row.label}：${row.value}`.trim();
      if (clean.length > 0) return clean;
    }
  }
  return null;
}

function buildPhysicalShippingAnswer(mode: SimShippingMode): string {
  if (mode === "free") {
    return "本商品为实体卡包邮人工发货，通常下单后 24–48 小时内发出。收到包裹后请先核对卡板完整度与 ICCID 编号，再按随卡或客服指引操作；如遇错发、漏发或破损，请联系在线客服处理。";
  }
  if (mode === "cod") {
    return "本商品为实体卡人工发货、快递到付（不包邮，运费由快递公司按收件地区实际收取），通常下单后 24–48 小时内发出。收到包裹后请先核对卡板完整度与 ICCID 编号；非商品质量问题无故拒收产生的退回双程运费需由买家承担。";
  }
  return "本商品为实体卡人工发货，通常下单后 24–48 小时内发出，具体物流与费用规则以本页发货说明及下单信息为准。收到包裹后请先核对卡板完整度与 ICCID 编号，再按指引插卡使用。";
}

function buildRealNameAnswer(
  realNameHint: string | null,
  hasPassportTouristRisk: boolean
): string {
  const base = realNameHint
    ? `本卡页面标注：${realNameHint}。`
    : "具体是否需要实名及所需证件类型，以本页核心参数及运营商最新政策为准。";
  const touristNote = hasPassportTouristRisk
    ? "需特别留意：部分国家或地区对仅凭外籍普通护照提交的实名登记会归类为游客档（可能存在默认有效期限制，持有当地长期签证或居留证件除外），建议在提交实名前先核对官方最新说明。"
    : "";
  return `${base}${touristNote}如有特定实名证件、登记状态或归属要求，请在下单前联系在线客服核对当批规则。`;
}

export function buildStructuredSimFaqs(input: {
  productName: string;
  variant: SimDetailLayoutVariant;
  isEsim: boolean;
  isCloud: boolean;
  parsed: ParsedStructuredSimDetail;
}): StructuredSimFaqItem[] {
  const { productName, variant, isCloud, parsed } = input;
  const combined = `${productName} ${parsed.badge} ${parsed.summary} ${parsed.metrics
    .map((m) => `${m.label} ${m.value} ${m.sub}`)
    .join(" ")} ${parsed.tariffs.map((t) => `${t.label} ${t.value}`).join(" ")} ${parsed.cautions.join(" ")}`;

  const shippingMode = resolvePhysicalShippingMode(productName, parsed.shipping);
  const realNameHint = pickSummaryLine(parsed, /实名|登记|KYC/i);
  const keepAliveHint = pickSummaryLine(parsed, /保号|有效期|续期|充值/i);
  const roamingHint = pickSummaryLine(parsed, /漫游|选网|短信|查号/i);
  const hasPassportTouristRisk = /护照|菲律宾|globe|smart|越南|泰国|印尼|东南亚/i.test(combined);

  if (variant === "prepaid_obsidian") {
    return [
      {
        q: "在国内漫游如何收短信和长期保号？",
        a: `${
          roamingHint ? `页面参数参考：${roamingHint}。` : "支持在适用网络下按运营商规则漫游接收短信验证码。"
        }${
          keepAliveHint ? `保号规则：${keepAliveHint}。` : "请按运营商保号周期保持账户活跃或小额充值，避免过期回收。"
        }日常仅收短信时务必关闭数据漫游并避免误接语音来电，以免产生高额漫游扣费。`,
      },
      {
        q: "卡内有初始余额吗？国内怎么充值续期？",
        a: "初始话费余额视当批发行渠道而定，建议默认以本页参数或收卡后实查为准；插卡搜网后可通过运营商官方 App 或 USSD 拨号指令查询号码与余额。国内通常可通过官方 App（国际银行卡）、官方充值卡/兑换码或合规第三方渠道续期充值。",
      },
      {
        q: "实名认证、证件要求与有效期怎么确认？",
        a: buildRealNameAnswer(realNameHint, hasPassportTouristRisk),
      },
      {
        q: "能 100% 注册指定海外平台吗？收货后怎么核验？",
        a: "原生运营商号段相比虚拟接码池通常更稳定，但具体平台注册与验证码送达率受第三方风控策略和网络环境影响，无法保证 100% 通过。收到卡板后请先核对完整度与 ICCID 编号，再按随卡或客服指引操作。",
      },
    ];
  }

  if (variant === "data_ocean") {
    return [
      {
        q: "流量和有效期从什么时候开始计算？",
        a: `${
          keepAliveHint ? `有效期参考：${keepAliveHint}。` : "套餐天数通常自首次在适用地区插卡连网激活时起算。"
        }出发前如需提前核对卡板信息，请勿随意在非套餐区域开启数据漫游，以免提前触发计费或消耗流量。`,
      },
      {
        q: "支持开热点共享、接打电话或收短信吗？",
        a: "纯流量/数据卡通常仅提供移动数据上网服务，是否支持热点共享、语音通话或接收短信验证码，以本页「核心参数」与「资费与套餐明细」标注为准；如需注册账号收码，下单前建议先与客服确认。",
      },
      {
        q: "实名认证与漫游使用有什么需要注意的？",
        a: buildRealNameAnswer(realNameHint, hasPassportTouristRisk),
      },
      {
        q: "实体卡怎么发货、收到后如何核验？",
        a: buildPhysicalShippingAnswer(shippingMode),
      },
    ];
  }

  if (variant === "esim_aurora") {
    return [
      {
        q: "下单前怎么确认我的手机支持 eSIM？",
        a: "请在手机「设置 → 蜂窝网络 / SIM 卡管理」中核对是否存在「添加 eSIM」选项，并确认设备无运营商网络锁。部分国行 iPhone 与安卓机型不支持 eSIM，下单前请务必先核实设备兼容性。",
      },
      {
        q: "支付后多久发送二维码？扫码激活要注意什么？",
        a: "支付成功后将由人工核验处理，通常当天至 24–48 小时内将 eSIM 二维码发送至您填写的联系邮箱。扫码导入时请保持网络稳定，导入后请勿随意删除配置文件，以免二维码失效无法再次下载。",
      },
      {
        q: "实名登记、初始余额与后续续期以什么为准？",
        a: `${buildRealNameAnswer(realNameHint, hasPassportTouristRisk)} 初始余额与后续保号/续期方式以本页参数及运营商官方 App 显示为准。`,
      },
      {
        q: "eSIM 发码后支持无理由退换吗？",
        a: "eSIM 属于一次性数字化交付商品，二维码一经发出即视为交付完成，除商品本身故障外不支持无理由退换。下单前如有疑问，请先点击右下角联系在线客服确认。",
      },
    ];
  }

  if (variant === "global_iot_carbon") {
    if (isCloud) {
      return [
        {
          q: "云号码/云接码需要实体卡槽或支持 eSIM 的手机吗？",
          a: "不需要。本品通过云端方式交付收码入口，免邮寄、无物流等待，也无需手机具备实体卡槽或 eSIM 功能。",
        },
        {
          q: "付款后如何交付？有效期与使用规则以什么为准？",
          a: `${
            keepAliveHint ? `有效期参考：${keepAliveHint}。` : "有效期与续费规则以本页参数及说明为准。"
          }付款后人工核验处理，通常当天至 24–48 小时内按指引交付收码方式，请保持下单联系邮箱畅通。`,
        },
        {
          q: "支持所有网站和 App 的验证码吗？",
          a: "第三方平台的验证码送达率与注册通过率受平台自身风控策略、IP 环境等因素影响，无法承诺 100% 接收所有平台短信；下单前请对照本页说明确认目标场景。",
        },
        {
          q: "虚拟云号码开通后支持退换吗？",
          a: "云端虚拟号码属于数字化即时交付服务，一经开通交付除服务本身故障外不支持无理由退换。如对适用业务有疑问，建议拍前联系在线客服核对。",
        },
      ];
    }

    return [
      {
        q: "物联网纯流量卡能接打电话或收短信验证码吗？",
        a: "物联网纯流量卡一般仅用于移动数据上网，无传统手机号，通常不支持语音通话与接收第三方平台短信验证码；如有接码需求请选购对应原生预付卡。",
      },
      {
        q: "覆盖哪些地区？需要手动设置 APN 或开启漫游吗？",
        a: `${
          roamingHint ? `网络参考：${roamingHint}。` : "覆盖范围与合作运营商以本页明细为准。"
        }跨境设备连网时通常需打开「数据漫游」，若无网络请按随卡说明核对 APN 参数。`,
      },
      {
        q: "实名登记与流量有效期怎么计算？",
        a: `${buildRealNameAnswer(realNameHint, false)} ${
          keepAliveHint ? `有效期参考：${keepAliveHint}。` : "套餐流量与有效期以本页参数及激活后运营商记录为准。"
        }`,
      },
      {
        q: "实体卡发货与签收核验要注意什么？",
        a: buildPhysicalShippingAnswer(shippingMode),
      },
    ];
  }

  // registration_ledger（注册卡 / 成品接码卡）
  return [
    {
      q: "收到卡后如何插卡搜网、查号和接收短信？",
      a: `${
        roamingHint ? `操作参考：${roamingHint}。` : "收到卡板后按随卡或客服指引插卡待机并开启漫游搜网即可查号收码。"
      }如长期仅用于接收短信，请关闭数据漫游避免误扣费；若遇无信号，可尝试手动切换合作运营商网络。`,
    },
    {
      q: "实名状态、有效期与保号续期以什么为准？",
      a: `${buildRealNameAnswer(realNameHint, hasPassportTouristRisk)} ${
        keepAliveHint ? `保号与有效期参考：${keepAliveHint}。` : "后续有效期与续期规则以运营商最新政策为准。"
      }`,
    },
    {
      q: "支持注册所有海外网站和 App 吗？",
      a: "不同平台对海外号段、IP 环境和设备风控要求不同，无法保证 100% 注册或收码成功。下单前请结合自身业务场景与本页说明理性选购，敏感用途建议先联系客服咨询。",
    },
    {
      q: "实体卡发货与签收售后边界是什么？",
      a: buildPhysicalShippingAnswer(shippingMode),
    },
  ];
}
