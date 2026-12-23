"use client";

import { type MouseEvent, useCallback, useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Bot,
  CreditCard,
  Gift,
  KeyRound,
  Layers,
  LayoutGrid,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import FlagshipHomeExperience from "@/components/home/FlagshipHomeExperience";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { fallbackCategoriesByPath, simRegionCode } from "@/lib/catalog/storefront-category-visuals";
import {
  findVisibleStorefrontPrimaryCategory,
  isCatalogCategoryHref,
  sortStorefrontCategoryItems,
} from "@/lib/catalog/visible-storefront-category-routes";
import { getChildCategories, normalizeText } from "@/lib/supabase/public-catalog";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
import {
  HOME_SEO_TITLE_EN,
  HOME_SEO_TITLE_ZH,
  localizeStorefrontHref,
  type CatalogSeoLocale,
} from "@/lib/seo/catalog-seo-content";
import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import { useVisibleStorefrontCategoryHrefs } from "@/hooks/use-visible-storefront-categories";

const categoryCards = [
  {
    title: "数字 / 社媒账号",
    desc: "多地区 Apple ID · Gmail · Steam · Telegram",
    href: "/products/digital-accounts",
    icon: KeyRound,
    badge: "数字账号",
    tags: ["Apple ID", "Steam", "Gmail"],
    active: true,
  },
  {
    title: "AI 会员充值",
    desc: "ChatGPT · Claude · Gemini 官方会员订阅",
    href: "/products/ai-membership",
    icon: Bot,
    badge: "AI 会员",
    tags: ["ChatGPT", "Gemini"],
  },
  {
    title: "礼品卡 / 充值卡",
    desc: "Apple · Steam · Google Play · PSN 礼品卡",
    href: "/products/gift-cards",
    icon: Gift,
    badge: "礼品卡",
    tags: ["Apple 礼品卡", "Steam", "Netflix"],
  },
  {
    title: "国际 SIM 卡",
    desc: "英国 Giffgaff · 香港 Haha · 新西兰实体卡",
    href: "/products/sim-cards",
    icon: CreditCard,
    badge: "实体卡",
    tags: ["Giffgaff", "Haha SIM", "One NZ"],
  },
  {
    title: "账号充值",
    desc: "预存账户余额，下单免支付通道手续费",
    href: "/products/account-recharge",
    icon: Wallet,
    badge: "0 手续费",
    tags: ["支付宝", "微信", "USDT"],
  },
  {
    title: "全部商品",
    desc: "按分类与地区快速检索全站商品",
    href: "/products/all",
    icon: LayoutGrid,
    badge: "全站目录",
    tags: ["全部商品"],
  },
];

const hotLinks = [
  { key: "apple-id", title: "Apple ID", desc: "多地区 Apple ID 与成品账号", tag: "自动发货", match: /apple\s*id|苹果\s*id/i, href: "/products/digital-accounts?category=apple-id" },
  { key: "gmail", title: "Gmail 邮箱", desc: "精选高质量 Gmail 成品邮箱账号", tag: "自动发货", match: /gmail|谷歌邮箱/i, href: "/products/digital-accounts?category=gmail" },
  { key: "ai-sub", title: "AI 会员订阅", desc: "ChatGPT / Gemini 等 AI 会员订阅", tag: "自动发货", match: /chatgpt|openai|claude|grok|gemini/i, href: "/products/ai-membership" },
  { key: "giffgaff", title: "Giffgaff 赠5英镑", desc: "英国原生实体 SIM 卡 · 激活赠 £5 话费", tag: "现货直发", match: /giffgaff\s*赠\s*5\s*英镑|giffgaff-sim-5gbp/i, href: "/products/sim-cards?country=uk" },
];

export interface HomePageClientProps {
  locale?: CatalogSeoLocale;
}

export default function HomePageClient({ locale }: HomePageClientProps = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const isEnLocale = locale === "en" || pathname === "/en" || Boolean(pathname?.startsWith("/en/"));
  const resolvedLocale: CatalogSeoLocale = isEnLocale ? "en" : "zh-CN";
  const homePath = isEnLocale ? "/en" : "/";
  const { isMobile } = useMobileStorefront();
  const {
    visibleHrefs: visibleCategoryHrefs,
    primaryCategories: visiblePrimaryCategories,
    confirmed: categoriesConfirmed,
    rows: categoryRows,
  } = useVisibleStorefrontCategoryHrefs();

  const handleHomeLinkClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, href: string) => {
      const targetHref = localizeStorefrontHref(href, resolvedLocale);
      startStorefrontPageExit(
        event,
        homePath,
        targetHref,
        () => router.push(targetHref),
        () => router.prefetch(targetHref)
      );
    },
    [homePath, resolvedLocale, router]
  );

  useEffect(() => {
    setRouteDocumentTitle(isEnLocale ? HOME_SEO_TITLE_EN : HOME_SEO_TITLE_ZH);
  }, [isEnLocale]);

  // 首页首屏静稳后在浏览器空闲期错峰预热高频内页，大幅消除从首页跳转内页时的首次加载卡顿
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hotRoutes = [
      "/products/all",
      "/products/sim-cards",
      "/products/digital-accounts",
      "/products/ai-membership",
      "/products/gift-cards",
      "/api-otp",
      "/temp-phone",
    ].map((route) => localizeStorefrontHref(route, resolvedLocale));
    let cancelled = false;
    const timers: number[] = [];
    const startTimer = window.setTimeout(() => {
      hotRoutes.forEach((route, idx) => {
        const t = window.setTimeout(() => {
          if (cancelled) return;
          try {
            router.prefetch(route);
          } catch {
            // ignore prefetch errors
          }
        }, idx * 240);
        timers.push(t);
      });
    }, 950);
    timers.push(startTimer);
    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [resolvedLocale, router]);

  const baseVisibleCategoryCards = categoryCards
    .filter((item) => !isCatalogCategoryHref(item.href) || !categoriesConfirmed || visibleCategoryHrefs.has(item.href))
    .map((item) => {
      if (categoryRows && isCatalogCategoryHref(item.href)) {
        const primary = findVisibleStorefrontPrimaryCategory(item.href, categoryRows);
        if (primary) {
          const normalizedTitle = primary.name
            ? primary.name
                .replace(/国际\s*sim\s*卡|国际电话卡/gi, "国际 SIM 卡")
                .replace(/数字\s*\/\s*社媒账号/g, "数字 / 社媒账号")
                .replace(/礼品卡\s*\/\s*充值卡/g, "礼品卡 / 充值卡")
            : item.title;
          const activeChildren = getChildCategories(categoryRows, primary.id);
          const childTags = activeChildren.slice(0, 3).map((child) => child.name);
          if (item.href === "/products/ai-membership" && activeChildren.length > 0) {
            const activeNames = activeChildren.slice(0, 3).map((child) => child.name);
            return {
              ...item,
              primaryCategoryId: primary.id,
              title: normalizedTitle,
              tags: activeNames,
              desc: `${activeNames.join(" · ")} 官方会员订阅`,
            };
          }
          return {
            ...item,
            primaryCategoryId: primary.id,
            title: normalizedTitle,
            tags: childTags.length > 0 ? childTags : item.tags,
          };
        }
      }
      return item;
    });
  const existingHomeCardHrefs = new Set(baseVisibleCategoryCards.map((item) => item.href));
  const dynamicHomeCategoryCards = categoryRows
    ? visiblePrimaryCategories
        .filter((entry) => !entry.isBuiltIn && !existingHomeCardHrefs.has(entry.href))
        .map((entry) => {
          const activeChildren = getChildCategories(categoryRows, entry.category.id);
          const childNames = activeChildren.slice(0, 3).map((child) => child.name);
          return {
            primaryCategoryId: entry.category.id,
            title: entry.label,
            desc:
              entry.category.description?.trim() ||
              (childNames.length > 0 ? `${childNames.join(" / ")}等精选商品` : "精选专项数字商品与直达服务"),
            href: entry.href,
            icon: Layers,
            active: false,
            badge: "精选服务",
            tags: childNames.length > 0 ? childNames : ["直达专区", "现货直发"],
          };
        })
    : [];
  const visibleCategoryCards = sortStorefrontCategoryItems(
    [...baseVisibleCategoryCards, ...dynamicHomeCategoryCards],
    categoryRows
  );
  const localizedVisibleCategoryCards = visibleCategoryCards.map((item) => ({
    ...item,
    href: localizeStorefrontHref(item.href, resolvedLocale),
  }));
  const visibleHotLinks = hotLinks
    .filter((item) => {
      const [categoryHref, rawQuery] = item.href.split("?");
      if (isCatalogCategoryHref(categoryHref) && !(!categoriesConfirmed || visibleCategoryHrefs.has(categoryHref))) {
        return false;
      }
      if (categoryRows && isCatalogCategoryHref(categoryHref) && rawQuery) {
        const params = new URLSearchParams(rawQuery);
        const childSlug = params.get("category") ?? params.get("country");
        if (childSlug) {
          const primary = findVisibleStorefrontPrimaryCategory(categoryHref, categoryRows);
          if (!primary) return false;
          const activeChildren = getChildCategories(categoryRows, primary.id);
          if (activeChildren.length > 0) {
            const normalizedTarget = normalizeText(childSlug);
            const matchedChild = activeChildren.some(
              (child) =>
                normalizeText(child.slug) === normalizedTarget ||
                normalizeText(child.name) === normalizedTarget
            );
            if (!matchedChild) return false;
          }
        }
      }
      return true;
    })
    .map((item) => {
      const localizedHref = localizeStorefrontHref(item.href, resolvedLocale);
      if (item.key === "ai-sub" && categoryRows) {
        const primary = findVisibleStorefrontPrimaryCategory("/products/ai-membership", categoryRows);
        if (primary) {
          const activeNames = getChildCategories(categoryRows, primary.id)
            .slice(0, 4)
            .map((child) => child.name);
          if (activeNames.length > 0) {
            return { ...item, href: localizedHref, desc: `${activeNames.join("/")}等订阅` };
          }
        }
      }
      return { ...item, href: localizedHref };
    });
  const mobileCategoryTree = useMemo(() => {
    if (!categoryRows) return [];
    const tree: Array<{
      path: string;
      primaryId: string;
      primaryName: string;
      icon: LucideIcon;
      items: Array<{
        id: string;
        name: string;
        targetUrl: string;
        image?: string;
        code?: string;
      }>;
    }> = [];

    const seenPrimaryIds = new Set<string>();
    const appendPrimaryTreeEntry = (card: { href: string; title: string; icon: LucideIcon }) => {
      if (!isCatalogCategoryHref(card.href) || !visibleCategoryHrefs.has(card.href)) return;
      const primary = findVisibleStorefrontPrimaryCategory(card.href, categoryRows);
      if (!primary || seenPrimaryIds.has(primary.id)) return;
      seenPrimaryIds.add(primary.id);
      const visuals = fallbackCategoriesByPath[card.href] ?? [];
      const queryKey = card.href === "/products/sim-cards" ? "country" : "category";
      const children = getChildCategories(categoryRows, primary.id);

      const subItems =
        children.length > 0
          ? children.map((child) => {
              const normalizedSlug = normalizeText(child.slug);
              const normalizedName = normalizeText(child.name);
              const visual = visuals.find((v) => {
                const aliases = [v.slug, v.name, ...(v.aliases ?? [])].map(normalizeText);
                return aliases.some(
                  (alias) => alias === normalizedSlug || normalizedName.includes(alias) || alias.includes(normalizedName)
                );
              });
              return {
                id: child.id,
                name: child.name,
                targetUrl: localizeStorefrontHref(
                  `${card.href}?${queryKey}=${encodeURIComponent(child.slug)}`,
                  resolvedLocale
                ),
                image: visual?.image,
                code: card.href === "/products/sim-cards" ? simRegionCode(child.slug, child.name) : undefined,
              };
            })
          : [
              {
                id: primary.id,
                name: primary.name || card.title,
                targetUrl: localizeStorefrontHref(card.href, resolvedLocale),
                image: undefined,
                code: undefined,
              },
            ];

      tree.push({
        path: localizeStorefrontHref(card.href, resolvedLocale),
        primaryId: primary.id,
        primaryName: primary.name || card.title,
        icon: card.icon,
        items: subItems,
      });
    };

    for (const card of sortStorefrontCategoryItems(categoryCards, categoryRows)) {
      appendPrimaryTreeEntry(card);
    }
    for (const card of visibleCategoryCards) {
      appendPrimaryTreeEntry(card);
    }
    tree.sort((a, b) => {
      const catA = categoryRows.find((c) => c.id === a.primaryId);
      const catB = categoryRows.find((c) => c.id === b.primaryId);
      const orderA = Number.isFinite(Number(catA?.sort_order)) ? Number(catA?.sort_order) : Number.MAX_SAFE_INTEGER;
      const orderB = Number.isFinite(Number(catB?.sort_order)) ? Number(catB?.sort_order) : Number.MAX_SAFE_INTEGER;
      return orderA - orderB;
    });

    return tree;
  }, [categoryRows, resolvedLocale, visibleCategoryCards, visibleCategoryHrefs]);

  const mobileSecondaryItems = useMemo(() => {
    return mobileCategoryTree.flatMap((cat) => cat.items);
  }, [mobileCategoryTree]);

  return (
    <PublicLayout
      immersiveHome
      mobileNavigationUntilLg
      contentClassName="p-0 max-w-none"
    >
      <FlagshipHomeExperience
        locale={resolvedLocale}
        isMobile={isMobile}
        categories={localizedVisibleCategoryCards}
        hotLinks={visibleHotLinks}
        mobileSecondaryItems={mobileSecondaryItems}
        onNavigateClick={handleHomeLinkClick}
      />
    </PublicLayout>
  );
}
