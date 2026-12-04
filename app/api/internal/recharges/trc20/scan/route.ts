import { NextResponse } from "next/server";

import {
  assertRechargeTrc20ScannerAuthorized,
  RechargeTrc20ScannerError,
  scanRechargeTrc20Transfers,
} from "@/lib/recharges/trc20-recharge-scanner";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

async function authorize(request: Request) {
  const preAuthLimit = checkRateLimit(
    "internal_task_ip",
    `internal:recharge_trc20_scan:${getRequestSourceKey(request)}`
  );
  if (!preAuthLimit.allowed) return preAuthLimit.response!;

  const auth = assertRechargeTrc20ScannerAuthorized(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const rateLimit = checkRateLimit("internal_task", "internal:recharge_trc20_scan");
  if (!rateLimit.allowed) return rateLimit.response!;
  return null;
}

export async function GET(request: Request) {
  const denied = await authorize(request);
  if (denied) return denied;

  try {
    const result = await scanRechargeTrc20Transfers({ dryRun: true });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  const denied = await authorize(request);
  if (denied) return denied;

  try {
    const result = await scanRechargeTrc20Transfers({ dryRun: false });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return failure(error);
  }
}

function failure(error: unknown) {
  const known = error instanceof RechargeTrc20ScannerError;
  if (!known) console.error("[RechargeTrc20Scanner] unexpected failure");
  return NextResponse.json(
    {
      success: false,
      code: known ? error.code : "RECHARGE_TRC20_SCANNER_FAILED",
      error: known ? error.message : "TRC20 充值链上扫描失败",
    },
    { status: known ? error.status : 503 }
  );
}
