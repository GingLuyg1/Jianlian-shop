export const TRUST_TIER_QUALIFYING_MIN_ORDER_CNY: 20;
export const TRUST_NEW_ACCOUNT_AGE_HOURS: 24;
export const TRUST_L0_NEW_OR_GUEST_LIMIT_CNY: 300;
export const TRUST_L0_REGISTERED_LIMIT_CNY: 500;
export const TRUST_L1_MIN_ORDERS: 3;
export const TRUST_L1_MIN_SPEND_CNY: 200;
export const TRUST_L1_LIMIT_CNY: 800;
export const TRUST_L2_MIN_ORDERS: 5;
export const TRUST_L2_MIN_SPEND_CNY: 600;
export const TRUST_L2_LIMIT_CNY: 1000;
export const TRUST_ADMIN_CUSTOM_MIN_CNY: 10;
export const TRUST_ADMIN_CUSTOM_MAX_CNY: 2000;
export const TRUST_TIER_PRESET_LIMITS: readonly number[];
export const USER_PAYMENT_RISK_OVERRIDES_SETTING_KEY: "user_payment_risk_overrides_v1";

export type CustomerTrustOverrideRecord = {
  bypassNewAccountRisk: boolean;
  blockFiatRecharge: boolean;
  blockFiatOrder: boolean;
  customSingleLimitCny: number | null;
  note: string;
  updatedAt: string | null;
  updatedByEmail: string | null;
  updatedById: string | null;
};

export type CustomerTrustSignals = {
  userId?: string | null;
  isGuest?: boolean;
  isWhitelistedAdmin?: boolean;
  qualifyingOrderCount?: number;
  cumulativePaidCny?: number;
  paidRechargeCount?: number;
  paidRechargeCny?: number;
  accountAgeHours?: number | null;
  riskStatus?: string | null;
  recentRefundCount30d?: number;
  recentHighRiskCount7d?: number;
};

export type ComputedCustomerTrustProfile = {
  tierCode: string;
  tierLabel: string;
  singleLimitCny: number;
  hourlyLimitCny: number;
  weeklyLimitCny: number;
  newAccount24hLimitCny: number | null;
  isGuest: boolean;
  isNewAccount: boolean;
  newAccountRestricted: boolean;
  bypassNewAccountRisk: boolean;
  blockFiatRecharge: boolean;
  blockFiatOrder: boolean;
  customSingleLimitCny: number | null;
  qualifyingOrderCount: number;
  cumulativePaidCny: number;
  paidRechargeCount: number;
  paidRechargeCny: number;
  accountAgeHours: number | null;
  riskStatus: string;
  recentRefundCount30d: number;
  recentHighRiskCount7d: number;
  downgradedReason: string | null;
  nextTierHint: string;
  override: CustomerTrustOverrideRecord;
};

export type PublicPaymentLimitProfile = {
  tierCode: string;
  tierLabel: string;
  singleLimitCny: number;
  isGuest: boolean;
  isNewAccount: boolean;
  newAccountRestricted: boolean;
  bypassNewAccountRisk: boolean;
  blockFiatRecharge: boolean;
  blockFiatOrder: boolean;
  qualifyingOrderCount: number;
  cumulativePaidCny: number;
  nextTierHint: string;
};

export function normalizeUserPaymentRiskOverride(raw: unknown): CustomerTrustOverrideRecord | null;
export function computeCustomerTrustProfile(
  signals?: CustomerTrustSignals,
  rawOverride?: Partial<CustomerTrustOverrideRecord> | null
): ComputedCustomerTrustProfile;
export function toPublicPaymentLimitProfile(profile: ComputedCustomerTrustProfile): PublicPaymentLimitProfile;
