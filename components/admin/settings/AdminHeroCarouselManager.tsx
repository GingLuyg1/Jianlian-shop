"use client";

import { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  Layers,
  Loader2,
  Monitor,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Tv,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  DEFAULT_HOME_HERO_CAROUSEL_CONFIG,
  HERO_ASPECT_PRESETS,
  normalizeHomeHeroCarouselConfig,
  resolveVariantImageForViewport,
  type HeroBannerVariant,
  type HeroBannerViewportTier,
  type HeroCarouselSlideConfig,
  type HomeHeroCarouselConfig,
} from "@/lib/home-hero-carousel";
import { cn } from "@/lib/utils";

type AdminHeroCarouselManagerProps = {
  value: HomeHeroCarouselConfig;
  saving: boolean;
  dirty: boolean;
  onChange: (next: HomeHeroCarouselConfig) => void;
  onSave: (next: HomeHeroCarouselConfig) => void;
};

type UploadSlot = {
  slideId: string;
  variantId: string;
  field: "desktopImage" | "wideImage" | "mobileImage";
};

function makeId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function AdminHeroCarouselManager({
  value,
  saving,
  dirty,
  onChange,
  onSave,
}: AdminHeroCarouselManagerProps) {
  const config = useMemo(() => normalizeHomeHeroCarouselConfig(value), [value]);
  const [selectedSlideId, setSelectedSlideId] = useState<string>(config.slides[0]?.id ?? "");
  const [selectedVariantId, setSelectedVariantId] = useState<string>(config.slides[0]?.variants[0]?.id ?? "");
  const [previewTier, setPreviewTier] = useState<HeroBannerViewportTier>("wide");
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<UploadSlot | null>(null);

  const activeSlide =
    config.slides.find((slide) => slide.id === selectedSlideId) ?? config.slides[0] ?? null;
  const activeVariant =
    activeSlide?.variants.find((variant) => variant.id === selectedVariantId) ??
    activeSlide?.variants[0] ??
    null;

  function patchConfig(patch: Partial<HomeHeroCarouselConfig>) {
    onChange({ ...config, ...patch });
  }

  function updateSlide(slideId: string, updater: (slide: HeroCarouselSlideConfig) => HeroCarouselSlideConfig) {
    onChange({
      ...config,
      slides: config.slides.map((slide) => (slide.id === slideId ? updater(slide) : slide)),
    });
  }

  function updateVariant(
    slideId: string,
    variantId: string,
    updater: (variant: HeroBannerVariant) => HeroBannerVariant
  ) {
    updateSlide(slideId, (slide) => ({
      ...slide,
      variants: slide.variants.map((variant) => (variant.id === variantId ? updater(variant) : variant)),
    }));
  }

  function moveSlide(index: number, delta: -1 | 1) {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= config.slides.length) return;
    const nextSlides = [...config.slides];
    const [moved] = nextSlides.splice(index, 1);
    nextSlides.splice(nextIndex, 0, moved);
    onChange({ ...config, slides: nextSlides });
  }

  function addSlide() {
    if (config.slides.length >= 8) {
      toast.error("最多支持 8 个轮播画面");
      return;
    }
    const variantId = makeId("variant");
    const slideId = makeId("slide");
    const nextSlide: HeroCarouselSlideConfig = {
      id: slideId,
      title: `新推广画面 ${config.slides.length + 1}`,
      enabled: true,
      href: "/products/all",
      openInNewTab: false,
      badgeLabel: "查看详情",
      showBottomScrim: false,
      randomizeVariant: true,
      variants: [
        {
          id: variantId,
          label: "默认素材 1",
          enabled: true,
          desktopImage: "/assets/banners/brand-hero-set1-desktop-v1.webp",
          wideImage: "/assets/banners/brand-hero-set1-wide-v1.webp",
          mobileImage: "/assets/banners/brand-hero-set1-mobile-v1.webp",
          alt: "首页推广横幅",
          objectFit: "cover",
          backgroundColor: "#11151d",
          edgeFeather: false,
          desktopFocusX: 50,
          desktopFocusY: 50,
          mobileFocusX: 50,
          mobileFocusY: 50,
          scalePercent: 100,
        },
      ],
    };
    onChange({ ...config, slides: [...config.slides, nextSlide] });
    setSelectedSlideId(slideId);
    setSelectedVariantId(variantId);
  }

  function removeSlide(slideId: string) {
    if (config.slides.length <= 1) {
      toast.error("至少需要保留 1 个轮播画面");
      return;
    }
    const nextSlides = config.slides.filter((slide) => slide.id !== slideId);
    onChange({ ...config, slides: nextSlides });
    if (selectedSlideId === slideId && nextSlides[0]) {
      setSelectedSlideId(nextSlides[0].id);
      setSelectedVariantId(nextSlides[0].variants[0]?.id ?? "");
    }
  }

  function addVariant(slideId: string) {
    const slide = config.slides.find((item) => item.id === slideId);
    if (!slide) return;
    if (slide.variants.length >= 12) {
      toast.error("单个画面最多添加 12 套随机图片");
      return;
    }
    const template = slide.variants[slide.variants.length - 1];
    const nextVariant: HeroBannerVariant = {
      id: makeId("variant"),
      label: `随机套图 ${slide.variants.length + 1}`,
      enabled: true,
      desktopImage: template?.desktopImage ?? "/assets/banners/brand-hero-set1-desktop-v1.webp",
      wideImage: template?.wideImage ?? "",
      mobileImage: template?.mobileImage ?? "",
      alt: template?.alt ?? slide.title,
      objectFit: template?.objectFit ?? "cover",
      backgroundColor: template?.backgroundColor ?? "#11151d",
      backgroundGradient: template?.backgroundGradient,
      edgeFeather: template?.edgeFeather ?? false,
      desktopFocusX: template?.desktopFocusX ?? 50,
      desktopFocusY: template?.desktopFocusY ?? 50,
      mobileFocusX: template?.mobileFocusX ?? 50,
      mobileFocusY: template?.mobileFocusY ?? 50,
      scalePercent: template?.scalePercent ?? 100,
    };
    updateSlide(slideId, (item) => ({ ...item, variants: [...item.variants, nextVariant] }));
    setSelectedVariantId(nextVariant.id);
  }

  function removeVariant(slideId: string, variantId: string) {
    const slide = config.slides.find((item) => item.id === slideId);
    if (!slide || slide.variants.length <= 1) {
      toast.error("每个画面至少保留 1 套图片");
      return;
    }
    const remaining = slide.variants.filter((v) => v.id !== variantId);
    updateSlide(slideId, (item) => ({ ...item, variants: remaining }));
    if (selectedVariantId === variantId && remaining[0]) {
      setSelectedVariantId(remaining[0].id);
    }
  }

  function triggerUpload(target: UploadSlot) {
    uploadTargetRef.current = target;
    fileInputRef.current?.click();
  }

  async function handleFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    const target = uploadTargetRef.current;
    if (!file || !target) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error("单张原图不能超过 10MB");
      return;
    }

    const key = `${target.slideId}:${target.variantId}:${target.field}`;
    setUploadingKey(key);
    try {
      const formData = new FormData();
      formData.append("files", file);
      formData.append("purpose", "misc");
      formData.append("ownerType", "site_setting");
      formData.append("ownerId", "home_hero_carousel_config");
      formData.append("altText", activeVariant?.label || activeSlide?.title || "首页轮播横幅");

      const response = await fetch("/api/admin/media", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json().catch(() => null)) as
        | { assets?: Array<{ public_url?: string }>; error?: string }
        | null;

      if (!response.ok || !payload?.assets?.[0]?.public_url) {
        toast.error(payload?.error || "原图上传失败，请检查文件格式后重试");
        return;
      }

      const publicUrl = payload.assets[0].public_url;
      updateVariant(target.slideId, target.variantId, (variant) => ({
        ...variant,
        [target.field]: publicUrl,
      }));
      toast.success("高清原图已零压缩直传完成，请点击「保存轮播设置」同步至首页");
    } catch {
      toast.error("上传失败，请稍后重试");
    } finally {
      setUploadingKey(null);
    }
  }

  function resetToDefaults() {
    if (!window.confirm("确定恢复为系统内置的两套 Jianlian 宣传图 + 3 张奶芙云默认配置吗？")) return;
    onChange(DEFAULT_HOME_HERO_CAROUSEL_CONFIG);
    setSelectedSlideId(DEFAULT_HOME_HERO_CAROUSEL_CONFIG.slides[0].id);
    setSelectedVariantId(DEFAULT_HOME_HERO_CAROUSEL_CONFIG.slides[0].variants[0].id);
    toast.info("已恢复默认轮播草稿，点击保存后同步上线");
  }

  // 计算实时预览框比例与尺寸
  const previewContainerStyle = useMemo(() => {
    if (previewTier === "mobile") {
      if (config.sizingMode === "aspect_ratio") {
        return {
          width: "366px",
          aspectRatio: String(config.mobileAspectRatio),
          maxHeight: "360px",
        };
      }
      return {
        width: "366px",
        height: `${config.mobileHeight}px`,
      };
    }
    const simulatedWidth = previewTier === "wide" ? 1500 : 1148;
    const simulatedHeight =
      config.sizingMode === "aspect_ratio"
        ? Math.min(config.maxDesktopHeight, Math.round(simulatedWidth / config.desktopAspectRatio))
        : previewTier === "wide"
          ? config.desktopHeight2xl
          : config.desktopHeightXl;
    const ratio = simulatedWidth / Math.max(120, simulatedHeight);
    return {
      width: "100%",
      aspectRatio: ratio.toFixed(3),
    };
  }, [config, previewTier]);

  const previewImageSrc = activeVariant ? resolveVariantImageForViewport(activeVariant, previewTier) : "";
  const previewFocusX =
    previewTier === "mobile" ? activeVariant?.mobileFocusX ?? 50 : activeVariant?.desktopFocusX ?? 50;
  const previewFocusY =
    previewTier === "mobile" ? activeVariant?.mobileFocusY ?? 50 : activeVariant?.desktopFocusY ?? 50;

  return (
    <div className="w-full max-w-5xl space-y-5 pb-8" data-testid="admin-hero-carousel-manager">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={handleFileSelected}
      />

      {/* 顶部实时预览与全局比例控制 */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">首页顶部轮播实时预览</h3>
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="mr-1 h-3 w-3" />
                零压缩原图直传 · 保存即生效
              </Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              可自由切换不同设备屏幕预览，调整展示比例、高度、适配方式、焦点坐标和缩放后，直接保存即可同步线上首页。
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setPreviewTier("wide")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                previewTier === "wide" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              )}
            >
              <Tv className="h-3.5 w-3.5" />
              宽屏 1920px
            </button>
            <button
              type="button"
              onClick={() => setPreviewTier("desktop")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                previewTier === "desktop" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              )}
            >
              <Monitor className="h-3.5 w-3.5" />
              桌面 1440px
            </button>
            <button
              type="button"
              onClick={() => setPreviewTier("mobile")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                previewTier === "mobile" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              )}
            >
              <Smartphone className="h-3.5 w-3.5" />
              手机 390px
            </button>
          </div>
        </div>

        {/* 预览视窗 */}
        <div className="mt-4 flex flex-col items-center rounded-xl border border-dashed border-slate-200 bg-[#fbf8f4] p-4">
          <div
            data-testid="admin-hero-live-preview"
            style={{
              ...previewContainerStyle,
              backgroundColor: activeVariant?.backgroundColor || "#fff6ed",
              backgroundImage: activeVariant?.backgroundGradient || undefined,
            }}
            className="relative overflow-hidden rounded-2xl border border-orange-100 shadow-sm transition-all duration-300"
          >
            {previewImageSrc ? (
              <img
                src={previewImageSrc}
                alt={activeVariant?.alt || ""}
                style={{
                  objectFit: activeVariant?.objectFit || "cover",
                  objectPosition: `${previewFocusX}% ${previewFocusY}%`,
                  transform:
                    activeVariant && activeVariant.scalePercent !== 100
                      ? `scale(${activeVariant.scalePercent / 100})`
                      : undefined,
                  maskImage:
                    activeVariant?.objectFit === "contain" && activeVariant.edgeFeather
                      ? "linear-gradient(90deg, transparent 0%, black 4%, black 96%, transparent 100%)"
                      : undefined,
                  WebkitMaskImage:
                    activeVariant?.objectFit === "contain" && activeVariant.edgeFeather
                      ? "linear-gradient(90deg, transparent 0%, black 4%, black 96%, transparent 100%)"
                      : undefined,
                }}
                className="h-full w-full transition-all duration-200"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
                暂无图片，请在下方上传或填写图片地址
              </div>
            )}

            {activeSlide?.showBottomScrim ? (
              <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent opacity-70" />
            ) : null}

            {activeSlide?.badgeLabel ? (
              <span
                className={cn(
                  "pointer-events-none absolute bottom-3 right-4 z-10 inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-semibold backdrop-blur-md",
                  activeSlide.showBottomScrim
                    ? "border-white/25 bg-black/45 text-white/95"
                    : "border-orange-200/80 bg-white/85 text-slate-800 shadow-sm"
                )}
              >
                <span>{activeSlide.badgeLabel}</span>
                <ArrowRight className="h-3 w-3" />
              </span>
            ) : null}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Eye className="h-3 w-3 text-slate-400" />
              当前预览：{activeSlide?.title || "--"} / {activeVariant?.label || "--"}
            </span>
            <span>
              比例模式：
              {config.sizingMode === "aspect_ratio"
                ? `自由比例 (PC ${config.desktopAspectRatio}:1 / 手机 ${config.mobileAspectRatio}:1)`
                : `固定高度 (lg ${config.desktopHeightLg}px · xl ${config.desktopHeightXl}px · 2xl ${config.desktopHeight2xl}px · 手机 ${config.mobileHeight}px)`}
            </span>
          </div>
        </div>
      </div>

      {/* 全局容器比例与轮播速度 */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-900">轮播容器比例与高度设置</h3>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => patchConfig({ sizingMode: "fixed_height" })}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                config.sizingMode === "fixed_height"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              )}
            >
              固定高度模式（首页等高）
            </button>
            <button
              type="button"
              onClick={() => patchConfig({ sizingMode: "aspect_ratio" })}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                config.sizingMode === "aspect_ratio"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              )}
            >
              自由宽高比模式
            </button>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          {config.sizingMode === "aspect_ratio" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-600">常用 PC 比例快捷预设：</span>
                {HERO_ASPECT_PRESETS.map((preset) => (
                  <button
                    key={preset.ratio}
                    type="button"
                    onClick={() => patchConfig({ desktopAspectRatio: preset.ratio })}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      Math.abs(config.desktopAspectRatio - preset.ratio) < 0.05
                        ? "border-blue-500 bg-blue-50 text-blue-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <label className="block space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                    <span>PC 桌面宽高比（宽 : 高）</span>
                    <span className="font-mono text-blue-600">{config.desktopAspectRatio.toFixed(2)} : 1</span>
                  </div>
                  <input
                    type="range"
                    min={2.0}
                    max={6.0}
                    step={0.05}
                    value={config.desktopAspectRatio}
                    onChange={(e) => patchConfig({ desktopAspectRatio: Number(e.target.value) })}
                    className="w-full accent-blue-600"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>2:1（更高）</span>
                    <span>3:1（原图）</span>
                    <span>6:1（更扁）</span>
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                    <span>手机端宽高比（宽 : 高）</span>
                    <span className="font-mono text-blue-600">{config.mobileAspectRatio.toFixed(2)} : 1</span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={3.5}
                    step={0.05}
                    value={config.mobileAspectRatio}
                    onChange={(e) => patchConfig({ mobileAspectRatio: Number(e.target.value) })}
                    className="w-full accent-blue-600"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>1:1（方形）</span>
                    <span>2.2:1</span>
                    <span>3.5:1</span>
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">PC 最大高度上限（px）</span>
                  <Input
                    type="number"
                    min={220}
                    max={640}
                    value={config.maxDesktopHeight}
                    onChange={(e) => patchConfig({ maxDesktopHeight: Number(e.target.value) || 380 })}
                  />
                  <p className="text-[11px] text-slate-400">防止超大屏下轮播过高挤压下方商品区</p>
                </label>
              </div>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">常规屏高度 lg（px）</span>
                <Input
                  type="number"
                  min={160}
                  max={560}
                  value={config.desktopHeightLg}
                  onChange={(e) => patchConfig({ desktopHeightLg: Number(e.target.value) || 258 })}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">1440px 高度 xl（px）</span>
                <Input
                  type="number"
                  min={160}
                  max={560}
                  value={config.desktopHeightXl}
                  onChange={(e) => patchConfig({ desktopHeightXl: Number(e.target.value) || 270 })}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">1920px+ 高度 2xl（px）</span>
                <Input
                  type="number"
                  min={160}
                  max={600}
                  value={config.desktopHeight2xl}
                  onChange={(e) => patchConfig({ desktopHeight2xl: Number(e.target.value) || 294 })}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">手机端高度（px）</span>
                <Input
                  type="number"
                  min={140}
                  max={460}
                  value={config.mobileHeight}
                  onChange={(e) => patchConfig({ mobileHeight: Number(e.target.value) || 220 })}
                />
              </label>
            </div>
          )}

          <div className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">自动轮播间隔（毫秒）</span>
              <Input
                type="number"
                min={2000}
                max={15000}
                step={500}
                value={config.autoplayIntervalMs}
                onChange={(e) => patchConfig({ autoplayIntervalMs: Number(e.target.value) || 4500 })}
              />
              <p className="text-[11px] text-slate-400">默认 4500 毫秒（4.5 秒），鼠标悬停自动暂停</p>
            </label>
            <div className="flex items-end justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={resetToDefaults} disabled={saving} className="gap-1.5">
                <RotateCcw className="h-3.5 w-3.5" />
                恢复内置默认
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => onSave(config)}
                className="gap-1.5"
                data-testid="admin-hero-save-btn"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                保存轮播设置{dirty ? " *" : ""}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* 轮播画面与套图管理 */}
      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* 左侧画面列表 */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5">
          <div className="flex items-center justify-between pb-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Layers className="h-3.5 w-3.5 text-slate-500" />
              轮播画面（{config.slides.length}）
            </div>
            <Button type="button" variant="outline" size="sm" onClick={addSlide} className="h-7 gap-1 px-2 text-xs">
              <Plus className="h-3 w-3" />
              新增画面
            </Button>
          </div>
          <div className="space-y-2">
            {config.slides.map((slide, idx) => {
              const isSelected = activeSlide?.id === slide.id;
              return (
                <div
                  key={slide.id}
                  onClick={() => {
                    setSelectedSlideId(slide.id);
                    setSelectedVariantId(slide.variants[0]?.id ?? "");
                  }}
                  className={cn(
                    "cursor-pointer rounded-lg border p-2.5 transition-colors",
                    isSelected
                      ? "border-blue-300 bg-blue-50/60"
                      : "border-slate-200/80 bg-white hover:border-slate-300"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-slate-100 text-[10px] font-bold text-slate-600">
                          {idx + 1}
                        </span>
                        <span className="truncate text-xs font-semibold text-slate-900">{slide.title}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span>{slide.variants.length} 套随机图</span>
                        <span>·</span>
                        <span className={slide.enabled ? "text-emerald-600" : "text-slate-400"}>
                          {slide.enabled ? "展示中" : "已停用"}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSlide(idx, -1)}
                        className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30"
                        title="上移"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === config.slides.length - 1}
                        onClick={() => moveSlide(idx, 1)}
                        className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30"
                        title="下移"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSlide(slide.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="删除画面"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 右侧当前画面及套图详细编辑 */}
        {activeSlide ? (
          <div className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">编辑画面：{activeSlide.title}</h4>
                <p className="text-[11px] text-slate-500">
                  支持放入多套不同风格的图片，系统每次随机抽取一套，并按访客屏幕自动加载该套对应尺寸原图。
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <span>启用此画面</span>
                <Switch
                  checked={activeSlide.enabled}
                  onCheckedChange={(checked) => updateSlide(activeSlide.id, (s) => ({ ...s, enabled: checked }))}
                />
              </div>
            </div>

            <div className="grid gap-3.5 md:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">画面标题（用于后台识别与无障碍）</span>
                <Input
                  value={activeSlide.title}
                  onChange={(e) => updateSlide(activeSlide.id, (s) => ({ ...s, title: e.target.value }))}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">点击跳转链接（站内 /path 或 https://...，留空不跳转）</span>
                <Input
                  value={activeSlide.href}
                  placeholder="例如 /products/all 或 https://naifuair.com"
                  onChange={(e) => updateSlide(activeSlide.id, (s) => ({ ...s, href: e.target.value }))}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">右下角角标文案（留空则隐藏）</span>
                <Input
                  value={activeSlide.badgeLabel}
                  placeholder="例如 访问 naifuair.com 或 浏览全部商品"
                  onChange={(e) => updateSlide(activeSlide.id, (s) => ({ ...s, badgeLabel: e.target.value }))}
                />
              </label>
              <div className="flex flex-wrap items-center gap-4 pt-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5">
                  <Switch
                    checked={activeSlide.openInNewTab}
                    onCheckedChange={(checked) => updateSlide(activeSlide.id, (s) => ({ ...s, openInNewTab: checked }))}
                  />
                  新窗口打开
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <Switch
                    checked={activeSlide.showBottomScrim}
                    onCheckedChange={(checked) => updateSlide(activeSlide.id, (s) => ({ ...s, showBottomScrim: checked }))}
                  />
                  暗色底角遮罩
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <Switch
                    checked={activeSlide.randomizeVariant}
                    onCheckedChange={(checked) => updateSlide(activeSlide.id, (s) => ({ ...s, randomizeVariant: checked }))}
                  />
                  多套随机展示
                </label>
              </div>
            </div>

            {/* 套图 Tabs */}
            <div className="border-t border-slate-100 pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  本画面下的随机套图（{activeSlide.variants.length}）
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addVariant(activeSlide.id)}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <Plus className="h-3 w-3" />
                  添加一套图
                </Button>
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {activeSlide.variants.map((variant) => {
                  const selected = activeVariant?.id === variant.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariantId(variant.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        selected
                          ? "border-blue-400 bg-blue-50 text-blue-700"
                          : "border-slate-200 bg-slate-50/70 text-slate-600 hover:bg-white"
                      )}
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      <span>{variant.label}</span>
                      {!variant.enabled ? <span className="text-[10px] text-slate-400">(停用)</span> : null}
                    </button>
                  );
                })}
              </div>

              {/* 当前选中的套图详细编辑 */}
              {activeVariant ? (
                <div className="mt-3.5 space-y-4 rounded-xl border border-slate-200/80 bg-slate-50/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-1 flex-wrap items-center gap-3">
                      <Input
                        value={activeVariant.label}
                        onChange={(e) =>
                          updateVariant(activeSlide.id, activeVariant.id, (v) => ({ ...v, label: e.target.value }))
                        }
                        className="h-8 max-w-[240px] bg-white text-xs font-semibold"
                        placeholder="套图名称"
                      />
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                        <Switch
                          checked={activeVariant.enabled}
                          onCheckedChange={(checked) =>
                            updateVariant(activeSlide.id, activeVariant.id, (v) => ({ ...v, enabled: checked }))
                          }
                        />
                        参与随机轮播
                      </label>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeVariant(activeSlide.id, activeVariant.id)}
                      className="h-7 gap-1 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除此套图
                    </Button>
                  </div>

                  {/* 3 端自适应图片地址 + 零压缩原图直传 */}
                  <div className="space-y-2.5">
                    {(
                      [
                        {
                          field: "desktopImage" as const,
                          label: "PC 常规屏图片（必填，1024px ~ 1535px）",
                          placeholder: "/assets/banners/... 或 https://...",
                        },
                        {
                          field: "wideImage" as const,
                          label: "PC 超宽屏图片（可选，1536px+ 自动选用，留空则沿用 PC 常规图）",
                          placeholder: "留空自动使用 PC 常规屏图片",
                        },
                        {
                          field: "mobileImage" as const,
                          label: "手机端图片（可选，< 640px 自动选用，建议 1:1 或 2:1 竖/方图）",
                          placeholder: "留空自动使用 PC 常规屏图片",
                        },
                      ] as const
                    ).map((slot) => {
                      const slotKey = `${activeSlide.id}:${activeVariant.id}:${slot.field}`;
                      const isUploading = uploadingKey === slotKey;
                      return (
                        <div key={slot.field} className="space-y-1">
                          <span className="text-xs font-medium text-slate-700">{slot.label}</span>
                          <div className="flex items-center gap-2">
                            <Input
                              value={activeVariant[slot.field] ?? ""}
                              placeholder={slot.placeholder}
                              onChange={(e) =>
                                updateVariant(activeSlide.id, activeVariant.id, (v) => ({
                                  ...v,
                                  [slot.field]: e.target.value,
                                }))
                              }
                              className="h-8 bg-white font-mono text-xs"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={Boolean(uploadingKey)}
                              onClick={() =>
                                triggerUpload({
                                  slideId: activeSlide.id,
                                  variantId: activeVariant.id,
                                  field: slot.field,
                                })
                              }
                              className="h-8 shrink-0 gap-1.5 bg-white px-3 text-xs"
                            >
                              {isUploading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Upload className="h-3.5 w-3.5" />
                              )}
                              上传原图
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* 单图适配模式、焦点、缩放、底色 */}
                  <div className="grid gap-3.5 border-t border-slate-200/70 pt-3.5 md:grid-cols-2">
                    <div className="space-y-2">
                      <span className="text-xs font-medium text-slate-700">图片填充方式</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateVariant(activeSlide.id, activeVariant.id, (v) => ({ ...v, objectFit: "cover" }))
                          }
                          className={cn(
                            "flex-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                            activeVariant.objectFit === "cover"
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600"
                          )}
                        >
                          铺满裁剪（cover）
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateVariant(activeSlide.id, activeVariant.id, (v) => ({ ...v, objectFit: "contain" }))
                          }
                          className={cn(
                            "flex-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                            activeVariant.objectFit === "contain"
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600"
                          )}
                        >
                          完整不裁切（contain）
                        </button>
                      </div>
                      {activeVariant.objectFit === "contain" ? (
                        <label className="inline-flex items-center gap-1.5 pt-1 text-xs text-slate-600">
                          <Switch
                            checked={Boolean(activeVariant.edgeFeather)}
                            onCheckedChange={(checked) =>
                              updateVariant(activeSlide.id, activeVariant.id, (v) => ({ ...v, edgeFeather: checked }))
                            }
                          />
                          左右边缘自然羽化融入底色
                        </label>
                      ) : null}
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-medium text-slate-700">背景底色（contain 留白或加载底色）</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={activeVariant.backgroundColor}
                          onChange={(e) =>
                            updateVariant(activeSlide.id, activeVariant.id, (v) => ({
                              ...v,
                              backgroundColor: e.target.value,
                            }))
                          }
                          className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                        />
                        <Input
                          value={activeVariant.backgroundColor}
                          onChange={(e) =>
                            updateVariant(activeSlide.id, activeVariant.id, (v) => ({
                              ...v,
                              backgroundColor: e.target.value,
                            }))
                          }
                          className="h-8 bg-white font-mono text-xs"
                        />
                      </div>
                    </div>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-xs text-slate-700">
                        <span>PC 水平 / 垂直焦点</span>
                        <span className="font-mono text-blue-600">
                          X {activeVariant.desktopFocusX}% · Y {activeVariant.desktopFocusY}%
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={activeVariant.desktopFocusX}
                          onChange={(e) =>
                            updateVariant(activeSlide.id, activeVariant.id, (v) => ({
                              ...v,
                              desktopFocusX: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-blue-600"
                        />
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={activeVariant.desktopFocusY}
                          onChange={(e) =>
                            updateVariant(activeSlide.id, activeVariant.id, (v) => ({
                              ...v,
                              desktopFocusY: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-blue-600"
                        />
                      </div>
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-xs text-slate-700">
                        <span>画面缩放比例（微调构图）</span>
                        <span className="font-mono text-blue-600">{activeVariant.scalePercent}%</span>
                      </div>
                      <input
                        type="range"
                        min={80}
                        max={140}
                        step={1}
                        value={activeVariant.scalePercent}
                        onChange={(e) =>
                          updateVariant(activeSlide.id, activeVariant.id, (v) => ({
                            ...v,
                            scalePercent: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-blue-600"
                      />
                    </label>

                    <label className="block space-y-1 md:col-span-2">
                      <div className="flex justify-between text-xs text-slate-700">
                        <span>手机端水平 / 垂直焦点</span>
                        <span className="font-mono text-blue-600">
                          X {activeVariant.mobileFocusX}% · Y {activeVariant.mobileFocusY}%
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={activeVariant.mobileFocusX}
                          onChange={(e) =>
                            updateVariant(activeSlide.id, activeVariant.id, (v) => ({
                              ...v,
                              mobileFocusX: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-blue-600"
                        />
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={activeVariant.mobileFocusY}
                          onChange={(e) =>
                            updateVariant(activeSlide.id, activeVariant.id, (v) => ({
                              ...v,
                              mobileFocusY: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-blue-600"
                        />
                      </div>
                    </label>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
