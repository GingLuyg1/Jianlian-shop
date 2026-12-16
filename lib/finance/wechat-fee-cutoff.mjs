/**
 * 2026-12-16 00:00:00 Asia/Shanghai:
 * 德云付微信通道费率切换至 4.5%（总损耗 5.5% = 通道 4.5% + 提现 1%，客出 4.5%，商户实出 1%）。
 * 此前历史未锁快照的微信订单继续沿用旧规则（-0.5% 净盈余），避免改价倒推重算历史利润。
 */
export const WECHAT_RATE_45_EFFECTIVE_AT = "2026-12-15T16:00:00.000Z";
export const LEGACY_WECHAT_PRE_20261216_EFFECTIVE_LOSS_RATE = -0.005;

export function resolveUnlockedChannelEffectiveLossRate(
  channelCode,
  currentRate,
  occurredAt
) {
  const code = String(channelCode ?? "").trim().toLowerCase();
  const isWechat = code === "wechat" || code === "wechat_pay";
  if (isWechat && occurredAt) {
    const ts = Date.parse(occurredAt);
    const cutoff = Date.parse(WECHAT_RATE_45_EFFECTIVE_AT);
    if (Number.isFinite(ts) && Number.isFinite(cutoff) && ts < cutoff) {
      return LEGACY_WECHAT_PRE_20261216_EFFECTIVE_LOSS_RATE;
    }
  }
  return currentRate;
}
