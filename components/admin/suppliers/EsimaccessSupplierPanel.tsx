"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCcw,
  RotateCcw,
  Search,
  ShieldAlert,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

type EsimPackage = {
  packageCode: string;
  name: string;
  priceUsd: string | null;
  costCny: string | null;
  suggestedRetailCny: string | null;
  dataLabel: string;
  duration: number | null;
  locationCode: string;
  location: string;
  isChinaRoaming: boolean;
  ipExitRisk: "none" | "low" | "unknown" | "high";
  ipExitHint: string;
};

type CompareRow = {
  productId: string;
  skuId: string | null;
  slug: string | null;
  productName: string;
  skuTitle: string | null;
  countryCode: string | null;
  dataGb: number | null;
  durationDays: number | null;
  retailCny: string | null;
  bitrefillCostUsd: string | null;
  bitrefillCostCny: string | null;
  esimaccessMatch: {
    packageCode: string;
    name: string;
    dataLabel: string;
    duration: number | null;
    priceUsd: string | null;
    costCny: string | null;
    suggestedRetailCny: string | null;
    ipExitRisk: "none" | "low" | "unknown" | "high";
    ipExitHint: string;
  } | null;
  savingUsd: number | null;
  savingPct: number | null;
  recommendation: "SWITCH_TO_ESIMACCESS" | "KEEP_BITREFILL" | "NO_MATCH";
};

type RuntimeMeta = {
  configured: boolean;
  purchaseEnabled: boolean;
  globalPurchaseEnabled: boolean;
  fxRate: number;
  maxOrderQuantity: number;
  dailyLimitUsd: number;
  lowBalanceThresholdUsd: number;
};

const QUICK_COUNTRIES = [
  { code: "CN", label: "中国漫游 (CN)" },
  { code: "GB", label: "英国 (GB)" },
  { code: "SG", label: "新加坡 (SG)" },
  { code: "US", label: "美国 (US)" },
  { code: "JP", label: "日本 (JP)" },
  { code: "PK", label: "巴基斯坦 (PK)" },
];

export default function EsimaccessSupplierPanel() {
  const [meta, setMeta] = useState<RuntimeMeta | null>(null);
  const [locationCode, setLocationCode] = useState("CN");
  const [query, setQuery] = useState("");
  const [packages, setPackages] = useState<EsimPackage[]>([]);
  const [pkgLoading, setPkgLoading] = useState(false);
  const [pkgError, setPkgError] = useState<string | null>(null);

  const [compareRows, setCompareRows] = useState<CompareRow[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [switchingKey, setSwitchingKey] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [importPkg, setImportPkg] = useState<EsimPackage | null>(null);
  const [importName, setImportName] = useState("");
  const [importRetail, setImportRetail] = useState("");
  const [importMaxCost, setImportMaxCost] = useState("");
  const [importPublish, setImportPublish] = useState(false);
  const [importing, setImporting] = useState(false);

  const [lookupKey, setLookupKey] = useState("");
  const [lookupMode, setLookupMode] = useState<"iccid" | "orderNo">("iccid");
  const [inspectLoading, setInspectLoading] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [inspected, setInspected] = useState<Record<string, unknown> | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const loadPackages = useCallback(async (loc?: string) => {
    const targetLoc = loc ?? locationCode;
    setPkgLoading(true);
    setPkgError(null);
    setActionMsg(null);
    try {
      const url = `/api/admin/suppliers/esimaccess?resource=packages&locationCode=${encodeURIComponent(targetLoc)}&q=${encodeURIComponent(query)}`;
      const res = await fetch(url, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (data.meta) setMeta(data.meta);
      if (!res.ok) {
        setPkgError(data.error || `查询套餐失败（HTTP ${res.status}）`);
        setPackages([]);
        return;
      }
      setPackages(Array.isArray(data.packages) ? data.packages : []);
    } catch {
      setPkgError("网络异常，无法读取红茶套餐列表");
    } finally {
      setPkgLoading(false);
    }
  }, [locationCode, query]);

  const loadCompare = useCallback(async () => {
    setCompareLoading(true);
    setCompareError(null);
    setActionMsg(null);
    try {
      const res = await fetch("/api/admin/suppliers/esimaccess?resource=compare-bitrefill", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (data.meta) setMeta(data.meta);
      if (!res.ok) {
        setCompareError(data.error || `比价失败（HTTP ${res.status}）`);
        return;
      }
      setCompareRows(Array.isArray(data.comparisons) ? data.comparisons : []);
    } catch {
      setCompareError("网络异常，比价请求失败");
    } finally {
      setCompareLoading(false);
    }
  }, []);

  const openImport = (pkg: EsimPackage) => {
    setImportPkg(pkg);
    setImportName(`${pkg.name} eSIM`);
    setImportRetail(pkg.suggestedRetailCny ?? "");
    setImportMaxCost(pkg.priceUsd ? (Number(pkg.priceUsd) * 1.05).toFixed(4) : "");
    setImportPublish(false);
    setActionMsg(null);
  };

  const submitImport = async () => {
    if (!importPkg || importing) return;
    setImporting(true);
    setActionMsg(null);
    try {
      const res = await fetch("/api/admin/suppliers/esimaccess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import_product",
          packageCode: importPkg.packageCode,
          productName: importName.trim(),
          retailPriceCny: importRetail.trim(),
          maxUnitCostUsd: importMaxCost.trim(),
          publish: importPublish,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMsg({ kind: "err", text: data.error || "导入失败" });
        return;
      }
      setActionMsg({ kind: "ok", text: `已导入商品「${data.product?.name ?? importName}」（${importPublish ? "已上架" : "草稿"}）` });
      setImportPkg(null);
    } catch {
      setActionMsg({ kind: "err", text: "网络异常，导入请求失败" });
    } finally {
      setImporting(false);
    }
  };

  const switchBindingToEsimaccess = async (row: CompareRow) => {
    if (!row.esimaccessMatch || switchingKey) return;
    const key = `${row.productId}:${row.skuId ?? "root"}`;
    setSwitchingKey(key);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/admin/suppliers/esimaccess/bindings/${encodeURIComponent(row.productId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          website_sku_id: row.skuId,
          supplier_product_id: row.esimaccessMatch.packageCode,
          supplier_auto_purchase_enabled: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMsg({ kind: "err", text: data.error || "切换绑定失败" });
        return;
      }
      setActionMsg({ kind: "ok", text: `已将「${row.productName}${row.skuTitle ? ` / ${row.skuTitle}` : ""}」切换绑定至红茶 ${row.esimaccessMatch.packageCode}` });
    } catch {
      setActionMsg({ kind: "err", text: "网络异常，切换绑定失败" });
    } finally {
      setSwitchingKey(null);
    }
  };

  const runInspectOrCancel = async (mode: "inspect" | "cancel") => {
    if (!lookupKey.trim()) {
      setCancelError("请输入 ICCID 或红茶订单号");
      return;
    }
    if (mode === "inspect") {
      setInspectLoading(true);
      setConfirmCancel(false);
    } else {
      if (!confirmCancel) {
        setCancelError("请先勾选确认撤单");
        return;
      }
      setCancelLoading(true);
    }
    setCancelError(null);
    try {
      const res = await fetch("/api/admin/suppliers/esimaccess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check_or_cancel_esim",
          mode,
          confirmCancel: mode === "cancel",
          [lookupMode]: lookupKey.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCancelError(data.error || `操作失败（HTTP ${res.status}）`);
        if (data.profile) setInspected(data.profile);
        return;
      }
      setInspected(data.profile ?? null);
      if (mode === "cancel" && data.message) {
        setActionMsg({ kind: "ok", text: data.message });
      }
    } catch {
      setCancelError("网络异常，无法查询红茶 eSIM 状态");
    } finally {
      setInspectLoading(false);
      setCancelLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {meta && !meta.purchaseEnabled ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <strong>当前为只读比价模式</strong>：自动采购开关（<code>ESIMACCESS_PURCHASE_ENABLED</code>）默认关闭，
            不会自动扣红茶余额。汇率 <strong>{meta.fxRate}</strong> · 单笔限购 <strong>{meta.maxOrderQuantity}</strong> 张 ·
            每日封顶 <strong>${meta.dailyLimitUsd}</strong> · 余额低告警 <strong>${meta.lowBalanceThresholdUsd}</strong>。
          </div>
        </div>
      ) : null}

      {actionMsg ? (
        <div className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs ${actionMsg.kind === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800"}`}>
          {actionMsg.kind === "ok" ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          <span>{actionMsg.text}</span>
        </div>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between text-base">
            <span>红茶套餐查询与一键导入（默认 +30% 利润）</span>
            <Button size="sm" variant="outline" onClick={() => loadPackages()} disabled={pkgLoading}>
              {pkgLoading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />}
              查询套餐
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_COUNTRIES.map((c) => (
              <Button
                key={c.code}
                size="sm"
                variant={locationCode === c.code ? "default" : "outline"}
                onClick={() => {
                  setLocationCode(c.code);
                  void loadPackages(c.code);
                }}
              >
                {c.label}
              </Button>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              placeholder="关键词筛选（如 20GB / 50GB / Singapore / AI）"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button variant="secondary" onClick={() => loadPackages()} disabled={pkgLoading}>
              <Search className="mr-1.5 h-3.5 w-3.5" />
              搜索
            </Button>
          </div>
          {pkgError ? <div className="rounded-md bg-red-50 p-2.5 text-xs text-red-700">{pkgError}</div> : null}
          {packages.length > 0 ? (
            <div className="max-h-[420px] overflow-auto rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-muted/80 text-muted-foreground">
                  <tr>
                    <th className="p-2">套餐 / 编码</th>
                    <th className="p-2">流量 / 天数</th>
                    <th className="p-2">底价 (USD / CNY)</th>
                    <th className="p-2">+30% 建议价</th>
                    <th className="p-2">漫游 / 出口提醒</th>
                    <th className="p-2 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {packages.map((pkg) => (
                    <tr key={pkg.packageCode} className="hover:bg-muted/30">
                      <td className="p-2">
                        <div className="font-medium">{pkg.name}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{pkg.packageCode}</div>
                      </td>
                      <td className="p-2 whitespace-nowrap">{pkg.dataLabel} / {pkg.duration ?? "—"} 天</td>
                      <td className="p-2 whitespace-nowrap">${pkg.priceUsd ?? "—"} / ¥{pkg.costCny ?? "—"}</td>
                      <td className="p-2 font-semibold text-emerald-700 whitespace-nowrap">¥{pkg.suggestedRetailCny ?? "—"}</td>
                      <td className="p-2 max-w-[240px]">
                        <Badge variant={pkg.ipExitRisk === "high" ? "destructive" : pkg.ipExitRisk === "low" ? "default" : "outline"} className="mb-1">
                          {pkg.ipExitRisk === "high" ? "HK 风险" : pkg.ipExitRisk === "low" ? "非港/AI 优化" : pkg.isChinaRoaming ? "待实测 IP" : "当地使用"}
                        </Badge>
                        <div className="text-[11px] text-muted-foreground">{pkg.ipExitHint}</div>
                      </td>
                      <td className="p-2 text-right whitespace-nowrap">
                        <Button size="sm" variant="outline" onClick={() => openImport(pkg)}>
                          <Plus className="mr-1 h-3.5 w-3.5" />
                          导入
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            !pkgLoading && !pkgError && <div className="text-xs text-muted-foreground">选择国家后点击「查询套餐」拉取实时底价。</div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between text-base">
            <span className="flex items-center gap-1.5">
              <ArrowLeftRight className="h-4 w-4" />
              红茶 vs 站内 Bitrefill eSIM 实时比价
            </span>
            <Button size="sm" variant="outline" onClick={loadCompare} disabled={compareLoading}>
              {compareLoading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />}
              开始比价
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {compareError ? <div className="rounded-md bg-red-50 p-2.5 text-xs text-red-700">{compareError}</div> : null}
          {compareRows.length > 0 ? (
            <div className="max-h-[380px] overflow-auto rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-muted/80 text-muted-foreground">
                  <tr>
                    <th className="p-2">站内 Bitrefill 商品</th>
                    <th className="p-2">Bitrefill 成本</th>
                    <th className="p-2">红茶匹配套餐</th>
                    <th className="p-2">差价 / 建议</th>
                    <th className="p-2 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {compareRows.map((row) => {
                    const key = `${row.productId}:${row.skuId ?? "root"}`;
                    return (
                      <tr key={key} className="hover:bg-muted/30">
                        <td className="p-2">
                          <div className="font-medium">{row.productName}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {row.skuTitle || row.slug || row.productId} · 售价 ¥{row.retailCny ?? "—"}
                          </div>
                        </td>
                        <td className="p-2 whitespace-nowrap">
                          {row.bitrefillCostUsd ? `$${row.bitrefillCostUsd} (¥${row.bitrefillCostCny})` : "未记录"}
                        </td>
                        <td className="p-2">
                          {row.esimaccessMatch ? (
                            <div>
                              <div className="font-medium">{row.esimaccessMatch.name}</div>
                              <div className="text-[11px] text-muted-foreground">
                                ${row.esimaccessMatch.priceUsd} (¥{row.esimaccessMatch.costCny}) · {row.esimaccessMatch.packageCode}
                              </div>
                            </div>
                          ) : "无匹配"}
                        </td>
                        <td className="p-2 whitespace-nowrap">
                          {row.recommendation === "SWITCH_TO_ESIMACCESS" ? (
                            <Badge className="bg-emerald-600">
                              建议切红茶{row.savingUsd !== null ? ` 省 $${row.savingUsd.toFixed(2)}` : ""}
                            </Badge>
                          ) : row.recommendation === "KEEP_BITREFILL" ? (
                            <Badge variant="outline">保留 Bitrefill</Badge>
                          ) : (
                            <Badge variant="secondary">待人工匹配</Badge>
                          )}
                        </td>
                        <td className="p-2 text-right whitespace-nowrap space-x-1.5">
                          {row.esimaccessMatch ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={switchingKey === key}
                              onClick={() => switchBindingToEsimaccess(row)}
                            >
                              {switchingKey === key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "切到红茶"}
                            </Button>
                          ) : null}
                          <Button size="sm" variant="ghost" asChild>
                            <Link href={`/admin/products?q=${encodeURIComponent(row.slug || row.productName)}`}>编辑</Link>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            !compareLoading && !compareError && <div className="text-xs text-muted-foreground">点击「开始比价」读取站内现有 Bitrefill eSIM 与红茶实时底价逐项对比。</div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-1.5 text-base">
            <RotateCcw className="h-4 w-4" />
            售后核验与向红茶撤单（仅限未安装且 0 流量）
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select
              className="rounded-md border px-2.5 py-1.5 text-xs"
              value={lookupMode}
              onChange={(e) => setLookupMode(e.target.value === "orderNo" ? "orderNo" : "iccid")}
            >
              <option value="iccid">按 ICCID</option>
              <option value="orderNo">按红茶订单号</option>
            </select>
            <Input
              className="max-w-xs"
              placeholder={lookupMode === "iccid" ? "输入 ICCID" : "输入红茶 orderNo"}
              value={lookupKey}
              onChange={(e) => setLookupKey(e.target.value)}
            />
            <Button size="sm" variant="outline" onClick={() => runInspectOrCancel("inspect")} disabled={inspectLoading}>
              {inspectLoading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              先查安装状态
            </Button>
          </div>
          {cancelError ? <div className="rounded-md bg-red-50 p-2.5 text-xs text-red-700">{cancelError}</div> : null}
          {inspected ? (
            <div className="rounded-md border bg-muted/20 p-3 text-xs space-y-2">
              <div>
                ICCID：<span className="font-mono">{String(inspected.iccid ?? "—")}</span> ·
                eSIM 状态：<strong>{String(inspected.esimStatus ?? "—")}</strong> ·
                SM-DP+：<strong>{String(inspected.smdpStatus ?? "—")}</strong> ·
                已用流量：<strong>{String(inspected.orderUsage ?? 0)} bytes</strong>
              </div>
              <div className={inspected.cancelable ? "text-emerald-700" : "text-amber-700"}>
                {String(inspected.cancelableReason ?? "")}
              </div>
              {inspected.cancelable ? (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={confirmCancel} onChange={(e) => setConfirmCancel(e.target.checked)} />
                    <span>确认撤单退回红茶余额（客户退款需另行在订单页操作）</span>
                  </label>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={!confirmCancel || cancelLoading}
                    onClick={() => runInspectOrCancel("cancel")}
                  >
                    {cancelLoading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                    确认向红茶撤单
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Sheet open={Boolean(importPkg)} onOpenChange={(open) => !open && setImportPkg(null)}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>导入红茶 eSIM 商品</SheetTitle>
            <SheetDescription>
              套餐：{importPkg?.packageCode}（成本 ${importPkg?.priceUsd} / ¥{importPkg?.costCny}）
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-3 text-xs">
            <label className="block space-y-1">
              <span>商品名称</span>
              <Input value={importName} onChange={(e) => setImportName(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span>站内售价（RMB，默认 +30%）</span>
              <Input value={importRetail} onChange={(e) => setImportRetail(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span>最高成本上限（USD，涨价超此值自动熔断）</span>
              <Input value={importMaxCost} onChange={(e) => setImportMaxCost(e.target.value)} />
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={importPublish} onChange={(e) => setImportPublish(e.target.checked)} />
              <span>立即上架（不勾选则保存为草稿）</span>
            </label>
            <Button className="w-full" onClick={submitImport} disabled={importing}>
              {importing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              确认导入
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
