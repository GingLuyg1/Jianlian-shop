import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  evaluateBuyerOpenIdAnomaly,
  evaluateSameIpRegistrationBurst,
  extractBuyerFingerprint,
  shouldAlertWatchedAccountFiatActivity,
} from "@/lib/risk/precision-fraud-monitor.mjs";
import { recordRiskEvent } from "@/lib/risk/risk-service";
import { notifyPaymentSecurityAlert } from "@/lib/security/payment-security-alert";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const SAME_IP_ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const WATCHED_ALERT_COOLDOWN_MS = 10 * 60 * 1000;
const BUYER_ALERT_COOLDOWN_MS = 30 * 60 * 1000;

function readObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function maskEmailSafe(email: string | null | undefined): string {
  const clean = typeof email === "string" ? email.trim() : "";
  if (!clean) return "未知";
  return clean;
}

/**
 * Extracts payer OpenID fingerprint (SHA-256 hash + masked tail only), merges it
 * into `payment_sessions.metadata`, checks 30-day multi-buyer / cross-account
 * anomalies, and sends non-blocking Telegram alerts + `risk_events` trail.
 */
export async function persistBuyerFingerprintAndCheckAnomalyBestEffort(
  service: SupabaseClient,
  input: {
    session: Record<string, unknown>;
    rawPayload: unknown;
    amountCny: number | string | null | undefined;
    channelCode: string;
  }
): Promise<void> {
  try {
    const fingerprint = extractBuyerFingerprint(input.rawPayload);
    if (!fingerprint) return;

    const sessionId = typeof input.session.id === "string" ? input.session.id.trim() : "";
    const sessionNo = typeof input.session.session_no === "string" ? input.session.session_no.trim() : "";
    const businessNo = typeof input.session.business_no === "string" ? input.session.business_no.trim() : sessionNo;
    const userId = typeof input.session.user_id === "string" ? input.session.user_id.trim() : "";
    if (!sessionId || !userId) return;

    // 1. Read latest metadata before merging hashed + masked buyer fingerprint
    // so concurrent fields written by completePayment are never overwritten.
    const { data: latestSession } = await service
      .from("payment_sessions")
      .select("metadata")
      .eq("id", sessionId)
      .maybeSingle();
    const existingMeta = readObject(latestSession?.metadata ?? input.session.metadata);
    const nextMeta = {
      ...existingMeta,
      buyer_hash: fingerprint.buyerHash,
      buyer_mask: fingerprint.buyerMask,
      buyer_channel: input.channelCode,
    };
    await service
      .from("payment_sessions")
      .update({ metadata: nextMeta })
      .eq("id", sessionId);

    // 2. Query 30-day paid fiat sessions for this user OR this buyer hash
    const since30dIso = new Date(Date.now() - THIRTY_DAYS_MS).toISOString();
    const [userSessionsRes, buyerSessionsRes, profileRes] = await Promise.all([
      service
        .from("payment_sessions")
        .select("id,user_id,metadata,status,channel_code")
        .eq("user_id", userId)
        .eq("status", "paid")
        .in("channel_code", ["wechat", "alipay"])
        .gte("created_at", since30dIso)
        .limit(100),
      service
        .from("payment_sessions")
        .select("id,user_id,metadata,status,channel_code")
        .eq("metadata->>buyer_hash", fingerprint.buyerHash)
        .eq("status", "paid")
        .in("channel_code", ["wechat", "alipay"])
        .gte("created_at", since30dIso)
        .limit(100),
      service
        .from("profiles")
        .select("id,email,risk_status")
        .eq("id", userId)
        .maybeSingle(),
    ]);

    const currentUserEmail =
      typeof profileRes.data?.email === "string" ? profileRes.data.email : null;

    const mergedById = new Map<string, Record<string, unknown>>();
    for (const row of [
      ...(Array.isArray(userSessionsRes.data) ? userSessionsRes.data : []),
      ...(Array.isArray(buyerSessionsRes.data) ? buyerSessionsRes.data : []),
    ]) {
      if (row && typeof row.id === "string") {
        mergedById.set(row.id, row as Record<string, unknown>);
      }
    }

    const otherUserIds = Array.from(
      new Set(
        Array.from(mergedById.values())
          .map((row) => (typeof row.user_id === "string" ? row.user_id.trim() : ""))
          .filter((id) => id && id !== userId)
      )
    );

    const emailByUserId = new Map<string, string>();
    if (currentUserEmail) emailByUserId.set(userId, currentUserEmail);
    if (otherUserIds.length > 0) {
      const otherProfilesRes = await service
        .from("profiles")
        .select("id,email")
        .in("id", otherUserIds);
      for (const p of Array.isArray(otherProfilesRes.data) ? otherProfilesRes.data : []) {
        if (p && typeof p.id === "string" && typeof p.email === "string") {
          emailByUserId.set(p.id, p.email);
        }
      }
    }

    const historyRecords = Array.from(mergedById.values()).map((row) => {
      const rowUid = typeof row.user_id === "string" ? row.user_id.trim() : "";
      const rowMeta = readObject(row.metadata);
      return {
        userId: rowUid,
        userEmail: emailByUserId.get(rowUid) ?? null,
        buyerHash: typeof rowMeta.buyer_hash === "string" ? rowMeta.buyer_hash : null,
        buyerMask: typeof rowMeta.buyer_mask === "string" ? rowMeta.buyer_mask : null,
      };
    });

    const { alerts } = evaluateBuyerOpenIdAnomaly({
      currentUserId: userId,
      currentUserEmail,
      currentAmountCny: input.amountCny,
      currentBuyerHash: fingerprint.buyerHash,
      currentBuyerMask: fingerprint.buyerMask,
      historyRecords,
    });

    if (alerts.length === 0) return;

    for (const alert of alerts) {
      if (alert.type === "PROXY_PAY_MULTI_BUYER") {
        await notifyPaymentSecurityAlert({
          type: "PROXY_PAY_MULTI_BUYER",
          dedupeKey: `${userId}:${fingerprint.buyerHash.slice(0, 12)}`,
          severity: "critical",
          cooldownMs: BUYER_ALERT_COOLDOWN_MS,
          title: "疑似代付/转码：单账号出现多个付款人 OpenID",
          summary: "该账号 30 天内已使用多个不同微信/支付宝付款人支付，且本次金额 ≥ ¥100，请关注商户通道投诉风险。",
          businessId: businessNo || sessionNo,
          details: {
            用户邮箱: maskEmailSafe(currentUserEmail),
            业务单号: businessNo || sessionNo,
            支付通道: input.channelCode,
            本次金额: `¥${alert.amountCny}`,
            付款人数: `${alert.distinctBuyerCount} 人`,
            付款人摘要: alert.buyerMasks.join(" / "),
          },
          actionHint: "本告警为纯监测不阻断正常付款；如核实为代付/转码，请在后台对该账号勾选「禁止法币下单 / 充值」。",
        });

        await recordRiskEvent(service, {
          risk_level: "high",
          risk_score: 75,
          recommended_action: "allow_with_monitoring",
          matched_rules: [
            {
              rule_code: "PROXY_PAY_MULTI_BUYER",
              weight: 75,
              window_seconds: 2592000,
              threshold: 2,
              summary: `30天内同一账号出现 ${alert.distinctBuyerCount} 个不同付款人 OpenID，本次金额 ¥${alert.amountCny}`,
            },
          ],
          review_required: false,
          expires_at: null,
          request_id: sessionNo || businessNo || userId,
          business_type: "payment",
          business_id: businessNo || sessionNo || null,
          user_id: userId,
          source_hash: null,
          summary: `单账号 30 天内出现 ${alert.distinctBuyerCount} 个不同付款人 OpenID（${alert.buyerMasks.join(", ")}），本次 ¥${alert.amountCny}`,
          metadata: {
            buyer_masks: alert.buyerMasks,
            distinct_buyer_count: alert.distinctBuyerCount,
            channel_code: input.channelCode,
            amount_cny: alert.amountCny,
          },
        }).catch(() => undefined);
      } else if (alert.type === "CROSS_ACCOUNT_SAME_BUYER") {
        const linkedEmails = alert.userIds
          .map((id) => emailByUserId.get(id) ?? id.slice(0, 8))
          .join(" / ");
        await notifyPaymentSecurityAlert({
          type: "CROSS_ACCOUNT_SAME_BUYER",
          dedupeKey: `${fingerprint.buyerHash.slice(0, 12)}:${alert.userIds.slice().sort().join(",")}`,
          severity: "warning",
          cooldownMs: BUYER_ALERT_COOLDOWN_MS,
          title: "同付款人跨账号支付告警",
          summary: "同一个微信/支付宝付款人 OpenID 在多个非游客账号完成了支付，可能存在一机多号拆分下单行为。",
          businessId: businessNo || sessionNo,
          details: {
            付款人摘要: alert.buyerMask,
            关联账号数: `${alert.distinctUserCount} 个`,
            关联账号: linkedEmails,
            最新单号: businessNo || sessionNo,
            支付通道: input.channelCode,
          },
          actionHint: "本告警仅监测不阻断；请核查是否为同一真实老客多号，若涉代付或套现请标为 watch / 禁用法币。",
        });

        await recordRiskEvent(service, {
          risk_level: "medium",
          risk_score: 55,
          recommended_action: "allow_with_monitoring",
          matched_rules: [
            {
              rule_code: "CROSS_ACCOUNT_SAME_BUYER",
              weight: 55,
              window_seconds: 2592000,
              threshold: 2,
              summary: `同一付款人 ${alert.buyerMask} 跨 ${alert.distinctUserCount} 个非游客账号付款`,
            },
          ],
          review_required: false,
          expires_at: null,
          request_id: sessionNo || businessNo || userId,
          business_type: "payment",
          business_id: businessNo || sessionNo || null,
          user_id: userId,
          source_hash: null,
          summary: `同付款人 ${alert.buyerMask} 跨 ${alert.distinctUserCount} 个账号付款（${linkedEmails}）`,
          metadata: {
            buyer_mask: alert.buyerMask,
            linked_user_ids: alert.userIds,
            channel_code: input.channelCode,
          },
        }).catch(() => undefined);
      }
    }
  } catch (err) {
    console.warn(
      "[PrecisionFraudAlert] buyer fingerprint check skipped:",
      err instanceof Error ? err.message : String(err)
    );
  }
}

/**
 * Checks whether >= 3 non-guest, non-admin accounts were registered from the
 * same IP within 24 hours and sends a non-blocking Telegram warning.
 */
export async function checkAndAlertSameIpRegistrationBurstBestEffort(
  service: SupabaseClient,
  input: {
    userId: string;
    email: string;
    clientIp: string | null;
  }
): Promise<void> {
  try {
    const clientIp = typeof input.clientIp === "string" ? input.clientIp.trim() : "";
    if (!clientIp || clientIp === "unknown") return;

    const since24hIso = new Date(Date.now() - TWENTY_FOUR_HOURS_MS).toISOString();
    const { data, error } = await service
      .from("profiles")
      .select("id,email,role,created_at")
      .eq("registration_ip", clientIp)
      .gte("created_at", since24hIso)
      .limit(30);

    if (error || !Array.isArray(data)) return;

    const verdict = evaluateSameIpRegistrationBurst({
      clientIp,
      accountsLast24h: data as Array<{
        id?: string | null;
        email?: string | null;
        role?: string | null;
        created_at?: string | null;
      }>,
    });

    if (!verdict.triggered) return;

    await notifyPaymentSecurityAlert({
      type: "SAME_IP_REGISTER_BURST",
      dedupeKey: clientIp,
      severity: "warning",
      cooldownMs: SAME_IP_ALERT_COOLDOWN_MS,
      title: `同 IP 24 小时批量注册告警（${verdict.count} 个账号）`,
      summary: "检测到同一 IP 在 24 小时内连续注册多个非游客账号，请关注是否存在小号轮换下单或代付转码风险。",
      businessId: input.userId,
      details: {
        来源IP: clientIp,
        "24h注册数": `${verdict.count} 个`,
        最新邮箱: input.email,
        涉及邮箱: verdict.accounts
          .slice(0, 6)
          .map((a) => a.email)
          .filter(Boolean)
          .join(" / "),
      },
      actionHint: "本告警不拦截注册；如确认系异常小号群，请在后台标为 watch 或直接禁用法币下单与充值。",
    });
  } catch (err) {
    console.warn(
      "[PrecisionFraudAlert] same-ip burst check skipped:",
      err instanceof Error ? err.message : String(err)
    );
  }
}

/**
 * Alerts Telegram in real time whenever a watched/high_risk/restricted or
 * fiat-blocked account attempts a fiat order or recharge.
 */
export async function notifyWatchedAccountFiatActivityBestEffort(input: {
  userId: string;
  email?: string | null;
  riskStatus?: string | null;
  blockFiatOrder?: boolean;
  blockFiatRecharge?: boolean;
  actionType: "order" | "recharge";
  blocked: boolean;
  businessNo?: string | null;
  amountCny?: number | string | null;
  channelCode?: string | null;
  clientIp?: string | null;
}): Promise<void> {
  try {
    const shouldAlert = shouldAlertWatchedAccountFiatActivity({
      riskStatus: input.riskStatus,
      blockFiatOrder: input.blockFiatOrder,
      blockFiatRecharge: input.blockFiatRecharge,
      actionType: input.actionType,
    });
    if (!shouldAlert) return;

    const actionLabel = input.actionType === "order" ? "法币下单" : "法币充值";
    const statusLabel = input.blocked ? "已被拦截" : "已放行创建（请盯防）";
    await notifyPaymentSecurityAlert({
      type: "WATCHED_ACCOUNT_FIAT_ACTIVITY",
      dedupeKey: `${input.userId}:${input.actionType}:${input.blocked ? "blocked" : "allowed"}`,
      severity: input.blocked ? "warning" : "critical",
      cooldownMs: WATCHED_ALERT_COOLDOWN_MS,
      title: `受控账号发起${actionLabel}（${statusLabel}）`,
      summary: input.blocked
        ? `已标风险或禁用法币的账号尝试发起${actionLabel}，系统已自动拦截返回 403。`
        : `处于观察/高风险状态的账号刚发起了一笔${actionLabel}，请及时关注是否涉代付或异常付款人。`,
      businessId: input.businessNo ?? input.userId,
      details: {
        用户邮箱: maskEmailSafe(input.email),
        风险状态: input.riskStatus || "normal",
        动作: actionLabel,
        处理结果: statusLabel,
        单号: input.businessNo || "拦截前未生成",
        金额: input.amountCny != null ? `¥${input.amountCny}` : undefined,
        渠道: input.channelCode || undefined,
        来源IP: input.clientIp || undefined,
      },
      actionHint: input.blocked
        ? "系统已自动拦截该笔法币请求，无需人工操作；若客户误伤联系客服后再评估解封。"
        : "请在后台核查该笔订单/充值来源；如有代付嫌疑可立即勾选「禁止法币下单 / 充值」。",
    });
  } catch (err) {
    console.warn(
      "[PrecisionFraudAlert] watched account alert skipped:",
      err instanceof Error ? err.message : String(err)
    );
  }
}
