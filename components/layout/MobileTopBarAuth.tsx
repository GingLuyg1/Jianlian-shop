"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, CreditCard, LogIn, LogOut } from "lucide-react";
import type { User } from "@supabase/supabase-js";

import { accountNavigation } from "@/components/account/account-navigation";
import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeShellReactNodeForEn } from "@/lib/i18n/localize-shell-react-node";

function getDisplayName(user: User | null) {
  if (!user?.email) return "我的账号";
  const email = user.email;
  const at = email.indexOf("@");
  if (at <= 3) return email;
  return `${email.slice(0, 3)}***${email.slice(at)}`;
}

export default function MobileTopBarAuth() {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const router = useRouter();
  const pathname = usePathname();
  const { user: rawUser, authReady, balance, signOut } = usePublicAuthProfile();
  const user = rawUser && !isGuestAuthUser(rawUser) ? rawUser : null;

  const isEn = pathname === "/en" || pathname.startsWith("/en/");

  const handleSignOut = async () => {
    await signOut();
    router.push(isEn ? "/en" : "/");
    router.refresh();
  };

  if (!authReady) {
    return (
      <div className="flex h-7 items-center gap-1.5" aria-hidden="true">
        <div className="h-7 w-14 animate-pulse rounded-lg bg-orange-100/70" />
      </div>
    );
  }

  const localizeAccountHref = (href: string) => {
    if (!isEn) return href;
    if (href === "/account/orders") return "/en/orders";
    if (href === "/products/account-recharge") return "/en/products/account-recharge";
    return href;
  };

  const formatAccountLabel = (href: string, fallback: string) => {
    if (!isEn) return fallback;
    if (href === "/account") return "Account";
    if (href === "/account/orders") return "Orders";
    if (href === "/products/account-recharge") return "Top Up";
    if (href === "/account/api") return "API";
    if (href === "/account/privacy") return "Privacy";
    return fallback;
  };

  if (user) {
    return (
      <div className="flex shrink-0 items-center gap-1">
        <Link
          href={isEn ? "/en/products/account-recharge" : "/products/account-recharge"}
          className="inline-flex h-7 items-center gap-0.5 rounded-full border border-orange-200/80 bg-orange-50/70 px-2 text-[11px] font-semibold text-primary transition-colors hover:bg-orange-100/70"
          title={isEn ? "Balance" : "账户余额"}
        >
          <CreditCard className="h-3 w-3 shrink-0" />
          <span>{`¥${balance.toFixed(2)}`}</span>
        </Link>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="group h-7 max-w-[85px] sm:max-w-[110px] justify-between rounded-full border-orange-100 bg-white px-2 text-[11px] font-medium text-slate-700 shadow-none hover:bg-orange-50/70"
            >
              <span className="truncate">{getDisplayName(user)}</span>
              <ChevronDown className="ml-0.5 h-3 w-3 shrink-0 text-slate-400 transition-transform duration-200 group-data-[state=open]:rotate-180" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[136px] rounded-2xl border border-orange-100/90 bg-white/95 p-1.5 shadow-[0_18px_42px_-12px_rgba(124,72,32,0.18)] backdrop-blur-xl"
          >
            <div className="space-y-0.5">
              {accountNavigation.map((item) => {
                const Icon = item.icon;
                const targetHref = localizeAccountHref(item.href);
                const active =
                  item.href === "/account"
                    ? pathname === "/account"
                    : Boolean(pathname?.startsWith(item.href) || pathname?.startsWith(targetHref));

                return (
                  <DropdownMenuItem
                    key={item.href}
                    asChild
                    className="cursor-pointer rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:bg-orange-50/90 focus:text-primary"
                  >
                    <Link
                      href={targetHref}
                      className={active ? "bg-orange-50/95 font-bold text-primary" : undefined}
                    >
                      <Icon className="mr-2 h-3.5 w-3.5" />
                      {formatAccountLabel(item.href, item.label)}
                    </Link>
                  </DropdownMenuItem>
                );
              })}
            </div>
            <div className="my-1 h-px bg-orange-100/80" />
            <DropdownMenuItem
              onClick={handleSignOut}
              className="cursor-pointer rounded-xl px-2.5 py-1.5 text-xs font-semibold text-rose-600 focus:bg-rose-50 focus:text-rose-700"
            >
              <LogOut className="mr-2 h-3.5 w-3.5" />
              {isEn ? "Sign Out" : "退出登录"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  return localizeShellReactNodeForEn(__jlIsEn, ((
    <div className="flex shrink-0 items-center">
      <Button
        size="sm"
        className="h-7 rounded-full border border-[#241B15]/90 bg-[#241B15] px-3 text-[11px] font-semibold text-[#FAF6EF] shadow-sm hover:bg-[#382B22]"
        asChild
      >
        <Link href={isEn ? "/en/login" : "/login"}>
          <LogIn className="mr-1 h-3 w-3" />
          {isEn ? "Sign In" : "登录 / 注册"}
        </Link>
      </Button>
    </div>
  )));
}
