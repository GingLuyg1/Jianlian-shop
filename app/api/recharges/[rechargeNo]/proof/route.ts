import { randomUUID } from "crypto";
import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { checkRateLimit, checkRequestSize, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { containsActiveWebPayload } from "@/lib/tickets/media-validation.mjs";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
const MAX_FILES = 3;
const PROOF_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};
const ALLOWED_TYPES = new Set(Object.keys(PROOF_MIME_TO_EXT));

function detectProofMimeFromMagicBytes(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }
  return null;
}

function safeFileNameForMime(mime: string) {
  const extension = PROOF_MIME_TO_EXT[mime] ?? "";
  return `${Date.now()}-${randomUUID()}${extension}`;
}

async function getUserContext() {
  if (!hasSupabaseServerConfig()) return null;
  const supabase = getSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user || isGuestAuthUser(data.user)) return null;
  return { supabase, user: data.user };
}

export async function GET(_request: Request, props: { params: Promise<{ rechargeNo: string }> }) {
  const params = await props.params;
  const context = await getUserContext();
  if (!context) return NextResponse.json({ error: "请先登录后再查看充值凭证。" }, { status: 401 });
  const { data, error } = await context.supabase.from("account_recharges").select("id,recharge_no,proof_paths,status,submitted_at,transaction_reference,payment_time,payer_account_summary").eq("recharge_no", params.rechargeNo).eq("user_id", context.user.id).maybeSingle();
  if (error) return NextResponse.json({ error: "充值凭证读取失败，请稍后重试。" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "充值申请不存在。" }, { status: 404 });
  const service = getSupabaseServiceRoleClient();
  const paths = Array.isArray(data.proof_paths) ? data.proof_paths.filter((value): value is string => typeof value === "string") : [];
  const signedUrls = service ? await Promise.all(paths.map(async (path) => {
    const result = await service.storage.from("payment-proofs").createSignedUrl(path, 300);
    return result.data?.signedUrl ?? null;
  })) : [];
  return NextResponse.json({ rechargeNo: data.recharge_no, status: data.status, submittedAt: data.submitted_at, transactionReference: data.transaction_reference, paymentTime: data.payment_time, payerAccountSummary: data.payer_account_summary, proofs: signedUrls.filter(Boolean) });
}

export async function POST(request: Request, props: { params: Promise<{ rechargeNo: string }> }) {
  const sizeError = checkRequestSize(request, MAX_REQUEST_BYTES);
  if (sizeError) return sizeError;
  const params = await props.params;
  const context = await getUserContext();
  if (!context) return NextResponse.json({ error: "请先登录后再提交充值凭证。" }, { status: 401 });
  try {
    await assertUserBusinessAllowed(context.supabase, context.user.id, "create_recharge");
  } catch (guardError) {
    if (isAccountRestrictionError(guardError)) {
      return NextResponse.json({ error: guardError.message, code: guardError.code }, { status: guardError.status });
    }
    return NextResponse.json({ error: "账户状态校验失败，请稍后重试。" }, { status: 500 });
  }
  const rateLimit = checkRateLimit("media_upload", getUserRateLimitKey(context.user.id, `recharge_proof:${params.rechargeNo}`));
  if (!rateLimit.allowed) return rateLimit.response!;
  const { data: recharge, error: readError } = await context.supabase.from("account_recharges").select("id,recharge_no,user_id,status,proof_paths,review_mode,payable_amount,settlement_currency").eq("recharge_no", params.rechargeNo).eq("user_id", context.user.id).maybeSingle();
  if (readError) return NextResponse.json({ error: "充值申请读取失败，请稍后重试。" }, { status: 500 });
  if (!recharge) return NextResponse.json({ error: "充值申请不存在。" }, { status: 404 });
  if (recharge.settlement_currency === "USDT") {
    return NextResponse.json(
      { error: "USDT-BEP20 充值必须通过 TxHash 链上核验", code: "RECHARGE_BEP20_VERIFICATION_REQUIRED" },
      { status: 400 },
    );
  }
  if (!["pending", "waiting_payment", "submitted", "rejected"].includes(String(recharge.status))) return NextResponse.json({ error: "当前充值状态不允许提交凭证。" }, { status: 409 });
  if (recharge.review_mode !== "manual") return NextResponse.json({ error: "当前渠道不使用人工凭证审核。" }, { status: 400 });

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "凭证表单格式不正确。" }, { status: 400 });
  const files = form.getAll("files").filter((value): value is File => value instanceof File && value.size > 0);
  const existingPaths = Array.isArray(recharge.proof_paths) ? recharge.proof_paths.filter((value): value is string => typeof value === "string") : [];
  if (!files.length && !String(form.get("transactionReference") ?? "").trim()) return NextResponse.json({ error: "请上传支付凭证或填写交易流水号。" }, { status: 400 });
  if (files.length + existingPaths.length > MAX_FILES) return NextResponse.json({ error: "每个充值申请最多保存 3 个凭证文件。" }, { status: 400 });
  for (const file of files) {
    if (!ALLOWED_TYPES.has(file.type)) return NextResponse.json({ error: "仅支持 JPG、PNG、WEBP 或 PDF 凭证。" }, { status: 400 });
    if (file.size > MAX_FILE_SIZE) return NextResponse.json({ error: "单个凭证文件不能超过 5MB。" }, { status: 400 });
  }
  const paymentTimeValue = String(form.get("paymentTime") ?? "").trim();
  const paymentTime = paymentTimeValue ? new Date(paymentTimeValue) : null;
  if (paymentTime && Number.isNaN(paymentTime.getTime())) return NextResponse.json({ error: "付款时间格式不正确。" }, { status: 400 });
  const transactionReference = String(form.get("transactionReference") ?? "").trim().slice(0, 160);
  const paymentAmount = Number(form.get("paymentAmount"));
  if (!Number.isFinite(paymentAmount) || Math.round(paymentAmount * 1_000_000) !== Math.round(Number(recharge.payable_amount ?? 0) * 1_000_000)) return NextResponse.json({ error: "付款金额必须与充值应付金额一致。" }, { status: 400 });
  const payerAccountSummary = String(form.get("payerAccountSummary") ?? "").trim().slice(0, 120);
  const userNote = String(form.get("userNote") ?? "").trim().slice(0, 500);
  const service = getSupabaseServiceRoleClient();
  if (!service) return NextResponse.json({ error: "凭证存储服务暂不可用。" }, { status: 503 });

  const preparedFiles: Array<{ path: string; buffer: Buffer; mime: string }> = [];
  for (const file of files) {
    const buffer = Buffer.from(await file.arrayBuffer());
    const detectedMime = detectProofMimeFromMagicBytes(buffer);
    if (!detectedMime || !ALLOWED_TYPES.has(detectedMime)) {
      return NextResponse.json({ error: "凭证文件内容格式不受支持，请上传真实 JPG、PNG、WEBP 或 PDF 文件。" }, { status: 400 });
    }
    if (containsActiveWebPayload(buffer)) {
      return NextResponse.json({ error: "凭证文件包含不安全脚本内容，已拒绝上传。" }, { status: 400 });
    }
    preparedFiles.push({
      path: `${context.user.id}/recharges/${recharge.id}/${safeFileNameForMime(detectedMime)}`,
      buffer,
      mime: detectedMime,
    });
  }

  const uploaded: string[] = [];
  try {
    for (const item of preparedFiles) {
      const { error } = await service.storage.from("payment-proofs").upload(item.path, item.buffer, { contentType: item.mime, upsert: false });
      if (error) throw error;
      uploaded.push(item.path);
    }
    const now = new Date().toISOString();
    const { data, error } = await service.from("account_recharges").update({ status: "submitted", proof_paths: [...existingPaths, ...uploaded], payment_time: paymentTime?.toISOString() ?? null, transaction_reference: transactionReference || null, payer_account_summary: payerAccountSummary || null, user_note: userNote || null, submitted_at: now, rejected_at: null, review_reason: null }).eq("id", recharge.id).eq("user_id", context.user.id).in("status", ["pending", "waiting_payment", "submitted", "rejected"]).select("recharge_no,status,submitted_at").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("充值状态已变化，请刷新后重试。");
    await service.from("recharge_review_events").insert({ recharge_id: recharge.id, recharge_no: recharge.recharge_no, actor_user_id: context.user.id, actor_type: "user", action: "submit_proof", from_status: recharge.status, to_status: "submitted", request_id: request.headers.get("x-request-id") ?? randomUUID(), metadata: { proof_count: uploaded.length, has_transaction_reference: Boolean(transactionReference) } });
    return NextResponse.json(data);
  } catch (error) {
    if (uploaded.length) await service.storage.from("payment-proofs").remove(uploaded);
    const raw = error instanceof Error ? error.message : "";
    const safeMessage = raw === "充值状态已变化，请刷新后重试。" ? raw : "凭证提交失败，请稍后重试。";
    return NextResponse.json({ error: safeMessage }, { status: 409 });
  }
}
