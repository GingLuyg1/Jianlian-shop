import { toPublicProductSlug } from "../products/public-slug.mjs";

/**
 * Resolves product-aware onboarding guides, redeem links, tutorials, and
 * manual-delivery customer support scripts for the `/order-success` page.
 */

/**
 * @param {string | null | undefined} productName
 * @returns {{ href: string; label: string; sub: string } | null}
 */
export function resolveTutorialForOrderProduct(productName) {
  const normalized = String(productName ?? "").toLowerCase();
  if (/api[\s-]?otp|api\s*原生|接码|fivemail|temp[\s-]?phone|5sim|临时号码/.test(normalized)) {
    return null;
  }
  if (/gemini|google\s*ai|学生认证|sheerid/.test(normalized)) {
    return /学生|sheerid|认证/.test(normalized)
      ? { href: "/tutorials?topic=google-region&guide=student-discount", label: "学生认证教程", sub: "认证流程与避坑指南" }
      : { href: "/tutorials?topic=gemini", label: "Gemini 教程", sub: "异常排查与保号指南" };
  }
  if (/apple\s*id|苹果\s*id|美区\s*id|日区\s*id/.test(normalized)) {
    return { href: "/tutorials?topic=apple-id", label: "Apple ID 教程", sub: "安全登录与防锁号指南" };
  }
  if (/chatgpt|openai|codex|\bplus\b|\bpro\b/.test(normalized) && !/grok|gemini|claude/.test(normalized)) {
    return { href: "/tutorials?topic=chatgpt-guide", label: "ChatGPT 教程", sub: "防降智与保号指南" };
  }
  if (/giffgaff/.test(normalized)) {
    return { href: "/tutorials?topic=giffgaff", label: "Giffgaff 教程", sub: "激活与长期保号指南" };
  }
  if (/haha\s*sim|haha\s*travel/.test(normalized)) {
    return { href: "/tutorials?topic=haha-sim", label: "Haha SIM 教程", sub: "实名与漫游设置指南" };
  }
  if (/one\s*nz|onenz|新西兰/.test(normalized)) {
    return { href: "/tutorials?topic=one-nz", label: "One NZ 教程", sub: "激活与接码保号指南" };
  }
  if (/rakuten|乐天/.test(normalized)) {
    return { href: "/tutorials?topic=rakuten-mobile", label: "日本乐天教程", sub: "激活与使用说明" };
  }
  if (/gmail|google|谷歌/.test(normalized)) {
    return { href: "/tutorials?topic=google-region", label: "Google 教程", sub: "改区与登录防风控" };
  }
  if (/facebook|\bfb\b|脸书/.test(normalized)) {
    return { href: "/tutorials?topic=facebook", label: "Facebook 教程", sub: "稳定养号与登录指南" };
  }
  if (/twitter|推特|supergrok|\bgrok\b|\bx\s*账号|\bx账号/.test(normalized)) {
    return { href: "/tutorials?topic=twitter", label: "X (Twitter) 教程", sub: "2FA 登录与防封指南" };
  }
  return { href: "/tutorials?topic=required", label: "使用与核验指南", sub: "新手必看防风控教程" };
}

/**
 * @param {string | null | undefined} productSlug
 * @returns {string}
 */
export function resolveProductDetailHref(productSlug) {
  const clean = toPublicProductSlug(productSlug);
  if (!clean) return "/products/all";
  return `/products/${encodeURIComponent(clean)}`;
}

/**
 * @param {{
 *   orderNo: string;
 *   productName?: string | null;
 *   productSlug?: string | null;
 *   deliveryType?: string | null;
 *   isShippingOrder?: boolean;
 * }} input
 */
export function buildOrderSuccessGuide(input) {
  const orderNo = String(input.orderNo ?? "").trim();
  const productName = String(input.productName ?? "订单商品").trim() || "订单商品";
  const productSlug = String(input.productSlug ?? "").trim().toLowerCase();
  const normalizedName = productName.toLowerCase();
  const detailHref = resolveProductDetailHref(input.productSlug);
  const tutorial = resolveTutorialForOrderProduct(productName);

  // 1. Physical shipping order
  if (input.isShippingOrder) {
    return {
      mode: "physical",
      badgeText: "48 小时内物流发货",
      title: "支付成功，等待物流发货",
      subtitle: "我们将在下单 48 小时内为您安排物流发货，发出后快递单号会自动更新在「订单查询」并同步发邮件通知。",
      warningText: "",
      manualScript: "",
      steps: [
        { text: "请核对下方收货人姓名、电话与地址，如需修改请立即联系在线客服。" },
        { text: "商品将在 48 小时内安排发货，快递单号会同步展示在「订单查询」页。" },
        { text: "签收卡板后请按商品详情页与站内激活教程操作，长期使用更省心。" },
      ],
      tiles: [
        { kind: "internal", icon: "book", title: "商品使用说明", sub: "查看激活与保号规则", href: detailHref },
        ...(tutorial
          ? [{ kind: "internal", icon: "graduation", title: tutorial.label, sub: tutorial.sub, href: tutorial.href }]
          : []),
        { kind: "internal", icon: "orders", title: "追踪物流进度", sub: "发货后查看快递单号", href: "/account/orders" },
        { kind: "support", icon: "support", title: "联系在线客服", sub: "改地址或加急咨询", href: "" },
      ],
    };
  }

  // 2. Antigravity QR pass (manual delivery, requires QR + selfie dual options)
  if (
    productSlug.includes("antigravity-24h-qr-pass") ||
    normalizedName.includes("反重力") ||
    normalizedName.includes("antigravity")
  ) {
    return {
      mode: "manual",
      badgeText: "人工发货处理中",
      title: "支付成功，请联系客服人工代过",
      subtitle: "本商品为人工 1 对 1 代过服务，请复制下方订单号并携带「扫码 + 扫脸双选项」验证页截图联系在线客服。",
      warningText:
        "重要提醒：仅支持同时出现「扫描二维码」和「使用您的手机自拍（扫脸）」双选项的账号；只有扫码无扫脸的盲拍不退。如代过后显示 Free，请前往下方「Google 年龄验证」。",
      manualScript: `您好，我已支付反重力代过订单，订单号：${orderNo || "（请补充订单号）"}，验证页已确认同时出现扫码与扫脸双选项，请协助安排人工处理。`,
      steps: [
        {
          text: "请先确认 Google / Antigravity 验证页同时出现「扫描二维码」与「使用您的手机自拍」两项并截图留存。",
        },
        {
          text: "点击下方「联系在线客服」，发送订单号与验证页截图，按客服指引提供账号密码及 2FA / 备用码。",
        },
        {
          text: "客服完成人工代过后重新登录反重力；若显示 Free 请直接前往",
          linkLabel: "Google 年龄验证",
          linkHref: "https://myaccount.google.com/age-verification",
          suffix: " 完成验证。",
        },
      ],
      tiles: [
        { kind: "support", icon: "support", title: "联系在线客服", sub: "发送订单号与双选项截图", href: "" },
        {
          kind: "external",
          icon: "shield",
          title: "显示 Free 验年龄",
          sub: "Google 官方年龄认证",
          href: "https://myaccount.google.com/age-verification",
        },
        { kind: "internal", icon: "key", title: "站内 2FA 工具", sub: "在线生成一次性验证码", href: "/tools?tool=2fa" },
        { kind: "internal", icon: "book", title: "商品使用说明", sub: "回看双选项示例与须知", href: detailHref },
      ],
    };
  }

  // 3. Manual delivery order (e.g., Claude KYC / Portal / CVP / UU remote / Pro premade / iOS official)
  if (String(input.deliveryType ?? "").toLowerCase() === "manual") {
    const isClaudeNewChannel = /^claude-(kyc|portal|cvp)-(us|kr)$/.test(productSlug);
    const isClaudeCvp = productSlug === "claude-cvp-us" || normalizedName.includes("cvp");
    const isClaudePortalNew =
      productSlug === "claude-portal-us" ||
      productSlug === "claude-portal-kr" ||
      (isClaudeNewChannel && normalizedName.includes("门户"));
    const isClaudeKycNew =
      productSlug === "claude-kyc-us" ||
      productSlug === "claude-kyc-kr" ||
      (isClaudeNewChannel && normalizedName.includes("kyc"));
    const isUuRemote =
      normalizedName.includes("uu远程") ||
      productSlug.includes("portal-verify-uu") ||
      isClaudePortalNew;
    const is24hPreorder = normalizedName.includes("24h") || productSlug.includes("24h");
    const isGeminiOfficial =
      /^gemini-(plus|pro|ultra-x5|ultra-x20)-ios-official$/.test(productSlug) ||
      (normalizedName.includes("gemini") && (normalizedName.includes("正价渠道") || normalizedName.includes("48小时内人工发货")));
    const manualScript = isClaudePortalNew
      ? `您好，我已下单【${orderNo}】，商品：${productName}，已确认当前为门户验证并准备好网易 UU 远程，请帮我安排人工办理～`
      : isClaudeKycNew
        ? `您好，我已下单【${orderNo}】，商品：${productName}，账号尚未提前选择国家，请帮我安排人工办理～`
        : isClaudeCvp
          ? `您好，我已下单【${orderNo}】，商品：${productName}，已核对官方通知要求，请帮我安排人工办理～`
          : `您好，我已下单【${orderNo}】，商品：${productName}，请帮我安排人工处理/发货～`;
    return {
      mode: "manual",
      badgeText: "等待联系客服对接",
      title: "支付成功，请联系客服安排人工发货",
      subtitle: isGeminiOfficial
        ? "本商品为 iOS 正价渠道人工 1 对 1 充值发货（无第三方兑换站），请立即携带订单号联系在线客服登记排单，48 小时内完成充值。"
        : "本商品为人工一对一办理/发货，请立即携带订单号联系在线客服或 TG 客服登记处理。",
      warningText: isUuRemote
        ? "人工 UU 远程服务：请提前安装并打开「网易 UU 远程」，然后复制下方对接话术发送给在线客服或 TG 客服预约远程时段；切勿发送密码、验证码或证件照片。"
        : isClaudeKycNew
          ? "人工 KYC 验证服务：请确认账号尚未自行选择国家且非门户验证，复制下方话术发送给在线客服或 TG 客服安排办理；切勿发送密码、验证码或证件照片。"
          : isClaudeCvp
            ? "人工 CVP 专项核验服务：请先核对官方通知的资质与截止日，复制下方话术发送给在线客服或 TG 客服对接排期；切勿在备注或工单发送证件照片或原始通知文件。"
            : is24hPreorder
              ? "下单预约 24H 内人工发货：请立即复制下方对接话术发送给在线客服登记交付队列，我们将在 24 小时内一对一交付。"
              : isGeminiOfficial
                ? "发货必看：请确认目标 Google 账号从未充过 0 元购且当前无生效订阅（不可覆盖充值），复制下方话术发送给在线客服，专员将在 48 小时内完成充值并享 30 天质保。"
                : "人工发货必看：请立即点击「立即联系在线客服」并发送订单编号，客服将为您一对一核验并安排人工交付。",
      manualScript,
      steps: [
        { text: `点击下方「复制对接话术」或复制订单号 ${orderNo}。` },
        {
          text: isUuRemote
            ? "点击「立即联系在线客服」发单号预约 UU 远程时间，全程屏幕可视化协助完成。"
            : is24hPreorder
              ? "点击「立即联系在线客服」发单号登记预约，24 小时内由客服一对一交付。"
              : isGeminiOfficial
                ? "点击「立即联系在线客服」发送订单号，按客服指引核对 Google 账号信息（需未充过 0 元购且无生效订阅），48 小时内完成正价充值。"
                : "点击「立即联系在线客服」发送订单号，客服一对一为您核验办理或发号。",
        },
        { text: "交付完成后您会同步收到站内与邮件通知，请按客服指引在稳定纯净网络下验收。" },
      ],
      tiles: [
        { kind: "support", icon: "support", title: "立即联系在线客服", sub: "发送订单号极速排单", href: "" },
        { kind: "copy_script", icon: "copy", title: "复制对接话术", sub: "含订单号与商品名称", href: "" },
        { kind: "internal", icon: "book", title: "回看商品说明", sub: "核对服务流程与质保", href: detailHref },
        { kind: "internal", icon: "orders", title: "查看订单进度", sub: "随时追踪人工发货状态", href: "/account/orders" },
      ],
    };
  }

  // 3. Gemini AI Pro 3-month Wesub CDK
  if (
    productSlug.includes("gemini-ai-pro-3m-wesub") ||
    (normalizedName.includes("3个月") && normalizedName.includes("gemini"))
  ) {
    return {
      mode: "automatic",
      badgeText: "已自动发货",
      title: "支付成功，商品已发货",
      subtitle: "请先一键复制上方纯净 CDK，再点击「前往兑换站」按步骤提交订阅，3–8 分钟自动完成。",
      warningText:
        "重要提醒：① 订阅成功的别去关闭支付资料，有概率掉订阅；② 卡图形人机验证直接发售后，过不了其他异常问题请先参考下方 Gemini 教程。",
      manualScript: "",
      steps: [
        { text: "一键复制上方 CDK，点击前往", linkLabel: "兑换站", linkHref: "https://go.wesub.cc/", suffix: "，在右上角卡密处输入 CDK 并验证。" },
        { text: "点击兑换站右上角「新手必读」，按图文完成 Google 账号基础设置。" },
        { text: "在「任务」中填入要订阅的 Gemini 账号并提交，耐心等待 3–8 分钟自动完成。" },
      ],
      tiles: [
        { kind: "external", icon: "rocket", title: "前往兑换站", sub: "输入 CDK 自动订阅", href: "https://go.wesub.cc/" },
        { kind: "internal", icon: "book", title: "商品使用说明", sub: "查看本商品完整详情", href: detailHref },
        { kind: "internal", icon: "graduation", title: "Gemini 教程", sub: "异常排查与保号指南", href: "/tutorials?topic=gemini" },
        { kind: "support", icon: "support", title: "卡人机验证售后", sub: "直接带单号找客服", href: "" },
      ],
    };
  }

  // 4.4 Global SMS (5SIM) temp-phone order
  if (
    productSlug.includes("temp-phone") ||
    productSlug.includes("global-sms-verification") ||
    productSlug.includes("5sim") ||
    normalizedName.includes("全球接码") ||
    normalizedName.includes("临时号码")
  ) {
    return {
      mode: "automatic",
      badgeText: "全球号码已分配",
      title: "支付成功，全球接码号码已就绪",
      subtitle: "请点击下方「全球接码工作台」一键复制专属海外手机号并实时接收短信验证码；有效期内未收码随时取消并全额退回站内余额。",
      warningText: "",
      manualScript: "",
      steps: [
        { text: "点击下方「全球接码工作台」进入我的接码箱，一键复制已分配的海外手机号码。" },
        { text: "将号码填入目标应用触发短信发送，工作台每 4 秒自动监听并实时弹出验证码。" },
        { text: "有效期内若未收到短信，可随时点击「取消秒退余额」，实付金额自动全额退回您的站内余额。" },
      ],
      tiles: [],
    };
  }

  // 4.5 API OTP proxied Gmail order
  if (productSlug.includes("api-otp") || normalizedName.includes("接码")) {
    return {
      mode: "automatic",
      badgeText: "API 邮箱已并发出号",
      title: "支付成功，API 接码邮箱已交付",
      subtitle: "下方已按您选择的分隔符展示全部 邮箱----API（Jianlian 独立安全中转链接），点击下方「接码工作台」即可一键并发取码。",
      warningText: "",
      manualScript: "",
      steps: [
        { text: "在下方复制您的原生 Gmail 地址，填入目标平台注册或登录页面发送验证码。" },
        { text: "点击左下角「接码工作台」即可在网页内一键并发轮询提取全部验证码，也可直接请求每行对应的 /api/otp/ 链接。" },
        { text: "所有历史已购 API 接码邮箱均会保存在「API 接码 → 批量接码工作台」，支持随时检索与导出 TXT。" },
      ],
      tiles: [],
    };
  }

  // 5. Generic automatic digital product
  return {
    mode: "automatic",
    badgeText: "已自动发货",
    title: "支付成功，商品已发货",
    subtitle: "交付卡密已直接展示在下方并同步发送至您的接收邮箱，请及时复制保存并按商品使用说明核验。",
    warningText: "",
    manualScript: "",
    steps: [
      { text: "请立即复制并妥善保存卡密/账号信息，邮件中也已为您同步留档。" },
      { text: "具体格式说明、兑换步骤与售后核验要求，请点下方「商品使用说明」查看。" },
      {
        text: tutorial
          ? `建议配合查看「${tutorial.label}」或使用站内 2FA 工具，降低环境风控概率。`
          : "如需批量提取验证码或 TOTP 2FA 解码，可直接前往站内实用工具箱。",
      },
    ],
    tiles: [
      { kind: "internal", icon: "book", title: "商品使用说明", sub: "查看字段格式与用法", href: detailHref },
      ...(tutorial
        ? [{ kind: "internal", icon: "graduation", title: tutorial.label, sub: tutorial.sub, href: tutorial.href }]
        : []),
      { kind: "internal", icon: "key", title: "站内 2FA 工具", sub: "在线生成一次性验证码", href: "/tools?tool=2fa" },
      { kind: "support", icon: "support", title: "联系在线客服", sub: "异常问题极速处理", href: "" },
    ],
  };
}
