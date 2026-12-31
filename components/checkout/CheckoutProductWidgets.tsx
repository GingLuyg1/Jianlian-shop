"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  CreditCard,
  Gift,
  KeyRound,
  MessageCircle,
  Wallet,
} from "lucide-react";
import HoverMarqueeText from "@/components/ui/HoverMarqueeText";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";
import { getProductImage, type SkuOption } from "@/components/checkout/checkout-helpers";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

export function SkuSelector({
  options,
  selectedSkuId,
  onSelectSku,
  disabled,
}: {
  options: SkuOption[];
  selectedSkuId: string;
  onSelectSku: (skuId: string) => void;
  disabled?: boolean;
}) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const [hoveredSkuId, setHoveredSkuId] = useState<string | null>(null);

  if (options.length <= 1) return null;

  return localizeReactNodeForEn(__jlIsEn, ((
    <div onMouseLeave={() => setHoveredSkuId(null)}>
      <div className="grid grid-cols-2 gap-2.5">
        {options.map((sku) => {
          const selected = selectedSkuId === sku.id;
          const skuUnavailable = sku.status !== "active" || (!sku.isPreorder && Number(sku.stock ?? 0) <= 0);
          const preselected = !disabled && !skuUnavailable && hoveredSkuId === sku.id && !selected;

          return (
            <button
              type="button"
              key={sku.id}
              aria-pressed={selected}
              data-preselected={preselected ? "true" : undefined}
              onMouseEnter={() => {
                if (!disabled && !skuUnavailable) setHoveredSkuId(sku.id);
              }}
              onFocus={() => {
                if (!disabled && !skuUnavailable) setHoveredSkuId(sku.id);
              }}
              onBlur={() => setHoveredSkuId((curr) => (curr === sku.id ? null : curr))}
              onClick={() => onSelectSku(sku.id)}
              disabled={disabled || skuUnavailable}
              aria-label={skuUnavailable ? `${sku.label} ¥${sku.rmb.toFixed(2)}（已售罄）` : undefined}
              className={cn(
                "group relative min-w-0 rounded-xl border px-1.5 py-2 text-center transition-all duration-200 ease-out active:scale-[0.985]",
                skuUnavailable
                  ? "cursor-not-allowed border-slate-200/80 bg-slate-100/85 text-slate-400 opacity-75 active:scale-100"
                  : selected
                    ? "border-primary bg-orange-50/90 shadow-xs ring-1 ring-primary/20"
                    : preselected
                      ? "-translate-y-[1px] border-primary/70 bg-gradient-to-br from-orange-50/95 via-orange-50/75 to-amber-50/55 shadow-[0_6px_16px_-10px_rgba(234,88,12,0.45)] ring-2 ring-primary/20"
                      : "border-border bg-white hover:border-primary/60 hover:bg-orange-50/60"
              )}
            >
              {skuUnavailable ? (
                <span
                  data-testid="sku-sold-out-badge"
                  className="pointer-events-none absolute right-1.5 top-1 rounded-md bg-slate-200/95 px-1.5 py-0.5 text-[9.5px] font-bold leading-none text-slate-500"
                >
                  已售罄
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute right-1.5 top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border transition-all duration-200",
                    selected
                      ? "border-primary bg-primary text-white shadow-2xs"
                      : preselected
                        ? "scale-105 border-primary/80 bg-white ring-2 ring-primary/15"
                        : "border-transparent bg-transparent opacity-0"
                  )}
                >
                  {selected ? (
                    <Check className="h-2 w-2" strokeWidth={3.2} />
                  ) : preselected ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                  ) : null}
                </span>
              )}

              <div
                className={cn(
                  "px-0.5 text-[12px] font-bold leading-snug transition-colors duration-200 sm:text-[12.5px]",
                  skuUnavailable
                    ? "pr-8 text-slate-400"
                    : selected || preselected
                      ? "pr-3.5 text-primary"
                      : "text-foreground"
                )}
              >
                <HoverMarqueeText
                  text={sku.label}
                  hovered={preselected}
                  autoScroll={false}
                  alwaysFadeEdges
                  enabled
                  speedPxPerSec={26}
                  className="w-full"
                />
              </div>
              <div
                className={cn(
                  "mt-0.5 break-words text-xs font-bold leading-tight transition-colors duration-200",
                  skuUnavailable
                    ? "text-slate-400 line-through decoration-slate-300"
                    : preselected
                      ? "text-orange-700"
                      : "text-slate-950"
                )}
              >
                {`¥${sku.rmb.toFixed(2)}`}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  )));
}

export function resolveArtworkGlowColor(product: Product): string {
  const token = `${product.name ?? ""} ${product.id ?? ""} ${String(product.metadata?.slug ?? "")}`.toLowerCase();
  if (token.includes("t-mobile") || token.includes("tmobile") || token.includes("白t") || token.includes("comviq") || token.includes("chatr")) return "rgba(226, 0, 116, 0.34)";
  if (token.includes("vodafone") || token.includes("vodacom") || token.includes("rakuten") || token.includes("verizon") || token.includes("redpocket") || token.includes("red-pocket") || token.includes("红包卡") || token.includes("红白") || token.includes("smartone") || token.includes("数码通") || token.includes("truemove") || token.includes("telkomsel") || token.includes("airtel") || token.includes("claro") || token.includes("中国联通") || token.includes("吱鹿联通") || token.includes("fm station") || token.includes("全港通") || token.includes("ctm") || token.includes("ortel")) return "rgba(230, 0, 0, 0.30)";
  if (token.includes("gpt") || token.includes("openai") || token.includes("giffgaff") || token.includes("mint") || token.includes("luckysim") || token.includes("e·mobile") || token.includes("e-mobile") || token.includes("optima") || token.includes("smart")) return "rgba(16, 163, 127, 0.30)";
  if (token.includes("claude") || token.includes("quetal") || token.includes("橙卡") || token.includes("orange") || token.includes("csl") || token.includes("kena") || token.includes("windtre") || token.includes("1mobile") || token.includes("vietnamobile") || token.includes("鸭聊佳") || token.includes("飞越动力") || token.includes("masmovil") || token.includes("másmóvil") || token.includes("kaktus")) return "rgba(234, 88, 12, 0.34)";
  if (token.includes("gemini") || token.includes("telegram") || token.includes("apple") || token.includes("itunes") || token.includes("movistar") || token.includes("lebara") || token.includes("lyca") || token.includes("ctexcel") || token.includes("z&m") || token.includes("nck") || token.includes("usa") || token.includes("tesco") || token.includes("cmlink") || token.includes("celcomdigi") || token.includes("globe") || token.includes("telcel") || token.includes("entel") || token.includes("中国电信") || token.includes("澳门电信") || token.includes("吱鹿电信") || token.includes("中国移动") || token.includes("吱鹿移动") || token.includes("大众电讯") || token.includes("中港通") || token.includes("llamaya") || token.includes("top connect") || token.includes("全球多国")) {
    return "rgba(37, 99, 235, 0.30)";
  }
  if (token.includes("ultra") || token.includes("grok") || token.includes("boom") || token.includes("top-x") || token.includes("topsim") || token.includes("3hk") || token.includes("和记") || token.includes("variatel") || token.includes("tiscali") || token.includes("valuegb")) return "rgba(124, 58, 237, 0.32)";
  return "rgba(234, 88, 12, 0.28)";
}

export function ProductArtwork({ product }: { product: Product }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const imageSrc = getProductImage(product);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef(0);
  const introStartTimerRef = useRef<number | null>(null);
  const introEndTimerRef = useRef<number | null>(null);
  const userInteractingRef = useRef(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, active: false, pressed: false, autoIntro: false });
  const glowColor = resolveArtworkGlowColor(product);

  const clearIntroTimers = useCallback(() => {
    if (introStartTimerRef.current !== null) {
      window.clearTimeout(introStartTimerRef.current);
      introStartTimerRef.current = null;
    }
    if (introEndTimerRef.current !== null) {
      window.clearTimeout(introEndTimerRef.current);
      introEndTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    userInteractingRef.current = false;
    clearIntroTimers();
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;

    // 加载完成后自动执行一次「左侧中部靠右按压 -> 柔和回正」入场示范动画
    introStartTimerRef.current = window.setTimeout(() => {
      introStartTimerRef.current = null;
      if (userInteractingRef.current) return;
      setTilt({
        rx: 0,
        ry: -4.8,
        active: true,
        pressed: true,
        autoIntro: true,
      });
      introEndTimerRef.current = window.setTimeout(() => {
        introEndTimerRef.current = null;
        if (userInteractingRef.current) return;
        setTilt({ rx: 0, ry: 0, active: false, pressed: false, autoIntro: false });
      }, 440);
    }, 220);

    return () => {
      clearIntroTimers();
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
      }
    };
  }, [clearIntroTimers, product.id]);

  const updateTiltFromClient = (clientX: number, clientY: number, pressed?: boolean) => {
    const el = stageRef.current;
    if (!el) return;
    userInteractingRef.current = true;
    clearIntroTimers();
    const rect = el.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const py = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
    const ry = (px - 0.5) * 20;
    const rx = (0.5 - py) * 20;
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      setTilt((prev) => ({
        rx,
        ry,
        active: true,
        pressed: pressed !== undefined ? pressed : prev.pressed,
        autoIntro: false,
      }));
    });
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" && !tilt.pressed) return;
    updateTiltFromClient(event.clientX, event.clientY);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    updateTiltFromClient(event.clientX, event.clientY, true);
  };

  const handlePointerUp = () => {
    setTilt((prev) =>
      prev.active ? { ...prev, pressed: false, autoIntro: false } : { rx: 0, ry: 0, active: false, pressed: false, autoIntro: false }
    );
  };

  const handlePointerLeave = () => {
    userInteractingRef.current = false;
    if (frameRef.current) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    }
    setTilt({ rx: 0, ry: 0, active: false, pressed: false, autoIntro: false });
  };

  const Icon = getProductFallbackIcon(product);
  const pressScale = tilt.pressed ? 0.958 : tilt.active ? 0.985 : 1;
  const pressGain = tilt.pressed ? 1.45 : 1.15;
  const effectiveRx = tilt.rx * pressGain;
  const effectiveRy = tilt.ry * pressGain;

  return localizeReactNodeForEn(__jlIsEn, ((
    <div
      ref={stageRef}
      data-testid="product-artwork-stage"
      data-tilting={tilt.active ? "true" : undefined}
      data-auto-intro={tilt.autoIntro ? "true" : undefined}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerLeave}
      onPointerLeave={handlePointerLeave}
      onDragStart={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
      className="product-artwork-pop group/art relative h-full w-full cursor-pointer select-none [-webkit-touch-callout:none] [perspective:580px]"
    >
      {/* Subtle ambient glow backdrop */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[12%] -z-0 rounded-full blur-2xl transition-all duration-300 ease-out"
        style={{
          background: `radial-gradient(closest-side, ${glowColor}, transparent 75%)`,
          opacity: tilt.pressed ? 0.38 : tilt.active ? 0.72 : 0.52,
          transform: tilt.pressed ? "scale(0.92)" : tilt.active ? "scale(1.02)" : "scale(1)",
        }}
      />

      {/* Recharge-card-style 4-edge depressible 3D icon badge (decoupled from entrance keyframes so transform is never locked) */}
      <div
        className="relative z-10 h-full w-full overflow-hidden rounded-[25%] bg-transparent ring-1 ring-inset ring-black/[0.08]"
        style={{
          transformOrigin: "center",
          transform: tilt.active
            ? `perspective(580px) rotateX(${effectiveRx.toFixed(2)}deg) rotateY(${effectiveRy.toFixed(2)}deg) scale(${pressScale})`
            : "perspective(580px) rotateX(0deg) rotateY(0deg) scale(1)",
          boxShadow: tilt.pressed
            ? "0 5px 12px -6px rgba(15,23,42,0.32), 0 2px 5px -3px rgba(15,23,42,0.20)"
            : tilt.active
              ? "0 13px 24px -12px rgba(15,23,42,0.34), 0 5px 12px -6px rgba(15,23,42,0.20)"
              : "0 20px 34px -18px rgba(15,23,42,0.30), 0 8px 16px -10px rgba(15,23,42,0.16)",
          transition: tilt.autoIntro
            ? "transform 360ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 340ms ease-out"
            : tilt.active
              ? "transform 130ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease-out"
              : "transform 520ms cubic-bezier(0.22, 1.08, 0.36, 1), box-shadow 340ms ease-out",
          willChange: "transform",
        }}
      >
        {imageSrc ? (
          <img
            src={imageSrc}
            alt={product.name}
            draggable={false}
            fetchPriority="high"
            decoding="async"
            onDragStart={(event) => event.preventDefault()}
            onContextMenu={(event) => event.preventDefault()}
            className="pointer-events-none h-full w-full scale-[1.03] select-none object-cover [-webkit-touch-callout:none] [-webkit-user-drag:none]"
          />
        ) : product.category === "sim-cards" ? (
          <div className="relative flex h-full w-full flex-col justify-between bg-gradient-to-br from-[#1f2937] via-[#2b1f1a] to-[#0f172a] p-4 text-white">
            <div className="flex items-center justify-between">
              <span className="rounded-md border border-amber-400/40 bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-amber-200">
                {product.deliveryMethod !== "physical" || String(product.metadata?.subcategory ?? "") === "Esim卡"
                  ? "eSIM"
                  : "SIM CARD"}
              </span>
              <span className="h-6 w-8 rounded-md border border-amber-300/60 bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 opacity-90 shadow-inner" />
            </div>
            <div className="space-y-1">
              <div className="line-clamp-2 text-sm font-black leading-tight tracking-tight text-white sm:text-base">
                {product.name.replace(/\s*·\s*(到付|包邮)\s*$/, "")}
              </div>
              <div className="font-mono text-[10px] font-semibold tracking-widest text-amber-300/80">
                JIANLIAN GLOBAL TELECOM
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-orange-50 via-white to-amber-50">
            <Icon className="h-20 w-20 text-primary drop-shadow-sm" />
          </div>
        )}

        {/* Top-left glossy film reflection overlay */}
        <span
          aria-hidden="true"
          data-testid="product-artwork-gloss-film"
          className="pointer-events-none absolute -inset-[12%] z-20"
          style={{
            background:
              "linear-gradient(135deg, rgba(255,255,255,0.48) 0%, rgba(255,255,255,0.25) 22%, rgba(255,255,255,0.10) 41%, rgba(255,255,255,0.01) 49%, rgba(255,255,255,0) 62%, rgba(15,23,42,0.08) 100%)",
            transform: tilt.active
              ? `translate3d(${(-effectiveRy * 0.9).toFixed(1)}px, ${(effectiveRx * 0.9).toFixed(1)}px, 0)`
              : "translate3d(0px, 0px, 0)",
            transition: tilt.autoIntro
              ? "transform 360ms cubic-bezier(0.22, 1, 0.36, 1)"
              : "transform 180ms ease-out",
          }}
        />
        {/* Crisp top-left glass film bevel rim */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-30 rounded-[25%]"
          style={{
            boxShadow:
              "inset 1.5px 1.5px 1px rgba(255,255,255,0.62), inset -1px -1px 2px rgba(15,23,42,0.12)",
          }}
        />
      </div>
    </div>
  )));
}

export function DetailMetric({
  label,
  value,
  badge,
  highlight,
  success,
  danger,
}: {
  label: string;
  value: string;
  badge?: string;
  highlight?: boolean;
  success?: boolean;
  danger?: boolean;
}) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  return localizeReactNodeForEn(__jlIsEn, ((
    <div className="min-w-0">
      <div className="truncate text-[11px] text-muted-foreground sm:text-sm">{label}</div>
      <div
        className={[
          "mt-1 flex flex-wrap items-center gap-1 text-xs font-semibold leading-tight sm:mt-2 sm:gap-1.5 sm:text-sm",
          highlight ? "font-bold text-slate-950" : "",
          success ? "text-green-600" : "",
          danger ? "text-red-500" : "",
        ].join(" ")}
      >
        <span className="truncate">{value}</span>
        {badge ? (
          <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-primary">
            {badge}
          </span>
        ) : null}
      </div>
    </div>
  )));
}

export function getProductFallbackIcon(product: Product) {
  if (product.category === "gift-cards") return Gift;
  if (product.category === "digital-accounts") return KeyRound;
  if (product.category === "ai-membership") return Bot;
  if (product.category === "sms-code") return MessageCircle;
  if (product.category === "account-recharge") return Wallet;
  return CreditCard;
}
