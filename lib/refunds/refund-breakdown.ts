import {
  SUCCEEDED_REFUND_STATUSES,
  classifyRefundChannel,
  formatRefundReasonSummary,
  getRefundChannelLabel,
  getRefundReasonLabel,
  isSucceededRefundStatus,
  resolveRefundChannelDisplay,
  summarizeRefundBreakdown,
  summarizeRefundLedgerStats,
} from "./refund-breakdown.mjs";

export type RefundChannelBucket = "balance" | "alipay" | "wechat" | "other";
export type RefundDisplayChannelKey = "balance" | "alipay" | "wechat" | "usdt" | "other";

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
  usdtAmount?: number;
  usdtCount?: number;
  allRecordsCount?: number;
  succeededCount?: number;
  succeededAmount?: number;
  pendingCount?: number;
  pendingAmount?: number;
  processingCount?: number;
  processingAmount?: number;
  inFlightCount?: number;
  inFlightAmount?: number;
  failedCount?: number;
  rejectedCount?: number;
  cancelledCount?: number;
  failedOrRejectedCount?: number;
  closedNonSucceededCount?: number;
};

export {
  SUCCEEDED_REFUND_STATUSES,
  classifyRefundChannel,
  formatRefundReasonSummary,
  getRefundChannelLabel,
  getRefundReasonLabel,
  isSucceededRefundStatus,
  resolveRefundChannelDisplay,
  summarizeRefundBreakdown,
  summarizeRefundLedgerStats,
};
