"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import ToolGlassModalShell, { copyToolText } from "./ToolGlassModalShell";
import { cn } from "@/lib/utils";

type ServerNetworkInfo = {
  ip: string;
  countryCode: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  isp: string | null;
  asn: string | null;
  timezone: string | null;
  isHostingOrProxy: boolean | null;
  checkedAt: string;
};

type BrowserEnvInfo = {
  timezone: string;
  utcOffset: string;
  language: string;
  languages: string;
  platform: string;
  screen: string;
  webrtcStatus: "checking" | "safe" | "leaked" | "unsupported";
  webrtcIps: string[];
};

async function detectWebRtcLeak(): Promise<{ status: BrowserEnvInfo["webrtcStatus"]; ips: string[] }> {
  if (typeof window === "undefined" || typeof RTCPeerConnection === "undefined") {
    return { status: "unsupported", ips: [] };
  }
  return new Promise((resolve) => {
    const found = new Set<string>();
    let finished = false;
    let pc: RTCPeerConnection | null = null;

    const done = () => {
      if (finished) return;
      finished = true;
      try {
        pc?.close();
      } catch {
        // ignore
      }
      const ips = Array.from(found);
      resolve({ status: ips.length > 0 ? "leaked" : "safe", ips });
    };

    try {
      pc = new RTCPeerConnection({ iceServers: [] });
      pc.createDataChannel("check");
      pc.onicecandidate = (event) => {
        if (!event.candidate) {
          done();
          return;
        }
        const cand = event.candidate.candidate || "";
        const matches = cand.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? [];
        for (const ip of matches) {
          if (ip !== "0.0.0.0" && !ip.startsWith("127.")) {
            found.add(ip);
          }
        }
      };
      pc.createOffer()
        .then((offer) => pc?.setLocalDescription(offer))
        .catch(() => done());
      setTimeout(done, 1800);
    } catch {
      done();
    }
  });
}

function readBrowserEnvSync(): Omit<BrowserEnvInfo, "webrtcStatus" | "webrtcIps"> {
  if (typeof window === "undefined") {
    return { timezone: "—", utcOffset: "—", language: "—", languages: "—", platform: "—", screen: "—" };
  }
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "未知";
  const offsetMin = -new Date().getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absH = String(Math.floor(Math.abs(offsetMin) / 60)).padStart(2, "0");
  const absM = String(Math.abs(offsetMin) % 60).padStart(2, "0");
  return {
    timezone: tz,
    utcOffset: `UTC${sign}${absH}:${absM}`,
    language: navigator.language || "未知",
    languages: (navigator.languages ?? []).slice(0, 4).join(", ") || navigator.language || "未知",
    platform: navigator.platform || "未知",
    screen: `${window.screen.width} × ${window.screen.height} (DPR ${window.devicePixelRatio || 1})`,
  };
}

export default function NetworkCheckToolModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [serverInfo, setServerInfo] = useState<ServerNetworkInfo | null>(null);
  const [browserEnv, setBrowserEnv] = useState<BrowserEnvInfo | null>(null);
  const [copied, setCopied] = useState(false);

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError("");
    const baseBrowser = readBrowserEnvSync();
    setBrowserEnv({ ...baseBrowser, webrtcStatus: "checking", webrtcIps: [] });

    const [netRes, webrtcRes] = await Promise.allSettled([
      fetch("/api/tools/network-check", { cache: "no-store" }).then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return (await r.json()) as ServerNetworkInfo;
      }),
      detectWebRtcLeak(),
    ]);

    if (netRes.status === "fulfilled") {
      setServerInfo(netRes.value);
    } else {
      setError("出口 IP 信息读取失败，请稍后重试");
    }

    const webrtc = webrtcRes.status === "fulfilled" ? webrtcRes.value : { status: "unsupported" as const, ips: [] };
    setBrowserEnv({ ...baseBrowser, webrtcStatus: webrtc.status, webrtcIps: webrtc.ips });
    setLoading(false);
  }, []);

  useEffect(() => {
    if (open) {
      void runCheck();
    }
  }, [open, runCheck]);

  const timezoneMatched =
    Boolean(serverInfo?.timezone && browserEnv?.timezone) &&
    serverInfo?.timezone === browserEnv?.timezone;

  const isCnBrowserWithForeignIp =
    Boolean(serverInfo?.countryCode && serverInfo.countryCode !== "CN") &&
    Boolean(browserEnv?.timezone?.includes("Shanghai") || browserEnv?.language?.toLowerCase().startsWith("zh-cn"));

  const handleCopyIp = async () => {
    if (!serverInfo?.ip) return;
    const ok = await copyToolText(serverInfo.ip);
    if (ok) {
      setCopied(true);
      toast.success("已复制当前出口 IP");
      setTimeout(() => setCopied(false), 1400);
    }
  };

  return (
    <ToolGlassModalShell
      open={open}
      onClose={onClose}
      title="跨境网络 & IP 归属 / 风控环境自检"
      subtitle="检测当前出口 IP 归属、机房/住宅特征、浏览器时区语言一致性与 WebRTC 泄漏"
      badge="无日志实时检测"
      icon={<Globe className="h-5 w-5" />}
      iconGradient="from-emerald-500 to-teal-600"
      testId="tool-modal-ip-check"
    >
      <div className="space-y-4">
        {/* 顶部 IP 横幅 */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-100/90 bg-white/90 p-4">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-400">当前出口 IP 地址</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {loading && !serverInfo ? (
                <span className="inline-flex items-center gap-1.5 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
                  正在检测网络环境...
                </span>
              ) : (
                <>
                  <span className="font-mono text-xl font-bold text-slate-950 sm:text-2xl">
                    {serverInfo?.ip || "检测失败"}
                  </span>
                  {serverInfo?.countryCode ? (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                      {serverInfo.countryCode}
                      {serverInfo.country ? ` · ${serverInfo.country}` : ""}
                    </span>
                  ) : null}
                </>
              )}
            </div>
            {error ? <p className="mt-1 text-xs text-rose-600">{error}</p> : null}
          </div>

          <div className="flex items-center gap-2">
            {serverInfo?.ip ? (
              <button
                type="button"
                onClick={handleCopyIp}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                复制 IP
              </button>
            ) : null}
            <button
              type="button"
              disabled={loading}
              onClick={runCheck}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              重新检测
            </button>
          </div>
        </div>

        {/* 详细指标两列 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-orange-100/90 bg-white/85 p-4 space-y-2.5">
            <div className="text-xs font-bold text-slate-900">出口网络归属（IP 侧）</div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">归属地区</span>
                <span className="font-medium text-slate-800">
                  {[serverInfo?.country, serverInfo?.region, serverInfo?.city].filter(Boolean).join(" / ") || "—"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">运营商 / ISP</span>
                <span className="truncate font-medium text-slate-800">{serverInfo?.isp || "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">ASN 编号</span>
                <span className="font-mono font-medium text-slate-800">{serverInfo?.asn || "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">IP 对应时区</span>
                <span className="font-mono font-medium text-slate-800">{serverInfo?.timezone || "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">机房/云主机特征</span>
                <span
                  className={cn(
                    "font-semibold",
                    serverInfo?.isHostingOrProxy === true
                      ? "text-amber-600"
                      : serverInfo?.isHostingOrProxy === false
                        ? "text-emerald-700"
                        : "text-slate-500",
                  )}
                >
                  {serverInfo?.isHostingOrProxy === true
                    ? "偏机房/云节点（易触发高风控）"
                    : serverInfo?.isHostingOrProxy === false
                      ? "未命中常见云机房特征"
                      : "—"}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-orange-100/90 bg-white/85 p-4 space-y-2.5">
            <div className="text-xs font-bold text-slate-900">浏览器本地指纹（客户端侧）</div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">浏览器时区</span>
                <span className="font-mono font-medium text-slate-800">
                  {browserEnv ? `${browserEnv.timezone} (${browserEnv.utcOffset})` : "—"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">首选语言</span>
                <span className="font-mono font-medium text-slate-800">{browserEnv?.language || "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">语言列表</span>
                <span className="truncate font-mono text-slate-700">{browserEnv?.languages || "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">屏幕分辨率</span>
                <span className="font-mono font-medium text-slate-800">{browserEnv?.screen || "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">WebRTC 本地暴露</span>
                <span
                  className={cn(
                    "font-semibold",
                    browserEnv?.webrtcStatus === "safe"
                      ? "text-emerald-700"
                      : browserEnv?.webrtcStatus === "leaked"
                        ? "text-amber-600"
                        : "text-slate-500",
                  )}
                >
                  {browserEnv?.webrtcStatus === "checking"
                    ? "检测中..."
                    : browserEnv?.webrtcStatus === "safe"
                      ? "安全（已隐藏或使用 mDNS）"
                      : browserEnv?.webrtcStatus === "leaked"
                        ? `检测到内网/候选 IP (${browserEnv.webrtcIps.join(", ")})`
                        : "浏览器不支持"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 综合风控建议 */}
        <div className="rounded-2xl border border-orange-100/90 bg-white/90 p-4 space-y-2">
          <div className="text-xs font-bold text-slate-900">跨境账号登录环境诊断建议</div>
          <div className="space-y-1.5 text-xs">
            {timezoneMatched ? (
              <div className="flex items-start gap-2 text-emerald-700">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>浏览器时区与出口 IP 时区完全一致，环境伪装度良好。</span>
              </div>
            ) : serverInfo?.timezone && browserEnv?.timezone ? (
              <div className="flex items-start gap-2 text-amber-700">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  出口时区为 <span className="font-mono font-semibold">{serverInfo.timezone}</span>，而本地浏览器时区为{" "}
                  <span className="font-mono font-semibold">{browserEnv.timezone}</span>；注册或登录美区/AI 高风控账号时建议在指纹浏览器中同步时区。
                </span>
              </div>
            ) : null}

            {isCnBrowserWithForeignIp ? (
              <div className="flex items-start gap-2 text-amber-700">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  当前使用海外节点（{serverInfo?.countryCode}），但浏览器语言偏中文（{browserEnv?.language}），登录 ChatGPT / Claude / TikTok 如遇风控可切换英文浏览器环境。
                </span>
              </div>
            ) : (
              <div className="flex items-start gap-2 text-emerald-700">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>未检测到明显的地区语言冲突；请确保登录期间不要频繁切换不同国家节点。</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </ToolGlassModalShell>
  );
}
