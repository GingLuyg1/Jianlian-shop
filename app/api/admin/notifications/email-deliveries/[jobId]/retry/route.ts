import { NextRequest, NextResponse } from "next/server";

import { getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { auditEmailAdminAction, processEmailDeliveryJob, summarizeEmailError } from "@/lib/email/jobs";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";

function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export async function POST(request: NextRequest, props: { params: Promise<{ jobId: string }> }) {
  const params = await props.params;
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) return json({ error: admin.message }, { status: admin.status });
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "email_delivery_retry"));
  if (!limit.allowed) return limit.response!;

  const service = getSupabaseServiceRoleClient();
  if (!service) return json({ error: "后台服务未配置：缺少 SUPABASE_SERVICE_ROLE_KEY。" }, { status: 503 });
  const loaded = await service
    .from("email_delivery_jobs")
    .select("id,status,template_code,business_no,attempts,max_attempts")
    .eq("id", params.jobId)
    .maybeSingle();
  if (loaded.error) return json({ error: summarizeEmailError(loaded.error) }, { status: 500 });
  if (!loaded.data) return json({ error: "邮件任务不存在。" }, { status: 404 });
  if (loaded.data.status === "sent") return json({ error: "已发送任务不能重试。" }, { status: 400 });
  if (loaded.data.status === "cancelled") return json({ error: "已取消任务不能重试。" }, { status: 400 });

  const currentAttempts = Number(loaded.data.attempts ?? 0);
  const currentMaxAttempts = Number(loaded.data.max_attempts ?? 5);
  if (currentAttempts >= currentMaxAttempts) {
    const bump = await service
      .from("email_delivery_jobs")
      .update({
        max_attempts: currentAttempts + 1,
        status: "retrying",
        next_retry_at: null,
        locked_at: null,
        locked_by: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.jobId)
      .neq("status", "sent");
    if (bump.error) return json({ error: summarizeEmailError(bump.error) }, { status: 500 });
  }

  const result = await processEmailDeliveryJob(params.jobId, "admin_retry");
  await auditEmailAdminAction({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "email_delivery_retry",
    targetId: params.jobId,
    targetLabel: `${loaded.data.template_code}:${loaded.data.business_no ?? ""}`,
    result: result.ok ? "success" : "failed",
    afterSummary: result.ok ? { status: result.job?.status } : null,
    errorMessage: result.ok ? null : result.error,
  });
  if (!result.ok) return json({ error: result.error ?? "邮件重试失败。" }, { status: 500 });
  return json({ job: result.job });
}
