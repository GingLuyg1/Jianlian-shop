const MAX_TELEGRAM_HTML_LENGTH = 3900;

export const BITREFILL_ANOMALY_LABELS = Object.freeze({
  OUT_OF_STOCK: "上游缺货/下架",
  PRICE_DRIFT_CIRCUIT_BREAKER: "涨幅超熔断线",
  COST_CAP_EXCEEDED: "成本超风控上限",
  MARGIN_NEGATIVE: "售价低于成本",
  GLOBAL_LIMIT_EXCEEDED: "触发全局限额",
  UPSTREAM_FETCH_FAILED: "上游临时超时",
  UNSUPPORTED_RECIPIENT_TYPE: "非纯PIN门禁拦截",
  LINK_ONLY_REDEMPTION: "外链卡单转人工复核",
  ESIM_LPA_MISSING: "eSIM缺少LPA转人工复核",
});

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatBeijingTime(input) {
  const date = input instanceof Date ? input : new Date(input || Date.now());
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function shortProductName(name) {
  const clean = String(name ?? "").trim();
  if (!clean) return "";
  return clean.length > 26 ? `${clean.slice(0, 25)}…` : clean;
}

function formatItemTitle(productName, skuTitle) {
  const p = shortProductName(productName);
  const s = String(skuTitle ?? "").trim();
  if (p && s && !p.includes(s)) return `<b>${escapeHtml(p)}</b> · ${escapeHtml(s)}`;
  return `<b>${escapeHtml(p || s || "未知规格")}</b>`;
}

function formatMoney(num) {
  const n = Number(num);
  return Number.isFinite(n) ? n.toFixed(2) : "0.00";
}

function clampHtml(lines) {
  const text = lines.join("\n");
  if (text.length <= MAX_TELEGRAM_HTML_LENGTH) return text;
  const trimmed = [];
  let len = 0;
  for (const line of lines) {
    if (len + line.length + 1 > MAX_TELEGRAM_HTML_LENGTH - 60) {
      trimmed.push("<i>…（内容较长已自动精简，完整明细请在后台查看）</i>");
      break;
    }
    trimmed.push(line);
    len += line.length + 1;
  }
  return trimmed.join("\n");
}

export function formatBitrefillSyncTelegramHtml(input) {
  const {
    mode = "apply",
    usdCnyRate = 7.0,
    markupPercent = 13,
    simMarkupPercent = 12,
    maxPriceDriftPercent = 15,
    scannedSkus = 0,
    priceAdjustments = [],
    stockAdjustments = [],
    anomalies = [],
    failedProductIds = [],
    dailySpendCap = null,
    checkedAt,
  } = input ?? {};

  const upCount = priceAdjustments.filter((a) => Number(a.nextRetailCny) > Number(a.previousRetailCny)).length;
  const downCount = priceAdjustments.filter((a) => Number(a.nextRetailCny) < Number(a.previousRetailCny)).length;
  const oosAdjustments = stockAdjustments.filter((s) => s.nextStatus === "sold_out");
  const restockAdjustments = stockAdjustments.filter((s) => s.nextStatus === "active");

  const anomalyCounts = new Map();
  for (const a of anomalies) {
    const kind = String(a.kind ?? "UPSTREAM_FETCH_FAILED");
    anomalyCounts.set(kind, (anomalyCounts.get(kind) ?? 0) + 1);
  }
  const criticalAnomalies = anomalies.filter((a) => a.kind !== "UPSTREAM_FETCH_FAILED");
  const fetchFailedCount = anomalyCounts.get("UPSTREAM_FETCH_FAILED") ?? 0;

  const unitsText =
    dailySpendCap && dailySpendCap.purchasedUnitsToday != null
      ? dailySpendCap.dailyLimitUnits != null
        ? ` · <code>${dailySpendCap.purchasedUnitsToday} / ${dailySpendCap.dailyLimitUnits} 张</code>${dailySpendCap.unitLimitReached ? " 🔴件数已达上限" : ""}`
        : ` · <code>${dailySpendCap.purchasedUnitsToday} 张</code>`
      : "";
  const capLine = dailySpendCap
    ? dailySpendCap.dailyLimitUsd != null
      ? `<code>$${formatMoney(dailySpendCap.spentTodayUsd)} / $${formatMoney(dailySpendCap.dailyLimitUsd)}</code>${dailySpendCap.limitReached ? " 🔴已达上限" : ""}${unitsText}（北京时间 00:00 重置）`
      : `<code>$${formatMoney(dailySpendCap.spentTodayUsd)}</code>${unitsText}（不限额 · 北京时间 00:00 重置）`
    : "未启用";

  const lines = [
    mode === "apply"
      ? "📊 <b>【Jianlian】Bitrefill 价格与库存巡检日报</b>"
      : "🔎 <b>【Jianlian】Bitrefill 巡检预演简报（Dry-Run）</b>",
    "",
    "<blockquote>" +
      [
        `💱 <b>参考汇率</b>：<code>1 USD = ¥${Number(usdCnyRate).toFixed(4)}</code>`,
        `⚙️ <b>调价策略</b>：礼品卡 <code>+${markupPercent}%</code> · SIM <code>+${simMarkupPercent}%</code> · 熔断 <code>±${maxPriceDriftPercent}%</code>`,
        `🔍 <b>扫描规格</b>：<code>${scannedSkus}</code> 个 SKU`,
        `🏷 <b>自动调价</b>：<code>${priceAdjustments.length}</code> 个（📈 涨 <code>${upCount}</code> · 📉 降 <code>${downCount}</code>）`,
        `📦 <b>库存变动</b>：🔴 售罄 <code>${oosAdjustments.length}</code> · 🟢 恢复 <code>${restockAdjustments.length}</code>`,
        `⚠️ <b>异常拦截</b>：<code>${anomalies.length}</code> 项${criticalAnomalies.length > 0 ? `（重点 <code>${criticalAnomalies.length}</code> 项）` : ""}`,
        `💳 <b>今日采购</b>：${capLine}`,
      ].join("\n") +
      "</blockquote>",
  ];

  // Section: Stock changes
  if (stockAdjustments.length > 0) {
    lines.push("", "<b>📦 库存变动明细</b>");
    for (const s of stockAdjustments.slice(0, 8)) {
      const icon = s.nextStatus === "sold_out" ? "🔴" : "🟢";
      const statusText = s.nextStatus === "sold_out" ? "已标售罄 (0)" : `已恢复在售 (${s.nextStock})`;
      lines.push(`${icon} ${formatItemTitle(s.productName, s.skuTitle)} — <code>${statusText}</code>`);
    }
    if (stockAdjustments.length > 8) {
      lines.push(`<i>…另有 ${stockAdjustments.length - 8} 项库存变动</i>`);
    }
  }

  // Section: Top price changes sorted by absolute drift %
  if (priceAdjustments.length > 0) {
    const topMoved = [...priceAdjustments]
      .sort((a, b) => Math.abs(Number(b.driftPercent ?? 0)) - Math.abs(Number(a.driftPercent ?? 0)))
      .slice(0, 8);
    lines.push("", "<b>📈 重点调价 TOP 榜（按变动幅度排序）</b>");
    for (const item of topMoved) {
      const isUp = Number(item.nextRetailCny) > Number(item.previousRetailCny);
      const arrow = isUp ? "🔺" : "🔻";
      const pct = Math.abs(Number(item.driftPercent ?? 0)).toFixed(1);
      lines.push(
        `${arrow} <code>${isUp ? "+" : "-"}${pct}%</code> ${formatItemTitle(item.productName, item.skuTitle)}\n` +
        `    <code>¥${formatMoney(item.previousRetailCny)} → ¥${formatMoney(item.nextRetailCny)}</code> <i>(成本 $${formatMoney(item.liveUsdCost)})</i>`
      );
    }
    if (priceAdjustments.length > topMoved.length) {
      lines.push(`<i>…其余 ${priceAdjustments.length - topMoved.length} 个常规小幅调价 SKU 已自动同步</i>`);
    }
  }

  // Section: Grouped anomalies
  if (anomalies.length > 0) {
    lines.push("", "<b>⚠️ 风控异常分类汇总</b>");
    const summaryParts = [];
    for (const [kind, count] of anomalyCounts.entries()) {
      const label = BITREFILL_ANOMALY_LABELS[kind] ?? kind;
      summaryParts.push(`${label} <code>${count}</code> 项`);
    }
    lines.push(`• 分类统计：${summaryParts.join(" · ")}`);

    if (criticalAnomalies.length > 0) {
      for (const a of criticalAnomalies.slice(0, 6)) {
        const label = BITREFILL_ANOMALY_LABELS[a.kind] ?? a.kind;
        const costInfo = a.liveUsdCost != null ? `成本 $${formatMoney(a.liveUsdCost)}` : "上游无货";
        lines.push(
          `• [${escapeHtml(label)}] ${formatItemTitle(a.productName, a.skuTitle)} — <code>${costInfo}</code> / 现价 <code>¥${formatMoney(a.currentRetailCny)}</code>`
        );
      }
      if (criticalAnomalies.length > 6) {
        lines.push(`<i>…另有 ${criticalAnomalies.length - 6} 项重点异常</i>`);
      }
    }

    if (fetchFailedCount > 0) {
      const safeSlugs = Array.isArray(failedProductIds)
        ? failedProductIds.map((s) => String(s ?? "").trim()).filter(Boolean).slice(0, 20)
        : [];
      const slugHint = safeSlugs.length > 0 ? `（失败商品：<code>${escapeHtml(safeSlugs.join(", "))}</code>）` : "";
      lines.push(`<i>ℹ️ 其中 ${fetchFailedCount} 项为上游接口临时限流/超时，原价与库存均未改动，下次巡检自动重试。${slugHint}</i>`);
    }
  }

  lines.push(
    "",
    "💡 <b>操作入口</b>：后台「供应商管理 → Bitrefill」可查看全部明细",
    `🕒 <code>${formatBeijingTime(checkedAt)} (北京时间)</code>`
  );

  return clampHtml(lines);
}

export function formatBitrefillSingleAnomalyTelegramHtml(input) {
  const { reason = "Bitrefill 风控异常", usdCnyRate, orderId, anomalies = [], timestamp } = input ?? {};
  const lines = [
    "⚠️ <b>【Jianlian】Bitrefill 风控拦截提醒</b>",
    "",
    "<blockquote>" +
      [
        `📌 <b>触发原因</b>：${escapeHtml(reason)}`,
        ...(orderId ? [`🧾 <b>关联订单</b>：<code>${escapeHtml(orderId)}</code>`] : []),
        ...(usdCnyRate ? [`💱 <b>参考汇率</b>：<code>1 USD = ¥${Number(usdCnyRate).toFixed(2)}</code>`] : []),
        `⚠️ <b>异常数量</b>：<code>${anomalies.length}</code> 项`,
      ].join("\n") +
      "</blockquote>",
  ];

  if (anomalies.length > 0) {
    lines.push("", "<b>异常明细</b>");
    for (const item of anomalies.slice(0, 8)) {
      const label = BITREFILL_ANOMALY_LABELS[item.kind] ?? item.kind;
      const costText = item.liveUsdCost != null ? `$${formatMoney(item.liveUsdCost)}` : "无货/未知";
      const capText = item.currentMaxUnitCostUsd != null ? `$${formatMoney(item.currentMaxUnitCostUsd)}` : "未设";
      lines.push(
        `• [${escapeHtml(label)}] ${formatItemTitle(item.productName, item.skuTitle)}\n` +
        `    <code>实价 ${costText}</code> / <code>上限 ${capText}</code> / <code>售价 ¥${formatMoney(item.currentRetailCny)}</code>`
      );
    }
    if (anomalies.length > 8) {
      lines.push(`<i>…另有 ${anomalies.length - 8} 项异常，请在后台查看</i>`);
    }
  }

  lines.push(
    "",
    "💡 请在后台「供应商管理 → Bitrefill」核对并处理",
    `🕒 <code>${formatBeijingTime(timestamp)} (北京时间)</code>`
  );

  return clampHtml(lines);
}
