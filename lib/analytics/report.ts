import {
  BEHAVIOR_EVENT_LABELS,
  classifySessionAnomaly,
  collapseSessionTimeline,
  translateBehaviorPath,
  type SessionAnomalyAssessment,
  type SessionTimelineEntry,
} from "./behavior-presentation";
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

type ParsedRow = Row & {
  _ts: number;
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
    let bucket = m.get(k);
    if (!bucket) {
      bucket = [];
      m.set(k, bucket);
    }
    bucket.push(x);
  }
  return Array.from(m.entries());
}

const formatBeijingTimeFromTs = (ts: number) =>
  new Date(ts + 28_800_000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");

const formatBeijingDateFromTs = (ts: number) =>
  new Date(ts + 28_800_000).toISOString().slice(0, 10);

const tally = (items: string[]) => {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item, (counts.get(item) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([k, v]) => [k, v] as const)
    .sort((a, b) => b[1] - a[1]);
};

const categoryPage = (e: Row) =>
  e.k === "page" && /^\/products\/(?!:id|all$)/.test(e.path || "");

const matches = (e: Row, categoryFilter: string, skuFilter: string) =>
  (!categoryFilter || e.category === categoryFilter) &&
  (!skuFilter || e.sku === skuFilter);

function funnel(rows: ParsedRow[][], visitor: boolean) {
  const strict = Array.from({ length: 5 }, () => new Set<string>());
  const raw = strict.map(() => new Set<string>());
  for (let i = 0; i < rows.length; i += 1) {
    const events = rows[i];
    const key = visitor ? events[0].v : String(i);
    const products = new Set<string>();
    const attempts = new Set<string>();
    const orders = new Set<number>();
    let category = false;
    let started = false;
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
  }
  return ["访问", "分类或详情", "点击购买", "创建订单", "确认支付"].map(
    (name, i) => {
      const n = strict[i].size;
      const d = strict[Math.max(0, i - 1)].size;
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

function productRow(events: ParsedRow[]) {
  let showCount = 0;
  let clickCount = 0;
  let detailCount = 0;
  let skuCount = 0;
  let buyCount = 0;
  let orderCount = 0;
  let paidCount = 0;
  const viewers = new Set<string>();
  const converted = new Set<string>();
  const moneyCentsByCurrency = new Map<string, number>();

  for (const e of events) {
    switch (e.k) {
      case "show":
        showCount += 1;
        break;
      case "click":
        clickCount += 1;
        break;
      case "detail":
        detailCount += 1;
        viewers.add(e.v + e.s);
        break;
      case "sku":
        skuCount += 1;
        break;
      case "buy":
        buyCount += 1;
        break;
      case "order":
        orderCount += 1;
        break;
      case "paid": {
        paidCount += 1;
        const key = e.v + e.s;
        if (viewers.has(key)) converted.add(key);
        const unit = e.currency || "未知";
        const cents = Math.round(Number(e.amount) * 100);
        moneyCentsByCurrency.set(unit, (moneyCentsByCurrency.get(unit) ?? 0) + cents);
        break;
      }
      default:
        break;
    }
  }

  const money = Array.from(moneyCentsByCurrency.entries())
    .map(([unit, cents]) => `${unit} ${(cents / 100).toFixed(2)}`)
    .join(" / ");

  return [
    events[0].title || "已下架",
    events[0].category || "—",
    showCount,
    clickCount,
    detailCount,
    skuCount,
    buyCount,
    orderCount,
    paidCount,
    money || "—",
    rate(converted.size, viewers.size),
  ];
}

export type SessionDetailRow = {
  entry: string;
  entryLabel: string;
  device: string;
  source: string;
  exit: string;
  exitLabel: string;
  pv: number;
  seconds: number;
  path: string;
  start: string;
  steps: string[];
  timeline: SessionTimelineEntry[];
  anomaly: SessionAnomalyAssessment;
};

export function report(input: Row[], f: URLSearchParams, hi: number) {
  const rows: ParsedRow[] = [];
  for (const e of input) {
    const baseTs = Date.parse(e.t);
    const normalized: ParsedRow = {
      ...e,
      ...(e.k === "page" ? { path: cleanPath(e.path) || "/other" } : {}),
      _ts: baseTs,
    };
    rows.push(normalized);
    if (e.k === "order" && e.failed) {
      const failedTs = Date.parse(e.failed);
      if (failedTs < hi && failedTs >= baseTs) {
        rows.push({ ...normalized, k: "failed", t: e.failed, _ts: failedTs });
      }
    }
    if (e.k === "order" && e.paid) {
      const paidTs = Date.parse(e.paid);
      if (paidTs < hi && paidTs >= baseTs) {
        rows.push({ ...normalized, k: "paid", t: e.paid, _ts: paidTs });
      }
    }
  }
  rows.sort((a, b) => a._ts - b._ts);

  const groupedBySession = group(rows, (e) => `${e.v}|${e.s}`);
  const all = groupedBySession.map(([, events]) => {
    const first = events.find((e) => e.k === "page");
    return {
      events,
      entry: first?.path || "无页面",
      source: first ? source(first.ref || "") : "未知",
      device: ["平板", "手机", "桌面"].includes(first?.device || "")
        ? first!.device!
        : "未知",
      firstDate: first ? formatBeijingDateFromTs(first._ts) : formatBeijingDateFromTs(events[0]._ts),
    };
  });

  const options = {
    source: unique(all.map((x) => x.source)),
    device: unique(all.map((x) => x.device)),
    entry: unique(all.map((x) => x.entry)),
    category: unique(rows.map((e) => e.category || "")),
    sku: unique(rows.map((e) => e.sku || "")),
  };

  const entryFilter = f.get("entry") || "";
  const sourceFilter = f.get("source") || "";
  const deviceFilter = f.get("device") || "";
  const categoryFilter = f.get("category") || "";
  const skuFilter = f.get("sku") || "";
  const hasProductFilter = Boolean(categoryFilter || skuFilter);

  const filtered = all.filter(
    (x) =>
      (!entryFilter || x.entry === entryFilter) &&
      (!sourceFilter || x.source === sourceFilter) &&
      (!deviceFilter || x.device === deviceFilter) &&
      (!hasProductFilter || x.events.some((e) => matches(e, categoryFilter, skuFilter))),
  );

  const sessions = filtered.filter((x) => x.events[0].s);
  const pages: ParsedRow[] = [];
  let historicalCount = 0;
  let missingCount = 0;
  for (const x of filtered) {
    for (const e of x.events) {
      if (e.k === "page") {
        pages.push(e);
        if (!e.device) historicalCount += 1;
        if (!e.s) missingCount += 1;
      }
    }
  }

  // Historical page views lack a matching behavioral instrument. Keep them out of both denominators.
  const streams: ParsedRow[][] = [];
  for (const x of sessions) {
    const stream = x.events.filter(
      (e) => (e.k !== "page" || e.device) && (!e.product || matches(e, categoryFilter, skuFilter)),
    );
    if (stream.length > 0) streams.push(stream);
  }

  const actionsByProduct = new Map<string, ParsedRow[]>();
  for (const x of filtered) {
    for (const e of x.events) {
      if (e.product && matches(e, categoryFilter, skuFilter)) {
        let bucket = actionsByProduct.get(e.product);
        if (!bucket) {
          bucket = [];
          actionsByProduct.set(e.product, bucket);
        }
        bucket.push(e);
      }
    }
  }

  // Build lightweight session summaries first; only materialize step strings & timeline for the paginated slice.
  type SessionSummary = {
    events: ParsedRow[];
    entry: string;
    device: string;
    source: string;
    firstDate: string;
    exit: string;
    pv: number;
    seconds: number;
    path: string;
    anomaly: SessionAnomalyAssessment;
  };

  const sessionSummaries: SessionSummary[] = [];
  const dailySources: Record<string, Record<string, number>> = {};
  const dailyDevices: Record<string, Record<string, number>> = {};
  const visitSources: string[] = [];
  const visitDevices: string[] = [];
  const visitEntries: string[] = [];
  const visitPaths: string[] = [];
  let bounceCount = 0;
  let highRiskCount = 0;
  let suspectCount = 0;

  for (let i = sessions.length - 1; i >= 0; i -= 1) {
    const { events, entry, device, source: src, firstDate } = sessions[i];
    const views: ParsedRow[] = [];
    let firstActiveTs = NaN;
    let lastActiveTs = NaN;
    let activeCount = 0;

    for (const e of events) {
      if (e.k === "page") views.push(e);
      if (e.k !== "order" && e.k !== "paid" && e.k !== "failed") {
        activeCount += 1;
        if (!Number.isFinite(firstActiveTs)) firstActiveTs = e._ts;
        lastActiveTs = e._ts;
      }
    }

    const lastView = views.length > 0 ? views[views.length - 1] : undefined;
    const pv = views.length;
    const seconds =
      activeCount < 2 ? 0 : Math.round((lastActiveTs - firstActiveTs) / 1000);
    const pathSeq = views.map((e) => e.path).join(" → ");
    const anomaly = classifySessionAnomaly(
      events.map((e) => ({ ts: e._ts, k: e.k, path: e.path })),
    );

    if (anomaly.level === "high_risk") highRiskCount += 1;
    else if (anomaly.level === "suspect") suspectCount += 1;

    if (pv > 0) {
      visitSources.push(src);
      visitDevices.push(device);
      visitEntries.push(entry);
      visitPaths.push(pathSeq);
      if (pv === 1) bounceCount += 1;

      if (!dailySources[firstDate]) dailySources[firstDate] = {};
      dailySources[firstDate][src] = (dailySources[firstDate][src] ?? 0) + 1;

      if (!dailyDevices[firstDate]) dailyDevices[firstDate] = {};
      dailyDevices[firstDate][device] = (dailyDevices[firstDate][device] ?? 0) + 1;
    }

    sessionSummaries.push({
      events,
      entry,
      device,
      source: src,
      firstDate,
      exit: lastView?.path || "—",
      pv,
      seconds,
      path: pathSeq,
      anomaly,
    });
  }

  const flaggedCount = highRiskCount + suspectCount;
  const anomalySummary = {
    total: sessionSummaries.length,
    flagged: flaggedCount,
    highRisk: highRiskCount,
    suspect: suspectCount,
    normal: Math.max(0, sessionSummaries.length - flaggedCount),
  };

  const anomalyFilter = f.get("anomaly") || "";
  const filteredSummaries =
    anomalyFilter === "flagged"
      ? sessionSummaries.filter((x) => x.anomaly.flagged)
      : anomalyFilter === "high_risk"
        ? sessionSummaries.filter((x) => x.anomaly.level === "high_risk")
        : anomalyFilter === "normal"
          ? sessionSummaries.filter((x) => !x.anomaly.flagged)
          : sessionSummaries;

  const offset = Math.max(0, Number(f.get("offset")) || 0);
  const details: SessionDetailRow[] = filteredSummaries
    .slice(offset, offset + 25)
    .map(({ events, entry, device, source: src, exit, pv, seconds, path, anomaly }) => {
      const rawTimelineEvents = events.map((e) => ({
        ts: e._ts,
        time: formatBeijingTimeFromTs(e._ts),
        k: e.k,
        path: e.path,
        title: e.title,
        sku: e.sku,
      }));
      return {
        entry,
        entryLabel: translateBehaviorPath(entry).label,
        device,
        source: src,
        exit,
        exitLabel: translateBehaviorPath(exit).label,
        pv,
        seconds,
        path,
        start: rawTimelineEvents[0]?.time || formatBeijingTimeFromTs(events[0]._ts),
        steps: rawTimelineEvents.map(
          (e) =>
            `${e.time}  ${e.path ? translateBehaviorPath(e.path).label : BEHAVIOR_EVENT_LABELS[e.k] || labels[e.k] || e.k} ${e.title || ""} ${e.sku || ""}`.trimEnd(),
        ),
        timeline: collapseSessionTimeline(rawTimelineEvents),
        anomaly,
      };
    });

  const metrics = (a: ParsedRow[]) => {
    const visitors = new Set<string>();
    const sessionKeys = new Set<string>();
    for (const e of a) {
      visitors.add(e.v);
      if (e.s) sessionKeys.add(e.v + e.s);
    }
    return [visitors.size, a.length, sessionKeys.size];
  };

  const pagesByDate = new Map<string, ParsedRow[]>();
  for (const e of pages) {
    const dateKey = formatBeijingDateFromTs(e._ts);
    let bucket = pagesByDate.get(dateKey);
    if (!bucket) {
      bucket = [];
      pagesByDate.set(dateKey, bucket);
    }
    bucket.push(e);
  }
  const trend = Array.from(pagesByDate.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, list]) => [date, ...metrics(list)]);

  const eventNames: string[] = [];
  for (const stream of streams) {
    for (const e of stream) {
      if (e.k !== "page") {
        eventNames.push(labels[e.k] || e.k);
      }
    }
  }

  return {
    options,
    metrics: metrics(pages),
    trend,
    dailySources,
    dailyDevices,
    sources: tally(visitSources),
    devices: tally(visitDevices),
    entries: tally(visitEntries),
    bounce: rate(bounceCount, visitSources.length),
    paths: tally(visitPaths),
    details,
    total: filteredSummaries.length,
    anomalySummary,
    visitor: funnel(streams, true),
    session: funnel(streams, false),
    products: Array.from(actionsByProduct.values()).map((a) => {
      if (a.length > 1) a.sort((x, y) => x._ts - y._ts);
      return productRow(a);
    }),
    events: tally(eventNames),
    historical: historicalCount,
    missing: missingCount,
  };
}
