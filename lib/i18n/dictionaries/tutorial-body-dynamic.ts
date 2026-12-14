import type { DynamicPatternRule } from "../dynamic-patterns";

export const TUTORIAL_BODY_DYNAMIC_PATTERNS: ReadonlyArray<DynamicPatternRule> = [
  {
    pattern: /^已阅读\s*(\d+)%[，,]\s*点击回到顶部$/,
    replace: (m) => `Read ${m[1]}% · Back to Top`,
  },
  {
    pattern: /^查看大图[：:]\s*(.+)$/,
    replace: (m, tr) => `View full image: ${tr(m[1])}`,
  },
  {
    pattern: /^激活图解\s*(\S+)\s*[·•]\s*(.+)$/,
    replace: (m, tr) => `Activation Guide ${m[1]} · ${tr(m[2])}`,
  },
  {
    pattern: /^(.+?)\s+配图\s*(\d+)$/,
    replace: (m, tr) => `${tr(m[1])} Illustration ${m[2]}`,
  },
  {
    pattern: /^附加信息\s*(\d+)$/,
    replace: (m) => `Extra Info ${m[1]}`,
  },
  {
    pattern: /^(.+?)字段顺序$/,
    replace: (m, tr) => `${tr(m[1])} Field Order`,
  },
  {
    pattern: /^(.+?)已复制到剪贴板$/,
    replace: (m, tr) => `${tr(m[1])} copied to clipboard`,
  },
  {
    pattern: /^已复制\s+(.+)$/,
    replace: (m, tr) => `Copied ${tr(m[1])}`,
  },
  {
    pattern: /^(.+?)正文$/,
    replace: (m, tr) => `${tr(m[1])} Content`,
  },
];
