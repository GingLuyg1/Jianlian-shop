import { cleanPath, source } from "./privacy";
export type Row = {
  t: string;
  v: string;
  s: string | null;
  k: string;
  path?: string;
  ref?: string;
  device?: string;
  product?: string;
  title?: string;
  category?: string;
  sku?: string;
  sku_id?: string;
  link?: number;
  paid?: string;
  failed?: string;
  amount?: number;
  currency?: string;
};
const labels: Record<string, string> = {
  show: "展示",
  click: "点击",
  detail: "详情",
  sku: "选规格",
  buy: "点击购买",
  order: "订单创建",
  paid: "支付成功",
  search: "搜索有结果",
  empty: "搜索无结果",
  failed: "订单支付失败",
  payment_error: "支付发起失败",
};
const unique = (a: string[]) => Array.from(new Set(a.filter(Boolean))).sort();
const rate = (n: number, d: number) =>
  d ? ((100 * n) / d).toFixed(1) + "%" : "—";
function group<T>(items: T[], key: (x: T) => string) {
  const m = new Map<string, T[]>();
  for (const x of items) {
    const k = key(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(x);
  }
  return Array.from(m.entries());
}
const time = (s: string) =>
  new Date(Date.parse(s) + 28800000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
const tally = (items: string[]) =>
  group(items, (x) => x)
    .map(([k, v]) => [k, v.length] as const)
    .sort((a, b) => b[1] - a[1]);
const categoryPage = (e: Row) =>
  e.k === "page" && /^\/products\/(?!:id|all$)/.test(e.path || "");
const matches = (e: Row, f: URLSearchParams) =>
  (!f.get("category") || e.category === f.get("category")) &&
  (!f.get("sku") || e.sku === f.get("sku"));
function funnel(rows: Row[][], visitor: boolean) {
  const strict = Array.from({ length: 5 }, () => new Set<string>()),
    raw = strict.map(() => new Set<string>());
  rows.forEach((events, i) => {
    const key = visitor ? events[0].v : String(i);
    const products = new Set<string>(),
      attempts = new Set<string>(),
      orders = new Set<number>();
    let category = false,
      started = false;
    for (const e of events) {
      const p = e.product || "";
      if (e.k === "page") {
        started = true;
        strict[0].add(key);
        raw[0].add(key);
      }
      if (categoryPage(e) || e.k === "detail") {
        raw[1].add(key);
        if (started) {
          strict[1].add(key);
          if (categoryPage(e)) category = true;
          else products.add(p);
        }
      }
      if (e.k === "buy") {
        raw[2].add(key);
        if (category || products.has(p)) {
          strict[2].add(key);
          attempts.add(p + "|" + (e.sku_id || ""));
        }
      }
      if (e.k === "order") {
        raw[3].add(key);
        if (attempts.has(p + "|" + (e.sku_id || ""))) {
          strict[3].add(key);
          orders.add(e.link!);
        }
      }
      if (e.k === "paid") {
        raw[4].add(key);
        if (orders.has(e.link!)) strict[4].add(key);
      }
    }
  });
  return ["访问", "分类或详情", "点击购买", "创建订单", "确认支付"].map(
    (name, i) => {
      const n = strict[i].size,
        d = strict[Math.max(0, i - 1)].size;
      return [
        name,
        n,
        raw[i].size - n,
        rate(n, d),
        rate(d - n, d),
        rate(n, strict[0].size),
      ];
    },
  );
}
function productRow(events: Row[]) {
  const count = (k: string) => events.filter((e) => e.k === k).length;
  const paid = events.filter((e) => e.k === "paid");
  const viewers = new Set<string>(),
    converted = new Set<string>();
  for (const e of events) {
    const key = e.v + e.s;
    if (e.k === "detail") viewers.add(key);
    if (e.k === "paid" && viewers.has(key)) converted.add(key);
  }
  const money = group(paid, (e) => e.currency || "未知")
    .map(
      ([unit, list]) =>
        unit +
        " " +
        (
          list.reduce((n, e) => n + Math.round(Number(e.amount) * 100), 0) / 100
        ).toFixed(2),
    )
    .join(" / ");
  return [
    events[0].title || "已下架",
    events[0].category || "—",
    count("show"),
    count("click"),
    count("detail"),
    count("sku"),
    count("buy"),
    count("order"),
    paid.length,
    money || "—",
    rate(converted.size, viewers.size),
  ];
}
export function report(input: Row[], f: URLSearchParams, hi: number) {
  const rows: Row[] = [];
  for (const e of input) {
    if (e.k === "page") e.path = cleanPath(e.path) || "/other";
    rows.push(e);
    if (
      e.k === "order" &&
      e.failed &&
      Date.parse(e.failed) < hi &&
      Date.parse(e.failed) >= Date.parse(e.t)
    )
      rows.push({ ...e, k: "failed", t: e.failed });
    if (
      e.k === "order" &&
      e.paid &&
      Date.parse(e.paid) < hi &&
      Date.parse(e.paid) >= Date.parse(e.t)
    )
      rows.push({ ...e, t: e.paid, k: "paid" });
  }
  rows.sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const all = group(rows, (e) => e.v + "|" + e.s).map(([, events]) => {
    const first = events.find((e) => e.k === "page");
    return {
      events,
      entry: first?.path || "无页面",
      source: first ? source(first.ref || "") : "未知",
      device: ["平板", "手机", "桌面"].includes(first?.device || "")
        ? first!.device!
        : "未知",
    };
  });
  const options = {
    source: unique(all.map((x) => x.source)),
    device: unique(all.map((x) => x.device)),
    entry: unique(all.map((x) => x.entry)),
    category: unique(rows.map((e) => e.category || "")),
    sku: unique(rows.map((e) => e.sku || "")),
  };
  const filtered = all.filter(
    (x) =>
      (["entry", "source", "device"] as const).every(
        (k) => !f.get(k) || x[k] === f.get(k),
      ) &&
      (!(f.get("category") || f.get("sku")) ||
        x.events.some((e) => matches(e, f))),
  );
  const sessions = filtered.filter((x) => x.events[0].s);
  const pages = filtered.flatMap((x) => x.events.filter((e) => e.k === "page"));
  // Historical page views lack a matching behavioral instrument. Keep them out of both denominators.
  const streams = sessions
    .map((x) =>
      x.events.filter(
        (e) => (e.k !== "page" || e.device) && (!e.product || matches(e, f)),
      ),
    )
    .filter((events) => events.length);
  const actions = filtered
    .flatMap((x) => x.events)
    .filter((e) => e.product && matches(e, f))
    .sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const paths = sessions
    .map(({ events, entry, device, source }) => {
      const views = events.filter((e) => e.k === "page"),
        last = views.at(-1);
      const active = events.filter(
        (e) => !["order", "paid", "failed"].includes(e.k),
      );
      return {
        entry,
        device,
        source,
        exit: last?.path || "—",
        pv: views.length,
        seconds:
          active.length < 2
            ? 0
            : Math.round(
                (Date.parse(active.at(-1)!.t) - Date.parse(active[0].t)) / 1000,
              ),
        path: views.map((e) => e.path).join(" → "),
        start: time(events[0].t),
        steps: events.map(
          (e) =>
            time(e.t) +
            "  " +
            (e.path || labels[e.k]) +
            " " +
            (e.title || "") +
            " " +
            (e.sku || ""),
        ),
      };
    })
    .reverse();
  const visits = paths.filter((x) => x.pv);
  const metrics = (a: Row[]) => [
    new Set(a.map((e) => e.v)).size,
    a.length,
    new Set(a.filter((e) => e.s).map((e) => e.v + e.s)).size,
  ];
  const offset = Math.max(0, Number(f.get("offset")) || 0);
  return {
    options,
    metrics: metrics(pages),
    trend: group(pages, (e) => time(e.t).slice(0, 10))
      .sort()
      .map(([date, a]) => [date, ...metrics(a)]),
    sources: tally(visits.map((x) => x.source)),
    devices: tally(visits.map((x) => x.device)),
    entries: tally(visits.map((x) => x.entry)),
    bounce: rate(visits.filter((x) => x.pv === 1).length, visits.length),
    paths: tally(visits.map((x) => x.path)),
    details: paths.slice(offset, offset + 25),
    total: paths.length,
    visitor: funnel(streams, true),
    session: funnel(streams, false),
    products: group(actions, (e) => e.product!).map(([, a]) => productRow(a)),
    events: tally(
      streams
        .flat()
        .filter((e) => e.k !== "page")
        .map((e) => labels[e.k]),
    ),
    historical: pages.filter((e) => !e.device).length,
    missing: pages.filter((e) => !e.s).length,
  };
}
