/**
 * Dynamic regex pattern translators for interpolated storefront UI strings
 * (counts, currency amounts, timers, trust tier caps, tool reports, search hints).
 */
export type DynamicPatternRule = {
  pattern: RegExp;
  replace: (match: RegExpMatchArray, translateSegment: (text: string) => string) => string;
};

export const DYNAMIC_EN_PATTERNS: ReadonlyArray<DynamicPatternRule> = [
  // Live Storefront Top Notice / Compliance Announcements (any spacing or punctuation variant)
  {
    pattern: /^请?牢记域名\s*www\.jianlian\.shop[，,\s]*本站不提供任何中国大陆业务[。.\s]*网站出售的商品(?:以及社媒服务)?仅限个人或团体合法电商拓客使用[。.,\s]*(?:严禁任何人利用购买的商品进行任何违法犯罪活动[。.,\s]*)?(?:消费者若使用本网站提供商品发生未经授权的违法犯罪行为所产生的一切责任[，,\s]*均由消费者自行承担[，,\s]*与本站制作者无关[。.\s]*)?$/,
    replace: (m) =>
      m[0].includes("消费者")
        ? "Bookmark www.jianlian.shop. No mainland China services provided. All products are strictly for lawful e-commerce & personal use; illegal use is prohibited and buyers assume all liability."
        : "Bookmark www.jianlian.shop. No mainland China services provided. All products are strictly for lawful e-commerce & personal use.",
  },
  // Document titles with Jianlian Shop suffix
  {
    pattern: /^(.+?)\s*·\s*(.+?)\s*·\s*(.+?)\s*\|\s*Jianlian Shop$/,
    replace: (m, tr) => `${tr(m[1])} · ${tr(m[2])} · ${tr(m[3])} | Jianlian Shop`,
  },
  {
    pattern: /^(.+?)\s*·\s*(.+?)\s*\|\s*Jianlian Shop$/,
    replace: (m, tr) => `${tr(m[1])} · ${tr(m[2])} | Jianlian Shop`,
  },
  {
    pattern: /^(.+?)\s*\|\s*Jianlian Shop$/,
    replace: (m, tr) => `${tr(m[1])} | Jianlian Shop`,
  },
  // Promo banner CTA
  { pattern: /^访问\s+([A-Za-z0-9.-]+)$/, replace: (m) => `Visit ${m[1]}` },
  // Footer copyright bar
  {
    pattern: /^©\s*(\d{4})\s*(.+?)\s*·\s*7×24h\s*自动发货与售后质保$/,
    replace: (m) => `© ${m[1]} ${m[2]} · 24/7 Auto Delivery & Support`,
  },
  // Catalog counts & pagination
  { pattern: /^第\s*(\d+)\s*\/\s*(\d+)\s*页（共\s*(\d+)\s*个商品）$/, replace: (m) => `Page ${m[1]} / ${m[2]} (${m[3]} products)` },
  { pattern: /^当前\s*(\d+)\s*个商品$/, replace: (m) => `${m[1]} products` },
  { pattern: /^当前共\s*(\d+)\s*个商品$/, replace: (m) => `${m[1]} products total` },
  { pattern: /^共\s*(\d+)\s*款跨境常用工具$/, replace: (m) => `${m[1]} Cross-Border Tools` },
  { pattern: /^共\s*(\d+)\s*项子分类$/, replace: (m) => `${m[1]} subcategories` },
  { pattern: /^共\s*(\d+)\s*项$/, replace: (m) => `${m[1]} items` },
  { pattern: /^已售\s*(\d+)\s*件$/, replace: (m) => `Sold ${m[1]}` },
  { pattern: /^销量\s*(\d+)$/, replace: (m) => `Sold ${m[1]}` },
  { pattern: /^已选：(.+)$/, replace: (m, tr) => `Selected: ${tr(m[1])}` },
  { pattern: /^切换到第\s*(\d+)\s*张首页图$/, replace: (m) => `Switch to banner ${m[1]}` },
  { pattern: /^(.+?)（点击前往\s*(.+?)）$/, replace: (m, tr) => `${tr(m[1])} (Go to ${m[2]})` },
  { pattern: /^(.+?)\s*等订阅$/, replace: (m, tr) => `${tr(m[1])} & more plans` },
  { pattern: /^(.+?)\s*等精选商品$/, replace: (m, tr) => `${tr(m[1])} & curated products` },
  { pattern: /^库存\s*(\d+)$/, replace: (m) => `Stock ${m[1]}` },
  { pattern: /^第\s*(\d+)\s*\/\s*(\d+)\s*页$/, replace: (m) => `Page ${m[1]} / ${m[2]}` },
  { pattern: /^共\s*(\d+)\s*条$/, replace: (m) => `${m[1]} total` },
  { pattern: /^(\d+)\s*件$/, replace: (m) => `${m[1]} pcs` },
  { pattern: /^(\d+)\s*张$/, replace: (m) => `${m[1]} cards` },
  { pattern: /^(\d+)\s*笔$/, replace: (m) => `${m[1]}` },
  { pattern: /^(\d+)\s*单$/, replace: (m) => `${m[1]} orders` },
  { pattern: /^(\d+)\s*人$/, replace: (m) => `${m[1]} users` },
  {
    pattern: /^在「(.+?)」中搜索（支持多词空格）\.\.\.$/,
    replace: (m, tr) => `Search in "${tr(m[1])}" (space-separated keywords)...`,
  },
  {
    pattern: /^在「(.+?)」中未找到与[“"](.+?)[”"]相关的商品。?$/,
    replace: (m, tr) => `No products matching "${m[2]}" in "${tr(m[1])}".`,
  },
  {
    pattern: /^没有找到与[“"](.+?)[”"]相关的商品。?$/,
    replace: (m) => `No products matching "${m[1]}".`,
  },

  // Checkout, coupons, balance & quantity caps
  {
    pattern: /^当前最多可购买\s*(\d+)\s*件$/,
    replace: (m) => `Maximum ${m[1]} per order`,
  },
  {
    pattern: /^该商品单笔最多购买\s*(\d+)\s*张[\n\r]+已自动调整为\s*(\d+)\s*张$/,
    replace: (m) => `Max ${m[1]} cards per order.\nAdjusted automatically to ${m[2]}.`,
  },
  {
    pattern: /^单笔上限\s*(\d+)\s*件$/,
    replace: (m) => `Max ${m[1]} / order`,
  },
  {
    pattern: /^单笔限购\s*(\d+)\s*张$/,
    replace: (m) => `Max ${m[1]} cards / order`,
  },
  {
    pattern: /^已使用优惠券，立减\s*¥([\d.,]+)$/,
    replace: (m) => `Coupon applied — saved ¥${m[1]}`,
  },
  {
    pattern: /^已使用\s*(.+?)，立减\s*¥([\d.,]+)（原价\s*¥([\d.,]+)\s*→\s*实付\s*¥([\d.,]+)）$/,
    replace: (m) => `Applied ${m[1]} — ¥${m[2]} off (¥${m[3]} → ¥${m[4]})`,
  },
  {
    pattern: /^（可用\s*¥([\d.,]+)\s*·\s*无手续费）$/,
    replace: (m) => `(Avail. ¥${m[1]} · 0% Fee)`,
  },
  {
    pattern: /^当前可用\s*¥([\d.,]+)\s*·\s*余额不足$/,
    replace: (m) => `Available ¥${m[1]} · Insufficient balance`,
  },
  {
    pattern: /^当前可用\s*¥([\d.,]+)$/,
    replace: (m) => `Available ¥${m[1]}`,
  },
  {
    pattern: /^订单\s*([A-Za-z0-9_-]+)\s*已保留$/,
    replace: (m) => `Order ${m[1]} reserved`,
  },
  {
    pattern: /^原订单\s*([A-Za-z0-9_-]+)\s*已保留；余额充足后将继续处理该订单，不会创建第二个订单。$/,
    replace: (m) => `Order ${m[1]} is reserved. Once topped up, checkout will resume on this order without creating a duplicate.`,
  },

  // Dynamic trust-tier & payment / recharge limits
  {
    pattern: /^当前账户风控等级：(.+)$/,
    replace: (m, tr) => `Account Risk Tier: ${tr(m[1])}`,
  },
  {
    pattern: /^当前账户等级：(.+)$/,
    replace: (m, tr) => `Account Tier: ${tr(m[1])}`,
  },
  {
    pattern: /^单笔法币上限\s*¥([\d.,]+)$/,
    replace: (m) => `Fiat Limit ¥${m[1]} / tx`,
  },
  {
    pattern: /^(.+?)\s*·\s*单笔上限\s*¥([\d.,]+)$/,
    replace: (m, tr) => `${tr(m[1])} · Max ¥${m[2]} / tx`,
  },
  {
    pattern: /^触发新账号风控保护（单笔上限\s*¥([\d.,]+)）$/,
    replace: (m) => `New Account Risk Protection (Max ¥${m[1]} / tx)`,
  },
  {
    pattern: /^新账号风控保护（单笔上限\s*¥([\d.,]+)）$/,
    replace: (m) => `New Account Protection (Max ¥${m[1]} / tx)`,
  },
  {
    pattern: /^单笔支付金额超过\s*¥([\d.,]+)$/,
    replace: (m) => `Single payment exceeds ¥${m[1]}`,
  },
  {
    pattern: /^单笔充值金额超过\s*¥([\d.,]+)$/,
    replace: (m) => `Single top-up exceeds ¥${m[1]}`,
  },
  {
    pattern: /^当前单笔充值金额上限为\s*¥([\d.,]+)（不含手续费）$/,
    replace: (m) => `Your single fiat top-up limit is ¥${m[1]} (excl. fees)`,
  },
  {
    pattern: /^单笔支付金额上限为\s*¥([\d.,]+)（不含手续费）$/,
    replace: (m) => `Single fiat payment limit is ¥${m[1]} (excl. fees)`,
  },
  {
    pattern: /^微信、支付宝单笔充值上限为\s*¥([\d.,]+)（不含手续费）$/,
    replace: (m) => `WeChat / Alipay single top-up limit is ¥${m[1]} (excl. fees)`,
  },
  {
    pattern: /^改为上限\s*¥([\d.,]+)$/,
    replace: (m) => `Set to ¥${m[1]}`,
  },
  {
    pattern: /^专属额度（单笔\s*¥([\d.,]+)）$/,
    replace: (m) => `Custom Limit (¥${m[1]} / tx)`,
  },
  {
    pattern: /^当前为新账号保护期，微信\s*\/\s*支付宝单笔支付上限为\s*¥([\d.,]+)（不含手续费）。如需立即购买大额商品，请联系客服解除新账号风控，或切换余额\s*\/\s*USDT\s*支付（无上限）。$/,
    replace: (m) => `Your new account is under a 24h protection limit of ¥${m[1]} per WeChat/Alipay order (excl. fees). Contact support to lift new-account protection, or switch to Balance / USDT (unlimited).`,
  },
  {
    pattern: /^当前账号单笔法币支付上限为\s*¥([\d.,]+)（不含手续费）。请拆单支付、联系客服申请提额，或切换余额\s*\/\s*USDT\s*支付（无上限）。$/,
    replace: (m) => `Your current single fiat order limit is ¥${m[1]} (excl. fees). Split into smaller orders, contact support to raise your limit, or switch to Balance / USDT (unlimited).`,
  },
  {
    pattern: /^当前账号处于新号保护期，微信\s*\/\s*支付宝单笔充值上限为\s*¥([\d.,]+)（不含手续费）。请联系客服解除新账号风控，或切换\s*USDT\s*渠道充值（无上限、免手续费）。$/,
    replace: (m) => `Your new account is under a 24h protection limit of ¥${m[1]} per WeChat/Alipay top-up (excl. fees). Contact support to lift protection, or switch to USDT (unlimited, 0% fee).`,
  },
  {
    pattern: /^当前账号微信\s*\/\s*支付宝单笔充值上限为\s*¥([\d.,]+)（不含手续费）。请拆笔充值、联系客服(?:解除新账号风控或申请)?提额，(?:或|也可)切换\s*USDT\s*渠道（无上限、免手续费）。$/,
    replace: (m) => `Your WeChat/Alipay single top-up limit is ¥${m[1]} (excl. fees). Split into smaller top-ups, contact support to raise your limit, or switch to USDT (unlimited, 0% fee).`,
  },
  {
    pattern: /^新注册账号在\s*24\s*小时保护期内单笔微信\s*\/\s*支付宝限额为\s*¥([\d.,]+)（不含手续费），联系客服核验后可提前解除。$/,
    replace: (m) => `Newly registered accounts have a ¥${m[1]} WeChat/Alipay limit during the first 24 hours (excl. fees). Contact support to verify and lift early.`,
  },
  {
    pattern: /^注册账号满\s*(\d+)\s*小时后单笔法币限额自动提升至\s*¥([\d.,]+)；如需立即大额购买请联系客服处理$/,
    replace: (m) => `Register & wait ${m[1]}h to auto-upgrade your single fiat limit to ¥${m[2]}, or contact support for immediate high-value orders.`,
  },
  {
    pattern: /^注册满\s*(\d+)\s*小时（约\s*(\d+)\s*小时后）单笔法币限额自动提升至\s*¥([\d.,]+)；如需提前解除新账号风控，请联系客服认证放行$/,
    replace: (m) => `Auto-upgrades to ¥${m[3]} after ${m[1]}h (~${m[2]}h remaining). Contact support to verify and lift new-account protection early.`,
  },
  {
    pattern: /^再完成\s*(\d+)\s*笔有效订单（≥¥(\d+)）且累计实付达\s*¥(\d+)（还差\s*¥(\d+)），单笔法币限额将自动提升至\s*¥(\d+)$/,
    replace: (m) => `Complete ${m[1]} more qualifying order(s) (≥¥${m[2]}) and reach ¥${m[3]} total spend (¥${m[4]} left) to auto-upgrade to ¥${m[5]}/tx.`,
  },
  {
    pattern: /^再完成\s*(\d+)\s*笔有效订单（≥¥(\d+)）且累计实付再增加\s*¥(\d+)，单笔法币限额将自动提升至\s*¥(\d+)$/,
    replace: (m) => `Complete ${m[1]} more qualifying order(s) (≥¥${m[2]}) and add ¥${m[3]} more spend to auto-upgrade to ¥${m[4]}/tx.`,
  },
  {
    pattern: /^再完成\s*(\d+)\s*笔有效订单（≥¥(\d+)），单笔法币限额将自动提升至\s*¥(\d+)$/,
    replace: (m) => `Complete ${m[1]} more qualifying order(s) (≥¥${m[2]}) to auto-upgrade to ¥${m[3]}/tx.`,
  },
  {
    pattern: /^累计实付(?:达\s*¥(\d+)（还差\s*¥(\d+)）|再增加\s*¥(\d+))，单笔法币限额将自动提升至\s*¥(\d+)$/,
    replace: (m) => m[2]
      ? `Reach ¥${m[1]} total spend (¥${m[2]} remaining) to auto-upgrade to ¥${m[4]}/tx.`
      : `Add ¥${m[3]} more qualifying spend to auto-upgrade to ¥${m[4]}/tx.`,
  },
  {
    pattern: /^已达自动信用最高档（单笔法币上限\s*¥(\d+)）；更大金额可切换余额\s*\/\s*USDT\s*支付或联系客服申请专属额度$/,
    replace: (m) => `Max auto-trust tier reached (¥${m[1]}/tx). Use Balance / USDT for larger amounts or contact support for a custom limit.`,
  },
  {
    pattern: /^当前单笔法币限额已由客服\/管理员专属配置为\s*¥(\d+)；更大金额可切换余额\s*\/\s*USDT\s*支付$/,
    replace: (m) => `Custom fiat limit of ¥${m[1]}/tx configured by support. Use Balance / USDT for larger amounts.`,
  },

  // Fees & recharge form
  { pattern: /^手续费\s*([\d.]+)%$/, replace: (m) => `Fee ${m[1]}%` },
  { pattern: /^手续费（约\s*([\d.]+)%）$/, replace: (m) => `Fee (~${m[1]}%)` },
  { pattern: /^请输入充值金额（([A-Z]+)）$/, replace: (m) => `Enter top-up amount (${m[1]})` },
  {
    pattern: /^当前渠道最低充值金额需折合不少于\s*([\d.]+)\s*USDT。?$/,
    replace: (m) => `Minimum top-up for this channel is equivalent to ${m[1]} USDT.`,
  },
  { pattern: /^完整订单编号：(.+)$/, replace: (m) => `Full Order No.: ${m[1]}` },
  { pattern: /^订单编号\s*([A-Za-z0-9…._-]+)$/, replace: (m) => `Order #${m[1]}` },
  { pattern: /^订单编号\s*([A-Za-z0-9…._-]+)，复制完整编号$/, replace: (m) => `Order #${m[1]} — copy full ID` },
  { pattern: /^订单状态\s*·\s*(.+)$/, replace: (m, tr) => `Status · ${tr(m[1])}` },

  // Countdown, OTP & confirmations
  { pattern: /^剩余\s*(\d+)\s*分\s*(\d+)\s*秒$/, replace: (m) => `${m[1]}m ${m[2]}s left` },
  { pattern: /^(\d+)\s*分\s*(\d+)\s*秒$/, replace: (m) => `${m[1]}m ${m[2]}s` },
  { pattern: /^(\d+)\s*s\s*后重发$/, replace: (m) => `Resend in ${m[1]}s` },
  { pattern: /^(\d+)\s*秒后重发$/, replace: (m) => `Resend in ${m[1]}s` },
  { pattern: /^(\d+)\s*秒后可重新发送。?$/, replace: (m) => `You can resend in ${m[1]}s.` },
  {
    pattern: /^当前账号处于新号保护期，单笔法币支付上限为\s*¥([\d.,]+)（不含手续费）$/,
    replace: (m) => `New account protection active — single fiat limit is ¥${m[1]} (excl. fees)`,
  },
  {
    pattern: /^当前账号单笔法币支付上限为\s*¥([\d.,]+)（不含手续费）$/,
    replace: (m) => `Your single fiat payment limit is ¥${m[1]} (excl. fees)`,
  },
  {
    pattern: /^该商品单笔最多支持购买\s*(\d+)\s*张，请调整购买数量$/,
    replace: (m) => `Max ${m[1]} cards per order — please adjust quantity`,
  },
  {
    pattern: /^(\d+)\s*\/\s*(\d+)\s*个区块确认$/,
    replace: (m) => `${m[1]} / ${m[2]} confirmations`,
  },
  { pattern: /^服务时间\s*(.+)$/, replace: (m) => `Support Hours: ${m[1]}` },

  // Promotion & referrals
  {
    pattern: /^还差\s*([¥$]?[\d.,]+)\s*即可转入（即时到账\s*·\s*0\s*手续费）$/,
    replace: (m) => `${m[1]} more to transfer (Instant · 0% fee)`,
  },
  {
    pattern: /^确认全部转入\s*\(([^)]+)\)$/,
    replace: (m) => `Confirm Full Transfer (${m[1]})`,
  },
  {
    pattern: /^已成功转入\s*¥([\d.,]+)\s*至您的本站账户余额$/,
    replace: (m) => `Transferred ¥${m[1]} to your store balance`,
  },
  {
    pattern: /^已取消\s*(\d+)\s*个注销申请$/,
    replace: (m) => `Cancelled ${m[1]} deletion request(s)`,
  },

  // Orders & tickets & attachments
  {
    pattern: /^邮箱\s*(.+?)\s*下的订单列表；点击查看详情可在上层弹窗查看，点空白处返回本列表。$/,
    replace: (m) => `Orders for ${m[1]}. Click View Details to preview, or click outside to return.`,
  },
  { pattern: /^已复制工单号：(.+)$/, replace: (m) => `Copied Ticket ID: ${m[1]}` },
  { pattern: /^已添加图片：(.+)$/, replace: (m) => `Added image: ${m[1]}` },
  { pattern: /^已添加文件附件：(.+)$/, replace: (m) => `Added file: ${m[1]}` },
  { pattern: /^附件\s*(.+?)\s*超过\s*5MB\s*限制$/, replace: (m) => `Attachment ${m[1]} exceeds 5MB limit` },
  {
    pattern: /^不支持的附件类型：(.+?)（支持图片及.+）$/,
    replace: (m) => `Unsupported file type: ${m[1]} (images, Excel, TXT, PDF only)`,
  },
  { pattern: /^附件\s*(\d+)$/, replace: (m) => `Attachment ${m[1]}` },
  { pattern: /^凭证截图\s*(\d+)$/, replace: (m) => `Screenshot ${m[1]}` },
  { pattern: /^单次最多发送\s*(\d+)\s*张截图$/, replace: (m) => `Up to ${m[1]} images per message` },

  // Utility tool dynamic messages
  { pattern: /^当前验证码剩余\s*(\d+)\s*秒$/, replace: (m) => `${m[1]}s left for current code` },
  { pattern: /^已复制验证码\s*([A-Za-z0-9]+)(?:（(.+)）)?$/, replace: (m) => m[2] ? `Copied OTP ${m[1]} (${m[2]})` : `Copied OTP ${m[1]}` },
  {
    pattern: /^已成功识别\s*(\d+)\s*个\s*2FA\s*密钥，点击验证码即可一键复制$/,
    replace: (m) => `Parsed ${m[1]} 2FA key(s) — click any code to copy`,
  },
  { pattern: /^已复制\s*(\d+)\s*行整理结果$/, replace: (m) => `Copied ${m[1]} formatted line(s)` },
  { pattern: /^全部\s*(\d+)\s*个别名$/, replace: (m) => `All ${m[1]} aliases` },
  { pattern: /^检测到内网\/候选\s*IP\s*\((.+)\)$/, replace: (m) => `Local/candidate IP detected (${m[1]})` },
  { pattern: /^Key\s*有效\s*·\s*检测到\s*(\d+)\s*个可用模型$/, replace: (m) => `Valid Key · ${m[1]} available models` },
  { pattern: /^Key\s*有效\s*·\s*获取到\s*(\d+)\s*个模型$/, replace: (m) => `Valid Key · ${m[1]} models found` },
  { pattern: /^Claude\s*Key\s*有效\s*·\s*(\d+)\s*个可用模型$/, replace: (m) => `Valid Claude Key · ${m[1]} models` },
  { pattern: /^OpenRouter\s*Key\s*有效（Free Tier）$/, replace: () => "Valid OpenRouter Key (Free Tier)" },
  { pattern: /^OpenRouter\s*Key\s*有效$/, replace: () => "Valid OpenRouter Key" },
  { pattern: /^已用\s*(.+?)\s*·\s*剩余\s*(.+)$/, replace: (m) => `Used ${m[1]} · Remaining ${m[2]}` },
  { pattern: /^校验失败\s*\(HTTP\s*(\d+)\)$/, replace: (m) => `Validation failed (HTTP ${m[1]})` },
  { pattern: /^请求失败\s*\(HTTP\s*(\d+)\)$/, replace: (m) => `Request failed (HTTP ${m[1]})` },
  { pattern: /^余额：(.+)$/, replace: (m) => `Balance: ${m[1]}` },
  { pattern: /^总额度：(.+)$/, replace: (m) => `Total Quota: ${m[1]}` },
  { pattern: /^测活完成：(\d+)\s*\/\s*(\d+)\s*个有效$/, replace: (m) => `Done: ${m[1]} / ${m[2]} valid` },
  { pattern: /^已复制\s*(\d+)\s*个可用\s*Key$/, replace: (m) => `Copied ${m[1]} valid key(s)` },
  { pattern: /^开始测活（(\d+)\s*个）$/, replace: (m) => `Start Check (${m[1]})` },
  { pattern: /^查看模型\s*\((\d+)\)$/, replace: (m) => `Models (${m[1]})` },
  { pattern: /^已复制模型名：(.+)$/, replace: (m) => `Copied model: ${m[1]}` },
  {
    pattern: /^0x\s*开头长度应为\s*42\s*位（地址）或\s*66\s*位（TxHash），当前为\s*(\d+)\s*位$/,
    replace: (m) => `0x string must be 42 chars (address) or 66 chars (TxHash), got ${m[1]}`,
  },
  {
    pattern: /^未匹配\s*BEP20\s*\(0x\.\.\.\)\s*或\s*TRC20\s*\(T\.\.\.\s*\/\s*64位哈希\)，当前长度\s*(\d+)\s*位$/,
    replace: (m) => `Not a valid BEP20 (0x...) or TRC20 (T... / 64-char hash), got ${m[1]} chars`,
  },
  { pattern: /^已阅读\s*(\d+)%，点击回到顶部$/, replace: (m) => `${m[1]}% read — click to scroll to top` },
  { pattern: /^(.+?)正文$/, replace: (m, tr) => `${tr(m[1])} Guide` },

  // API OTP workspace & 5mail dynamic strings
  { pattern: /^(\d+)\s*项原生\s*Gmail\s*接码$/, replace: (m) => `${m[1]} Native Gmail OTPs` },
  { pattern: /^(.+?)\s*账号注册与登录专用原生\s*Gmail\s*接码$/, replace: (m, tr) => `Native Gmail OTP for ${tr(m[1])} signup & login` },
  { pattern: /^已出码\s*(\d+)\s*\/\s*(\d+)$/, replace: (m) => `Received ${m[1]} / ${m[2]}` },
  { pattern: /^待取码\s*(\d+)\s*个$/, replace: (m) => `${m[1]} Pending` },
  { pattern: /^全部订单\s*\((\d+)\)$/, replace: (m) => `All Orders (${m[1]})` },
  { pattern: /^(\d+)\s*\/\s*(\d+)\s*出码$/, replace: (m) => `${m[1]}/${m[2]} OTP` },
  { pattern: /^已支付\s*¥([\d.,]+)$/, replace: (m) => `Paid ¥${m[1]}` },
  { pattern: /^分隔符：(.+)$/, replace: (m) => `Sep: ${m[1]}` },
  { pattern: /^预计应付（(\d+)\s*个）$/, replace: (m) => `Estimated Total (${m[1]} pcs)` },
  { pattern: /^(.+?)\s*·\s*实时在库自动发货$/, replace: (m, tr) => `${tr(m[1])} · Live Stock Auto-Delivery` },
  { pattern: /^去结算下单\s*·\s*¥([\d.,]+)$/, replace: (m) => `Checkout Now · ¥${m[1]}` },
  { pattern: /^结算下单\s*·\s*$/, replace: () => "Checkout · " },
  { pattern: /^项\s*·\s*$/, replace: () => " items · " },
  { pattern: /^个\s*·\s*\$$/, replace: () => " pcs · $" },
  { pattern: /^个\s*·\s*¥$/, replace: () => " pcs · ¥" },
  {
    pattern: /^结算下单\s*·\s*(\d+)\s*项\s*·\s*(\d+)\s*个\s*·\s*¥([\d.,]+)$/,
    replace: (m) => `Checkout · ${m[1]} items · ${m[2]} pcs · ¥${m[3]}`,
  },
  { pattern: /^¥([\d.,]+)\s*\/\s*个$/, replace: (m) => `¥${m[1]} / ea` },
  { pattern: /^(\d+)\s*项$/, replace: (m) => `${m[1]} items` },
  { pattern: /^邮箱(----|:|\||,)API$/, replace: (m) => `Email${m[1]}API` },
  { pattern: /^复制\s*邮箱(----|:|\||,)API$/, replace: (m) => `Copy Email${m[1]}API` },
  { pattern: /^复制\s*邮箱(----|:|\||,)验证码$/, replace: (m) => `Copy Email${m[1]}OTP` },
  { pattern: /^已复制\s*(\d+)\s*行\s*邮箱(----|:|\||,)API$/, replace: (m) => `Copied ${m[1]} Email${m[2]}API line(s)` },
  { pattern: /^已复制邮箱\s*(.+)$/, replace: (m) => `Copied email ${m[1]}` },
  { pattern: /^成功提取\s*(\d+)\s*条新验证码！?$/, replace: (m) => `Fetched ${m[1]} new OTP code(s)!` },
  { pattern: /^未找到匹配「(.+?)」的接码项目$/, replace: (m) => `No OTP service matching "${m[1]}"` },
  {
    pattern: /^#\s*支付后并发生成完整\s*(\d+)\s*行，单号永久留存并支持工作台一键批量取码$/,
    replace: (m) => `# ${m[1]} lines issued concurrently upon payment; permanently saved for one-click workbench polling`,
  },
  {
    pattern: /^订单\s*([A-Za-z0-9_-]+)\s*已支付成功，正在为您并发分配原生\s*Gmail\s*并自动导入工作台\.\.\.$/,
    replace: (m) => `Order ${m[1]} paid! Issuing native Gmail accounts concurrently and importing to Workbench...`,
  },
  {
    pattern: /^已自动导入订单\s*([A-Za-z0-9_-]+)\s*的\s*(\d+)\s*个原生\s*Gmail，可直接取码$/,
    replace: (m) => `Imported ${m[2]} native Gmail(s) from order ${m[1]} — ready to fetch OTPs`,
  },
  {
    pattern: /^订单\s*([A-Za-z0-9_-]+)：(.+)$/,
    replace: (m, tr) => `Order ${m[1]}: ${tr(m[2])}`,
  },
  // Structured SIM detail dynamic counters
  { pattern: /^(\d+)\s*档可选$/, replace: (m) => `${m[1]} plans` },

  // VIP membership spend progress
  {
    pattern: /^累计\s*¥([\d.,]+)\s*\/\s*¥([\d.,]+)，再消费\s*¥([\d.,]+)\s*可达\s*(VIP\d+)（([\d.]+%)）$/,
    replace: (m) => `Total ¥${m[1]} / ¥${m[2]} — spend ¥${m[3]} more to reach ${m[4]} (${m[5]})`,
  },
  {
    pattern: /^累计\s*¥([\d.,]+)$/,
    replace: (m) => `Total ¥${m[1]}`,
  },
  // Overpayment, auto-refund, fiat recharge & API OTP item labels
  {
    pattern: /^超额\s*([\d.]+)\s*USDT，已入账\s*¥([\d.,]+)$/,
    replace: (m) => `Overpaid ${m[1]} USDT — credited ¥${m[2]} to balance`,
  },
  {
    pattern: /^已自动全额退回站内余额\s*¥([\d.,]+)$/,
    replace: (m) => `Auto-refunded ¥${m[1]} to balance`,
  },
  {
    pattern: /^(?:上游)?当前暂时缺货，实付金额\s*¥([\d.,]+)\s*已自动全额退回您的站内余额，可直接换购其他商品。$/,
    replace: (m) => `This item is temporarily out of stock. ¥${m[1]} has been auto-refunded to your balance for other items.`,
  },
  {
    pattern: /^(.+?)\s*·\s*API\s*接码邮箱$/,
    replace: (m, tr) => `${tr(m[1])} · API OTP Mailbox`,
  },
  {
    pattern: /^预计扫码实付（充值入账\s*¥([\d.,]+)）$/,
    replace: (m) => `Est. Scan Total (Top-Up ¥${m[1]})`,
  },
  {
    pattern: /^含渠道手续费\s*([\d.]+%)\s*·\s*实际以扫码页为准$/,
    replace: (m) => `Includes ${m[1]} gateway fee · Subject to cashier page`,
  },
  {
    pattern: /^（含渠道费率\s*([\d.]+%)）$/,
    replace: (m) => `(incl. ${m[1]} fee)`,
  },

  // Gift Card Delivery View dynamic labels
  { pattern: /^第\s*(\d+)\s*\/\s*(\d+)\s*张$/, replace: (m) => `Card ${m[1]} / ${m[2]}` },
  { pattern: /^复制全部\s*(\d+)\s*张卡密$/, replace: (m) => `Copy All ${m[1]} Codes` },
  { pattern: /^已复制全部\s*(\d+)\s*条兑换码$/, replace: (m) => `Copied all ${m[1]} codes` },
  { pattern: /^已复制第\s*(\d+)\s*张兑换码$/, replace: (m) => `Copied code #${m[1]}` },
  { pattern: /^（已标记使用\s*(\d+)\/(\d+)）$/, replace: (m) => `(Marked used ${m[1]}/${m[2]})` },
  { pattern: /^感谢您的购买\s*·\s*共$/, replace: () => "Thank you for your purchase ·" },
  { pattern: /^张礼品卡已安全送达，点击卡片即可揭晓兑换码$/, replace: () => "gift card(s) delivered safely — click any card to reveal code" },

  // Global SMS (Temp Phone) dynamic labels
  { pattern: /^接码率\s*([\d.]+%)$/, replace: (m) => `Success ${m[1]}` },
  { pattern: /^实时库存\s*([\d,]+)\s*个$/, replace: (m) => `Live Stock: ${m[1]}` },
  { pattern: /^在库\s*([\d,]+)$/, replace: (m) => `In Stock: ${m[1]}` },
  { pattern: /^立即取号\s*·\s*([¥$][\d.,]+)$/, replace: (m) => `Get Number · ${m[1]}` },
  { pattern: /^(\d+)\s*项$/, replace: (m) => `${m[1]} items` },
  { pattern: /^共\s*(\d+)\s*款跨境常用工具$/, replace: (m) => `${m[1]} Cross-Border Utilities` },
  { pattern: /^#\s*支付后并发生成完整\s*(\d+)\s*行.*$/, replace: (m) => `# Generates ${m[1]} full line(s) after payment · saved for batch OTP` },
  { pattern: /^Jianlian Shop\s*\|\s*(.+)$/, replace: (m, tr) => `Jianlian Shop | ${tr(m[1])}` },
  { pattern: /^(.+?)\s*\|\s*Jianlian Shop$/, replace: (m, tr) => `${tr(m[1])} | Jianlian Shop` },
  { pattern: /^全部\s*\((\d+)\)$/, replace: (m) => `All (${m[1]})` },
  { pattern: /^等待短信\s*\((\d+)\)$/, replace: (m) => `Waiting (${m[1]})` },
  { pattern: /^已收验证码\s*\((\d+)\)$/, replace: (m) => `Received (${m[1]})` },
  { pattern: /^已退款\s*\((\d+)\)$/, replace: (m) => `Refunded (${m[1]})` },
  { pattern: /^(\d+)\s*个等码中$/, replace: (m) => `${m[1]} Waiting` },
  { pattern: /^查任意应用：(.+)$/, replace: (m) => `Search any app: ${m[1]}` },
  { pattern: /^取号成功：(.+)$/, replace: (m) => `Number assigned: ${m[1]}` },
  { pattern: /^已收到验证码：(.+)$/, replace: (m) => `SMS code received: ${m[1]}` },
  { pattern: /^已复制号码\s*(.+)$/, replace: (m) => `Copied number ${m[1]}` },
  { pattern: /^已复制验证码\s*(.+)$/, replace: (m) => `Copied code ${m[1]}` },
  { pattern: /^未收到短信，实付\s*(¥[\d.,]+)\s*已全额退回站内余额$/, replace: (m) => `No SMS received — ${m[1]} refunded in full to your balance` },
  { pattern: /^订单\s*(\S+)\s*已支付成功，正在同步您的全球接码专属号码\.\.\.$/, replace: (m) => `Order ${m[1]} paid — syncing your Global SMS number...` },

  // API OTP dynamic labels
  { pattern: /^库存\s*([\d,]+)$/, replace: (m) => `Stock ${m[1]}` },
  { pattern: /^加入购物车\s*\(\+(\d+)\)$/, replace: (m) => `Add to Cart (+${m[1]})` },
  { pattern: /^加入购物车：(.+)$/, replace: (m, tr) => `Add to Cart: ${tr(m[1])}` },
  { pattern: /^结算下单\s*·\s*(\d+)项\s*·\s*(\d+)个\s*·\s*(¥[\d.,]+)$/, replace: (m) => `Checkout · ${m[1]} item(s) · ${m[2]} qty · ${m[3]}` },
  { pattern: /^已出码\s*(\d+)\s*\/\s*(\d+)$/, replace: (m) => `Received ${m[1]} / ${m[2]}` },
  { pattern: /^待取码\s*(\d+)\s*个$/, replace: (m) => `${m[1]} Pending` },
  { pattern: /^(\d+)\/(\d+)\s*出码$/, replace: (m) => `${m[1]}/${m[2]} Codes` },
  { pattern: /^全部订单\s*\((\d+)\)$/, replace: (m) => `All Orders (${m[1]})` },
  { pattern: /^已支付\s*(¥[\d.,]+)$/, replace: (m) => `Paid ${m[1]}` },
  { pattern: /^分隔符：(.+)$/, replace: (m) => `Separator: ${m[1]}` },
  { pattern: /^已复制邮箱\s*(.+)$/, replace: (m) => `Copied email ${m[1]}` },
  { pattern: /^成功提取\s*(\d+)\s*条新验证码！$/, replace: (m) => `Fetched ${m[1]} new verification code(s)!` },
  { pattern: /^移除\s*(.+)$/, replace: (m, tr) => `Remove ${tr(m[1])}` },

  // Flagship v21 homepage, topbar & fiat safety modal dynamic labels
  { pattern: /^(.+?)（点击前往\s*(.+?)）$/, replace: (m, tr) => `${tr(m[1])} (Click to open ${m[2]})` },
  { pattern: /^切换到第\s*(\d+)\s*张首页图$/, replace: (m) => `Switch to hero slide ${m[1]}` },
  { pattern: /^跳转到第\s*(\d+)\s*屏：(.+)$/, replace: (m, tr) => `Jump to section ${m[1]}: ${tr(m[2])}` },
  { pattern: /^全部\s*([\d,]+)\s*款$/, replace: (m) => `All ${m[1]}` },
  { pattern: /^([\d,]+)\s*款$/, replace: (m) => `${m[1]} items` },
  { pattern: /^全站\s*([\d,]+)\s*款精选数字商品$/, replace: (m) => `${m[1]} Curated Digital Products` },
  { pattern: /^有效至\s*(.+)$/, replace: (m) => `Valid until ${m[1]}` },
  { pattern: /^账户余额：(.+)$/, replace: (m) => `Balance: ${m[1]}` },
  { pattern: /^账户余额\s+(.+)$/, replace: (m) => `Balance ${m[1]}` },
  { pattern: /^(.+?)安全收银提示\s*·\s*请阅读后继续完成付款$/, replace: (m, tr) => `${tr(m[1])} Checkout Safety Notice · Read to continue` },
  { pattern: /^请阅读提示（剩余\s*(\d+)\s*秒）$/, replace: (m) => `Please read (${m[1]}s remaining)` },

  // Live-browser verified EN dynamic patterns (footer, homepage, temp-phone, faq, tools, orders, promotion, SIM top-up)
  { pattern: /^©\s*(\d{4})\s+(.+?)\s*·\s*一站式数字商品服务$/, replace: (m) => `© ${m[1]} ${m[2]} · All-in-One Digital Goods` },
  { pattern: /^全站\s*([\d,]+)\s*款实时现货\s*·\s*(\d+)\s*大专区$/, replace: (m) => `${m[1]} In-Stock Items · ${m[2]} Zones` },
  { pattern: /^(.+?)\s*·\s*([\d,]+)\s*款$/, replace: (m, tr) => `${tr(m[1])} · ${m[2]} items` },
  { pattern: /^(.+?)\s*·\s*([\d,]+)\s*项$/, replace: (m, tr) => `${tr(m[1])} · ${m[2]}` },
  { pattern: /^(?:服务|Services)\s*([\d,]+)\s*项$/, replace: (m) => `Services ${m[1]}` },
  { pattern: /^(?:实时库存|Live Stock)\s*([\d,]+)\s*个\s*·\s*(?:有效|Valid)\s*(\d+)\s*(?:分钟|min)$/, replace: (m) => `Live Stock ${m[1]} · Valid ${m[2]} min` },
  { pattern: /^在库\s*([\d,]+)$/, replace: (m) => `In Stock ${m[1]}` },
  { pattern: /^立即取号\s*·\s*(.+)$/, replace: (m) => `Get Number · ${m[1]}` },
  { pattern: /^未读回复\s*\((\d+)\)$/, replace: (m) => `Unread (${m[1]})` },
  { pattern: /^处理中\s*\((\d+)\)$/, replace: (m) => `In Progress (${m[1]})` },
  { pattern: /^已完成\s*\((\d+)\)$/, replace: (m) => `Completed (${m[1]})` },
  { pattern: /^共\s*(\d+)\s*条记录，(\d+)\s*条有新回复$/, replace: (m) => `${m[1]} tickets total, ${m[2]} with new replies` },
  { pattern: /^共\s*(\d+)\s*款跨境常用工具$/, replace: (m) => `${m[1]} Essential Cross-Border Tools` },
  { pattern: /^共\s*([\d,]+)\s*条订单$/, replace: (m) => `${m[1]} order(s)` },
  { pattern: /^第\s*(\d+)\s*\/\s*(\d+)\s*页$/, replace: (m) => `Page ${m[1]} / ${m[2]}` },
  { pattern: /^([\d,]+)\s*人$/, replace: (m) => `${m[1]}` },
  { pattern: /^([\d,]+)\s*笔$/, replace: (m) => `${m[1]}` },
  { pattern: /^共\s*([\d,]+)\s*条返佣记录$/, replace: (m) => `${m[1]} commission record(s)` },
  { pattern: /^(\d+)\s*\/\s*(\d+)\s*·\s*(.+)$/, replace: (m, tr) => `${m[1]} / ${m[2]} · ${tr(m[3])}` },
  { pattern: /^VIP(\d+)\s*·\s*(.+)$/, replace: (m, tr) => `VIP${m[1]} · ${tr(m[2])}` },
  { pattern: /^([\d.]+)\s*折$/, replace: (m) => `${Math.round((10 - Number(m[1])) * 10)}% Off` },
  { pattern: /^(.+?)\s*官方 PIN 卡密标准发货格式$/, replace: (m) => `${m[1]} Official PIN Standard Delivery Format` },
  { pattern: /^充值后怎么用？(.+?)\s*四大热门实用场景$/, replace: (m) => `How to Use After Top-Up? 4 Top Uses for ${m[1]}` },
  { pattern: /^(.+?)\s*常见疑问与售后速查\s*\(FAQ\)$/, replace: (m) => `${m[1]} FAQ & After-Sales Guide` },
  { pattern: /^充入您的\s*(.+?)（(\+\d+)）预付费号码后，以下日常保号、漫游与套餐需求均可轻松覆盖。$/, replace: (m) => `Once topped up to your ${m[1]} (${m[2]}) prepaid number, all daily number-keeping, roaming, and bundle needs are covered.` },
  { pattern: /^支付后并发生成完整\s*(\d+)\s*行，单号永久留存并支持工作台一键批量取码$/, replace: (m) => `Generates ${m[1]} complete line(s) concurrently after payment; saved permanently for 1-click batch OTP.` },
  { pattern: /^正在加载「(.+?)」$/, replace: (m, tr) => `Loading "${tr(m[1])}"` },

  // Eco outbound balance transfer dynamic labels
  { pattern: /^本人邮箱：(.+)$/, replace: (m) => `Your Email: ${m[1]}` },
  { pattern: /^同邮箱已核验：(.+)$/, replace: (m) => `Verified Account: ${m[1]}` },
  { pattern: /^已核验目标账号：(.+)$/, replace: (m) => `Verified Account: ${m[1]}` },
  { pattern: /^审核冻结中\s*(¥[\d.,]+)$/, replace: (m) => `In Review ${m[1]}` },
  { pattern: /^72h\s*冻结中\s*(¥[\d.,]+)$/, replace: (m) => `72h Frozen ${m[1]}` },
  { pattern: /^可转上限\s*(¥[\d.,]+)$/, replace: (m) => `Max ${m[1]}` },
  { pattern: /^单笔划转金额须在\s*(¥[\d.,]+)\s*至\s*(¥[\d.,]+)\s*之间。$/, replace: (m) => `Amount must be between ${m[1]} and ${m[2]}.` },
  { pattern: /^输入金额超出当前可转上限\s*(¥[\d.,]+)。$/, replace: (m) => `Amount exceeds transferable limit ${m[1]}.` },
  { pattern: /^发送冷却中，(\d+)s\s*后可重新通过人机验证获取确认码$/, replace: (m) => `Cooldown active — verify again in ${m[1]}s to resend code` },
  { pattern: /^(\d+)s\s*后重发$/, replace: (m) => `Resend in ${m[1]}s` },
  { pattern: /^发送至\s*(.+)$/, replace: (m) => `Send to ${m[1]}` },
  { pattern: /^已发送至\s*(.+?)；修改目标站点、资金来源或金额将自动清空旧码并重新验证。$/, replace: (m) => `Sent to ${m[1]}. Changing target, source, or amount clears the code and requires re-verification.` },
  { pattern: /^确认单向转出至\s*(.+)$/, replace: (m, tr) => `Confirm Outbound Transfer to ${tr(m[1])}` },

  // P1-6 storefront high-frequency dynamic templates (mobile home, orders, temp-phone, api-otp, tools, tickets)
  { pattern: /^(.+?)\s*·\s*API\s*接码专区$/, replace: (m, tr) => `${tr(m[1])} · API OTP Zone` },
  { pattern: /^（满\s*(.+?)\s*即时到账）。系统自动核查注册与登录\s*IP，$/, replace: (m) => ` (instant credit from ${m[1]}). Registration & login IPs are automatically verified — ` },
  { pattern: /^「Jianlian\.shop」跨境数字资源一站式平台，涵盖\s*AI\s*订阅、数字\s*\/\s*社媒账号与(?:国际通讯卡|国际\s*SIM\s*卡)，我的专属链接注册：(.+)$/, replace: (m) => `"Jianlian.shop" — One-stop global digital goods platform for AI plans, digital/social accounts & global SIM/eSIM cards. Register with my invite link: ${m[1]}` },
  { pattern: /^(.+?)\s*解冻$/, replace: (m) => `Unlocks ${m[1]}` },
  { pattern: /^(\d+)\s*\/\s*(\d+)\s*出码$/, replace: (m) => `${m[1]}/${m[2]} Received` },
  { pattern: /^已出码\s*(\d+)\s*\/\s*(\d+)$/, replace: (m) => `Received ${m[1]} / ${m[2]}` },
  { pattern: /^待取码\s*(\d+)\s*个$/, replace: (m) => `${m[1]} Pending` },
  { pattern: /^全站\s*([\d,]+)\s*款实时现货\s*·\s*自动交付$/, replace: (m) => `${m[1]} Live In-Stock Items · Auto Delivery` },
  { pattern: /^\[图片\s*×(\d+)\]$/, replace: (m) => `[Image ×${m[1]}]` },
  { pattern: /^\[附件:\s*(.+)\]$/, replace: (m) => `[File: ${m[1]}]` },
  { pattern: /^等码\s*\((\d+)\)$/, replace: (m) => `Waiting (${m[1]})` },
  { pattern: /^已出码\s*\((\d+)\)$/, replace: (m) => `Received (${m[1]})` },
  { pattern: /^已退\s*\((\d+)\)$/, replace: (m) => `Refunded (${m[1]})` },
  { pattern: /^已退款\s*\((\d+)\)$/, replace: (m) => `Refunded (${m[1]})` },
  { pattern: /^全部\s*\((\d+)\)$/, replace: (m) => `All (${m[1]})` },
  { pattern: /^全部订单\s*\((\d+)\)$/, replace: (m) => `All Orders (${m[1]})` },
  { pattern: /^库\s*([\d,]+)$/, replace: (m) => `Stock ${m[1]}` },
  { pattern: /^在库\s*([\d,]+)$/, replace: (m) => `In Stock ${m[1]}` },
  { pattern: /^可用\s*([\d,…]+)$/, replace: (m) => `Available ${m[1]}` },
  { pattern: /^实时库存\s*([\d,]+)$/, replace: (m) => `Live Stock ${m[1]}` },
  { pattern: /^(\d+)s\s*后重发$/, replace: (m) => `Resend in ${m[1]}s` },
  { pattern: /^结算下单\s*·\s*(\d+)项\s*·\s*(\d+)个\s*·\s*¥([\d.,]+)$/, replace: (m) => `Checkout · ${m[1]} item(s) · ${m[2]} pcs · ¥${m[3]}` },
  { pattern: /^确认支付并取号\s*·\s*(.+)$/, replace: (m) => `Pay & Get Number · ${m[1]}` },
  { pattern: /^订单\s+([A-Za-z0-9_-]+)\s+已支付，正在同步专属号码\.\.\.$/, replace: (m) => `Order ${m[1]} paid — syncing your dedicated number...` },
  { pattern: /^订单\s+([A-Za-z0-9_-]+)\s+已支付成功，正在并发分配原生 Gmail\.\.\.$/, replace: (m) => `Order ${m[1]} paid — allocating native Gmail mailboxes...` },
  { pattern: /^加入购物车\s*\(\+(\d+)\)$/, replace: (m) => `Add to Cart (+${m[1]})` },
  { pattern: /^购物车已选\s*(\d+)\s*项\s*·\s*共\s*(\d+)\s*个$/, replace: (m) => `${m[1]} service(s) in cart · ${m[2]} total` },
  { pattern: /^去核对并结算\s*·\s*(\d+)\s*个$/, replace: (m) => `Review & Checkout · ${m[1]} pcs` },
  { pattern: /^已出码\s*(\d+)\/(\d+)\s*·\s*一键并发取码$/, replace: (m) => `${m[1]}/${m[2]} Codes · 1-Click Batch Fetch` },
  { pattern: /^分隔符[:：]\s*(.+)$/, replace: (m) => `Separator: ${m[1]}` },
  { pattern: /^(¥[\d.,]+)\s*\/\s*次\s*·\s*(.+)$/, replace: (m) => `${m[1]} / use · ${m[2]}` },
  { pattern: /^(¥[\d.,]+)\s*\/\s*个\s*·\s*点击选量下单$/, replace: (m) => `${m[1]} / ea · Tap to pick qty` },
  { pattern: /^(¥[\d.,]+)\s*\/\s*个\s*·\s*库存\s*([\d,]+)$/, replace: (m) => `${m[1]} / ea · Stock ${m[2]}` },
  { pattern: /^「(.+?)」当前暂无可用库存，请选择其他项目$/, replace: (m) => `"${m[1]}" is currently out of stock. Please choose another service.` },
  { pattern: /^「(.+?)」当前最多可购买\s*(\d+)\s*个$/, replace: (m) => `"${m[1]}" allows up to ${m[2]} pcs right now` },
  { pattern: /^已将\s*(.+?)\s*×\s*(\d+)\s*加入购物车$/, replace: (m) => `Added ${m[1]} × ${m[2]} to cart` },
  { pattern: /^项目「(.+?)」当前库存不足，请调整数量后再结算$/, replace: (m) => `Insufficient stock for "${m[1]}". Please reduce quantity before checkout.` },
  { pattern: /^验证码已发送至\s*(.+?)（10 分钟内有效），未收到请检查垃圾邮件箱。$/, replace: (m) => `Code sent to ${m[1]} (valid for 10 min). Check spam if not received.` },
  { pattern: /^没有找到包含「(.+?)」的订单，请更换关键词或清空搜索条件。$/, replace: (m) => `No orders matching "${m[1]}". Try another keyword or clear filters.` },
  { pattern: /^等\s*(\d+)\s*项$/, replace: (m) => `and ${m[1]} items` },
  { pattern: /^共\s*(\d+)\s*件$/, replace: (m) => `${m[1]} item(s)` },
  { pattern: /^共\s*([\d,]+)\s*条订单\s*·\s*当前筛选显示\s*([\d,]+)\s*条$/, replace: (m) => `${m[1]} total orders · Showing ${m[2]}` },
  { pattern: /^当前展示\s*([\d,]+)\s*条演示订单$/, replace: (m) => `Showing ${m[1]} demo orders` },
  { pattern: /^规格：(.+)$/, replace: (m, tr) => `Plan: ${tr(m[1])}` },
  { pattern: /^(.+?)\s+([A-Z]{2,5})\s+面值$/, replace: (m) => `${m[1]} ${m[2]} Face Value` },
  { pattern: /^交付凭证\s*#(\d+)\s*·\s*(.+)$/, replace: (m) => `Delivery #${m[1]} · ${m[2]}` },
  { pattern: /^使用说明：(.+)$/, replace: (m, tr) => `Instructions: ${tr(m[1])}` },
  { pattern: /^最近更新：(.+)$/, replace: (m) => `Last Updated: ${m[1]}` },
  { pattern: /^支付：(.+)$/, replace: (m, tr) => `Payment: ${tr(m[1])}` },
  { pattern: /^复制完整订单号：(.+)$/, replace: (m) => `Copy Full Order No.: ${m[1]}` },
  { pattern: /^自动识别（当前：(.+)）$/, replace: (m, tr) => `Auto-Detect (Current: ${tr(m[1])})` },
  { pattern: /^第\s*(\d+)\s*列\s*(.*)$/, replace: (m, tr) => `Column ${m[1]} ${m[2] ? tr(m[2]) : ""}`.trim() },
  { pattern: /^已去重\s*(\d+)\s*条$/, replace: (m) => `${m[1]} duplicate(s) removed` },
  { pattern: /^2\.\s*粘贴 API Key（支持多行批量，单次最多 30 个，已识别\s*(\d+)\s*个）$/, replace: (m) => `2. Paste API Keys (up to 30 lines at once · ${m[1]} detected)` },
  { pattern: /^检测结果（有效\s*(\d+)\s*\/\s*共\s*(\d+)）$/, replace: (m) => `Results (${m[1]} valid / ${m[2]} total)` },
  { pattern: /^没有匹配「(.+?)」的模型$/, replace: (m) => `No models matching "${m[1]}"` },
  { pattern: /^邮箱\s*#(\d+)$/, replace: (m) => `Mailbox #${m[1]}` },
  { pattern: /^已提取\s*(.+?)：(.+)$/, replace: (m) => `Extracted ${m[1]}: ${m[2]}` },
  { pattern: /^已复制\s*(\d+)\s*条\s*邮箱----验证码$/, replace: (m) => `Copied ${m[1]} email----OTP line(s)` },
  { pattern: /^复制已出码\s*\((\d+)\)$/, replace: (m) => `Copy Ready Codes (${m[1]})` },
  { pattern: /^已生成\s*(\d+)\s*个可用别名$/, replace: (m) => `${m[1]} usable alias(es) generated` },
  { pattern: /^(.+?)\s*\/\s*(.+?)\s*\/\s*(\d+)位$/, replace: (m) => `${m[1]} / ${m[2]} / ${m[3]} digits` },
  { pattern: /^密钥：(.+)$/, replace: (m) => `Secret: ${m[1]}` },
  { pattern: /^当前使用海外节点（(.+?)），但浏览器语言偏中文（(.+?)），登录 ChatGPT \/ Claude \/ TikTok 如遇风控可切换英文浏览器环境。$/, replace: (m) => `You are on an overseas IP (${m[1]}) while your browser language is Chinese (${m[2]}). Switch to an English browser locale if triggered by risk controls.` },

  // Generic copy / copied labels
  { pattern: /^已复制(.+)$/, replace: (m, tr) => `Copied ${tr(m[1])}` },
  { pattern: /^(.+?)已复制$/, replace: (m, tr) => `${tr(m[1])} copied` },
  { pattern: /^复制(.+)$/, replace: (m, tr) => `Copy ${tr(m[1])}` },
];
