"use client";

import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AlertCircle, LogOut } from "lucide-react";
import { toast } from "sonner";

import PublicLayout from "@/components/layout/PublicLayout";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
import { useDynamicScrollFade } from "@/hooks/use-dynamic-scroll-fade";
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { Button } from "@/components/ui/button";
import { GlassConfirmDialog } from "@/components/ui/GlassConfirmDialog";
import { getSupabaseBrowserClient, hasSupabaseConfig } from "@/lib/supabase/client";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { cn } from "@/lib/utils";
import glass from "@/components/account/AccountGlass.module.css";
import center from "@/components/account/AccountCenter.module.css";
import { isAccountDataPage } from "@/lib/motion/account-page-ready";

import { accountNavigation } from "@/components/account/account-navigation";
import { AccountEmailContext } from "@/components/account/AccountEmailContext";
import OptionLoadingSpinner from "@/components/ui/OptionLoadingSpinner";

export default function AccountShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isMobile } = useMobileStorefront();
  const [checking, setChecking] = useState(true);
  const [ordersLoginRequired, setOrdersLoginRequired] = useState(false);
  const isOrdersPage = pathname === "/account/orders";
  const [ordersLayoutHint, setOrdersLayoutHint] = useState<{ view: "guest" | "member"; count: number }>({
    view: "guest",
    count: 3,
  });

  useIsomorphicLayoutEffect(() => {
    if (!isOrdersPage || typeof window === "undefined") return;
    try {
      const raw = window.sessionStorage.getItem("jianlian_orders_layout_hint");
      if (!raw) return;
      const parsed = JSON.parse(raw) as { view?: unknown; count?: unknown };
      const view = parsed?.view === "member" ? "member" : "guest";
      const count = typeof parsed?.count === "number" && Number.isFinite(parsed.count) && parsed.count >= 0
        ? Math.floor(parsed.count)
        : 3;
      setOrdersLayoutHint({ view, count });
    } catch {
      /* Ignore storage failures */
    }
  }, [isOrdersPage]);
  const [email, setEmail] = useState("");
  const [emailVerified, setEmailVerified] = useState(true);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const redirectPath = useMemo(() => pathname || "/account", [pathname]);
  const contentScrollFade = useDynamicScrollFade<HTMLDivElement>([pathname, checking, isMobile]);
  const contentRef = contentScrollFade.ref;
  const resendLockRef = useRef(false);

  useEffect(() => {
    const desktopQuery = window.matchMedia("(min-width: 768px)");
    const bodyOverflow = document.body.style.overflow;
    const htmlOverflow = document.documentElement.style.overflow;

    const syncViewportOverflow = () => {
      const overflow = desktopQuery.matches && !isMobile ? "hidden" : bodyOverflow;
      document.body.style.overflow = overflow;
      document.documentElement.style.overflow = desktopQuery.matches && !isMobile ? "hidden" : htmlOverflow;
    };

    syncViewportOverflow();
    desktopQuery.addEventListener("change", syncViewportOverflow);

    return () => {
      desktopQuery.removeEventListener("change", syncViewportOverflow);
      document.body.style.overflow = bodyOverflow;
      document.documentElement.style.overflow = htmlOverflow;
    };
  }, [isMobile]);

  useEffect(() => {
    let active = true;

    async function checkSession() {
      try {
        const urlText = `${window.location.search}${window.location.hash}`;
        if (urlText.includes("error") || urlText.includes("error_code")) {
          toast.error("邮箱确认失败或链接已失效，请重新发送验证邮件。");
          window.history.replaceState(null, "", window.location.pathname);
        }

        if (!hasSupabaseConfig()) {
          if (isOrdersPage) { setOrdersLoginRequired(true); setChecking(false); return; }
          router.replace(`/login?redirect=${encodeURIComponent(redirectPath)}`);
          return;
        }

        const supabase = getSupabaseBrowserClient();
        const { data: sessionData } = await supabase.auth.getSession();
        const hadRegisteredSession = Boolean(
          sessionData.session?.user && !isGuestAuthUser(sessionData.session.user)
        );
        if (sessionData.session?.user && active) {
          const isGuest = isGuestAuthUser(sessionData.session.user);
          setEmail(isGuest ? "" : (sessionData.session.user.email ?? ""));
          setOrdersLoginRequired(isGuest);
          setEmailVerified(isGuest ? true : Boolean(sessionData.session.user.email_confirmed_at));
          setChecking(false);
        }

        const {
          data: { user },
          error,
        } = await supabase.auth.getUser();

        if (!active) return;

        if (error || !user || isGuestAuthUser(user)) {
          if (isOrdersPage) { setOrdersLoginRequired(true); setEmail(""); setEmailVerified(true); setChecking(false); return; }
          if (hadRegisteredSession) {
            toast.error("登录状态已失效，请重新登录。");
          } else {
            toast.info("请先登录后访问个人中心");
          }
          router.replace(`/login?redirect=${encodeURIComponent(redirectPath)}`);
          return;
        }

        setEmail(user.email ?? "");
        setOrdersLoginRequired(false);
        setEmailVerified(Boolean(user.email_confirmed_at));
        setChecking(false);
      } catch {
        if (!active) return;
        if (isOrdersPage) {
          setOrdersLoginRequired(true);
          setChecking(false);
        } else {
          setChecking(false);
          router.replace(`/login?redirect=${encodeURIComponent(redirectPath)}`);
        }
      }
    }

    checkSession();

    const supabase = hasSupabaseConfig() ? getSupabaseBrowserClient() : null;
    const subscription = supabase?.auth.onAuthStateChange((event, session) => {
      if ((event === "SIGNED_OUT" || !session) && active) {
        if (isOrdersPage) { setOrdersLoginRequired(true); setChecking(false); setEmail(""); return; }
        router.replace(`/login?redirect=${encodeURIComponent(redirectPath)}`);
      }
      if (isOrdersPage && session?.user && active) {
        const isGuest = isGuestAuthUser(session.user);
        setOrdersLoginRequired(isGuest);
        setEmail(isGuest ? "" : (session.user.email ?? ""));
        setEmailVerified(isGuest ? true : Boolean(session.user.email_confirmed_at));
        setChecking(false);
      }
    }).data.subscription;

    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, [redirectPath, router, isOrdersPage]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(() => setResendSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  function handleSignOut() {
    setSignOutConfirmOpen(true);
  }

  async function confirmSignOut() {
    setSigningOut(true);
    try {
      await getSupabaseBrowserClient().auth.signOut({ scope: "global" });
      setEmail("");
      setEmailVerified(true);
      setSignOutConfirmOpen(false);
      router.replace("/");
      router.refresh();
    } catch {
      toast.error("退出登录失败，请稍后重试。");
    } finally {
      setSigningOut(false);
    }
  }

  async function resendVerification() {
    if (!email || resendSeconds > 0 || resendLockRef.current) return;
    resendLockRef.current = true;
    try {
      const response = await fetchWithTimeout("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const payload = (await response.json().catch(() => null)) as { error?: string; alreadyVerified?: boolean } | null;
      if (!response.ok) throw new Error(payload?.error || "验证邮件发送失败，请稍后重试。");
      setResendSeconds(60);
      toast.success(payload?.alreadyVerified ? "邮箱已经完成验证。" : "验证邮件已发送，请检查邮箱。");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "验证邮件发送失败，请稍后重试。");
    } finally {
      resendLockRef.current = false;
    }
  }

  if (isOrdersPage && checking) {
    const memberSkeletonRows = Math.min(Math.max(ordersLayoutHint.count, 1), 6);
    return (
      <PublicLayout contentClassName={cn("max-w-none px-4 py-3 md:px-6", isMobile && "!px-3")}>
        <div
          data-account-orders-ready={false}
          data-orders-shell-skeleton={ordersLayoutHint.view}
          role="status"
          aria-label="订单页面加载中"
          className={`mx-auto flex w-full max-w-[1540px] flex-col gap-3.5 ${publicMainPanelHeightClassName}`}
        >
          {/* 顶部标题条等高骨架 */}
          <div className="h-[78px] shrink-0 rounded-[24px] border border-[#EAD8C8]/80 bg-white/55 px-5 py-4 backdrop-blur-md sm:px-7">
            <div className="flex h-full items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="catalog-placeholder h-11 w-11 rounded-2xl border border-[#EAD8C8]/75" />
                <div className="space-y-2">
                  <div className="catalog-placeholder h-4 w-36 rounded-md border border-[#EAD8C8]/70" />
                  <div className="catalog-placeholder h-3 w-56 rounded-md border border-[#EAD8C8]/60" style={{ animationDelay: "70ms" }} />
                </div>
              </div>
              <div className="hidden items-center gap-2 sm:flex">
                <div className="catalog-placeholder h-9 w-28 rounded-full border border-[#EAD8C8]/70" style={{ animationDelay: "120ms" }} />
                <div className="catalog-placeholder h-9 w-24 rounded-full border border-[#EAD8C8]/70" style={{ animationDelay: "160ms" }} />
              </div>
            </div>
          </div>

          {/* 下方按记忆的真实布局 1:1 渲染（游客 1×1 居中查单卡 / 会员筛选栏+订单列表或空态卡） */}
          <section className={cn(glass.surface, "flex min-h-[360px] flex-1 flex-col overflow-hidden rounded-[26px]")}>
            {ordersLayoutHint.view === "member" ? (
              <>
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#EAD8C8]/75 bg-white/40 px-4 py-3.5 sm:px-6">
                  <div className="flex items-center gap-1.5">
                    {[72, 64, 64, 64, 80].map((w, idx) => (
                      <div
                        key={idx}
                        className="catalog-placeholder h-8 rounded-full border border-[#EAD8C8]/70"
                        style={{ width: `${w}px`, animationDelay: `${idx * 45}ms` }}
                      />
                    ))}
                  </div>
                  <div className="catalog-placeholder h-9 w-full rounded-full border border-[#EAD8C8]/70 lg:w-72" style={{ animationDelay: "180ms" }} />
                </div>
                {ordersLayoutHint.count === 0 ? (
                  <div className="flex flex-1 items-center justify-center p-6">
                    <div className="w-full max-w-[380px] rounded-[22px] border border-[#EAD8C8]/80 bg-white/70 px-7 py-8">
                      <div className="catalog-placeholder mx-auto h-12 w-12 rounded-2xl border border-[#EAD8C8]/70" />
                      <div className="catalog-placeholder mx-auto mt-4 h-4 w-28 rounded-md border border-[#EAD8C8]/70" style={{ animationDelay: "70ms" }} />
                      <div className="catalog-placeholder mx-auto mt-2.5 h-3 w-52 rounded-md border border-[#EAD8C8]/60" style={{ animationDelay: "130ms" }} />
                      <div className="mt-5 flex justify-center gap-2">
                        <div className="catalog-placeholder h-9 w-24 rounded-full border border-[#EAD8C8]/70" style={{ animationDelay: "180ms" }} />
                        <div className="catalog-placeholder h-9 w-28 rounded-full border border-[#EAD8C8]/70" style={{ animationDelay: "220ms" }} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col gap-2.5 p-4 sm:p-6">
                    {Array.from({ length: memberSkeletonRows }).map((_, idx) => (
                      <div
                        key={idx}
                        className="catalog-placeholder h-[82px] w-full rounded-2xl border border-[#EAD8C8]/75"
                        style={{ animationDelay: `${idx * 70}ms` }}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center px-4 py-6 sm:px-6">
                <div className="w-full max-w-[540px] rounded-[24px] border border-[#EAD8C8]/75 bg-white/78 p-5 sm:p-6">
                  <div className="catalog-placeholder mb-5 h-11 w-full rounded-full border border-[#EAD8C8]/75" />
                  <div className="mb-4 flex items-center gap-3">
                    <div className="catalog-placeholder h-10 w-10 shrink-0 rounded-xl border border-[#EAD8C8]/70" style={{ animationDelay: "55ms" }} />
                    <div className="flex-1 space-y-2">
                      <div className="catalog-placeholder h-4 w-40 rounded-md border border-[#EAD8C8]/70" style={{ animationDelay: "95ms" }} />
                      <div className="catalog-placeholder h-3 w-3/4 rounded-md border border-[#EAD8C8]/60" style={{ animationDelay: "135ms" }} />
                    </div>
                  </div>
                  <div className="space-y-3.5">
                    <div className="catalog-placeholder h-11 w-full rounded-xl border border-[#EAD8C8]/70" style={{ animationDelay: "175ms" }} />
                    <div className="catalog-placeholder h-11 w-full rounded-xl border border-[#EAD8C8]/70" style={{ animationDelay: "215ms" }} />
                    <div className="catalog-placeholder h-11 w-full rounded-full border border-[#EAD8C8]/75" style={{ animationDelay: "255ms" }} />
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </PublicLayout>
    );
  }

  if (checking) {
    return (
      <PublicLayout contentClassName={cn("max-w-none px-4 py-3 md:px-6", isMobile && "!px-3")}>
        <div className="mx-auto w-full max-w-[1540px] space-y-4">
          <div className="catalog-placeholder h-12 rounded-2xl border" style={{ animationDelay: "0ms" }} />
          <div className="grid min-h-0 min-w-0 flex-1 overflow-hidden gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
            <div className="catalog-placeholder h-72 rounded-2xl border" style={{ animationDelay: "110ms" }} />
            <div className="catalog-placeholder h-96 rounded-2xl border" style={{ animationDelay: "220ms" }} />
          </div>
        </div>
      </PublicLayout>
    );
  }

  const emailNotice = !emailVerified ? (
    <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 md:flex-row md:items-center md:justify-between">
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>你的邮箱尚未验证。完成验证后可提升账号安全性。</span>
      </div>
      <Button variant="outline" size="sm" disabled={resendSeconds > 0} onClick={resendVerification}>
        {resendSeconds > 0 ? `${resendSeconds}s 后重发` : "重新发送验证邮件"}
      </Button>
    </div>
  ) : null;

  if (pathname === "/account/orders") {
    return (
      <PublicLayout contentClassName={cn("max-w-none px-4 py-3 md:px-6", isMobile && "!px-3")}>
        <div className={cn(`mx-auto flex w-full max-w-[1540px] flex-col gap-3 overflow-visible md:min-h-0 md:overflow-hidden ${publicMainPanelHeightClassName}`, isMobile && "!h-auto !overflow-visible")}>
          {!ordersLoginRequired ? emailNotice : null}
          {children}
        </div>
      </PublicLayout>
    );
  }

  return (
    <PublicLayout contentClassName={cn("max-w-none px-4 py-3 md:px-6", isMobile && "!px-3")}>
      <div className={cn(`mx-auto flex w-full max-w-[1540px] flex-col gap-4 overflow-visible md:min-h-0 md:overflow-hidden ${publicMainPanelHeightClassName}`, isMobile && "!h-auto !overflow-visible")}>
        {emailNotice}

        <div className={cn(`${center.workspace} grid min-w-0 flex-1 grid-cols-1 gap-5 overflow-visible md:min-h-0 md:grid-cols-[248px_minmax(0,1fr)] md:overflow-hidden`, isMobile && "!grid-cols-1 !gap-3 !overflow-visible")}>
          <aside className={cn(`${glass.surface} ${center.panel} ${center.nav} sidebar-scroll hidden h-full min-h-0 flex-col overflow-y-auto p-3 md:flex`, isMobile && "!hidden")}>
            <AccountIdentity />
            <AccountNav pathname={pathname || "/account"} />
            <button
              type="button"
              onClick={handleSignOut}
              className="mt-auto flex w-full items-center gap-2 rounded-xl border-t border-white/80 px-3 py-3 text-sm text-slate-500 hover:bg-white/70 hover:text-slate-950"
            >
              <LogOut className="h-4 w-4" />
              退出登录
            </button>
          </aside>

          <div className={cn("min-w-0 md:hidden", isMobile && "!block")}>
            <div className={`${glass.surface} ${center.panel} overflow-hidden p-2`}>
              <AccountIdentity compact />
              <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                <AccountNav pathname={pathname || "/account"} compact />
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-500 sm:px-3 sm:text-sm"
                >
                  <LogOut className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  退出登录
                </button>
              </div>
            </div>
          </div>

          <div
            ref={contentRef}
            {...(!isMobile ? contentScrollFade.scrollFadeProps : {})}
            className={cn(
              `${center.content} ${center.contentFrame} min-w-0 overflow-visible md:h-full md:min-h-0 md:overflow-y-auto`,
              !isMobile && "detail-scroll-fade",
              isMobile && "!h-auto !overflow-visible"
            )}
          ><AccountEmailContext.Provider value={email}>{children}</AccountEmailContext.Provider></div>
        </div>
      </div>
      <GlassConfirmDialog
        open={signOutConfirmOpen}
        onOpenChange={setSignOutConfirmOpen}
        title="确认退出当前账号？"
        description="退出后需要重新登录才能查看个人订单与余额。"
        confirmLabel="确认退出"
        loading={signingOut}
        onConfirm={confirmSignOut}
      />
    </PublicLayout>
  );
}

function AccountIdentity({ compact = false }: { compact?: boolean }) {
  return <div className={cn(center.identity, compact && center.identityCompact)}>
    <p className="text-base font-semibold text-slate-900">个人中心</p>
    <p className="text-xs text-slate-500">账户资料与安全设置</p>
  </div>;
}

function AccountNav({ compact, pathname }: { compact?: boolean; pathname: string }) {
  const router = useRouter();
  const listRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const pendingRef = useRef<string | null>(null);
  const [selected, setSelected] = useState<string | null>(pathname);
  const [loadingHref, setLoadingHref] = useState<string>("");
  const [pulseHref, setPulseHref] = useState<string>("");

  useIsomorphicLayoutEffect(() => {
    const list = listRef.current;
    const indicator = indicatorRef.current;
    if (!list || !indicator) return;
    const update = () => {
      const target = pendingRef.current ?? pathname;
      setSelected(target);
      const link = Array.from(list.querySelectorAll<HTMLElement>("[data-account-nav]")).find(node => node.dataset.accountNav === target);
      if (!link || list.getBoundingClientRect().width === 0) return;
      const item = link.getBoundingClientRect(), box = list.getBoundingClientRect();
      indicator.style.width = `${item.width}px`;
      indicator.style.height = `${item.height}px`;
      indicator.style.transform = `translate3d(${item.left - box.left}px, ${item.top - box.top}px, 0)`;
      if (indicator.dataset.ready !== "true") indicator.getBoundingClientRect();
      indicator.dataset.ready = "true";

      if (target === pathname) {
        const page = Array.from(document.querySelectorAll<HTMLElement>("[data-account-page]")).find(node => node.dataset.accountPage === target);
        if (page && page.dataset.accountReady === "true") {
          pendingRef.current = null;
          setLoadingHref("");
        }
      }
    };
    update();
    const mutation = new MutationObserver(update);
    mutation.observe(document.querySelector("main") ?? document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-busy", "data-account-page", "data-account-ready"] });
    const resize = new ResizeObserver(update);
    resize.observe(list);
    const onPopState = () => { pendingRef.current = null; setLoadingHref(""); };
    window.addEventListener("popstate", onPopState);
    return () => { mutation.disconnect(); resize.disconnect(); window.removeEventListener("popstate", onPopState); };
  }, [pathname]);

  useEffect(() => {
    if (!loadingHref) return;
    const timer = window.setTimeout(() => setLoadingHref(""), 3500);
    return () => window.clearTimeout(timer);
  }, [loadingHref]);

  return (
    <div ref={listRef} className={cn(center.slidingNav, compact && center.compactNav)}>
      <span ref={indicatorRef} className={center.navIndicator} data-testid="account-nav-indicator" aria-hidden="true" />
      {accountNavigation.map((item) => {
        const Icon = item.icon;
        const active = selected === item.href;
        const isItemLoading = loadingHref === item.href || pulseHref === item.href;
        return (
          <Link key={item.href} href={item.href} prefetch={true} data-account-nav={item.href} data-active={active ? "true" : undefined} aria-current={active ? "page" : undefined}
            onMouseEnter={() => router.prefetch(item.href)}
            onFocus={() => router.prefetch(item.href)}
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
              pendingRef.current = item.href;
              setSelected(item.href);
              setLoadingHref(item.href);
              setPulseHref(item.href);
              window.setTimeout(() => {
                setPulseHref((curr) => (curr === item.href ? "" : curr));
              }, 140);
            }}
            className={cn(
              "group flex items-center gap-3 rounded-xl px-3.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              compact ? "h-10 shrink-0 px-3 text-sm" : "h-[46px] text-[15px]",
              center.navLink,
              active ? cn(center.navActive, "font-bold text-[#ac5624]") : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <Icon className={cn("shrink-0", compact ? "h-4 w-4" : "h-5 w-5")} aria-hidden="true" />
            <span className="truncate">{item.label}</span>
            <OptionLoadingSpinner active={isItemLoading} size="sm" className="ml-auto" />
          </Link>
        );
      })}
    </div>
  );
}
