"use client";

// Lightweight, idempotent storefront icon preloader & bitmap decode cache.
// Ensures SIM carrier logos, country flags, and primary category artwork render in 0ms
// without white placeholder flashes when users switch countries or tabs.

const preloaded = new Set<string>();
// Retain references to decoded Image objects so the browser keeps decoded bitmaps warm.
const warmBitmaps: HTMLImageElement[] = [];

const CORE_FLAG_SRCS = [
  "/assets/flags/gb.svg",
  "/assets/flags/us.svg",
  "/assets/flags/hk.svg",
  "/assets/flags/mo.svg",
  "/assets/flags/nz.svg",
  "/assets/flags/es.svg",
  "/assets/flags/jp.svg",
  "/assets/flags/sg.svg",
  "/assets/flags/my.svg",
  "/assets/flags/ph.svg",
  "/assets/flags/th.svg",
  "/assets/flags/id.svg",
  "/assets/flags/vn.svg",
  "/assets/flags/in.svg",
  "/assets/flags/de.svg",
  "/assets/flags/fr.svg",
  "/assets/flags/it.svg",
  "/assets/flags/nl.svg",
  "/assets/flags/pl.svg",
  "/assets/flags/cz.svg",
  "/assets/flags/se.svg",
  "/assets/flags/pt.svg",
  "/assets/flags/ee.svg",
  "/assets/flags/ca.svg",
  "/assets/flags/mx.svg",
  "/assets/flags/au.svg",
  "/assets/flags/ar.svg",
  "/assets/flags/cl.svg",
  "/assets/flags/ma.svg",
  "/assets/flags/za.svg",
  "/assets/flags/gl.svg",
];

const CORE_CATEGORY_ICON_SRCS = [
  "/assets/giffgaff-icon.svg",
  "/assets/ultra-mobile-icon.svg",
  "/assets/travel-esim-card.svg",
  "/assets/one-nz-card.png",
  "/assets/ai-chatgpt-icon.jpg",
  "/assets/ai-claude-icon.jpg",
  "/assets/ai-gemini-icon.jpg",
  "/assets/ai-grok-icon.jpg",
  "/assets/ai-muse-icon.png",
  "/assets/apple-id-icon.jpg",
  "/assets/apple-gift-card-icon.jpg",
  "/assets/giftcard-google-play-v2.png",
  "/assets/giftcard-netflix-v2.png",
  "/assets/giftcard-openai.svg",
  "/assets/giftcard-roblox.svg",
  "/assets/giftcard-valorant.svg",
  "/assets/giftcard-uber.svg",
  "/assets/giftcard-doordash.svg",
  "/assets/giftcard-walmart.svg",
  "/assets/giftcard-shopee.svg",
  "/assets/giftcard-nordvpn.svg",
  "/assets/giftcard-flightgift.svg",
  "/assets/digital-steam.png",
  "/assets/digital-gmail.svg",
  "/assets/digital-outlook.svg",
  "/assets/digital-telegram.svg",
  "/assets/digital-whatsapp.svg",
  "/assets/digital-tiktok.svg",
  "/assets/digital-x.svg",
  "/assets/digital-instagram.svg",
  "/assets/digital-facebook.svg",
  "/assets/digital-youtube.svg",
  "/assets/digital-twitch.svg",
  "/assets/digital-github.png",
  "/assets/digital-linkedin.png",
  "/assets/digital-threads.png",
  "/assets/digital-discord.png",
];

const SIM_CARRIER_ICON_SRCS = [
  "/assets/giffgaff-icon.svg",
  "/assets/ultra-mobile-icon.svg",
  "/assets/products/113db24d-9382-4c13-b15d-eee1effda797.jpg",
  "/assets/products/79b6e1e5-e3f5-4a96-87aa-362dadcb41ff.jpg",
  "/assets/products/6de9137e-5e79-4f3a-a601-29d7efd8631e.jpg",
  "/assets/products/f0076e29-8000-4cc8-b00c-82487c57813f.png",
  "/assets/products/3663b7a6-6b8b-49db-9f87-2a7372a25be6.png",
  "/assets/products/bd6ecafb-355a-4c9a-9c08-127d1efec902.png",
  "/assets/products/358129b4-9dd6-4f52-b6d6-6b858010ec1e.jpg",
  "/assets/products/b924edb1-48f3-4c5a-9c37-11ed43108ed3.png",
  "/assets/products/c824507e-0e24-4a39-bc64-defbc4b69bee.png",
  "/assets/products/061dcbd2-e31f-4b7b-9cc0-a98a99a4eeee.png",
  "/assets/carriers/lebara.webp",
  "/assets/carriers/lycamobile.webp",
  "/assets/carriers/ctexcel.webp",
  "/assets/carriers/cmlink.webp",
  "/assets/carriers/tesco-mobile.webp",
  "/assets/carriers/ee.svg",
  "/assets/carriers/three.svg",
  "/assets/carriers/o2.svg",
  "/assets/carriers/telekom.svg",
  "/assets/carriers/amaysim.svg",
  "/assets/carriers/att.svg",
  "/assets/carriers/verizon.webp",
  "/assets/carriers/simple-mobile.svg",
  "/assets/carriers/red-pocket.webp",
  "/assets/carriers/mint-mobile.webp",
  "/assets/carriers/boom-mobile.webp",
  "/assets/carriers/quetal-movil.webp",
  "/assets/carriers/ultra-mobile-orange.webp",
  "/assets/carriers/t-mobile-white.webp",
  "/assets/carriers/zm-mobile.webp",
  "/assets/carriers/topsim.webp",
  "/assets/carriers/nck.webp",
  "/assets/carriers/usa-red-white.webp",
  "/assets/carriers/usa-sim.webp",
  "/assets/carriers/3hk.webp",
  "/assets/carriers/csl.webp",
  "/assets/carriers/smartone.webp",
  "/assets/carriers/cmhk.webp",
  "/assets/carriers/valuegb.webp",
  "/assets/carriers/luckysim.webp",
  "/assets/carriers/duck-sim.webp",
  "/assets/carriers/dazhong.webp",
  "/assets/carriers/fm-station.webp",
  "/assets/carriers/zhonggangtong.webp",
  "/assets/carriers/feiyue.webp",
  "/assets/carriers/china-mobile.webp",
  "/assets/carriers/china-telecom.webp",
  "/assets/carriers/china-unicom.webp",
  "/assets/carriers/ctm.webp",
  "/assets/carriers/llamaya.webp",
  "/assets/carriers/masmovil.webp",
  "/assets/carriers/variatel.webp",
  "/assets/carriers/ortel-mobile.webp",
  "/assets/carriers/1mobile.webp",
  "/assets/carriers/tiscali.webp",
  "/assets/carriers/emobile-it.webp",
  "/assets/carriers/kena-mobile.webp",
  "/assets/carriers/windtre.webp",
  "/assets/carriers/optima.webp",
  "/assets/carriers/kaktus.webp",
  "/assets/carriers/comviq.webp",
  "/assets/carriers/top-connect.webp",
  "/assets/carriers/celcomdigi.webp",
  "/assets/carriers/globe.webp",
  "/assets/carriers/tm-ph.webp",
  "/assets/carriers/smart-ph.webp",
  "/assets/carriers/truemove-h.webp",
  "/assets/carriers/vietnamobile.webp",
  "/assets/carriers/telkomsel.webp",
  "/assets/carriers/airtel.webp",
  "/assets/carriers/chatr.webp",
  "/assets/carriers/telcel.webp",
  "/assets/carriers/claro.webp",
  "/assets/carriers/entel.webp",
  "/assets/carriers/vodacom.webp",
  "/assets/carriers/global-sim.webp",
  "/assets/carriers/singapore-sim.webp",
  "/assets/carriers/canada-sim.webp",
  "/assets/carriers/philippines-sim.webp",
];

function warmImageBatch(urls: readonly string[], batchSize = 8) {
  if (typeof window === "undefined") return;
  const queue = urls.filter((u) => u && !preloaded.has(u));
  if (queue.length === 0) return;

  let cursor = 0;
  const pump = () => {
    const end = Math.min(cursor + batchSize, queue.length);
    for (; cursor < end; cursor += 1) {
      const src = queue[cursor];
      if (preloaded.has(src)) continue;
      preloaded.add(src);
      const img = new window.Image();
      img.decoding = "async";
      img.src = src;
      if (typeof img.decode === "function") {
        void img.decode().catch(() => undefined);
      }
      if (warmBitmaps.length < 180) {
        warmBitmaps.push(img);
      }
    }
    if (cursor < queue.length) {
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(pump, { timeout: 600 });
      } else {
        window.setTimeout(pump, 40);
      }
    }
  };
  pump();
}

export function prewarmStorefrontCategoryIcons() {
  warmImageBatch(CORE_FLAG_SRCS, 12);
  warmImageBatch(CORE_CATEGORY_ICON_SRCS, 8);
}

export function prewarmSimCarrierIcons() {
  warmImageBatch(CORE_FLAG_SRCS, 16);
  warmImageBatch(SIM_CARRIER_ICON_SRCS, 12);
}

export function prewarmImageUrls(urls: Array<string | null | undefined>) {
  const list = urls.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  if (list.length > 0) {
    warmImageBatch(list, 10);
  }
}
