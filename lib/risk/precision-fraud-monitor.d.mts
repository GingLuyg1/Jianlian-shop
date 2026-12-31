export const PROXY_PAY_MIN_AMOUNT_CNY: number;
export const MULTI_BUYER_DISTINCT_THRESHOLD: number;
export const CROSS_ACCOUNT_BUYER_THRESHOLD: number;
export const SAME_IP_REGISTER_BURST_THRESHOLD: number;
export const WATCHED_RISK_STATUSES: Set<string>;

export type BuyerFingerprint = {
  buyerHash: string;
  buyerMask: string;
};

export type BuyerHistoryRecord = {
  userId?: string | null;
  userEmail?: string | null;
  isGuest?: boolean;
  buyerHash?: string | null;
  buyerMask?: string | null;
};

export type BuyerOpenIdAlert =
  | {
      type: "PROXY_PAY_MULTI_BUYER";
      distinctBuyerCount: number;
      buyerMasks: string[];
      amountCny: number;
    }
  | {
      type: "CROSS_ACCOUNT_SAME_BUYER";
      distinctUserCount: number;
      userIds: string[];
      buyerMask: string;
    };

export function extractBuyerFingerprint(rawPayload: unknown): BuyerFingerprint | null;

export function evaluateBuyerOpenIdAnomaly(input: {
  currentUserId: string;
  currentUserEmail?: string | null;
  isCurrentGuest?: boolean;
  currentAmountCny?: number | string | null;
  currentBuyerHash: string;
  currentBuyerMask?: string | null;
  historyRecords?: BuyerHistoryRecord[];
}): { alerts: BuyerOpenIdAlert[] };

export function evaluateSameIpRegistrationBurst(input: {
  clientIp?: string | null;
  accountsLast24h?: Array<{
    id?: string | null;
    email?: string | null;
    role?: string | null;
    created_at?: string | null;
    createdAt?: string | null;
  }>;
}): {
  triggered: boolean;
  count: number;
  accounts: Array<{ id: string; email: string; createdAt: string | null }>;
};

export function shouldAlertWatchedAccountFiatActivity(input: {
  riskStatus?: string | null;
  blockFiatOrder?: boolean;
  blockFiatRecharge?: boolean;
  actionType?: "order" | "recharge";
}): boolean;
