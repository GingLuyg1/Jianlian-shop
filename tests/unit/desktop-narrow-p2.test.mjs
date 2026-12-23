import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("[P2-1] 1000px narrow desktop layout avoids squeezing search, sort dropdown, product cards, floating chat, and /tutorials left rail", () => {
  const productUi = read("components/products/product-ui.ts");
  const supabaseMall = read("components/products/SupabaseMallContent.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");
  const tutorialsCss = read("components/account/TutorialsGlass.module.css");
  const liveChat = read("components/support/LiveChatBubbleWidget.tsx");

  // Release 130px right margin below xl so 1000px-1279px desktop gets full width
  assert.match(productUi, /lg:w-full xl:w-\[calc\(100%-130px\)\]/);
  assert.match(productUi, /lg:grid-cols-\[208px_minmax\(0,1fr\)\] xl:grid-cols-\[243px_minmax\(0,1fr\)\]/);
  assert.match(allProducts, /lg:w-full xl:w-\[calc\(100%-130px\)\]/);

  // Filter bar wraps gracefully across 1000px & 1280px & sort trigger never wraps/clips
  assert.match(supabaseMall, /flex w-full min-w-0 flex-wrap items-center gap-2/);
  assert.doesNotMatch(supabaseMall, /flex-wrap items-center gap-2 xl:flex-nowrap/);
  assert.match(supabaseMall, /min-w-\[140px\] flex-1/);
  assert.match(supabaseMall, /whitespace-nowrap font-bold/);

  // /tutorials workspace keeps usable left rail width and removes -130px squeeze below 1360px
  assert.match(tutorialsCss, /grid-template-columns:216px minmax\(0,1fr\)/);
  assert.match(tutorialsCss, /@media\(min-width:1360px\)/);

  // Floating chat bubble stays strictly inside viewport safe area and reserves bottom clearance on mobile & desktop
  assert.match(liveChat, /const DOCK_HIDDEN_OFFSET = 0;/);
  assert.match(liveChat, /viewportWidth < 768 \? 116 : 44/);
  assert.match(liveChat, /viewportHeight - BUBBLE_SIZE - bottomReserve/);
});

test("[P2-2] Home external links to weavetok.com and naifuair.com include concise aria-label without duplicate sr-only brand text", () => {
  const desktopHome = read("components/home/FlagshipHomeExperience.tsx");
  const mobileHome = read("components/home/FlagshipMobileHome.tsx");

  assert.match(
    desktopHome,
    /aria-label=\{`\$\{slot\.ctaLabel\}（\$\{slot\.domainLabel \|\| slot\.badge\}）`\}/
  );
  assert.doesNotMatch(
    desktopHome,
    /<span className="sr-only">\s*\{slot\.ctaLabel\} - \{slot\.title\}/
  );
  assert.match(
    mobileHome,
    /aria-label=\{`\$\{slot\.ctaLabel\}（\$\{slot\.domainLabel \|\| slot\.badge\}）`\}/
  );
  assert.doesNotMatch(
    mobileHome,
    /<span className="sr-only">\s*\{slot\.ctaLabel\} - \{slot\.title\}/
  );
});

test("[P2-3] Lucky2 · 包邮 missing subtitle is populated via resolveProductCardDescription", () => {
  const presentation = read("lib/products/sim-brand-presentation.ts");
  const supabaseMall = read("components/products/SupabaseMallContent.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");

  assert.match(presentation, /export function resolveProductCardDescription/);
  assert.match(presentation, /sim-lucky2/);
  assert.match(presentation, /香港 CSL 原生实体 SIM 卡/);
  assert.match(supabaseMall, /resolveProductCardDescription\(product\)/);
  assert.match(allProducts, /resolveProductCardDescription\(product\)/);
});
