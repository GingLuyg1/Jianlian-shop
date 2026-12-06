import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { getServerSuperAdminContext } from "@/lib/auth/require-admin";
import {
  DEFAULT_FINANCE_CHANNEL_RULES,
  FINANCE_CHANNEL_ORDER,
  loadFinanceChannelFeeConfig,
  saveFinanceChannelFeeConfig,
  type ChannelFeeRule,
  type FinanceChannelCode,
} from "@/lib/finance/channel-fee-config";
import { enforceAdminWriteGuard } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

export async function GET() {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const service = getSupabaseServiceRoleClient() ?? admin.supabase;
  const config = await loadFinanceChannelFeeConfig(service, { forceRefresh: true });
  return NextResponse.json(
    {
      config,
      defaults: DEFAULT_FINANCE_CHANNEL_RULES,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return NextResponse.json({ error: admin.message }, { status: admin.status });
  }

  const guardError = enforceAdminWriteGuard(request, admin.user.id, "finance_fee_config", 32 * 1024);
  if (guardError) return guardError;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端财务配置权限不可用" }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || !body.channels || typeof body.channels !== "object") {
    return NextResponse.json({ error: "费率配置参数无效" }, { status: 400 });
  }

  const rawChannels = body.channels as Record<string, unknown>;
  const validatedChannels: Partial<Record<FinanceChannelCode, Partial<ChannelFeeRule>>> = {};

  for (const code of FINANCE_CHANNEL_ORDER) {
    const entry = rawChannels[code];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;

    const parseRateField = (key: string, allowNegative = false): number | undefined => {
      if (rec[key] === undefined || rec[key] === null || rec[key] === "") return undefined;
      const n = Number(rec[key]);
      const minRate = allowNegative ? -0.5 : 0;
      if (!Number.isFinite(n) || n < minRate || n > 0.5) {
        throw new Error(
          allowNegative
            ? `渠道 ${code} 的费率字段 ${key} 无效（必须在 -50% ~ 50% 之间）`
            : `渠道 ${code} 的费率字段 ${key} 无效（必须在 0% ~ 50% 之间）`
        );
      }
      return Number(n.toFixed(6));
    };

    try {
      validatedChannels[code] = {
        gatewayRate: parseRateField("gatewayRate"),
        invoiceRate: parseRateField("invoiceRate"),
        withdrawalRate: parseRateField("withdrawalRate"),
        buyerRate: parseRateField("buyerRate"),
        merchantSubsidyRate: parseRateField("merchantSubsidyRate"),
        effectiveLossRate: parseRateField("effectiveLossRate", true),
        note: typeof rec.note === "string" ? rec.note.trim().slice(0, 160) : undefined,
      };
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "费率数值超出有效范围" },
        { status: 400 }
      );
    }
  }

  try {
    const before = await loadFinanceChannelFeeConfig(service, { forceRefresh: true });
    const nextConfig = await saveFinanceChannelFeeConfig(service, {
      channels: validatedChannels,
      note: typeof body.note === "string" ? body.note : null,
      updatedBy: admin.user.email ?? admin.user.id,
      updatedByUserId: admin.user.id,
    });

    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "update_finance_channel_fee_config",
      module: "payments",
      targetType: "site_settings",
      targetId: "finance_channel_fee_config_v1",
      targetLabel: `费率配置 v${nextConfig.version}`,
      result: "success",
      beforeSummary: {
        version: before.version,
        alipay: before.channels.alipay.effectiveLossRate,
        alipay_invoice: before.channels.alipay_invoice.effectiveLossRate,
        wechat: before.channels.wechat.effectiveLossRate,
      },
      afterSummary: {
        version: nextConfig.version,
        alipay: nextConfig.channels.alipay.effectiveLossRate,
        alipay_invoice: nextConfig.channels.alipay_invoice.effectiveLossRate,
        wechat: nextConfig.channels.wechat.effectiveLossRate,
      },
    });

    return NextResponse.json({
      ok: true,
      config: nextConfig,
      message: `已保存为第 v${nextConfig.version} 版生效费率，仅对后续新单生效，历史已支付订单费率已永久锁定不变。`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存费率配置失败" },
      { status: 500 }
    );
  }
}
