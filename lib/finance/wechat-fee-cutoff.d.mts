export declare const WECHAT_RATE_45_EFFECTIVE_AT: string;
export declare const LEGACY_WECHAT_PRE_20261216_EFFECTIVE_LOSS_RATE: number;
export declare function resolveUnlockedChannelEffectiveLossRate(
  channelCode: string | null | undefined,
  currentRate: number,
  occurredAt?: string | null
): number;
