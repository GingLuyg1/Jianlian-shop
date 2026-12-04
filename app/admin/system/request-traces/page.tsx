"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

import AdminPageShell from "@/components/admin/AdminPageShell";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import AdminSection from "@/components/admin/v2/AdminSection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{7,119}$/;

export default function AdminRequestTraceSearchPage() {
  const router = useRouter();
  const [requestId, setRequestId] = useState("");
  const [error, setError] = useState("");

  function submit() {
    const value = requestId.trim();
    if (!REQUEST_ID_PATTERN.test(value)) {
      setError("请输入有效的 请求追踪编号。");
      return;
    }
    router.push(`/admin/system/request-traces/${encodeURIComponent(value)}`);
  }

  return (
    <AdminPageShell
      variant="v2"
      title="请求追踪"
      description="根据 请求追踪编号 汇总系统异常、审计日志和业务事件，用于定位慢请求和线上故障。"
    >
      <AdminSection title="查询 请求追踪编号" description="输入完整请求编号，进入跨模块只读链路详情。" className={cn(glass.liquidCard, "max-w-3xl rounded-2xl")}>
        <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Input
                value={requestId}
                onChange={(event) => {
                  setRequestId(event.target.value);
                  setError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") submit();
                }}
                placeholder="例如 req_xxxxxxxx"
                aria-label="请求追踪编号"
                className="h-11 rounded-xl border-white/80 bg-white/80 pr-8 font-mono shadow-sm backdrop-blur-sm sm:h-9"
              />
              {requestId ? (
                <button
                  type="button"
                  aria-label="清空输入"
                  onClick={() => { setRequestId(""); setError(""); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <Button type="button" onClick={submit} className="h-11 rounded-xl sm:h-9">
              <Search className="mr-2 h-4 w-4" />
              查询
            </Button>
          </div>
          {error ? <div role="alert" className="text-sm text-[var(--admin-v2-danger-foreground)]">{error}</div> : null}
          <div className="rounded-[var(--admin-v2-control-radius)] bg-[var(--admin-v2-surface-muted)] px-4 py-3 text-sm text-[var(--admin-v2-text-secondary)]">
            请求追踪编号 只用于内部排查，不会展示密钥、卡密、Token 或完整支付回调原文。
          </div>
        </div>
      </AdminSection>
    </AdminPageShell>
  );
}
