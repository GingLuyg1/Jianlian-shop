export type StructuredSimMetric = {
  label: string;
  value: string;
  sub: string;
  tone: "emerald" | "amber" | "rose" | "slate";
};

export type StructuredSimHighlight = {
  title: string;
  desc: string;
};

export type StructuredSimTariffRow = {
  label: string;
  value: string;
};

export type ParsedStructuredSimDetail = {
  badge: string;
  summary: string;
  metrics: StructuredSimMetric[];
  highlights: StructuredSimHighlight[];
  tariffs: StructuredSimTariffRow[];
  useCases: string[];
  cautions: string[];
  shipping: string[];
};

const SECTION_HEADER_RE = /^【([^】]+)】(.*)$/;

function inferMetricTone(label: string, value: string): StructuredSimMetric["tone"] {
  const text = `${label} ${value}`;
  if (/免费|0\s*月租|零月租|免月租|免实名|免邮|支持|高速|无限/i.test(text)) return "emerald";
  if (/不可续|不支持|无号码|不含|仅限|需实名|到付|有限/i.test(text)) return "rose";
  if (/保号|天|年|月|充|激活/i.test(text)) return "amber";
  return "slate";
}

function stripListPrefix(line: string): string {
  return line.replace(/^(?:[·•\-*]|\d+[.、)])\s*/, "").trim();
}

export function hasStructuredSimDetail(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== "string") return false;
  return raw.includes("【卡种定位】") && raw.includes("【核心参数】");
}

export function parseStructuredSimDetail(raw: string | null | undefined): ParsedStructuredSimDetail | null {
  if (!hasStructuredSimDetail(raw)) return null;

  const sections = new Map<string, string[]>();
  let currentKey = "";

  for (const rawLine of String(raw).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(SECTION_HEADER_RE);
    if (match) {
      currentKey = match[1].trim();
      const inlineRest = match[2].trim();
      if (!sections.has(currentKey)) sections.set(currentKey, []);
      if (inlineRest) sections.get(currentKey)!.push(inlineRest);
      continue;
    }
    if (currentKey) {
      sections.get(currentKey)!.push(line);
    }
  }

  const badge = (sections.get("卡种定位") ?? []).join(" · ").trim();
  const summary = (sections.get("核心摘要") ?? []).join(" ").trim();

  const metrics: StructuredSimMetric[] = [];
  for (const rawLine of sections.get("核心参数") ?? []) {
    const clean = stripListPrefix(rawLine);
    const colonIdx = clean.search(/[：:]/);
    if (colonIdx === -1) continue;
    const label = clean.slice(0, colonIdx).trim();
    const rest = clean.slice(colonIdx + 1).trim();
    const [valPart, ...subParts] = rest.split(/[｜|]/);
    const value = (valPart ?? "").trim();
    const sub = subParts.join(" · ").trim();
    if (label && value) {
      metrics.push({
        label,
        value,
        sub: sub || "以运营商最新规则为准",
        tone: inferMetricTone(label, value),
      });
    }
  }

  const highlights: StructuredSimHighlight[] = [];
  for (const rawLine of sections.get("核心亮点") ?? []) {
    const clean = stripListPrefix(rawLine);
    const sepIdx = clean.search(/[｜|：:]/);
    if (sepIdx !== -1) {
      const title = clean.slice(0, sepIdx).trim();
      const desc = clean.slice(sepIdx + 1).trim();
      if (title && desc) {
        highlights.push({ title, desc });
        continue;
      }
    }
    if (clean) {
      highlights.push({ title: clean.slice(0, 18), desc: clean });
    }
  }

  const tariffs: StructuredSimTariffRow[] = [];
  for (const rawLine of sections.get("资费与套餐明细") ?? []) {
    const clean = stripListPrefix(rawLine);
    if (!clean) continue;
    const colonIdx = clean.search(/[：:]/);
    if (colonIdx > 0 && colonIdx <= 24) {
      tariffs.push({
        label: clean.slice(0, colonIdx).trim(),
        value: clean.slice(colonIdx + 1).trim(),
      });
    } else {
      tariffs.push({ label: "说明", value: clean });
    }
  }

  const useCases = (sections.get("适用场景") ?? []).map(stripListPrefix).filter(Boolean);
  const cautions = (sections.get("购前须知与避坑") ?? sections.get("防扯皮购前须知") ?? [])
    .map(stripListPrefix)
    .filter(Boolean);
  const shipping = (sections.get("发货与售后") ?? []).map(stripListPrefix).filter(Boolean);

  if (!badge && metrics.length === 0) return null;

  return {
    badge: badge || "海外原生通信卡",
    summary,
    metrics: metrics.slice(0, 4),
    highlights: highlights.slice(0, 4),
    tariffs,
    useCases,
    cautions,
    shipping,
  };
}
