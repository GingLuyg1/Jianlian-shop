"use client";

import { useState, type ReactNode } from "react";
import { Globe2 } from "lucide-react";

import { cn } from "@/lib/utils";

type LocalAssetLogo = {
  src: string;
  /** 仅当原图四周留透明边或圆形时补同色底，绝不套厚白框 */
  bgClass?: string;
  /** 针对原图自带细白边做轻微光学裁切放大，保持满幅统一尺寸 */
  scaleClass?: string;
};

/**
 * 统一平台 code 别名归一：兼容全球接码（5SIM）与 API 接码（g_api_*）两套代码
 */
const CODE_ALIASES: Record<string, string> = {
  chatgpt: "openai",
  gpt: "openai",
  claude: "claudeai",
  anthropic: "claudeai",
  x: "twitter",
  xai: "grok",
  kakao: "kakaotalk",
  museai: "muse",
  windsurf: "devin",
  anymail: "mail",
  zoom: "zoomus",
  lovable: "lovabledev",
  kling: "klingai",
  gmail: "google",
  outlook: "microsoft",
};

function resolveCanonicalCode(rawCode: string): string {
  const cleaned = rawCode.trim().toLowerCase().replace(/^g_api_/, "");
  return CODE_ALIASES[cleaned] ?? cleaned;
}

/**
 * 复用站点 public/assets/ 已有高清满幅品牌 Logo（零外部 CDN 依赖、无多余白框套娃）
 */
const LOCAL_ASSET_LOGOS: Record<string, LocalAssetLogo> = {
  telegram: { src: "/assets/digital-telegram.svg" },
  openai: { src: "/assets/ai-chatgpt-icon.jpg", scaleClass: "scale-[1.06]" },
  whatsapp: { src: "/assets/digital-whatsapp.svg" },
  discord: { src: "/assets/digital-discord.png" },
  claudeai: { src: "/assets/ai-claude-icon.jpg" },
  grok: { src: "/assets/ai-grok-icon.jpg" },
  gemini: { src: "/assets/ai-gemini-icon.jpg" },
  muse: { src: "/assets/ai-muse-icon.png" },
  apple: { src: "/assets/digital-apple-id.svg" },
  tiktok: { src: "/assets/digital-tiktok.svg" },
  twitter: { src: "/assets/digital-x.svg" },
  instagram: { src: "/assets/digital-instagram.svg" },
  facebook: { src: "/assets/digital-facebook.svg" },
  microsoft: { src: "/assets/digital-outlook.svg" },
  amazon: { src: "/assets/giftcard-amazon.svg" },
  wechat: { src: "/assets/wechat-pay-icon.jpg" },
  alipay: { src: "/assets/alipay-icon.jpg" },
  linkedin: { src: "/assets/digital-linkedin.png" },
  steam: { src: "/assets/digital-steam.svg", bgClass: "bg-[#00558c]" },
  twitch: { src: "/assets/digital-twitch.svg" },
  netflix: { src: "/assets/giftcard-netflix-v2.png" },
  airbnb: { src: "/assets/giftcard-airbnb.svg" },
  blizzard: { src: "/assets/giftcard-blizzard.svg" },
  youtube: { src: "/assets/digital-youtube.svg" },
  github: { src: "/assets/digital-github.png" },
  threads: { src: "/assets/digital-threads.png" },
  binance: { src: "/assets/binance-pay-icon.jpg" },
};

const APP_FALLBACK_THEME: Record<string, { abbr: string; bg: string }> = {
  telegram: { abbr: "TG", bg: "bg-sky-500 text-white" },
  openai: { abbr: "AI", bg: "bg-emerald-600 text-white" },
  google: { abbr: "G", bg: "bg-blue-600 text-white" },
  googlevoice: { abbr: "GV", bg: "bg-emerald-500 text-white" },
  whatsapp: { abbr: "WA", bg: "bg-green-600 text-white" },
  discord: { abbr: "DC", bg: "bg-indigo-600 text-white" },
  claudeai: { abbr: "CL", bg: "bg-amber-600 text-white" },
  perplexity: { abbr: "PX", bg: "bg-teal-600 text-white" },
  poeai: { abbr: "PO", bg: "bg-violet-600 text-white" },
  deepseek: { abbr: "DS", bg: "bg-blue-700 text-white" },
  apple: { abbr: "AP", bg: "bg-slate-900 text-white" },
  tiktok: { abbr: "TT", bg: "bg-zinc-900 text-white" },
  twitter: { abbr: "X", bg: "bg-neutral-900 text-white" },
  instagram: { abbr: "IG", bg: "bg-pink-600 text-white" },
  facebook: { abbr: "FB", bg: "bg-blue-700 text-white" },
  redbook: { abbr: "红", bg: "bg-rose-600 text-white" },
  microsoft: { abbr: "MS", bg: "bg-cyan-600 text-white" },
  amazon: { abbr: "AZ", bg: "bg-orange-500 text-white" },
  line: { abbr: "LN", bg: "bg-emerald-500 text-white" },
  wechat: { abbr: "WX", bg: "bg-green-500 text-white" },
  tencentqq: { abbr: "QQ", bg: "bg-sky-600 text-white" },
  steam: { abbr: "ST", bg: "bg-slate-800 text-white" },
  paypal: { abbr: "PP", bg: "bg-blue-800 text-white" },
  wise: { abbr: "WS", bg: "bg-lime-600 text-white" },
  revolut: { abbr: "RV", bg: "bg-slate-900 text-white" },
  coinbase: { abbr: "CB", bg: "bg-blue-600 text-white" },
  cryptocom: { abbr: "CR", bg: "bg-indigo-900 text-white" },
  alipay: { abbr: "支", bg: "bg-sky-600 text-white" },
  uber: { abbr: "UB", bg: "bg-slate-900 text-white" },
  airbnb: { abbr: "AB", bg: "bg-rose-500 text-white" },
  grabtaxi: { abbr: "GR", bg: "bg-emerald-600 text-white" },
  netflix: { abbr: "NF", bg: "bg-red-600 text-white" },
  spotify: { abbr: "SP", bg: "bg-emerald-500 text-white" },
  twitch: { abbr: "TW", bg: "bg-purple-600 text-white" },
  bilibili: { abbr: "B", bg: "bg-pink-500 text-white" },
  snapchat: { abbr: "SC", bg: "bg-yellow-400 text-slate-950" },
  linkedin: { abbr: "IN", bg: "bg-sky-700 text-white" },
  reddit: { abbr: "RD", bg: "bg-orange-600 text-white" },
  bluesky: { abbr: "BS", bg: "bg-sky-500 text-white" },
  tinder: { abbr: "TD", bg: "bg-rose-500 text-white" },
  bumble: { abbr: "BM", bg: "bg-amber-400 text-slate-950" },
  ebay: { abbr: "EB", bg: "bg-red-500 text-white" },
  shopee: { abbr: "SH", bg: "bg-orange-600 text-white" },
  lazada: { abbr: "LZ", bg: "bg-indigo-600 text-white" },
  temu: { abbr: "TM", bg: "bg-orange-500 text-white" },
  shein: { abbr: "SN", bg: "bg-zinc-900 text-white" },
  taobao: { abbr: "淘", bg: "bg-orange-600 text-white" },
  jd: { abbr: "JD", bg: "bg-red-600 text-white" },
  yahoo: { abbr: "YH", bg: "bg-purple-700 text-white" },
  protonmail: { abbr: "PM", bg: "bg-violet-700 text-white" },
  naver: { abbr: "NV", bg: "bg-green-600 text-white" },
  kakaotalk: { abbr: "KK", bg: "bg-yellow-400 text-slate-950" },
  zalo: { abbr: "ZL", bg: "bg-blue-500 text-white" },
  signal: { abbr: "SG", bg: "bg-blue-600 text-white" },
  viber: { abbr: "VB", bg: "bg-purple-600 text-white" },
};

const FALLBACK_PALETTE = [
  "bg-orange-500 text-white",
  "bg-sky-600 text-white",
  "bg-emerald-600 text-white",
  "bg-indigo-600 text-white",
  "bg-rose-500 text-white",
  "bg-teal-600 text-white",
  "bg-violet-600 text-white",
  "bg-amber-600 text-white",
];

function getFallbackBadge(code: string) {
  const exact = APP_FALLBACK_THEME[code];
  if (exact) return exact;
  let hash = 0;
  for (let i = 0; i < code.length; i += 1) {
    hash = (hash * 31 + code.charCodeAt(i)) >>> 0;
  }
  return {
    abbr: code.slice(0, 2).toUpperCase(),
    bg: FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length],
  };
}

/**
 * 常用高频平台内置满幅矢量品牌 Logo（覆盖全球接码 + API 邮箱接码，无外链、极速渲染、永不破图）
 */
function renderInlineBrandSvg(code: string): ReactNode | null {
  switch (code) {
    case "google":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FFFFFF" />
          <g transform="translate(6 6) scale(0.833)">
            <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.86l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z" />
            <path fill="#FBBC05" d="M5.28 14.33A7.22 7.22 0 0 1 4.9 12c0-.81.14-1.6.38-2.33V6.58H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.42l3.99-3.09Z" />
            <path fill="#EA4335" d="M12 4.71c1.76 0 3.34.61 4.58 1.79l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.58l3.99 3.09C6.23 6.82 8.88 4.71 12 4.71Z" />
          </g>
        </svg>
      );
    case "googlevoice":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#188038" />
          <path
            fill="#FFFFFF"
            d="M16 7a9 9 0 0 0-9 9c0 1.9.6 3.65 1.61 5.09L7.4 24.6a.75.75 0 0 0 .96.95l3.52-1.2A8.96 8.96 0 0 0 16 25a9 9 0 1 0 0-18Zm4.25 12.16-.96.96a1.45 1.45 0 0 1-1.45.36c-1.95-.58-4.74-3.37-5.32-5.32a1.45 1.45 0 0 1 .36-1.45l.96-.96a.85.85 0 0 1 1.2 0l1.15 1.15a.85.85 0 0 1 0 1.2l-.45.45c.4.87 1.34 1.81 2.21 2.21l.45-.45a.85.85 0 0 1 1.2 0l1.15 1.15a.85.85 0 0 1 0 1.2Z"
          />
        </svg>
      );
    case "cursor":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#0B0F17" />
          <path fill="#FFFFFF" d="M16 5.5 25 10.7v10.6L16 26.5 7 21.3V10.7L16 5.5Z" fillOpacity="0.16" />
          <path fill="#FFFFFF" d="M16 6.2 24.4 11 16 15.8 7.6 11 16 6.2Z" />
          <path fill="#CBD5E1" d="M24.4 11v10L16 25.8V15.8L24.4 11Z" />
          <path fill="#64748B" d="M7.6 11v10l8.4 4.8V15.8L7.6 11Z" />
        </svg>
      );
    case "openrouter":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#5B5CF6" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="M7 16h5.5c2.2 0 3.2-4.8 5.8-4.8h5.2M12.5 16c2.2 0 3.2 4.8 5.8 4.8h5.2M20.8 8.7 23.8 11.2 20.8 13.7M20.8 18.3 23.8 20.8 20.8 23.3" />
        </svg>
      );
    case "manus":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#111827" />
          <path fill="#FFFFFF" d="M9.5 22V10.2h2.7l3.8 6.4 3.8-6.4h2.7V22h-2.5v-7.5l-3.3 5.4h-1.4L12 14.5V22H9.5Z" />
          <circle cx="16" cy="7.6" r="1.4" fill="#38BDF8" />
        </svg>
      );
    case "devin":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="tp-windsurf-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#06B6D4" />
              <stop offset="100%" stopColor="#0F766E" />
            </linearGradient>
          </defs>
          <rect width="32" height="32" fill="url(#tp-windsurf-g)" />
          <path fill="#FFFFFF" d="M7.5 11.5c3.2 0 4.5 2.4 6.5 2.4s3.1-2.4 6.2-2.4c2.1 0 3.5.9 4.3 1.9l-2 2.4c-.6-.7-1.4-1.2-2.3-1.2-2 0-3.1 2.4-6.2 2.4-3.1 0-4.4-2.4-6.5-2.4v-3.1Zm0 6.2c3.2 0 4.5 2.4 6.5 2.4s3.1-2.4 6.2-2.4c2.1 0 3.5.9 4.3 1.9l-2 2.4c-.6-.7-1.4-1.2-2.3-1.2-2 0-3.1 2.4-6.2 2.4-3.1 0-4.4-2.4-6.5-2.4v-3.1Z" />
        </svg>
      );
    case "klingai":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="tp-kling-g" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#059669" />
              <stop offset="55%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#34D399" />
            </linearGradient>
          </defs>
          <rect width="32" height="32" fill="url(#tp-kling-g)" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" d="M11 9v14M20.8 9.5 13 16l8 6.5" />
          <circle cx="22.5" cy="9.5" r="1.7" fill="#FFFFFF" />
        </svg>
      );
    case "elevenlabs":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#0F172A" />
          <rect x="11.2" y="8.5" width="3.3" height="15" rx="1" fill="#FFFFFF" />
          <rect x="17.5" y="8.5" width="3.3" height="15" rx="1" fill="#FFFFFF" />
        </svg>
      );
    case "lovabledev":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="tp-lovable-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FF5F6D" />
              <stop offset="52%" stopColor="#EC4899" />
              <stop offset="100%" stopColor="#6366F1" />
            </linearGradient>
          </defs>
          <rect width="32" height="32" fill="url(#tp-lovable-g)" />
          <path fill="#FFFFFF" d="M16 23.4c-.3 0-.6-.1-.8-.3C11.3 19.7 8.5 17 8.5 13.7c0-2.5 1.9-4.5 4.3-4.5 1.4 0 2.6.7 3.2 1.8.6-1.1 1.8-1.8 3.2-1.8 2.4 0 4.3 2 4.3 4.5 0 3.3-2.8 6-6.7 9.4-.2.2-.5.3-.8.3Z" />
        </svg>
      );
    case "genspark":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="tp-genspark-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#7C3AED" />
            </linearGradient>
          </defs>
          <rect width="32" height="32" fill="url(#tp-genspark-g)" />
          <path fill="#FFFFFF" d="M16 6.8 18.2 13.8 25.2 16 18.2 18.2 16 25.2 13.8 18.2 6.8 16 13.8 13.8 16 6.8Z" />
        </svg>
      );
    case "vercel":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#09090B" />
          <path fill="#FFFFFF" d="m16 8.2 9 15.6H7L16 8.2Z" />
        </svg>
      );
    case "aws":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#232F3E" />
          <text x="16" y="17.5" textAnchor="middle" fill="#FFFFFF" fontSize="9.8" fontWeight="900" fontFamily="system-ui, sans-serif">
            aws
          </text>
          <path fill="none" stroke="#FF9900" strokeWidth="2.1" strokeLinecap="round" d="M8.5 21.3c4.6 2.8 10.4 2.8 15 0" />
          <path fill="#FF9900" d="m22.2 19.6 2.9.6-.9 2.8-2-3.4Z" />
        </svg>
      );
    case "adobe":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FA0F00" />
          <path fill="#FFFFFF" d="M8 8h5.7l-5.7 16V8Zm16 0h-5.7L24 24V8Zm-8 6.4 3.8 9.6h-2.9l-1.1-3h-2.5l2.7-6.6Z" />
        </svg>
      );
    case "zoomus":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#2D8CFF" />
          <rect x="7.5" y="11" width="12.2" height="10" rx="2.6" fill="#FFFFFF" />
          <path fill="#FFFFFF" d="m20.8 14 4.2-2.7v9.4L20.8 18v-4Z" />
        </svg>
      );
    case "bybit":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#121417" />
          <text x="16" y="19.8" textAnchor="middle" fontSize="9.2" fontWeight="900" fontFamily="system-ui, sans-serif">
            <tspan fill="#FFFFFF">BYB</tspan>
            <tspan fill="#F7A600">I</tspan>
            <tspan fill="#FFFFFF">T</tspan>
          </text>
        </svg>
      );
    case "walmart":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#0071CE" />
          <g stroke="#FFC220" strokeWidth="2.6" strokeLinecap="round">
            <line x1="16" y1="7.5" x2="16" y2="12" />
            <line x1="16" y1="20" x2="16" y2="24.5" />
            <line x1="8.6" y1="11.8" x2="12.5" y2="14" />
            <line x1="19.5" y1="18" x2="23.4" y2="20.2" />
            <line x1="23.4" y1="11.8" x2="19.5" y2="14" />
            <line x1="12.5" y1="18" x2="8.6" y2="20.2" />
          </g>
        </svg>
      );
    case "etsy":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#F1641E" />
          <text x="16" y="21.5" textAnchor="middle" fill="#FFFFFF" fontSize="16" fontWeight="800" fontFamily="Georgia, serif">
            E
          </text>
        </svg>
      );
    case "capcut":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#111111" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" d="M8.5 11.5h9.5l5.5 9h-9.5M8.5 20.5h9.5l5.5-9h-9.5" />
        </svg>
      );
    case "twilio":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#F22F46" />
          <circle cx="16" cy="16" r="8.2" fill="none" stroke="#FFFFFF" strokeWidth="2.3" />
          <circle cx="13.5" cy="13.5" r="1.7" fill="#FFFFFF" />
          <circle cx="18.5" cy="13.5" r="1.7" fill="#FFFFFF" />
          <circle cx="13.5" cy="18.5" r="1.7" fill="#FFFFFF" />
          <circle cx="18.5" cy="18.5" r="1.7" fill="#FFFFFF" />
        </svg>
      );
    case "linode":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#00A95C" />
          <path fill="#FFFFFF" d="M16 8 23.5 12.2v7.6L16 24l-7.5-4.2v-7.6L16 8Zm0 3.2-4.6 2.6v4.4L16 20.8l4.6-2.6v-4.4L16 11.2Z" />
        </svg>
      );
    case "mail":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="tp-anymail-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#EA580C" />
              <stop offset="100%" stopColor="#F59E0B" />
            </linearGradient>
          </defs>
          <rect width="32" height="32" fill="url(#tp-anymail-g)" />
          <rect x="7.5" y="10.2" width="17" height="11.6" rx="2.2" fill="none" stroke="#FFFFFF" strokeWidth="2" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="m8.8 11.5 7.2 5.4 7.2-5.4" />
        </svg>
      );
    case "paypal":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#003087" />
          <path fill="#FFFFFF" d="M12.3 23.6h-2.9a.6.6 0 0 1-.59-.7l2.2-13.8a.8.8 0 0 1 .79-.67h5.6c2.7 0 4.5 1.38 4.1 4.1-.45 3.1-2.6 4.77-5.7 4.77h-2.1l-.8 5.63a.7.7 0 0 1-.6.67Z" />
          <path fill="#009CDE" d="M15.1 25.1h-2.5a.55.55 0 0 1-.54-.64l1.55-9.7a.7.7 0 0 1 .7-.6h4.5c2.25 0 3.7 1.12 3.38 3.35-.38 2.55-2.15 3.92-4.7 3.92h-1.6l-.55 3.1a.65.65 0 0 1-.24.57Z" />
        </svg>
      );
    case "redbook":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FF2442" />
          <text x="16" y="20.5" textAnchor="middle" fill="#FFFFFF" fontSize="11.5" fontWeight="900" fontFamily="system-ui, -apple-system, sans-serif">
            小红
          </text>
        </svg>
      );
    case "perplexity":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#1F8A9C" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" d="M16 7v18M9 12.5l7 3.5 7-3.5M9 12.5V20l7 3.5 7-3.5v-7.5M11.5 9.2 16 12.5l4.5-3.3" />
        </svg>
      );
    case "deepseek":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#4D6BFE" />
          <path fill="#FFFFFF" d="M23.5 14.3c-.6-3.7-4-6.3-8-6.1-3.9.2-6.9 3.3-7 7.2-.1 3.5 2.4 6.7 6 7.3 2.5.4 5-.4 6.7-2.2.4-.4.2-1-.4-1.1-1.3-.2-2.2-.9-2.8-1.8 2.2-.1 4.2-.8 5.2-2.2.3-.4.4-.7.3-1.1Zm-8.7.9a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6Z" />
        </svg>
      );
    case "poeai":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#5B46E8" />
          <path fill="#FFFFFF" d="M16 7.5a8 8 0 0 0-8 8c0 2.02.75 3.86 2 5.27l-.9 3.23 3.4-.88A7.96 7.96 0 0 0 16 23.5a8 8 0 1 0 0-16Zm-2.5 9.8v-4.6h2.7c1.45 0 2.35.75 2.35 1.9 0 1.18-.9 1.92-2.35 1.92h-1.2v.78h-1.5Zm1.5-2.02h1.05c.6 0 .98-.27.98-.68 0-.42-.38-.68-.98-.68H15v1.36Z" />
        </svg>
      );
    case "spotify":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#1DB954" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="2.3" strokeLinecap="round" d="M9.5 12.6c4.1-1.2 9.2-.9 13 1.1M10.7 16.5c3.4-1 7.6-.7 10.7.9M12 20.3c2.6-.7 5.8-.5 8.2.7" />
        </svg>
      );
    case "line":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#06C755" />
          <path fill="#FFFFFF" d="M24.5 14.9c0-4.1-3.9-7.4-8.5-7.4s-8.5 3.3-8.5 7.4c0 3.65 3.05 6.72 7.2 7.3.28.06.66.19.76.43.09.22.06.56.03.78l-.12.73c-.04.22-.17.85.75.46.92-.39 4.96-2.92 6.77-5 1.24-1.36 1.61-2.78 1.61-4.7Z" />
          <text x="16" y="17.2" textAnchor="middle" fill="#06C755" fontSize="6.4" fontWeight="900" fontFamily="system-ui, sans-serif">
            LINE
          </text>
        </svg>
      );
    case "tencentqq":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#12B7F5" />
          <path fill="#FFFFFF" d="M16 7c-3.3 0-5.7 2.5-5.7 6.2 0 .6.1 1.3.2 1.9-1.1 1.1-1.9 2.7-1.9 4.1 0 .8.4 1.2.9 1.2.4 0 .8-.3 1.1-.7.4 1.3 1.3 2.4 2.6 3-.8.3-1.4.8-1.4 1.3 0 .6.9 1 2.2 1 1 0 1.7-.3 2-.7.3.4 1 .7 2 .7 1.3 0 2.2-.4 2.2-1 0-.5-.6-1-1.4-1.3 1.3-.6 2.2-1.7 2.6-3 .3.4.7.7 1.1.7.5 0 .9-.4.9-1.2 0-1.4-.8-3-1.9-4.1.1-.6.2-1.3.2-1.9C21.7 9.5 19.3 7 16 7Z" />
        </svg>
      );
    case "snapchat":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FFFC00" />
          <path fill="#FFFFFF" stroke="#111827" strokeWidth="1.35" strokeLinejoin="round" d="M16 8.2c-2.7 0-4.7 1.9-4.7 4.9v1.7c-.5.1-1.1 0-1.4.4-.2.4.1.9.7 1.2.5.2.7.5.5 1-.4 1.1-1.5 2.1-2.8 2.4-.4.1-.5.6-.1.9.7.4 1.7.6 2.3.8.2.5.3 1 .8 1.1.7.1 1.5-.1 2.3-.1.7 0 1.4.5 2.4.5s1.7-.5 2.4-.5c.8 0 1.6.2 2.3.1.5-.1.6-.6.8-1.1.6-.2 1.6-.4 2.3-.8.4-.3.3-.8-.1-.9-1.3-.3-2.4-1.3-2.8-2.4-.2-.5 0-.8.5-1 .6-.3.9-.8.7-1.2-.3-.4-.9-.3-1.4-.4v-1.7c0-3-2-4.9-4.7-4.9Z" />
        </svg>
      );
    case "reddit":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FF4500" />
          <circle cx="16" cy="18" r="6.5" fill="#FFFFFF" />
          <circle cx="10" cy="16.2" r="1.9" fill="#FFFFFF" />
          <circle cx="22" cy="16.2" r="1.9" fill="#FFFFFF" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" d="m16 11.6 1.5-4.1 3.7.8" />
          <circle cx="22.1" cy="8.5" r="1.5" fill="#FFFFFF" />
          <circle cx="13.7" cy="17.2" r="1.15" fill="#FF4500" />
          <circle cx="18.3" cy="17.2" r="1.15" fill="#FF4500" />
          <path fill="none" stroke="#FF4500" strokeWidth="1.35" strokeLinecap="round" d="M13.5 20.5c1.4 1 3.6 1 5 0" />
        </svg>
      );
    case "bluesky":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#0085FF" />
          <path fill="#FFFFFF" d="M11.6 10.6c2.1 1.6 4.4 4.8 4.4 6.2 0-1.4 2.3-4.6 4.4-6.2 1.6-1.2 4.1-2.1 4.1.7 0 .6-.3 4.8-.5 5.5-.7 2.3-3.1 2.9-5.2 2.5 3.7.6 4.7 2.7 2.6 4.8-3.8 3.9-5.5-1-5.9-2.2-.1-.2-.1-.3-.1-.3s0 .1-.1.3c-.4 1.2-2.1 6.1-5.9 2.2-2.1-2.1-1.1-4.2 2.6-4.8-2.1.4-4.5-.2-5.2-2.5-.2-.7-.5-4.9-.5-5.5 0-2.8 2.5-1.9 4.1-.7Z" />
        </svg>
      );
    case "signal":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#3A76F0" />
          <circle cx="16" cy="16" r="8.6" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeDasharray="2.8 2.4" />
          <path fill="#FFFFFF" d="M16 9.5a6.5 6.5 0 0 0-5.6 9.8l-.8 2.9 3-.8A6.5 6.5 0 1 0 16 9.5Z" />
        </svg>
      );
    case "viber":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#7360F2" />
          <path fill="#FFFFFF" d="M21 19.6c-.4-.3-1.4-.9-1.9-1.2-.5-.2-.9-.1-1.2.3l-.5.6c-.3.3-.6.3-1 .1-1.3-.6-2.8-2.1-3.4-3.4-.2-.4-.2-.7.1-1l.6-.5c.4-.3.5-.7.3-1.2-.3-.5-.9-1.5-1.2-1.9-.3-.5-.8-.5-1.3-.3-1.1.5-1.9 1.5-1.7 2.8.5 3.6 4.7 7.8 8.3 8.3 1.3.2 2.3-.6 2.8-1.7.2-.5.2-1-.3-1.3Z" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" d="M16.5 10.2a5.5 5.5 0 0 1 5.3 5.3M16.6 12.8a2.9 2.9 0 0 1 2.6 2.6" />
        </svg>
      );
    case "kakaotalk":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FEE500" />
          <path fill="#3B1E1E" d="M16 8.5c-4.7 0-8.5 3-8.5 6.7 0 2.4 1.6 4.5 4 5.7l-.9 3.4 3.8-2.5c.5.1 1.1.1 1.6.1 4.7 0 8.5-3 8.5-6.7S20.7 8.5 16 8.5Z" />
          <text x="16" y="17.2" textAnchor="middle" fill="#FEE500" fontSize="5.8" fontWeight="900" fontFamily="system-ui, sans-serif">
            TALK
          </text>
        </svg>
      );
    case "tinder":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="tp-tinder-g" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#FD297B" />
              <stop offset="100%" stopColor="#FF655B" />
            </linearGradient>
          </defs>
          <rect width="32" height="32" fill="url(#tp-tinder-g)" />
          <path fill="#FFFFFF" d="M14.2 14.3c2.4-.9 2.8-3.2 2.5-5.3 0-.2.2-.3.4-.2 2.4 1.2 5.2 4 5.2 8.2 0 3.7-2.8 6.5-6.3 6.5-3.8 0-6.3-2.7-6.3-6.4 0-2.6 1.5-4.9 3.1-6.1.2-.1.4 0 .4.2.1 1.1.4 2.4 1 3.1Z" />
        </svg>
      );
    case "uber":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#09090B" />
          <text x="16" y="19.5" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="800" letterSpacing="-0.3" fontFamily="system-ui, sans-serif">
            Uber
          </text>
        </svg>
      );
    case "ebay":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FFFFFF" />
          <text x="16" y="19.5" textAnchor="middle" fontSize="9.8" fontWeight="900" fontFamily="system-ui, sans-serif">
            <tspan fill="#E53238">e</tspan>
            <tspan fill="#0064D2">b</tspan>
            <tspan fill="#F5AF02">a</tspan>
            <tspan fill="#86B817">y</tspan>
          </text>
        </svg>
      );
    case "shopee":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#EE4D2D" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.8" d="M12.5 11.5a3.5 3.5 0 0 1 7 0" />
          <rect x="9.2" y="11.5" width="13.6" height="12.5" rx="2.4" fill="#FFFFFF" />
          <text x="16" y="20.8" textAnchor="middle" fill="#EE4D2D" fontSize="10.2" fontWeight="900" fontFamily="system-ui, sans-serif">
            S
          </text>
        </svg>
      );
    case "temu":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FB7701" />
          <text x="16" y="19.5" textAnchor="middle" fill="#FFFFFF" fontSize="8.8" fontWeight="900" fontFamily="system-ui, sans-serif">
            TEMU
          </text>
        </svg>
      );
    case "taobao":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FF5000" />
          <text x="16" y="21" textAnchor="middle" fill="#FFFFFF" fontSize="14.5" fontWeight="900" fontFamily="system-ui, sans-serif">
            淘
          </text>
        </svg>
      );
    case "jd":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#E1251B" />
          <text x="16" y="20.2" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="900" fontFamily="system-ui, sans-serif">
            JD
          </text>
        </svg>
      );
    case "wise":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#9FE870" />
          <path fill="#163300" d="M11.6 14.5 9.2 11h11.3l-4.2 13.5h-2.9l3.1-10.3h-4.9Zm2.3-1.4h3.5l.6-1.9h-4.9l.8 1.9Z" />
        </svg>
      );
    case "revolut":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#111827" />
          <path fill="#FFFFFF" d="M11 8.5h6.5c2.9 0 4.8 1.6 4.8 4.2 0 1.9-1.1 3.3-2.9 3.9l3.3 6.9h-3.6l-2.9-6.3h-2v6.3H11V8.5Zm3.2 2.7v3.4h2.9c1.2 0 2-.6 2-1.7 0-1.1-.8-1.7-2-1.7h-2.9Z" />
        </svg>
      );
    case "coinbase":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#0052FF" />
          <path fill="#FFFFFF" d="M16 9a7 7 0 1 0 6.5 9.6h-3.6a3.6 3.6 0 1 1 0-5.2h3.6A7 7 0 0 0 16 9Z" />
        </svg>
      );
    case "protonmail":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#6D4AFF" />
          <path fill="#FFFFFF" d="M8.5 11.2c0-1 .8-1.7 1.7-1.7h11.6c1 0 1.7.8 1.7 1.7v9.6c0 1-.8 1.7-1.7 1.7H10.2c-1 0-1.7-.8-1.7-1.7v-9.6Zm2.2.8 5.3 4.4 5.3-4.4H10.7Z" />
        </svg>
      );
    case "yahoo":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#6001D2" />
          <text x="16" y="20.5" textAnchor="middle" fill="#FFFFFF" fontSize="13.5" fontWeight="900" fontFamily="system-ui, sans-serif">
            y!
          </text>
        </svg>
      );
    case "bilibili":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FB7299" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" d="m12.2 8.8 2.4 2.4M19.8 8.8l-2.4 2.4" />
          <rect x="8.5" y="11.4" width="15" height="11.2" rx="2.6" fill="none" stroke="#FFFFFF" strokeWidth="1.9" />
          <path stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" d="M13 15.8v2.2M19 15.8v2.2" />
        </svg>
      );
    case "roblox":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#18181B" />
          <path fill="#FFFFFF" d="m12.1 7.8 12.1 3.1-3.1 12.1L9 19.9 12.1 7.8Zm3.3 6.2-.8 3.2 3.2.8.8-3.2-3.2-.8Z" />
        </svg>
      );
    case "gitlab":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#FFFFFF" />
          <path fill="#E24329" d="m16 24.5 3.3-10.2h-6.6L16 24.5Z" />
          <path fill="#FC6D26" d="M16 24.5 12.7 14.3H8l8 10.2Zm0 0 3.3-10.2H24l-8 10.2Z" />
          <path fill="#FCA326" d="m8 14.3-1 3.1a.7.7 0 0 0 .25.8L16 24.5 8 14.3Zm16 0 1 3.1a.7.7 0 0 1-.25.8L16 24.5l8-10.2Z" />
          <path fill="#E24329" d="M8 14.3h4.7L10.7 8a.35.35 0 0 0-.67 0L8 14.3Zm16 0h-4.7L21.3 8a.35.35 0 0 1 .67 0l2 6.3Z" />
        </svg>
      );
    case "weibo":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" fill="#E6162D" />
          <ellipse cx="14.8" cy="18.2" rx="6.6" ry="4.8" fill="#FFFFFF" />
          <circle cx="14.2" cy="18.4" r="2.2" fill="#E6162D" />
          <circle cx="13.6" cy="17.8" r="0.7" fill="#FFFFFF" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" d="M18.8 10.2a5.8 5.8 0 0 1 4.4 4.5M18.6 12.8a3.2 3.2 0 0 1 2.3 2.3" />
        </svg>
      );
    case "other":
      return (
        <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#f97316] to-[#ea580c]">
          <Globe2 className="h-[60%] w-[60%] text-white" aria-hidden="true" />
        </span>
      );
    default:
      return null;
  }
}

export function TempPhoneAppLogo({
  code,
  name,
  size = "md",
  fallbackAbbr,
  fallbackColor,
  className,
}: {
  code: string;
  name?: string;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  fallbackAbbr?: string;
  fallbackColor?: string;
  className?: string;
}) {
  const canonical = resolveCanonicalCode(code);
  const [imgFailed, setImgFailed] = useState(false);

  // 无多余白框套娃：图标本身即为满幅圆角 iOS 风格 App 图标，全列大小 100% 统一
  const sizeClass =
    size === "xs"
      ? "h-4 w-4 rounded-[4px] text-[8px]"
      : size === "sm"
        ? "h-6 w-6 rounded-[7px] text-[10px]"
        : size === "lg"
          ? "h-9 w-9 rounded-[10px] text-xs"
          : size === "xl"
            ? "h-10 w-10 rounded-[11px] text-xs"
            : "h-7 w-7 rounded-[8px] text-[11px]";

  const baseClass = cn(
    "relative inline-flex shrink-0 items-center justify-center overflow-hidden shadow-[0_2px_6px_-2px_rgba(15,23,42,0.18)] ring-1 ring-inset ring-black/[0.06]",
    sizeClass,
    className
  );

  const localAsset = LOCAL_ASSET_LOGOS[canonical];
  if (localAsset && !imgFailed) {
    return (
      <span className={cn(baseClass, localAsset.bgClass)}>
        <img
          src={localAsset.src}
          alt={name || code}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className={cn("h-full w-full object-cover", localAsset.scaleClass)}
        />
      </span>
    );
  }

  const inlineSvg = renderInlineBrandSvg(canonical);
  if (inlineSvg) {
    return <span className={baseClass}>{inlineSvg}</span>;
  }

  if (fallbackColor && fallbackAbbr) {
    return (
      <span
        className={cn(baseClass, "font-black text-white")}
        style={{ background: fallbackColor }}
      >
        {fallbackAbbr}
      </span>
    );
  }

  const fallback = getFallbackBadge(canonical);
  return (
    <span className={cn(baseClass, "font-black leading-none", fallback.bg)}>
      {fallbackAbbr || fallback.abbr}
    </span>
  );
}
