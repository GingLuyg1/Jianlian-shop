import { NextResponse } from 'next/server';
import { open } from 'node:fs/promises';
import { requireApiAdmin, requireApiSuperAdmin } from '@/lib/admin/api-auth';
import { getSupabaseServiceRoleClient } from '@/lib/supabase/service-role';
import { OperationsReadError, readOperationsList, safeWorkerState } from '@/lib/admin/operations-readonly.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
async function readSmallJson(path: string) {
  let file;
  try {
    file = await open(path, 'r');
    const info = await file.stat();
    if (!info.isFile() || info.size > 65536) return null;
    const buffer = Buffer.alloc(65537);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead > 65536) return null;
    return JSON.parse(buffer.subarray(0, bytesRead).toString('utf8'));
  } catch { return null; } finally { await file?.close(); }
}
export type WorkerTaskSummary = {
  id: string;
  name: string;
  schedule: string;
  source: 'heartbeat' | 'database';
  status: 'healthy' | 'warning' | 'unknown';
  backlogCount: number | null;
  errorCount: number | null;
  lastActivityAt: string | null;
  summary: string;
};

async function safeCount(
  fn: () => Promise<{ count: number | null; error: unknown }>
): Promise<number | null> {
  try {
    const res = await fn();
    if (res.error) return null;
    return typeof res.count === 'number' ? res.count : null;
  } catch {
    return null;
  }
}

async function safeLatestTimestamp(
  fn: () => Promise<{ data: unknown[] | null; error: unknown }>,
  column: string
): Promise<string | null> {
  try {
    const res = await fn();
    if (res.error || !Array.isArray(res.data) || res.data.length === 0) return null;
    const row = res.data[0] as Record<string, unknown>;
    const val = row[column];
    return typeof val === 'string' ? val : null;
  } catch {
    return null;
  }
}

async function loadWorkersSummary(
  service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  snpayWorker: Record<string, unknown>
): Promise<WorkerTaskSummary[]> {
  const nowIso = new Date().toISOString();
  const [
    emailPending,
    emailFailed,
    emailLastSent,
    supplierPending,
    supplierFailed,
    supplierLastTry,
    tempPhonePending,
    referralDue,
    overdueOrders,
    reconcileLastRun,
    activeChainSessions,
  ] = await Promise.all([
    safeCount(async () => service.from('email_delivery_jobs').select('id', { count: 'exact', head: true }).in('status', ['pending', 'retrying', 'processing'])),
    safeCount(async () => service.from('email_delivery_jobs').select('id', { count: 'exact', head: true }).eq('status', 'failed')),
    safeLatestTimestamp(async () => service.from('email_delivery_jobs').select('sent_at').eq('status', 'sent').order('sent_at', { ascending: false }).limit(1), 'sent_at'),
    safeCount(async () => service.from('supplier_fulfillment_requests').select('id', { count: 'exact', head: true }).in('status', ['PENDING', 'PURCHASING', 'UNCERTAIN', 'RECONCILIATION', 'NEEDS_INPUT'])),
    safeCount(async () => service.from('supplier_fulfillment_requests').select('id', { count: 'exact', head: true }).eq('status', 'FAILED')),
    safeLatestTimestamp(async () => service.from('supplier_fulfillment_requests').select('updated_at').order('updated_at', { ascending: false }).limit(1), 'updated_at'),
    safeCount(async () => service.from('temp_phone_activations').select('id', { count: 'exact', head: true }).eq('status', 'pending').lt('expires_at', nowIso)),
    safeCount(async () => service.from('referral_commissions').select('id', { count: 'exact', head: true }).eq('status', 'pending').lte('available_at', nowIso)),
    safeCount(async () => service.from('orders').select('id', { count: 'exact', head: true }).eq('payment_status', 'unpaid').eq('status', 'pending_payment').lt('payment_expires_at', nowIso)),
    safeLatestTimestamp(async () => service.from('payment_reconciliation_runs').select('created_at').order('created_at', { ascending: false }).limit(1), 'created_at'),
    safeCount(async () => service.from('chain_payment_sessions').select('id', { count: 'exact', head: true }).in('status', ['waiting_payment', 'submitted', 'confirming', 'verified', 'completing'])),
  ]);

  const snpayHealthy =
    snpayWorker.timer_active === true &&
    snpayWorker.heartbeat_stale === false &&
    snpayWorker.heartbeat_status === 'ok';
  const snpayStatus: WorkerTaskSummary['status'] = snpayHealthy
    ? 'healthy'
    : snpayWorker.heartbeat_status === 'unknown' || snpayWorker.timer_active == null
      ? 'unknown'
      : 'warning';

  return [
    {
      id: 'snpay-reconciliation',
      name: 'SNPay 支付对账',
      schedule: '每 60 秒',
      source: 'heartbeat',
      status: snpayStatus,
      backlogCount: null,
      errorCount: typeof snpayWorker.error_count === 'number' ? snpayWorker.error_count : null,
      lastActivityAt: (typeof snpayWorker.heartbeat_finished_at === 'string' ? snpayWorker.heartbeat_finished_at : null) || reconcileLastRun,
      summary: snpayHealthy ? '宿主机心跳新鲜，运行正常' : '请核查下方宿主机心跳详情',
    },
    {
      id: 'email-delivery-worker',
      name: '邮件发送队列',
      schedule: '每 1 分钟',
      source: 'database',
      status: (emailFailed ?? 0) > 0 || (emailPending ?? 0) > 20 ? 'warning' : emailPending === null ? 'unknown' : 'healthy',
      backlogCount: emailPending,
      errorCount: emailFailed,
      lastActivityAt: emailLastSent,
      summary: `待发送/重试 ${emailPending ?? '—'} · 失败 ${emailFailed ?? '—'}`,
    },
    {
      id: 'supplier-reconciliation',
      name: '供应商履约对账',
      schedule: '每 5 分钟',
      source: 'database',
      status: (supplierFailed ?? 0) > 0 || (supplierPending ?? 0) > 20 ? 'warning' : supplierPending === null ? 'unknown' : 'healthy',
      backlogCount: supplierPending,
      errorCount: supplierFailed,
      lastActivityAt: supplierLastTry,
      summary: `待处理/重试 ${supplierPending ?? '—'} · 失败 ${supplierFailed ?? '—'}`,
    },
    {
      id: 'temp-phone-reconcile',
      name: '全球接码超时对账',
      schedule: '每 2 分钟',
      source: 'database',
      status: (tempPhonePending ?? 0) > 5 ? 'warning' : tempPhonePending === null ? 'unknown' : 'healthy',
      backlogCount: tempPhonePending,
      errorCount: null,
      lastActivityAt: null,
      summary: `已超时待核验 ${tempPhonePending ?? '—'}`,
    },
    {
      id: 'referral-commission-mature',
      name: '返佣 72h 到期成熟',
      schedule: '每 15 分钟（推荐）',
      source: 'database',
      status: (referralDue ?? 0) > 0 ? 'warning' : referralDue === null ? 'unknown' : 'healthy',
      backlogCount: referralDue,
      errorCount: null,
      lastActivityAt: null,
      summary: (referralDue ?? 0) > 0 ? `有 ${referralDue} 条到期佣金待解冻（可去返佣页手动触发）` : '暂无积压到期佣金',
    },
    {
      id: 'orders-expire',
      name: '未付订单超时释放',
      schedule: '每 5 分钟 (pg_cron)',
      source: 'database',
      status: (overdueOrders ?? 0) > 20 ? 'warning' : overdueOrders === null ? 'unknown' : 'healthy',
      backlogCount: overdueOrders,
      errorCount: null,
      lastActivityAt: null,
      summary: `当前超时待清理订单 ${overdueOrders ?? '—'}`,
    },
    {
      id: 'chain-scan',
      name: '链上充值 / BEP20 扫链',
      schedule: '定时轮询',
      source: 'database',
      status: activeChainSessions === null ? 'unknown' : 'healthy',
      backlogCount: activeChainSessions,
      errorCount: null,
      lastActivityAt: null,
      summary: `当前活跃链上会话 ${activeChainSessions ?? '—'}`,
    },
  ];
}

export async function GET(request: Request, props: { params: Promise<{ workspace: string }> }) {
  const params = await props.params;
  const kind = params.workspace;
  if (!['worker', 'ledger', 'supplier-queue'].includes(kind)) return NextResponse.json({ error: '工作台不存在' }, { status: 404 });
  const auth = kind === 'ledger' ? await requireApiSuperAdmin() : await requireApiAdmin();
  if (!auth.ok) return auth.response;
  const headers = { 'Cache-Control': 'no-store' };
  const service = getSupabaseServiceRoleClient();
  if (kind === 'worker') {
    const [heartbeat, snapshot] = await Promise.all([
      readSmallJson('/run/jianlian-snpay-reconciliation/heartbeat.json'),
      readSmallJson('/run/jianlian-operations/worker-status.json'),
    ]);
    const worker = safeWorkerState(heartbeat, snapshot);
    const workers = service ? await loadWorkersSummary(service, worker as Record<string, unknown>) : [];
    return NextResponse.json({ worker, workers }, { headers });
  }
  if (!service) return NextResponse.json({ error: '工作台服务不可用' }, { status: 503, headers });
  try {
    return NextResponse.json(await readOperationsList(service, kind, new URL(request.url).searchParams), { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof OperationsReadError ? error.message : '读取失败，请稍后重试' }, { status: error instanceof OperationsReadError ? 400 : 503, headers });
  }
}
