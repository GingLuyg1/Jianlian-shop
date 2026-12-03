import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { isSyntheticGuestEmail, resolveGuestContactEmailsByUserIds, sanitizeAdminEmail } from "@/lib/admin/guest-email";
import { isValidRiskEventId, normalizeRiskError, number, requireRiskAdmin, text } from "@/lib/risk/admin-risk";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };
type ProfileLookup = { email: string | null; displayName: string | null };

const ACTIONS = new Set(["approve", "reject", "monitor", "release"]);

async function loadUserProfile(supabase: any, userId: string | null): Promise<ProfileLookup | null> {
  if (!userId) return null;
  try {
    const reader = getSupabaseServiceRoleClient() ?? supabase;
    const { data } = await reader
      .from("profiles")
      .select("id,email,display_name")
      .eq("id", userId)
      .maybeSingle();
    if (!data) return null;
    const rawEmail = text((data as Record<string, unknown>).email);
    let cleanEmail = sanitizeAdminEmail(rawEmail);
    if (!cleanEmail && isSyntheticGuestEmail(rawEmail)) {
      const resolved = await resolveGuestContactEmailsByUserIds(reader, [userId]);
      cleanEmail = resolved.get(userId) ?? null;
    }
    return {
      email: cleanEmail,
      displayName: text((data as Record<string, unknown>).display_name),
    };
  } catch {
    return null;
  }
}

export async function GET(_request: Request, context: RouteContext) {
  const admin = await requireRiskAdmin();
  if (!admin.ok) return admin.response;
  if (!isValidRiskEventId((await context.params).id)) {
    return NextResponse.json({ error: "风险事件编号格式无效。" }, { status: 400 });
  }

  try {
    const { data, error } = await admin.supabase
      .from("risk_events")
      .select("*,risk_reviews(*)")
      .eq("id", (await context.params).id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "风险事件不存在。" }, { status: 404 });
    const row = data as Record<string, unknown>;
    const profile = await loadUserProfile(admin.supabase, text(row.user_id));
    return NextResponse.json({ event: normalizeRiskDetail(row, profile) });
  } catch (error) {
    return NextResponse.json({ error: normalizeRiskError(error) }, { status: 503 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const admin = await requireRiskAdmin();
  if (!admin.ok) return admin.response;
  if (!isValidRiskEventId((await context.params).id)) {
    return NextResponse.json({ error: "风险事件编号格式无效。" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as { action?: string; reason?: string; confirmHighRisk?: boolean } | null;
  const action = String(body?.action ?? "").trim();
  const reason = String(body?.reason ?? "").trim();
  if (!ACTIONS.has(action)) return NextResponse.json({ error: "不支持的风险审核动作。" }, { status: 400 });
  if (!reason) return NextResponse.json({ error: "请填写审核原因。" }, { status: 400 });

  try {
    const beforeResult = await admin.supabase
      .from("risk_events")
      .select("*")
      .eq("id", (await context.params).id)
      .maybeSingle();
    if (beforeResult.error) throw beforeResult.error;
    const before = beforeResult.data as Record<string, unknown> | null;
    if (!before) return NextResponse.json({ error: "风险事件不存在。" }, { status: 404 });

    if (["high", "critical"].includes(String(before.risk_level)) && !body?.confirmHighRisk) {
      return NextResponse.json({ error: "高风险审核动作需要二次确认。" }, { status: 409 });
    }

    const nextStatus = actionToStatus(action);
    const now = new Date().toISOString();
    const { data: updated, error: updateError } = await admin.supabase
      .from("risk_events")
      .update({
        status: nextStatus,
        resolved_at: ["approved", "rejected", "resolved"].includes(nextStatus) ? now : null,
        updated_at: now,
      })
      .eq("id", (await context.params).id)
      .select("*")
      .single();
    if (updateError) throw updateError;

    const reviewInsert = await admin.supabase.from("risk_reviews").insert({
      risk_event_id: (await context.params).id,
      business_type: text(before.business_type),
      business_id: text(before.business_id),
      review_status: nextStatus,
      decision: action,
      reason,
      reviewed_by: admin.user.id,
      reviewed_at: now,
    });
    if (reviewInsert.error) throw reviewInsert.error;

    const audit = await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: `risk_${action}`,
      module: "system",
      targetType: "risk_event",
      targetId: (await context.params).id,
      targetLabel: text(before.rule_code),
      result: "success",
      beforeSummary: summarizeRisk(before),
      afterSummary: summarizeRisk(updated as Record<string, unknown>),
      metadata: { decision: action, reason },
    });
    if (!audit.ok) {
      return NextResponse.json({ error: "风险审核已保存，但审计日志写入失败，请联系技术处理。" }, { status: 500 });
    }

    const updatedRow = updated as Record<string, unknown>;
    const profile = await loadUserProfile(admin.supabase, text(updatedRow.user_id));
    return NextResponse.json({ ok: true, event: normalizeRiskDetail(updatedRow, profile) });
  } catch (error) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: `risk_${action || "unknown"}`,
      module: "system",
      targetType: "risk_event",
      targetId: (await context.params).id,
      result: "failed",
      errorMessage: normalizeRiskError(error),
    });
    return NextResponse.json({ error: normalizeRiskError(error, "风险审核操作失败。") }, { status: 400 });
  }
}

function actionToStatus(action: string) {
  if (action === "approve") return "approved";
  if (action === "reject") return "rejected";
  if (action === "release") return "resolved";
  return "monitoring";
}

function normalizeRiskDetail(row: Record<string, unknown>, profile: ProfileLookup | null = null) {
  const reviews = Array.isArray(row.risk_reviews) ? row.risk_reviews as Record<string, unknown>[] : [];
  return {
    id: text(row.id) ?? "",
    ruleCode: text(row.rule_code) ?? "",
    riskLevel: text(row.risk_level) ?? "low",
    riskScore: number(row.risk_score),
    recommendedAction: text(row.recommended_action) ?? "allow",
    businessType: text(row.business_type) ?? "",
    businessId: text(row.business_id),
    userId: text(row.user_id),
    userEmail: profile?.email ?? null,
    userDisplayName: profile?.displayName ?? null,
    requestId: text(row.request_id),
    sourceHash: text(row.source_hash)?.slice(0, 16) ?? null,
    summary: text(row.summary) ?? "无摘要",
    status: text(row.status) ?? "open",
    occurrences: number(row.occurrences || 1),
    firstSeenAt: text(row.first_seen_at),
    lastSeenAt: text(row.last_seen_at),
    expiresAt: text(row.expires_at),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
    resolvedAt: text(row.resolved_at),
    metadata: safeMetadata(row.metadata),
    reviews: reviews.map((review) => ({
      id: text(review.id) ?? "",
      status: text(review.review_status) ?? "",
      decision: text(review.decision) ?? "",
      reason: text(review.reason) ?? "",
      reviewedBy: text(review.reviewed_by),
      reviewedAt: text(review.reviewed_at),
    })),
  };
}

function summarizeRisk(row: Record<string, unknown>) {
  return {
    rule_code: text(row.rule_code),
    risk_level: text(row.risk_level),
    risk_score: number(row.risk_score),
    recommended_action: text(row.recommended_action),
    status: text(row.status),
    business_type: text(row.business_type),
    business_id: text(row.business_id),
  };
}

function safeMetadata(value: unknown, depth = 0): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || depth > 3) return {};
  const output: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (/password|token|secret|key|authorization|cookie|content|callback|payload/i.test(key)) continue;
    if (Array.isArray(raw)) {
      output[key] = raw.slice(0, 20).map((item) => {
        if (typeof item === "string") return item.slice(0, 160);
        if (item && typeof item === "object") return safeMetadata(item, depth + 1);
        return item;
      });
    } else if (raw && typeof raw === "object") {
      output[key] = safeMetadata(raw, depth + 1);
    } else {
      output[key] = typeof raw === "string" ? raw.slice(0, 160) : raw;
    }
  }
  return output;
}
