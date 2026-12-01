export type HeroCarouselSizingMode = "fixed_height" | "aspect_ratio";
export type HeroBannerObjectFit = "cover" | "contain";
export type HeroBannerViewportTier = "mobile" | "desktop" | "wide";

export type HeroBannerVariant = {
  id: string;
  label: string;
  enabled: boolean;
  desktopImage: string;
  wideImage?: string;
  mobileImage?: string;
  alt: string;
  objectFit: HeroBannerObjectFit;
  backgroundColor: string;
  backgroundGradient?: string;
  edgeFeather?: boolean;
  desktopFocusX: number;
  desktopFocusY: number;
  mobileFocusX: number;
  mobileFocusY: number;
  scalePercent: number;
};

export type HeroCarouselSlideConfig = {
  id: string;
  title: string;
  enabled: boolean;
  href: string;
  openInNewTab: boolean;
  badgeLabel: string;
  showBottomScrim: boolean;
  randomizeVariant: boolean;
  variants: HeroBannerVariant[];
};

export type HomeHeroCarouselConfig = {
  version: number;
  autoplayIntervalMs: number;
  sizingMode: HeroCarouselSizingMode;
  desktopHeightLg: number;
  desktopHeightXl: number;
  desktopHeight2xl: number;
  mobileHeight: number;
  desktopAspectRatio: number;
  mobileAspectRatio: number;
  maxDesktopHeight: number;
  slides: HeroCarouselSlideConfig[];
};

export const HERO_ASPECT_PRESETS = [
  { label: "3 : 1（原图标准宽幅）", ratio: 3.0 },
  { label: "16 : 5（3.2 : 1 舒展）", ratio: 3.2 },
  { label: "4 : 1（主流宽屏）", ratio: 4.0 },
  { label: "4.25 : 1（1440px 紧凑）", ratio: 4.25 },
  { label: "5.1 : 1（1920px 齐平）", ratio: 5.1 },
] as const;

export const DEFAULT_HOME_HERO_CAROUSEL_CONFIG: HomeHeroCarouselConfig = {
  version: 4,
  autoplayIntervalMs: 4500,
  sizingMode: "fixed_height",
  desktopHeightLg: 288,
  desktopHeightXl: 300,
  desktopHeight2xl: 324,
  mobileHeight: 220,
  desktopAspectRatio: 4.8,
  mobileAspectRatio: 1.6,
  maxDesktopHeight: 380,
  slides: [
    {
      id: "jianlian-brand-showcase",
      title: "Jianlian.shop 一站式数字商品服务",
      enabled: true,
      href: "/products/all",
      openInNewTab: false,
      badgeLabel: "浏览全部商品",
      showBottomScrim: false,
      randomizeVariant: true,
      variants: [
        {
          id: "brand-wood-20261201",
          label: "套图一 · 深木绿光影黑手机",
          enabled: true,
          desktopImage: "/assets/banners/brand-hero-20261201-s1-desktop-v2.webp",
          wideImage: "/assets/banners/brand-hero-20261201-s1-wide-v2.webp",
          mobileImage: "/assets/banners/brand-hero-20261201-s1-mobile-v2.webp",
          alt: "Jianlian.shop 一站式数字商品服务 · AI会员 · 国际SIM卡 · 礼品卡 · 数字账号（深木光影版）",
          objectFit: "cover",
          backgroundColor: "#262a1f",
          edgeFeather: false,
          desktopFocusX: 50,
          desktopFocusY: 50,
          mobileFocusX: 50,
          mobileFocusY: 50,
          scalePercent: 100,
        },
        {
          id: "brand-minimal-20261201",
          label: "套图二 · 暖纸几何极简风",
          enabled: true,
          desktopImage: "/assets/banners/brand-hero-20261201-s2-desktop-v2.webp",
          wideImage: "/assets/banners/brand-hero-20261201-s2-wide-v2.webp",
          mobileImage: "/assets/banners/brand-hero-20261201-s2-mobile-v2.webp",
          alt: "Jianlian.shop 一站式数字商品服务 · AI会员 · 国际SIM卡 · 礼品卡 · 数字账号（暖纸极简版）",
          objectFit: "cover",
          backgroundColor: "#f5eee3",
          edgeFeather: false,
          desktopFocusX: 50,
          desktopFocusY: 50,
          mobileFocusX: 50,
          mobileFocusY: 50,
          scalePercent: 100,
        },
        {
          id: "brand-sage-20261201",
          label: "套图三 · 浅绿磨砂数字卡台",
          enabled: true,
          desktopImage: "/assets/banners/brand-hero-20261201-s3-desktop-v2.webp",
          wideImage: "/assets/banners/brand-hero-20261201-s3-wide-v2.webp",
          mobileImage: "/assets/banners/brand-hero-20261201-s3-mobile-v2.webp",
          alt: "Jianlian.shop 一站式数字商品服务 · AI会员 · 国际SIM卡 · 礼品卡 · 数字账号（浅绿磨砂版）",
          objectFit: "cover",
          backgroundColor: "#e6ece0",
          edgeFeather: false,
          desktopFocusX: 50,
          desktopFocusY: 50,
          mobileFocusX: 50,
          mobileFocusY: 48,
          scalePercent: 100,
        },
        {
          id: "brand-paris-20261201",
          label: "套图四 · 巴黎晨光天际线",
          enabled: true,
          desktopImage: "/assets/banners/brand-hero-20261201-s4-desktop-v2.webp",
          wideImage: "/assets/banners/brand-hero-20261201-s4-wide-v2.webp",
          mobileImage: "/assets/banners/brand-hero-20261201-s4-mobile-v2.webp",
          alt: "Jianlian.shop 一站式数字商品服务 · AI会员 · 国际SIM卡 · 礼品卡 · 数字账号（晨光天际线版）",
          objectFit: "cover",
          backgroundColor: "#f3eadb",
          edgeFeather: false,
          desktopFocusX: 50,
          desktopFocusY: 50,
          mobileFocusX: 50,
          mobileFocusY: 48,
          scalePercent: 100,
        },
      ],
    },
    {
      id: "naifuair-promo",
      title: "奶芙云 · NaifuAir — 高速机场 · Tk专线 · Claude环境",
      enabled: true,
      href: "https://naifuair.com",
      openInNewTab: true,
      badgeLabel: "访问 naifuair.com",
      showBottomScrim: true,
      randomizeVariant: true,
      variants: [
        {
          id: "sunset-balcony",
          label: "暮色露台版",
          enabled: true,
          desktopImage: "/assets/banners/naifuair-hero-banner-v3-1.webp",
          wideImage: "/assets/banners/naifuair-hero-banner-v3-1.webp",
          mobileImage: "/assets/banners/naifuair-hero-banner-v3-1.webp",
          alt: "奶芙云 · NaifuAir — 高速机场 · Tk专线 · Claude环境（暮色露台版）",
          objectFit: "cover",
          backgroundColor: "#11151d",
          edgeFeather: false,
          desktopFocusX: 50,
          desktopFocusY: 38,
          mobileFocusX: 58,
          mobileFocusY: 38,
          scalePercent: 100,
        },
        {
          id: "palace-steps",
          label: "圣殿长阶版",
          enabled: true,
          desktopImage: "/assets/banners/naifuair-hero-banner-v3-2.webp",
          wideImage: "/assets/banners/naifuair-hero-banner-v3-2.webp",
          mobileImage: "/assets/banners/naifuair-hero-banner-v3-2-mobile.webp",
          alt: "奶芙云 · NaifuAir — 高速机场 · Tk专线 · Claude环境（圣殿长阶版）",
          objectFit: "cover",
          backgroundColor: "#11151d",
          edgeFeather: false,
          desktopFocusX: 50,
          desktopFocusY: 32,
          mobileFocusX: 50,
          mobileFocusY: 46,
          scalePercent: 100,
        },
        {
          id: "rain-field",
          label: "雨境古战场版",
          enabled: true,
          desktopImage: "/assets/banners/naifuair-hero-banner-v2-3.webp",
          wideImage: "/assets/banners/naifuair-hero-banner-v2-3.webp",
          mobileImage: "/assets/banners/naifuair-hero-banner-v2-3.webp",
          alt: "奶芙云 · NaifuAir — 高速机场 · Tk专线 · Claude环境（雨境版）",
          objectFit: "cover",
          backgroundColor: "#11151d",
          edgeFeather: false,
          desktopFocusX: 50,
          desktopFocusY: 26,
          mobileFocusX: 75,
          mobileFocusY: 28,
          scalePercent: 100,
        },
      ],
    },
  ],
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function clampRound(value: unknown, min: number, max: number, fallback: number): number {
  return Math.round(clampNumber(value, min, max, fallback));
}

export function isSafeHeroUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  return /^https:\/\/[^\s]+$/i.test(trimmed);
}

function sanitizeImageUrl(value: unknown, fallback = ""): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.length > 1000) return fallback;
  if (isSafeHeroUrl(raw)) return raw;
  return fallback;
}

function sanitizeHref(value: unknown, fallback = ""): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  if (raw.length > 500) return fallback;
  if (isSafeHeroUrl(raw)) return raw;
  return fallback;
}

function sanitizeColor(value: unknown, fallback: string): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (/^#[0-9a-fA-F]{3,8}$/.test(raw)) return raw;
  return fallback;
}

function sanitizeGradient(value: unknown): string | undefined {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.length > 220) return undefined;
  if (/^linear-gradient\([0-9a-zA-Z#%,.\s()-]+\)$/.test(raw)) return raw;
  return undefined;
}

function normalizeVariant(raw: unknown, index: number): HeroBannerVariant | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const desktopImage = sanitizeImageUrl(item.desktopImage);
  if (!desktopImage) return null;
  const wideImage = sanitizeImageUrl(item.wideImage) || undefined;
  const mobileImage = sanitizeImageUrl(item.mobileImage) || undefined;
  const id = String(item.id ?? `variant-${index + 1}`)
    .trim()
    .slice(0, 64) || `variant-${index + 1}`;
  const label = String(item.label ?? `素材 ${index + 1}`)
    .trim()
    .slice(0, 60) || `素材 ${index + 1}`;
  const alt = String(item.alt ?? label)
    .trim()
    .slice(0, 160) || label;

  return {
    id,
    label,
    enabled: item.enabled !== false,
    desktopImage,
    wideImage,
    mobileImage,
    alt,
    objectFit: item.objectFit === "contain" ? "contain" : "cover",
    backgroundColor: sanitizeColor(item.backgroundColor, "#11151d"),
    backgroundGradient: sanitizeGradient(item.backgroundGradient),
    edgeFeather: Boolean(item.edgeFeather),
    desktopFocusX: clampRound(item.desktopFocusX, 0, 100, 50),
    desktopFocusY: clampRound(item.desktopFocusY, 0, 100, 50),
    mobileFocusX: clampRound(item.mobileFocusX, 0, 100, 50),
    mobileFocusY: clampRound(item.mobileFocusY, 0, 100, 50),
    scalePercent: clampRound(item.scalePercent, 70, 150, 100),
  };
}

function normalizeSlide(raw: unknown, index: number): HeroCarouselSlideConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const rawVariants = Array.isArray(item.variants) ? item.variants : [];
  const variants = rawVariants
    .slice(0, 12)
    .map((v, vIdx) => normalizeVariant(v, vIdx))
    .filter((v): v is HeroBannerVariant => v !== null);

  if (variants.length === 0) return null;

  const id = String(item.id ?? `slide-${index + 1}`)
    .trim()
    .slice(0, 64) || `slide-${index + 1}`;
  const title = String(item.title ?? `轮播画面 ${index + 1}`)
    .trim()
    .slice(0, 120) || `轮播画面 ${index + 1}`;

  return {
    id,
    title,
    enabled: item.enabled !== false,
    href: sanitizeHref(item.href),
    openInNewTab: Boolean(item.openInNewTab),
    badgeLabel: String(item.badgeLabel ?? "")
      .trim()
      .slice(0, 40),
    showBottomScrim: Boolean(item.showBottomScrim),
    randomizeVariant: item.randomizeVariant !== false,
    variants,
  };
}

export function normalizeHomeHeroCarouselConfig(raw: unknown): HomeHeroCarouselConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_HOME_HERO_CAROUSEL_CONFIG;
  const obj = raw as Record<string, unknown>;
  const rawSlides = Array.isArray(obj.slides) ? obj.slides : null;
  const normalizedSlides = rawSlides
    ? rawSlides
        .slice(0, 8)
        .map((s, idx) => normalizeSlide(s, idx))
        .filter((s): s is HeroCarouselSlideConfig => s !== null)
    : [];

  const slides = normalizedSlides.length > 0 ? normalizedSlides : DEFAULT_HOME_HERO_CAROUSEL_CONFIG.slides;

  return {
    version: clampRound(obj.version, 1, 99, DEFAULT_HOME_HERO_CAROUSEL_CONFIG.version),
    autoplayIntervalMs: clampRound(obj.autoplayIntervalMs, 2000, 15000, DEFAULT_HOME_HERO_CAROUSEL_CONFIG.autoplayIntervalMs),
    sizingMode: obj.sizingMode === "aspect_ratio" ? "aspect_ratio" : "fixed_height",
    desktopHeightLg: clampRound(obj.desktopHeightLg, 160, 560, DEFAULT_HOME_HERO_CAROUSEL_CONFIG.desktopHeightLg),
    desktopHeightXl: clampRound(obj.desktopHeightXl, 160, 560, DEFAULT_HOME_HERO_CAROUSEL_CONFIG.desktopHeightXl),
    desktopHeight2xl: clampRound(obj.desktopHeight2xl, 160, 600, DEFAULT_HOME_HERO_CAROUSEL_CONFIG.desktopHeight2xl),
    mobileHeight: clampRound(obj.mobileHeight, 140, 460, DEFAULT_HOME_HERO_CAROUSEL_CONFIG.mobileHeight),
    desktopAspectRatio: Number(clampNumber(obj.desktopAspectRatio, 1.5, 7, DEFAULT_HOME_HERO_CAROUSEL_CONFIG.desktopAspectRatio).toFixed(2)),
    mobileAspectRatio: Number(clampNumber(obj.mobileAspectRatio, 0.8, 4, DEFAULT_HOME_HERO_CAROUSEL_CONFIG.mobileAspectRatio).toFixed(2)),
    maxDesktopHeight: clampRound(obj.maxDesktopHeight, 220, 640, DEFAULT_HOME_HERO_CAROUSEL_CONFIG.maxDesktopHeight),
    slides,
  };
}

export function resolveVariantImageForViewport(
  variant: HeroBannerVariant,
  tier: HeroBannerViewportTier
): string {
  if (tier === "mobile") {
    return variant.mobileImage || variant.desktopImage || variant.wideImage || "";
  }
  if (tier === "wide") {
    return variant.wideImage || variant.desktopImage || variant.mobileImage || "";
  }
  return variant.desktopImage || variant.wideImage || variant.mobileImage || "";
}
