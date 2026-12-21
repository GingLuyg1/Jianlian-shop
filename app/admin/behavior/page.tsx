"use client";
import AdminPageShell from "@/components/admin/AdminPageShell";
import { useState, useEffect } from "react";
import type { report } from "@/lib/analytics/report";
type Report = ReturnType<typeof report>;
const tabs = ["流量概览", "匿名访问路径", "转化漏斗", "商品表现"];
const filters = {
  source: "来源",
  entry: "入口页",
  device: "设备",
  category: "商品分类",
  sku: "SKU",
};
const date = (ago: number) =>
  new Date(Date.now() + 28800000 - ago * 86400000).toISOString().slice(0, 10);
function Table({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string;
  rows: readonly (readonly (string | number)[])[];
}) {
  return (
    <section className="min-w-0 rounded-2xl border bg-white p-5 shadow-sm">
      <h2 className="mb-4 font-semibold">{title}</h2>
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="sticky top-0 bg-slate-50 text-slate-600">
            <tr>
              {headers.split(" ").map((x) => (
                <th key={x} className="whitespace-nowrap p-3">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr className="border-t hover:bg-orange-50" key={i}>
                {r.map((cell, j) => (
                  <td className="p-3" key={j}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="py-6 text-center text-slate-500">此范围暂无记录</p>
        )}
      </div>
    </section>
  );
}
export default function Behavior() {
  const [tab, setTab] = useState(0),
    [data, setData] = useState<Report>(),
    [error, setError] = useState(""),
    [pending, setPending] = useState(true);
  const [params, setParams] = useState(
    () => new URLSearchParams({ from: date(6), to: date(0) }),
  );
  const offset = Number(params.get("offset"));
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.delete("offset");
    next.set(key, value);
    setParams(next);
  }
  useEffect(() => {
    const controller = new AbortController();
    setPending(true);
    setError("");
    fetch("/api/admin/behavior?" + params, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((d) => {
        if (controller.signal.aborted) return;
        if (d.error || !d.metrics) setError(d.error || "无访问权限");
        else setData(d);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("读取失败，请刷新重试");
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [params]);
  const funnel = "步骤 顺序到达 仅跳步到达 上步转化 流失率 累计转化";
  return (
    <AdminPageShell variant="v2" title="用户行为分析">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1 text-slate-900">
        <div className="flex flex-wrap gap-3 rounded-2xl border bg-white p-4 text-sm">
          {["from", "to"].map((k) => (
            <label key={k}>
              {k === "from" ? "开始" : "结束"}
              <input
                className="mt-1 block rounded-lg border p-2"
                type="date"
                value={params.get(k) || ""}
                onChange={(e) => change(k, e.target.value)}
              />
            </label>
          ))}
          {["start", "end"].map((k) => (
            <label key={k}>
              {k === "start" ? "起始时间" : "截止时间"}
              <input
                type="time"
                className="mt-1 block rounded-lg border p-2"
                value={params.get(k) || (k === "start" ? "00:00" : "23:59")}
                onChange={(e) => change(k, e.target.value)}
              />
            </label>
          ))}
          {(Object.keys(filters) as (keyof typeof filters)[]).map((k) => (
            <label key={k}>
              {filters[k]}
              <select
                className="mt-1 block max-w-[200px] rounded-lg border p-2"
                value={params.get(k) || ""}
                onChange={(e) => change(k, e.target.value)}
              >
                <option value="">全部</option>
                {data?.options[k].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          ))}
          <button
            className="self-end rounded-lg border px-4 py-2"
            onClick={() =>
              setParams(new URLSearchParams({ from: date(6), to: date(0) }))
            }
          >
            重置
          </button>
        </div>
        <nav className="flex flex-wrap gap-2">
          {tabs.map((t, i) => (
            <button
              key={t}
              aria-pressed={tab === i}
              className={
                "rounded-xl px-4 py-2 text-sm font-semibold " +
                (i === tab ? "bg-slate-900 text-white" : "border bg-white")
              }
              onClick={() => setTab(i)}
            >
              {t}
            </button>
          ))}
        </nav>
        <p className="text-sm leading-6 text-slate-600">
          北京时间，按区间内首次浏览归因。直接或站内含来源缺失，不能判断是否自然流量。商品筛选保留接触该商品的整个会话，商品指标只计匹配事件。历史浏览不进入漏斗，新行为仅从上线开始，拦截、跨设备和跨日截断会导致缺失。
        </p>
        {pending ? (
          <p>正在统计…</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : (
          data && (
            <>
              <p className="text-sm text-amber-800">
                历史或设备未知浏览 {data.historical}{" "}
                次，其中无会话标识的浏览仅计入 UV/PV（全部缺失 {data.missing}{" "}
                次）。
              </p>
              {tab === 0 && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    {["访客 UV", "浏览 PV", "访问会话"].map((x, i) => (
                      <div
                        key={x}
                        className="rounded-2xl border bg-white p-4 text-sm"
                      >
                        {x}
                        <strong className="mt-2 block text-2xl">
                          {data.metrics[i]}
                        </strong>
                      </div>
                    ))}
                  </div>
                  <div className="grid gap-4 xl:grid-cols-2">
                    <Table
                      title="每日趋势"
                      headers="日期 UV PV 会话"
                      rows={data.trend}
                    />
                    <Table
                      title="外部来源"
                      headers="来源 会话"
                      rows={data.sources}
                    />
                    <Table
                      title="首次入口"
                      headers="页面 会话"
                      rows={data.entries}
                    />
                    <Table
                      title="设备类别"
                      headers="设备 会话"
                      rows={data.devices}
                    />
                  </div>
                </>
              )}
              {tab === 1 && (
                <>
                  <Table
                    title={"页面路径 · 单页跳出率 " + data.bounce}
                    headers="浏览顺序 会话"
                    rows={data.paths}
                  />
                  <Table
                    title="关键行为"
                    headers="事件 次数"
                    rows={data.events}
                  />
                  <section className="rounded-2xl border bg-white p-5">
                    <h2 className="font-semibold">
                      匿名会话详情 · 共 {data.total} 次
                    </h2>
                    <p className="my-3 text-sm">
                      停留按首末客户端事件估计，单次事件为 0
                      秒，不含最后一页后续时间。
                    </p>
                    {data.details.map((d, i) => (
                      <details
                        key={d.start + i}
                        className="border-t py-3 text-sm"
                      >
                        <summary className="cursor-pointer">
                          {d.start} · {d.source} · {d.device} · {d.entry} →{" "}
                          {d.exit} · {d.pv} 页 · 约 {d.seconds} 秒
                        </summary>
                        {d.steps.map((x, j) => (
                          <p key={j} className="mt-2 pl-4">
                            {x}
                          </p>
                        ))}
                      </details>
                    ))}
                    <div className="flex gap-4">
                      <button
                        disabled={!offset}
                        onClick={() => change("offset", String(offset - 25))}
                      >
                        上一页
                      </button>
                      <button
                        disabled={offset + 25 >= data.total}
                        onClick={() => change("offset", String(offset + 25))}
                      >
                        下一页
                      </button>
                    </div>
                  </section>
                </>
              )}
              {tab === 2 && (
                <>
                  <p className="text-sm">
                    同一会话内依次到达，购买与订单匹配商品和规格，支付匹配原订单。访客按设备匿名标识去重，不跨会话拼接。仅跳步到达指到达该步但缺少完整前序的对象，不进入顺序转化率。区间外付款不计。
                  </p>
                  <Table
                    title="按访客人数"
                    headers={funnel}
                    rows={data.visitor}
                  />
                  <Table
                    title="按会话数"
                    headers={funnel}
                    rows={data.session}
                  />
                </>
              )}
              {tab === 3 && (
                <>
                  <p className="text-sm">
                    展示按每次页面内卡片可见一半去重。未绑定规格的展示与点击不分摊至
                    SKU。详情转化按浏览详情后支付同商品的会话占比。金额为确认支付总额，含后续退款。
                  </p>
                  <Table
                    title="商品表现"
                    headers="商品 分类 展示 点击 详情 选规格 购买尝试 下单 支付订单 支付金额 详情转化"
                    rows={data.products}
                  />
                </>
              )}
            </>
          )
        )}
      </div>
    </AdminPageShell>
  );
}
