"use client";
import { statusLabel } from '@/lib/admin/display-labels';


import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type DatabaseStatusResponse = {
  ok: boolean;
  checkedAt?: string;
  source?: "rpc" | "fallback";
  release?: {
    release: string;
    commit: string;
    buildTime: string;
    environment: string;
    schemaVersion: string;
  };
  expectedMigrations?: Array<{
    name: string;
    area: string;
    order: number;
    status: string;
    notes?: string;
  }>;
  migrationHistory?: {
    ready: boolean;
    rows: Array<{
      migration_name?: string | null;
      status?: string | null;
      applied_at?: string | null;
      environment?: string | null;
    }>;
    error?: string | null;
  };
  latestMigration?: {
    migration_name?: string | null;
    status?: string | null;
    applied_at?: string | null;
    environment?: string | null;
  } | null;
  pendingMigrations?: Array<{ name: string; area: string; status: string }>;
  failedMigrations?: Array<{ migration_name?: string | null; applied_at?: string | null }>;
  schema?: {
    checked_at?: string | null;
    missing_tables?: string[];
    missing_columns?: string[];
    missing_functions?: string[];
    missing_constraints?: string[];
    summary?: Record<string, unknown>;
  } | null;
  schemaError?: string | null;
  codeFieldConsistency?: string[];
  error?: string;
};

export default function DatabaseStatusClient() {
  const [data, setData] = useState<DatabaseStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/system/database", {
        method: "GET",
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as DatabaseStatusResponse | null;
      if (!response.ok) {
        throw new Error(payload?.error || "数据库状态读取失败，请稍后重试。");
      }
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "数据库状态读取失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const issueCount = useMemo(() => {
    if (!data?.schema) return 0;
    return (
      (data.schema.missing_tables?.length ?? 0) +
      (data.schema.missing_columns?.length ?? 0) +
      (data.schema.missing_functions?.length ?? 0) +
      (data.schema.missing_constraints?.length ?? 0) +
      (data.failedMigrations?.length ?? 0)
    );
  }, [data]);

  const coreTableChecks = (data as { coreTableChecks?: Array<{ group: string; table: string; ok: boolean; errorSummary: string | null }> } | null)?.coreTableChecks ?? [];
  const coreOkCount = coreTableChecks.filter((item) => item.ok).length;
  const coreTotalCount = coreTableChecks.length;
  const coreGrouped = useMemo(() => {
    const map = new Map<string, Array<{ table: string; ok: boolean; errorSummary: string | null }>>();
    for (const item of coreTableChecks) {
      const list = map.get(item.group) ?? [];
      list.push({ table: item.table, ok: item.ok, errorSummary: item.errorSummary });
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, [coreTableChecks]);
  const failedCount = data?.failedMigrations?.length ?? 0;

  return (
    <AdminPageShell
      variant="v2"
      title="数据库状态"
      description="只读实时探测数据库连通性、结构体检 RPC 与现役核心业务表就绪状态；不会执行 SQL 或修改数据。"
      actions={
        <Button type="button" variant="outline" onClick={() => void loadStatus()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          {loading ? "检查中" : "重新检查"}
        </Button>
      }
    >

      <div className={cn(glass.liquidTableShell, "min-h-0 flex-1 overflow-auto rounded-2xl p-4")}>
        {loading && !data ? <AdminTableSkeleton rows={6} /> : null}
        {error ? <AdminErrorState title="数据库状态读取失败" description={error} onRetry={() => void loadStatus()} /> : null}
        {!loading && !error && !data ? (
          <AdminEmptyState title="暂无数据库检查结果" description="重新检查后可查看当前只读探测结果。" />
        ) : null}
        {!error && data ? (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <StatusCard
                label="数据库连通"
                value="已连接"
                hint="生产/当前库只读探测正常"
                tone="green"
              />
              <StatusCard
                label="实时结构完整性检查"
                value={data.ok && issueCount === 0 ? "通过（0 缺失）" : `发现 ${issueCount} 项异常`}
                hint="直接核验线上核心表、字段、函数与约束"
                tone={data.ok && issueCount === 0 ? "green" : "red"}
              />
              <StatusCard
                label="数据库 RPC 探测"
                value={data.source === "rpc" ? "可用" : "降级探测"}
                hint={data.source === "rpc" ? "通过结构体检函数实时获取" : "通过只读查询降级获取"}
                tone={data.source === "rpc" ? "green" : "amber"}
              />
              <StatusCard
                label="现役核心业务表"
                value={coreTotalCount > 0 ? `${coreOkCount} / ${coreTotalCount} 就绪` : "探测中"}
                hint={coreOkCount === coreTotalCount && coreTotalCount > 0 ? "全部现役核心表可正常只读访问" : "存在异常表，请核查下方业务域网格"}
                tone={coreTotalCount === 0 ? "slate" : coreOkCount === coreTotalCount ? "green" : "red"}
              />
            </div>

            <Panel title="发布信息">
              <DescriptionGrid
                items={[
                  ["发布版本", data.release?.release ?? "—"],
                  ["代码版本", shortCommit(data.release?.commit)],
                  ["构建时间", data.release?.buildTime ?? "—"],
                  ["运行环境", data.release?.environment ?? "—"],
                  ["数据库结构版本", data.release?.schemaVersion ?? "—"],
                  ["最近检查时间", formatDate(data.checkedAt)],
                ]}
              />
            </Panel>

            {data.schemaError ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                {data.schemaError}
              </div>
            ) : null}

            <div className="grid gap-4 xl:grid-cols-2">
              <IssueList title="缺失表" items={data.schema?.missing_tables ?? []} />
              <IssueList title="缺失字段" items={data.schema?.missing_columns ?? []} />
              <IssueList title="缺失函数 / 数据库事务处理" items={data.schema?.missing_functions ?? []} />
              <IssueList title="缺失约束" items={data.schema?.missing_constraints ?? []} />
            </div>

            {coreGrouped.length > 0 ? (
              <Panel title={`现役核心业务表实时只读自检（${coreOkCount} / ${coreTotalCount} 就绪）`}>
                <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  {coreGrouped.map(([group, tables]) => (
                    <div key={group} className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
                      <div className="mb-2 text-xs font-semibold text-slate-700">{group}</div>
                      <div className="space-y-1.5">
                        {tables.map((t) => (
                          <div key={t.table} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-mono text-[11px] text-slate-700" title={t.table}>{t.table}</span>
                            <span
                              title={t.errorSummary ?? undefined}
                              className={cn(
                                "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                                t.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
                              )}
                            >
                              {t.ok ? "就绪" : "异常"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            ) : null}
            {failedCount > 0 ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                迁移历史表存在 {failedCount} 条失败记录，请通过只读审计确认。
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </AdminPageShell>
  );
}

function StatusCard({
  label,
  value,
  hint,
  tone = "slate",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "slate" | "green" | "amber" | "red";
}) {
  const color =
    tone === "green"
      ? "text-emerald-700"
      : tone === "amber"
      ? "text-amber-700"
      : tone === "red"
      ? "text-red-700"
      : "text-slate-950";
  return (
    <div className={cn(glass.liquidCard, "rounded-2xl p-4")}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-2 text-xl font-semibold ${color}`}>{value}</p>
      {hint ? <p className="mt-1 text-[11px] text-slate-400">{hint}</p> : null}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={cn(glass.liquidCard, "rounded-2xl p-4")}>
      <h2 className="text-sm font-semibold text-slate-950">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function IssueList({ title, items }: { title: string; items: string[] }) {
  return (
    <Panel title={title}>
      {items.length === 0 ? (
        <p className="text-sm text-emerald-700">未发现问题</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item} className="rounded-lg bg-red-50 px-3 py-2 font-mono text-xs text-red-700">
              {item}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function DescriptionGrid({ items }: { items: Array<[string, string]> }) {
  return (
    <dl className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-lg bg-slate-50 px-3 py-2">
          <dt className="text-xs text-slate-500">{label}</dt>
          <dd className="mt-1 truncate font-mono text-sm text-slate-800" title={value}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function shortCommit(value?: string) {
  if (!value || value === "unknown") return "暂未获取";
  return value.length > 12 ? value.slice(0, 12) : value;
}

function formatDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}
