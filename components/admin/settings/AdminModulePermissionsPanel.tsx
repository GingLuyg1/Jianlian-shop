"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  UserCog,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  ADMIN_MODULE_PERMISSION_KEYS,
  type AdminModulePermissionKey,
} from "@/lib/admin/admin-module-permissions.mjs";
import { cn } from "@/lib/utils";

type AdminUserRow = {
  user_id: string;
  admin_level: "admin" | "super_admin";
  status: "active" | "disabled";
  permissions: Record<string, unknown> | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  reason: string | null;
  email?: string | null;
  display_name?: string | null;
};

type ModulePermissionMap = Record<AdminModulePermissionKey, boolean>;

const PERMISSION_META: Record<
  AdminModulePermissionKey,
  { label: string; description: string }
> = {
  "inventory.write": {
    label: "库存与卡密写入",
    description: "允许导入卡密、增减库存批次及变更库存状态。",
  },
  "orders.status": {
    label: "订单状态管理",
    description: "允许修改订单状态、处理异常单与运营审核状态。",
  },
  "orders.delivery": {
    label: "订单人工交付",
    description: "允许对订单商品执行人工发货或补发卡密操作。",
  },
  "reports.export": {
    label: "报表与数据导出",
    description: "允许导出后台订单、经营与财务统计报表。",
  },
};

const DEFAULT_SAVE_REASON = "更新管理员模块权限配置";

function normalizePermissions(raw: Record<string, unknown> | null | undefined): ModulePermissionMap {
  const result = {} as ModulePermissionMap;
  for (const key of ADMIN_MODULE_PERMISSION_KEYS) {
    result[key] = Boolean(raw && Object.prototype.hasOwnProperty.call(raw, key) && raw[key] === true);
  }
  return result;
}

function isPermissionsDirty(saved: ModulePermissionMap, draft: ModulePermissionMap): boolean {
  return ADMIN_MODULE_PERMISSION_KEYS.some((key) => saved[key] !== draft[key]);
}

function formatBeijingTime(value: string | null | undefined): string {
  if (!value) return "—";
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return value;
  return new Date(ms).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}

export default function AdminModulePermissionsPanel() {
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const adminUsersRef = useRef<AdminUserRow[]>([]);
  adminUsersRef.current = adminUsers;
  const [drafts, setDrafts] = useState<Record<string, ModulePermissionMap>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedbackByUser, setFeedbackByUser] = useState<
    Record<string, { kind: "success" | "error"; text: string }>
  >({});

  const loadAdminUsers = useCallback(
    async (options?: { silent?: boolean; onlyResetUserId?: string }) => {
      if (options?.silent) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch("/api/admin/admin-users", { cache: "no-store" });
        const payload = (await res.json().catch(() => null)) as {
          adminUsers?: AdminUserRow[];
          error?: string;
        } | null;
        if (!res.ok) {
          throw new Error(payload?.error || "管理员列表读取失败");
        }
        const rows = Array.isArray(payload?.adminUsers) ? payload!.adminUsers : [];
        const prevRowsById = new Map(adminUsersRef.current.map((item) => [item.user_id, item]));
        const onlyResetUserId = options?.onlyResetUserId;

        setAdminUsers(rows);
        setDrafts((prevDrafts) => {
          const nextDrafts: Record<string, ModulePermissionMap> = {};
          for (const row of rows) {
            const serverPerms = normalizePermissions(row.permissions);
            if (onlyResetUserId && row.user_id !== onlyResetUserId) {
              const prevRow = prevRowsById.get(row.user_id);
              const prevDraft = prevDrafts[row.user_id];
              const wasDirty =
                Boolean(prevRow && prevDraft) &&
                isPermissionsDirty(normalizePermissions(prevRow!.permissions), prevDraft!);
              nextDrafts[row.user_id] = wasDirty && prevDraft ? prevDraft : serverPerms;
            } else {
              nextDrafts[row.user_id] = serverPerms;
            }
          }
          return nextDrafts;
        });
        setReasons((prev) => {
          const merged: Record<string, string> = {};
          for (const row of rows) {
            if (onlyResetUserId && row.user_id === onlyResetUserId) {
              merged[row.user_id] = DEFAULT_SAVE_REASON;
            } else {
              merged[row.user_id] = prev[row.user_id] ?? DEFAULT_SAVE_REASON;
            }
          }
          return merged;
        });
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "管理员列表读取失败，请稍后重试");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadAdminUsers();
  }, [loadAdminUsers]);

  const handleTogglePermission = (userId: string, key: AdminModulePermissionKey, checked: boolean) => {
    setDrafts((prev) => ({
      ...prev,
      [userId]: {
        ...(prev[userId] ?? normalizePermissions(null)),
        [key]: checked,
      },
    }));
    setFeedbackByUser((prev) => {
      if (!prev[userId]) return prev;
      const next = { ...prev };
      delete next[userId];
      return next;
    });
  };

  const handleResetRow = (row: AdminUserRow) => {
    setDrafts((prev) => ({
      ...prev,
      [row.user_id]: normalizePermissions(row.permissions),
    }));
    setFeedbackByUser((prev) => {
      const next = { ...prev };
      delete next[row.user_id];
      return next;
    });
  };

  const handleSaveRow = async (row: AdminUserRow) => {
    const draft = drafts[row.user_id] ?? normalizePermissions(row.permissions);
    const reason = (reasons[row.user_id] ?? "").trim();
    if (!reason) {
      const msg = "请填写本次权限变更原因后再保存";
      setFeedbackByUser((prev) => ({ ...prev, [row.user_id]: { kind: "error", text: msg } }));
      toast.error(msg);
      return;
    }

    setSavingUserId(row.user_id);
    setFeedbackByUser((prev) => {
      const next = { ...prev };
      delete next[row.user_id];
      return next;
    });

    try {
      const res = await fetch(`/api/admin/admin-users/${encodeURIComponent(row.user_id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          permissions: draft,
          reason,
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        adminUser?: AdminUserRow;
        error?: string;
        warning_code?: string | null;
      } | null;
      if (!res.ok) {
        throw new Error(payload?.error || "保存管理员模块权限失败");
      }

      const savedRow = payload?.adminUser ?? null;
      if (savedRow && savedRow.user_id === row.user_id) {
        const normalizedSaved = normalizePermissions(savedRow.permissions);
        setAdminUsers((prev) =>
          prev.map((item) =>
            item.user_id === row.user_id
              ? {
                  ...item,
                  ...savedRow,
                }
              : item
          )
        );
        setDrafts((prev) => ({
          ...prev,
          [row.user_id]: normalizedSaved,
        }));
      }

      const okMsg =
        payload?.warning_code === "GENERAL_AUDIT_WRITE_FAILED"
          ? "模块权限已保存生效（审计日志写入告警）"
          : "模块权限已保存并实时生效";
      setFeedbackByUser((prev) => ({
        ...prev,
        [row.user_id]: { kind: "success", text: okMsg },
      }));
      toast.success(okMsg);
      await loadAdminUsers({ silent: true, onlyResetUserId: row.user_id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "保存管理员模块权限失败，请稍后重试";
      setFeedbackByUser((prev) => ({
        ...prev,
        [row.user_id]: { kind: "error", text: msg },
      }));
      toast.error(msg);
    } finally {
      setSavingUserId(null);
    }
  };

  return (
    <div data-testid="admin-module-permissions-panel" className="w-full max-w-4xl space-y-4 pb-6">
      <div className="rounded-xl border border-slate-200/90 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">管理员模块权限</h3>
              <Badge
                variant="outline"
                className="gap-1 border-indigo-200 bg-indigo-50 text-[11px] font-medium text-indigo-700"
              >
                <ShieldCheck className="h-3 w-3" />
                仅超级管理员可见
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              普通管理员默认采用最小权限（Fail-Closed），仅在对应模块开关明确开启后才可执行库存写入、改单、人工交付与导出报表操作；超级管理员默认拥有全部模块权限。
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadAdminUsers({ silent: true })}
            disabled={loading || refreshing}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            刷新列表
          </Button>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {loadError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </div>
          ) : null}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在读取管理员授权列表...</span>
            </div>
          ) : adminUsers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
              暂无管理员授权记录
            </div>
          ) : (
            <div className="space-y-3.5">
              {adminUsers.map((row) => {
                const isSuper = row.admin_level === "super_admin";
                const isActive = row.status === "active";
                const savedPerms = normalizePermissions(row.permissions);
                const draftPerms = drafts[row.user_id] ?? savedPerms;
                const rowDirty = !isSuper && isPermissionsDirty(savedPerms, draftPerms);
                const isSaving = savingUserId === row.user_id;
                const feedback = feedbackByUser[row.user_id];

                return (
                  <div
                    key={row.user_id}
                    data-testid={`admin-perm-row-${row.user_id}`}
                    className={cn(
                      "rounded-xl border p-4 transition-colors",
                      rowDirty
                        ? "border-blue-300 bg-blue-50/20"
                        : "border-slate-200/90 bg-slate-50/40",
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200/70 pb-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <UserCog className="h-4 w-4 shrink-0 text-slate-500" />
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {row.email || row.display_name || row.user_id}
                          </span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[11px]",
                              isSuper
                                ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                                : "border-slate-200 bg-white text-slate-700",
                            )}
                          >
                            {isSuper ? "超级管理员" : "普通管理员"}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[11px]",
                              isActive
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-rose-200 bg-rose-50 text-rose-700",
                            )}
                          >
                            {isActive ? "启用中" : "已停用"}
                          </Badge>
                          {rowDirty ? (
                            <Badge variant="secondary" className="border-blue-200 bg-blue-50 text-[11px] text-blue-700">
                              待保存
                            </Badge>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                          <span className="font-mono">UID: {row.user_id}</span>
                          <span>更新于 {formatBeijingTime(row.updated_at)}</span>
                          {row.reason ? <span className="truncate">最近原因：{row.reason}</span> : null}
                        </div>
                      </div>
                    </div>

                    {/* 动态渲染 ADMIN_MODULE_PERMISSION_KEYS 4 个权限开关 */}
                    <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                      {ADMIN_MODULE_PERMISSION_KEYS.map((permKey) => {
                        const meta = PERMISSION_META[permKey];
                        const checked = isSuper ? true : Boolean(draftPerms[permKey]);
                        return (
                          <div
                            key={permKey}
                            data-testid={`admin-perm-switch-${row.user_id}-${permKey}`}
                            className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-semibold text-slate-900">{meta.label}</span>
                                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                                  {permKey}
                                </code>
                              </div>
                              <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{meta.description}</p>
                            </div>
                            <Switch
                              checked={checked}
                              disabled={isSuper || isSaving || !isActive}
                              aria-label={`${row.email || row.user_id} ${permKey}`}
                              onCheckedChange={(val) => handleTogglePermission(row.user_id, permKey, val)}
                            />
                          </div>
                        );
                      })}
                    </div>

                    {isSuper ? (
                      <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <ShieldAlert className="h-3.5 w-3.5 text-indigo-500" />
                        <span>超级管理员默认拥有全部高危与模块权限，无需单独勾选。</span>
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-col gap-2.5 border-t border-slate-200/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-1 items-center gap-2">
                          <span className="shrink-0 text-[11px] font-medium text-slate-600">变更原因</span>
                          <Input
                            value={reasons[row.user_id] ?? ""}
                            onChange={(e) =>
                              setReasons((prev) => ({
                                ...prev,
                                [row.user_id]: e.target.value,
                              }))
                            }
                            placeholder="填写本次权限调整原因（写入审计日志）"
                            maxLength={200}
                            disabled={isSaving || !isActive}
                            className="h-8 bg-white text-xs"
                          />
                        </div>
                        <div className="flex shrink-0 items-center justify-end gap-2">
                          {rowDirty ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isSaving}
                              onClick={() => handleResetRow(row)}
                              className="h-8 gap-1 px-2.5 text-xs text-slate-600"
                            >
                              <RotateCcw className="h-3 w-3" />
                              撤销
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            disabled={!rowDirty || isSaving || !isActive}
                            onClick={() => void handleSaveRow(row)}
                            className="h-8 gap-1.5 px-3 text-xs"
                          >
                            {isSaving ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                保存中...
                              </>
                            ) : (
                              <>
                                <Save className="h-3.5 w-3.5" />
                                保存权限
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    )}

                    {feedback ? (
                      <div
                        role={feedback.kind === "error" ? "alert" : "status"}
                        className={cn(
                          "mt-2.5 flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs",
                          feedback.kind === "success"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-red-200 bg-red-50 text-red-700",
                        )}
                      >
                        {feedback.kind === "success" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{feedback.text}</span>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
