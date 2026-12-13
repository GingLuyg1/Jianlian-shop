"use client";

import { useState, type ReactNode } from "react";
import { Globe2 } from "lucide-react";

import { cn } from "@/lib/utils";

type LocalAssetLogo = {
  src: string;
  padded?: boolean;
  bg?: string;
};

/**
 * 复用站点 public/assets/ 已有高清品牌 Logo（零外部 CDN 依赖）
 */
const LOCAL_ASSET_LOGOS: Record<string, LocalAssetLogo> = {
  telegram: { src: "/assets/digital-telegram.svg", padded: true, bg: "bg-white" },
  openai: { src: "/assets/ai-chatgpt-icon.jpg", padded: false, bg: "bg-white" },
  whatsapp: { src: "/assets/digital-whatsapp.svg", padded: true, bg: "bg-white" },
  discord: { src: "/assets/digital-discord.png", padded: true, bg: "bg-white" },
  claudeai: { src: "/assets/ai-claude-icon.jpg", padded: false, bg: "bg-white" },
  apple: { src: "/assets/digital-apple-id.svg", padded: true, bg: "bg-white" },
  tiktok: { src: "/assets/digital-tiktok.svg", padded: true, bg: "bg-white" },
  twitter: { src: "/assets/digital-x.svg", padded: true, bg: "bg-white" },
  instagram: { src: "/assets/digital-instagram.svg", padded: true, bg: "bg-white" },
  facebook: { src: "/assets/digital-facebook.svg", padded: true, bg: "bg-white" },
  microsoft: { src: "/assets/digital-outlook.svg", padded: true, bg: "bg-white" },
  amazon: { src: "/assets/giftcard-amazon.svg", padded: true, bg: "bg-white" },
  wechat: { src: "/assets/wechat-pay-icon.jpg", padded: false, bg: "bg-white" },
  alipay: { src: "/assets/alipay-icon.jpg", padded: false, bg: "bg-white" },
  linkedin: { src: "/assets/digital-linkedin.png", padded: true, bg: "bg-white" },
  steam: { src: "/assets/digital-steam.svg", padded: true, bg: "bg-white" },
  twitch: { src: "/assets/digital-twitch.svg", padded: true, bg: "bg-white" },
  netflix: { src: "/assets/giftcard-netflix-v2.png", padded: false, bg: "bg-black" },
  airbnb: { src: "/assets/giftcard-airbnb.svg", padded: true, bg: "bg-white" },
  blizzard: { src: "/assets/giftcard-blizzard.svg", padded: true, bg: "bg-white" },
  youtube: { src: "/assets/digital-youtube.svg", padded: true, bg: "bg-white" },
  github: { src: "/assets/digital-github.png", padded: true, bg: "bg-white" },
  threads: { src: "/assets/digital-threads.png", padded: true, bg: "bg-white" },
  binance: { src: "/assets/binance-pay-icon.jpg", padded: false, bg: "bg-white" },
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
 * 常用高频平台内置矢量品牌 Logo（无外链、极速渲染、永不破图）
 */
function renderInlineBrandSvg(code: string): ReactNode | null {
  switch (code) {
    case "google":
      return (
        <svg viewBox="0 0 24 24" className="h-[68%] w-[68%]" aria-hidden="true">
          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z" />
          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.86l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z" />
          <path fill="#FBBC05" d="M5.28 14.33A7.22 7.22 0 0 1 4.9 12c0-.81.14-1.6.38-2.33V6.58H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.42l3.99-3.09Z" />
          <path fill="#EA4335" d="M12 4.71c1.76 0 3.34.61 4.58 1.79l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.58l3.99 3.09C6.23 6.82 8.88 4.71 12 4.71Z" />
        </svg>
      );
    case "googlevoice":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#188038" />
          <path
            fill="#FFFFFF"
            d="M16 7a9 9 0 0 0-9 9c0 1.9.6 3.65 1.61 5.09L7.4 24.6a.75.75 0 0 0 .96.95l3.52-1.2A8.96 8.96 0 0 0 16 25a9 9 0 1 0 0-18Zm4.25 12.16-.96.96a1.45 1.45 0 0 1-1.45.36c-1.95-.58-4.74-3.37-5.32-5.32a1.45 1.45 0 0 1 .36-1.45l.96-.96a.85.85 0 0 1 1.2 0l1.15 1.15a.85.85 0 0 1 0 1.2l-.45.45c.4.87 1.34 1.81 2.21 2.21l.45-.45a.85.85 0 0 1 1.2 0l1.15 1.15a.85.85 0 0 1 0 1.2Z"
          />
        </svg>
      );
    case "paypal":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#003087" />
          <path fill="#FFFFFF" d="M12.3 23.6h-2.9a.6.6 0 0 1-.59-.7l2.2-13.8a.8.8 0 0 1 .79-.67h5.6c2.7 0 4.5 1.38 4.1 4.1-.45 3.1-2.6 4.77-5.7 4.77h-2.1l-.8 5.63a.7.7 0 0 1-.6.67Z" />
          <path fill="#009CDE" d="M15.1 25.1h-2.5a.55.55 0 0 1-.54-.64l1.55-9.7a.7.7 0 0 1 .7-.6h4.5c2.25 0 3.7 1.12 3.38 3.35-.38 2.55-2.15 3.92-4.7 3.92h-1.6l-.55 3.1a.65.65 0 0 1-.24.57Z" />
        </svg>
      );
    case "redbook":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#FF2442" />
          <text x="16" y="20.5" textAnchor="middle" fill="#FFFFFF" fontSize="11.5" fontWeight="900" fontFamily="system-ui, -apple-system, sans-serif">
            小红
          </text>
        </svg>
      );
    case "perplexity":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#1F8A9C" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" d="M16 7v18M9 12.5l7 3.5 7-3.5M9 12.5V20l7 3.5 7-3.5v-7.5M11.5 9.2 16 12.5l4.5-3.3" />
        </svg>
      );
    case "deepseek":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#4D6BFE" />
          <path fill="#FFFFFF" d="M23.5 14.3c-.6-3.7-4-6.3-8-6.1-3.9.2-6.9 3.3-7 7.2-.1 3.5 2.4 6.7 6 7.3 2.5.4 5-.4 6.7-2.2.4-.4.2-1-.4-1.1-1.3-.2-2.2-.9-2.8-1.8 2.2-.1 4.2-.8 5.2-2.2.3-.4.4-.7.3-1.1Zm-8.7.9a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6Z" />
        </svg>
      );
    case "poeai":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#5B46E8" />
          <path fill="#FFFFFF" d="M16 7.5a8 8 0 0 0-8 8c0 2.02.75 3.86 2 5.27l-.9 3.23 3.4-.88A7.96 7.96 0 0 0 16 23.5a8 8 0 1 0 0-16Zm-2.5 9.8v-4.6h2.7c1.45 0 2.35.75 2.35 1.9 0 1.18-.9 1.92-2.35 1.92h-1.2v.78h-1.5Zm1.5-2.02h1.05c.6 0 .98-.27.98-.68 0-.42-.38-.68-.98-.68H15v1.36Z" />
        </svg>
      );
    case "spotify":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#1DB954" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="2.3" strokeLinecap="round" d="M9.5 12.6c4.1-1.2 9.2-.9 13 1.1M10.7 16.5c3.4-1 7.6-.7 10.7.9M12 20.3c2.6-.7 5.8-.5 8.2.7" />
        </svg>
      );
    case "line":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#06C755" />
          <path fill="#FFFFFF" d="M24.5 14.9c0-4.1-3.9-7.4-8.5-7.4s-8.5 3.3-8.5 7.4c0 3.65 3.05 6.72 7.2 7.3.28.06.66.19.76.43.09.22.06.56.03.78l-.12.73c-.04.22-.17.85.75.46.92-.39 4.96-2.92 6.77-5 1.24-1.36 1.61-2.78 1.61-4.7Z" />
          <text x="16" y="17.2" textAnchor="middle" fill="#06C755" fontSize="6.4" fontWeight="900" fontFamily="system-ui, sans-serif">
            LINE
          </text>
        </svg>
      );
    case "tencentqq":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#12B7F5" />
          <path fill="#FFFFFF" d="M16 7c-3.3 0-5.7 2.5-5.7 6.2 0 .6.1 1.3.2 1.9-1.1 1.1-1.9 2.7-1.9 4.1 0 .8.4 1.2.9 1.2.4 0 .8-.3 1.1-.7.4 1.3 1.3 2.4 2.6 3-.8.3-1.4.8-1.4 1.3 0 .6.9 1 2.2 1 1 0 1.7-.3 2-.7.3.4 1 .7 2 .7 1.3 0 2.2-.4 2.2-1 0-.5-.6-1-1.4-1.3 1.3-.6 2.2-1.7 2.6-3 .3.4.7.7 1.1.7.5 0 .9-.4.9-1.2 0-1.4-.8-3-1.9-4.1.1-.6.2-1.3.2-1.9C21.7 9.5 19.3 7 16 7Z" />
        </svg>
      );
    case "snapchat":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#FFFC00" />
          <path fill="#FFFFFF" stroke="#111827" strokeWidth="1.35" strokeLinejoin="round" d="M16 8.2c-2.7 0-4.7 1.9-4.7 4.9v1.7c-.5.1-1.1 0-1.4.4-.2.4.1.9.7 1.2.5.2.7.5.5 1-.4 1.1-1.5 2.1-2.8 2.4-.4.1-.5.6-.1.9.7.4 1.7.6 2.3.8.2.5.3 1 .8 1.1.7.1 1.5-.1 2.3-.1.7 0 1.4.5 2.4.5s1.7-.5 2.4-.5c.8 0 1.6.2 2.3.1.5-.1.6-.6.8-1.1.6-.2 1.6-.4 2.3-.8.4-.3.3-.8-.1-.9-1.3-.3-2.4-1.3-2.8-2.4-.2-.5 0-.8.5-1 .6-.3.9-.8.7-1.2-.3-.4-.9-.3-1.4-.4v-1.7c0-3-2-4.9-4.7-4.9Z" />
        </svg>
      );
    case "reddit":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#FF4500" />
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
          <rect width="32" height="32" rx="8" fill="#0085FF" />
          <path fill="#FFFFFF" d="M11.6 10.6c2.1 1.6 4.4 4.8 4.4 6.2 0-1.4 2.3-4.6 4.4-6.2 1.6-1.2 4.1-2.1 4.1.7 0 .6-.3 4.8-.5 5.5-.7 2.3-3.1 2.9-5.2 2.5 3.7.6 4.7 2.7 2.6 4.8-3.8 3.9-5.5-1-5.9-2.2-.1-.2-.1-.3-.1-.3s0 .1-.1.3c-.4 1.2-2.1 6.1-5.9 2.2-2.1-2.1-1.1-4.2 2.6-4.8-2.1.4-4.5-.2-5.2-2.5-.2-.7-.5-4.9-.5-5.5 0-2.8 2.5-1.9 4.1-.7Z" />
        </svg>
      );
    case "signal":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#3A76F0" />
          <circle cx="16" cy="16" r="8.6" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeDasharray="2.8 2.4" />
          <path fill="#FFFFFF" d="M16 9.5a6.5 6.5 0 0 0-5.6 9.8l-.8 2.9 3-.8A6.5 6.5 0 1 0 16 9.5Z" />
        </svg>
      );
    case "viber":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#7360F2" />
          <path fill="#FFFFFF" d="M21 19.6c-.4-.3-1.4-.9-1.9-1.2-.5-.2-.9-.1-1.2.3l-.5.6c-.3.3-.6.3-1 .1-1.3-.6-2.8-2.1-3.4-3.4-.2-.4-.2-.7.1-1l.6-.5c.4-.3.5-.7.3-1.2-.3-.5-.9-1.5-1.2-1.9-.3-.5-.8-.5-1.3-.3-1.1.5-1.9 1.5-1.7 2.8.5 3.6 4.7 7.8 8.3 8.3 1.3.2 2.3-.6 2.8-1.7.2-.5.2-1-.3-1.3Z" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" d="M16.5 10.2a5.5 5.5 0 0 1 5.3 5.3M16.6 12.8a2.9 2.9 0 0 1 2.6 2.6" />
        </svg>
      );
    case "kakaotalk":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#FEE500" />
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
          <rect width="32" height="32" rx="8" fill="url(#tp-tinder-g)" />
          <path fill="#FFFFFF" d="M14.2 14.3c2.4-.9 2.8-3.2 2.5-5.3 0-.2.2-.3.4-.2 2.4 1.2 5.2 4 5.2 8.2 0 3.7-2.8 6.5-6.3 6.5-3.8 0-6.3-2.7-6.3-6.4 0-2.6 1.5-4.9 3.1-6.1.2-.1.4 0 .4.2.1 1.1.4 2.4 1 3.1Z" />
        </svg>
      );
    case "uber":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#09090B" />
          <text x="16" y="19.5" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="800" letterSpacing="-0.3" fontFamily="system-ui, sans-serif">
            Uber
          </text>
        </svg>
      );
    case "ebay":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#FFFFFF" />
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
          <rect width="32" height="32" rx="8" fill="#EE4D2D" />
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
          <rect width="32" height="32" rx="8" fill="#FB7701" />
          <text x="16" y="19.5" textAnchor="middle" fill="#FFFFFF" fontSize="8.8" fontWeight="900" fontFamily="system-ui, sans-serif">
            TEMU
          </text>
        </svg>
      );
    case "taobao":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#FF5000" />
          <text x="16" y="21" textAnchor="middle" fill="#FFFFFF" fontSize="14.5" fontWeight="900" fontFamily="system-ui, sans-serif">
            淘
          </text>
        </svg>
      );
    case "jd":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#E1251B" />
          <text x="16" y="20.2" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="900" fontFamily="system-ui, sans-serif">
            JD
          </text>
        </svg>
      );
    case "wise":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#9FE870" />
          <path fill="#163300" d="M11.6 14.5 9.2 11h11.3l-4.2 13.5h-2.9l3.1-10.3h-4.9Zm2.3-1.4h3.5l.6-1.9h-4.9l.8 1.9Z" />
        </svg>
      );
    case "revolut":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#111827" />
          <path fill="#FFFFFF" d="M11 8.5h6.5c2.9 0 4.8 1.6 4.8 4.2 0 1.9-1.1 3.3-2.9 3.9l3.3 6.9h-3.6l-2.9-6.3h-2v6.3H11V8.5Zm3.2 2.7v3.4h2.9c1.2 0 2-.6 2-1.7 0-1.1-.8-1.7-2-1.7h-2.9Z" />
        </svg>
      );
    case "coinbase":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#0052FF" />
          <path fill="#FFFFFF" d="M16 9a7 7 0 1 0 6.5 9.6h-3.6a3.6 3.6 0 1 1 0-5.2h3.6A7 7 0 0 0 16 9Z" />
        </svg>
      );
    case "protonmail":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#6D4AFF" />
          <path fill="#FFFFFF" d="M8.5 11.2c0-1 .8-1.7 1.7-1.7h11.6c1 0 1.7.8 1.7 1.7v9.6c0 1-.8 1.7-1.7 1.7H10.2c-1 0-1.7-.8-1.7-1.7v-9.6Zm2.2.8 5.3 4.4 5.3-4.4H10.7Z" />
        </svg>
      );
    case "yahoo":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#6001D2" />
          <text x="16" y="20.5" textAnchor="middle" fill="#FFFFFF" fontSize="13.5" fontWeight="900" fontFamily="system-ui, sans-serif">
            y!
          </text>
        </svg>
      );
    case "bilibili":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#FB7299" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" d="m12.2 8.8 2.4 2.4M19.8 8.8l-2.4 2.4" />
          <rect x="8.5" y="11.4" width="15" height="11.2" rx="2.6" fill="none" stroke="#FFFFFF" strokeWidth="1.9" />
          <path stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" d="M13 15.8v2.2M19 15.8v2.2" />
        </svg>
      );
    case "roblox":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#18181B" />
          <path fill="#FFFFFF" d="m12.1 7.8 12.1 3.1-3.1 12.1L9 19.9 12.1 7.8Zm3.3 6.2-.8 3.2 3.2.8.8-3.2-3.2-.8Z" />
        </svg>
      );
    case "gitlab":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#FFFFFF" />
          <path fill="#E24329" d="m16 24.5 3.3-10.2h-6.6L16 24.5Z" />
          <path fill="#FC6D26" d="M16 24.5 12.7 14.3H8l8 10.2Zm0 0 3.3-10.2H24l-8 10.2Z" />
          <path fill="#FCA326" d="m8 14.3-1 3.1a.7.7 0 0 0 .25.8L16 24.5 8 14.3Zm16 0 1 3.1a.7.7 0 0 1-.25.8L16 24.5l8-10.2Z" />
          <path fill="#E24329" d="M8 14.3h4.7L10.7 8a.35.35 0 0 0-.67 0L8 14.3Zm16 0h-4.7L21.3 8a.35.35 0 0 1 .67 0l2 6.3Z" />
        </svg>
      );
    case "weibo":
      return (
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#E6162D" />
          <ellipse cx="14.8" cy="18.2" rx="6.6" ry="4.8" fill="#FFFFFF" />
          <circle cx="14.2" cy="18.4" r="2.2" fill="#E6162D" />
          <circle cx="13.6" cy="17.8" r="0.7" fill="#FFFFFF" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" d="M18.8 10.2a5.8 5.8 0 0 1 4.4 4.5M18.6 12.8a3.2 3.2 0 0 1 2.3 2.3" />
        </svg>
      );
    case "other":
      return <Globe2 className="h-[62%] w-[62%] text-[#c2410c]" aria-hidden="true" />;
    default:
      return null;
  }
}

export function TempPhoneAppLogo({
  code,
  name,
  size = "md",
  className,
}: {
  code: string;
  name?: string;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const normalized = code.trim().toLowerCase();
  const [imgFailed, setImgFailed] = useState(false);

  const sizeClass =
    size === "xs"
      ? "h-4 w-4 rounded-md text-[9px]"
      : size === "sm"
        ? "h-6 w-6 rounded-lg text-[10px]"
        : "h-8 w-8 rounded-xl text-xs";

  const localAsset = LOCAL_ASSET_LOGOS[normalized];
  if (localAsset && !imgFailed) {
    return (
      <span
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-slate-200/75 shadow-[0_1px_3px_rgba(15,23,42,0.08)]",
          localAsset.bg || "bg-white",
          localAsset.padded && (size === "xs" ? "p-[1.5px]" : size === "sm" ? "p-1" : "p-1.5"),
          sizeClass,
          className
        )}
      >
        <img
          src={localAsset.src}
          alt={name || code}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className={cn("h-full w-full", localAsset.padded ? "object-contain" : "object-cover")}
        />
      </span>
    );
  }

  const inlineSvg = renderInlineBrandSvg(normalized);
  if (inlineSvg) {
    const needsLightBg = normalized === "google" || normalized === "ebay" || normalized === "gitlab" || normalized === "other";
    return (
      <span
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.08)]",
          needsLightBg && "border border-slate-200/80 bg-white",
          normalized === "other" && "bg-orange-50/90 border-orange-200/80",
          sizeClass,
          className
        )}
      >
        {inlineSvg}
      </span>
    );
  }

  const fallback = getFallbackBadge(normalized);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-black shadow-2xs",
        fallback.bg,
        sizeClass,
        className
      )}
    >
      {fallback.abbr}
    </span>
  );
}
