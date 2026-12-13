import {
  SUCCEEDED_REFUND_STATUSES,
  classifyRefundChannel,
  getRefundChannelLabel,
  isSucceededRefundStatus,
  summarizeRefundBreakdown,
} from "./refund-breakdown.mjs";

export type RefundChannelBucket = "balance" | "alipay" | "wechat" | "other";

export type RefundBreakdownSummary = {
  totalAmount: number;
  totalCount: number;
  balanceAmount: number;
  balanceCount: number;
  externalAmount: number;
  externalCount: number;
  alipayAmount: number;
  alipayCount: number;
  wechatAmount: number;
  wechatCount: number;
  otherAmount: number;
  otherCount: number;
};

export {
  SUCCEEDED_REFUND_STATUSES,
  classifyRefundChannel,
  getRefundChannelLabel,
  isSucceededRefundStatus,
  summarizeRefundBreakdown,
};
