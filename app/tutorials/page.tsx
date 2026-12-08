"use client";

import { Component, type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as Collapsible from "@radix-ui/react-collapsible";
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  CreditCard,
  Headphones,
  PackageCheck,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  X,
} from "lucide-react";
import PublicLayout from "@/components/layout/PublicLayout";
import { useDynamicScrollFade } from "@/hooks/use-dynamic-scroll-fade";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { Button } from "@/components/ui/button";
import HoverMarqueeText from "@/components/ui/HoverMarqueeText";
import { Input } from "@/components/ui/input";
import { MarqueePlaceholderInput } from "@/components/ui/MarqueePlaceholderInput";
import { cn } from "@/lib/utils";
import { openPublicSupport } from "@/lib/support/open-public-support";
import RequiredReadingTutorial from "@/components/account/RequiredReadingTutorial";
import type { OneNzSection } from "@/components/account/OneNzTutorial";
import type { ChatGptTutorialSection } from "@/components/account/ChatGptAccountGuideTutorial";
import type { TwitterSection } from "@/components/account/TwitterTutorial";

const tutorialLoading = () => (
  <div className="space-y-4 rounded-2xl border border-orange-100/80 bg-white/80 p-6">
    <div className="catalog-placeholder h-7 w-52 rounded-xl border border-orange-100/70" />
    <div className="catalog-placeholder h-28 w-full rounded-2xl border border-orange-100/70" style={{ animationDelay: "60ms" }} />
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="catalog-placeholder h-28 rounded-2xl border border-orange-100/70" style={{ animationDelay: "120ms" }} />
      <div className="catalog-placeholder h-28 rounded-2xl border border-orange-100/70" style={{ animationDelay: "180ms" }} />
    </div>
  </div>
);

const BinanceTutorial = dynamic(() => import("@/components/account/BinanceTutorial"), { ssr: false, loading: tutorialLoading });
const GiffgaffTutorial = dynamic(() => import("@/components/account/GiffgaffTutorial"), { ssr: false, loading: tutorialLoading });
const GiffgaffActivationTutorial = dynamic(() => import("@/components/account/GiffgaffActivationTutorial"), { ssr: false, loading: tutorialLoading });
const HahaSimTutorial = dynamic(() => import("@/components/account/HahaSimTutorial"), { ssr: false, loading: tutorialLoading });
const OneNzTutorial = dynamic(() => import("@/components/account/OneNzTutorial"), { ssr: false, loading: tutorialLoading });
const ChatGptAccountGuideTutorial = dynamic(() => import("@/components/account/ChatGptAccountGuideTutorial"), { ssr: false, loading: tutorialLoading });
const GeminiTutorial = dynamic(() => import("@/components/account/GeminiTutorial"), { ssr: false, loading: tutorialLoading });
const GeminiStudentDiscountTutorial = dynamic(() => import("@/components/account/GeminiStudentDiscountTutorial"), { ssr: false, loading: tutorialLoading });
const AppleIdTutorial = dynamic(() => import("@/components/account/AppleIdTutorial"), { ssr: false, loading: tutorialLoading });
const AppleIdVerifyFailedTutorial = dynamic(() => import("@/components/account/AppleIdVerifyFailedTutorial"), { ssr: false, loading: tutorialLoading });
const AppleIdGiftCardSubFailedTutorial = dynamic(() => import("@/components/account/AppleIdGiftCardSubFailedTutorial"), { ssr: false, loading: tutorialLoading });
const GoogleRegionTutorial = dynamic(() => import("@/components/account/GoogleRegionTutorial"), { ssr: false, loading: tutorialLoading });
const GoogleQrSmsTutorial = dynamic(() => import("@/components/account/GoogleQrSmsTutorial"), { ssr: false, loading: tutorialLoading });
const GoogleAppealTutorial = dynamic(() => import("@/components/account/GoogleAppealTutorial"), { ssr: false, loading: tutorialLoading });
const FacebookTutorial = dynamic(() => import("@/components/account/FacebookTutorial"), { ssr: false, loading: tutorialLoading });
const TwitterTutorial = dynamic(() => import("@/components/account/TwitterTutorial"), { ssr: false, loading: tutorialLoading });
const RakutenMobileTutorial = dynamic(() => import("@/components/account/RakutenMobileTutorial"), { ssr: false, loading: tutorialLoading });

const appleChapters = [
  ["apple-product", "商品说明"],
  ["apple-id-formats", "交付格式"],
  ["apple-store-login", "App Store 登录"],
  ["apple-account-recovery", "账号恢复"],
  ["apple-account-settings", "修改资料"],
  ["apple-faq", "常见问题"],
] as const;
import {
  AppleWireframeIcon,
  BinanceWireframeIcon,
  ChatGptWireframeIcon,
  GeminiWireframeIcon,
  GiffgaffWireframeIcon,
  HahaSimWireframeIcon,
  OneNzWireframeIcon,
  GoogleWireframeIcon,
  FacebookWireframeIcon,
  TwitterWireframeIcon,
} from "@/components/icons/TutorialBrandWireframeIcons";
import sidebar from "@/components/layout/SidebarSlidingList.module.css";
import selection from "@/components/ui/SelectionMotion.module.css";
import glass from "@/components/account/AccountGlass.module.css";
import styles from "@/components/account/AccountCenter.module.css";
import tutorial from "@/components/account/TutorialsGlass.module.css";

const steps = [
  {
    title: "选择商品",
    text: "通过左侧分类进入对应商品列表，确认商品名称、地区、规格、库存和售价。",
    icon: Search,
  },
  {
    title: "核对详情",
    text: "重点查看商品说明、交付方式、所需信息和售后时效。商品详情页的具体说明优先于通用教程。",
    icon: ClipboardCheck,
  },
  {
    title: "填写并提交",
    text: "正确填写接收邮箱及必要的订单信息。提交前再次确认商品与联系方式无误。",
    icon: CreditCard,
  },
  {
    title: "交付后核验",
    text: "收到账号、卡密或充值结果后尽快检查。如发现商品问题，请保留订单信息并在商品标注的售后时效内联系客服。",
    icon: PackageCheck,
  },
];

const notices = [
  "库存与批量购买：库存为 0 或需要批量购买时，先联系在线客服确认库存、价格和交付时间。",
  "交付方式：不同商品可能为自动发货、自动处理或人工处理，实际交付方式以商品详情页为准。",
  "售后时效：数字商品交付后请及时核验。具体售后范围与时效以商品详情和适用规则为准。",
];

const serviceRules = [
  { title: "购买前核对", text: "地区、规格、库存和交付说明", icon: ShieldCheck },
  { title: "按说明交付", text: "自动或人工处理，以商品详情为准", icon: Headphones },
  { title: "交付后核验", text: "收到账号、卡密或充值结果后及时检查", icon: CheckCircle2 },
];

const tutorialTopics = [
  { id: "required", label: "使用必读", title: "使用必读", description: "", icon: BookOpen, keywords: ["购买与交付指南", "服务说明", "新手", "必看", "售后", "怎么买", ...steps.flatMap(item => [item.title, item.text]), ...notices, ...serviceRules.flatMap(item => [item.title, item.text])] },
  { id: "binance", label: "币安教程", title: "币安 · USDT 交易教程", description: "", icon: BinanceWireframeIcon, keywords: ["Binance", "BEP20", "TRC20", "USDT", "买U", "充U", "安卓", "iPhone", "Apple", "注册", "邀请码", "JIANLIAN", "购买 USDT", "提现", "支付", "收款地址", "网络手续费"] },
  { id: "apple-id", label: "Apple ID", title: "Apple ID 使用教程", description: "", icon: AppleWireframeIcon, keywords: ["苹果 ID", "苹果ID", "美区", "土区", "土耳其", "日区", "港区", "小火箭", "Shadowrocket", "App Store", "卡密", "密保", "生日", "格式 A", "格式 B", "格式 C", "iCloud", "Apple ID异常处理", "Apple ID 异常处理", "验证失败", "发生未知错误", "未知错误", "无SIM卡", "还原网络设置", "账户被禁用", "双重认证", "2FA", "受信任电话号码", "账户已锁定", "App Store 登录失败", "登录验证失败解决", "礼品卡", "订阅失败", "礼品卡订阅失败解决", "你的购买无法完成", "Your Purchase Could Not Be Completed", "Live Chat", "苹果客服", "购买限制", "风控解锁", ...appleChapters.map(([, label]) => label)] },
  { id: "giffgaff", label: "Giffgaff", title: "Giffgaff 教程", description: "", icon: GiffgaffWireframeIcon, keywords: ["GG", "GG卡", "英国GG", "英国卡", "英国电话卡", "UK", "+44", "44", "英国", "SIM", "激活", "保号", "移动数据", "漫游", "120KB", "流量", "余额", "eSIM", "实体卡"] },
  { id: "haha-sim", label: "Haha SIM", title: "Haha SIM 实体卡激活与保号教程", description: "首次插卡、漫游设置、官方 App、故障排查与实名登记。", icon: HahaSimWireframeIcon, keywords: ["Haha", "haha SIM", "haha Travel", "哈哈卡", "香港卡", "香港电话卡", "HK", "+852", "实体卡", "激活", "数据漫游", "ICCID", "短信", "APN", "实名", "保号", "香港", "中港澳"] },
  { id: "one-nz", label: "One NZ", title: "新西兰 One NZ SIM 卡教程", description: "0月租、免费收短信、国内5G漫游防扣费与保号指南", icon: OneNzWireframeIcon, keywords: ["One NZ", "OneNZ", "新西兰", "新西兰卡", "NZ", "+64", "已激活使用与账户绑定教程", "SIM 卡使用指南与常见问题", "Vodafone", "沃达丰", "激活", "0月租", "短信免费", "mytype", "mynum", "521", "充值保号", "iMessage", "关闭数据漫游"] },
  { id: "chatgpt-guide", label: "ChatGPT", title: "ChatGPT 综合使用与保号教程", description: "账号登录、2FA 安全验证、密码管理、陌生设备剔除、防封禁与官方解封申诉指南", icon: ChatGptWireframeIcon, keywords: ["ChatGPT", "GPT", "OpenAI", "Plus", "Pro", "成品号", "保号", "Codex", "客户端下载", "防封", "403", "接码", "短信验证", "节点", "Access Denied", "2FA", "改密", "安全设置", "解封", "申诉", "账号解封", "账号停用", "身份验证错误", "OpenAI申诉", "撤销警告"] },
  { id: "gemini", label: "Gemini", title: "Gemini 无法使用排查教程", description: "排查提示「在你所在的国家/地区不可用」与页面显示「Something went wrong」的完整解决方法", icon: GeminiWireframeIcon, keywords: ["Gemini", "哈基米", "哈吉米", "Google AI", "谷歌AI", "Gemini无法使用", "无法使用", "打不开", "提示在你所在的国家/地区不可用", "国家/地区不可用", "地区不可用", "Something went wrong", "节点", "无痕窗口", "归属地", "改区", "Google 修改国家/地区"] },
  { id: "google-region", label: "Google", title: "Google · 扫码降级、改区、停用申诉与学生优惠教程", description: "Google 扫码降级为短信验证码、修改国家/地区、账号停用申诉以及 Google AI Pro 学生优惠订阅全指南", icon: GoogleWireframeIcon, keywords: ["Google", "Gmail", "谷歌", "谷歌账号", "Google账号", "Google AI Pro", "改区", "换区", "日区", "Play商店", "Google Play", "美国", "美区", "免税州", "绑卡", "虚拟信用卡", "境外银行卡", "服务条款", "关联地区", "关闭支付资料", "google-qr-sms-helper", "扫码降级", "短信验证码", "Cloud Shell", "降级插件", "跨设备验证", "MO-SMS", "账号被停用", "账号已停用", "停用申诉", "申诉教程", "申诉模板", "Start appeal", "开始申诉", "解封", "学生优惠", "大学生专属优惠", "SheerID", "学生认证", "5 TB", "Antigravity", "绑卡订阅", "虚拟卡", "74% 折扣", "OR_CCREU_06", "家庭组", "pay.google.com"] },
  { id: "facebook", label: "Facebook", title: "Facebook · 账号与 2FA 登录教程", description: "Facebook 账号卡密格式解析、2FA 双重身份验证码获取与安全登录全流程指引", icon: FacebookWireframeIcon, keywords: ["Facebook", "FB", "脸书", "2FA", "两步验证", "TOTP", "双重认证", "UID", "账号", "登录", "尝试其他方法", "身份验证应用程序", "2FA工具", "实用工具", "验证码解码", "验证码", "养号", "防封"] },
  { id: "twitter", label: "X (Twitter)", title: "X (Twitter) 账号使用与管理教程", description: "X Token 电脑免密直登、2FA 两步动态验证码安全登录、以及修改密码后重新提取最新 Token 全流程指引", icon: TwitterWireframeIcon, keywords: ["X", "Twitter", "推特", "蓝鸟", "Token", "auth_token", "X Token", "X 2FA", "2FA", "两步验证", "重新获取Token", "改密", "修改密码", "插件登录", "Cookie", "Application", "F12", "开发者工具"] },
  { id: "rakuten-mobile", label: "Rakuten Mobile", title: "日本乐天 Rakuten Mobile 安装与配置教程", description: "日本乐天原生实体卡安装、关漫游防扣费、网络搜网与 APN 配置教程", icon: Smartphone, keywords: ["日本", "日本卡", "日区", "JP", "+81", "乐天", "Rakuten", "Rakutenmobile", "Rakuten Mobile", "乐天移动", "煤炉", "Mercari", "Line", "抽票", "APN", "漫游", "防扣费", "实体卡", "原生卡"] },
] as const;

const TUTORIAL_SEARCH_SYNONYMS: Record<string, string[]> = {
  gg: ["giffgaff", "英国"],
  uk: ["英国", "giffgaff"],
  hk: ["香港", "haha"],
  nz: ["新西兰", "one nz"],
  jp: ["日本", "rakuten", "日区"],
  gpt: ["chatgpt", "openai"],
  fb: ["facebook", "脸书"],
  tw: ["twitter", "推特"],
  u: ["usdt", "币安"],
  哈基米: ["gemini"],
  哈吉米: ["gemini"],
  小火箭: ["apple id"],
  谷歌: ["google", "gmail"],
  苹果: ["apple id"],
};

function tokenizeTutorialQuery(raw: string): string[] {
  const normalized = raw.trim().toLocaleLowerCase();
  if (!normalized) return [];
  const rawParts = normalized
    .replace(/([a-z0-9+]+)([\u4e00-\u9fff])/g, "$1 $2")
    .replace(/([\u4e00-\u9fff])([a-z0-9+]+)/g, "$1 $2")
    .split(/[\s\-_/·,，、]+/)
    .filter(Boolean);
  return Array.from(new Set(rawParts));
}

function matchesTutorialTopic(
  topicItem: (typeof tutorialTopics)[number],
  rawQuery: string
): boolean {
  const trimmed = rawQuery.trim().toLocaleLowerCase();
  if (!trimmed) return true;
  const fields = [topicItem.label, topicItem.title, topicItem.description, ...topicItem.keywords].map((t) =>
    t.toLocaleLowerCase()
  );
  const fullHaystack = fields.join(" ");
  if (fullHaystack.includes(trimmed)) return true;

  const tokens = tokenizeTutorialQuery(trimmed);
  if (tokens.length === 0) return true;

  return tokens.every((token) => {
    if (fullHaystack.includes(token)) return true;
    const expanded = TUTORIAL_SEARCH_SYNONYMS[token];
    if (expanded && expanded.some((syn) => fullHaystack.includes(syn))) return true;
    // Subsequence fuzzy fallback for short alphanumeric abbreviations (e.g. "gf" -> "giffgaff")
    if (/^[a-z0-9]{2,}$/.test(token)) {
      return fields.some((field) => {
        let i = 0;
        for (const ch of field) {
          if (ch === token[i]) i += 1;
          if (i === token.length) return true;
        }
        return false;
      });
    }
    return false;
  });
}

function getTutorialPurchaseAction(topicId: string): { href: string; label: string } | null {
  switch (topicId) {
    case "apple-id":
      return { href: "/products/digital-accounts?category=apple-id", label: "去购买" };
    case "giffgaff":
      return { href: "/products/sim-cards?country=uk", label: "去购买" };
    case "haha-sim":
      return { href: "/products/sim-cards?country=hk", label: "去购买" };
    case "one-nz":
      return { href: "/products/sim-cards?country=nz", label: "去购买" };
    case "chatgpt-guide":
      return { href: "/products/ai-membership?category=chatgpt", label: "去购买" };
    case "gemini":
      return { href: "/products/ai-membership?category=gemini", label: "去购买" };
    case "google-region":
      return { href: "/products/digital-accounts?category=gmail", label: "去购买" };
    case "facebook":
      return { href: "/products/digital-accounts?category=facebook", label: "去购买" };
    case "twitter":
      return { href: "/products/digital-accounts?category=x", label: "去购买" };
    case "rakuten-mobile":
      return { href: "/products/sim-cards?country=jp", label: "去购买" };
    case "binance":
      return { href: "/products/account-recharge", label: "去充值" };
    default:
      return null;
  }
}

function getTutorialTitleMeta({
  topicId,
  appleGuide,
  giffgaffGuide,
  oneNzGuide,
  chatgptGuide,
  twitterGuide,
  googleGuide,
}: {
  appleGuide: "usage" | "verify-failed" | "giftcard-purchase-failed";
  googleGuide: "qr-sms" | "region" | "appeal" | "student-discount";
  topicId: string;
  giffgaffGuide: "activation" | "keeper";
  oneNzGuide: OneNzSection;
  chatgptGuide: ChatGptTutorialSection;
  twitterGuide: TwitterSection;
}) {
  switch (topicId) {
    case "twitter": {
      const subTitle =
        twitterGuide === "x-token"
          ? "X Token 使用教程(仅电脑)"
          : twitterGuide === "x-2fa"
          ? "X 2FA 使用教程(手机/电脑)"
          : "X 修改密码后重新获取Token";
      const desc =
        twitterGuide === "x-token"
          ? "电脑端通过 Chrome / Edge 扩展或控制台代码一键免密注入登录，避开密码风控"
          : twitterGuide === "x-2fa"
          ? "手机或电脑使用两步验证 (TOTP) 动态 6 位验证码安全登录全流程"
          : "在推特修改密码后，通过 F12 开发者工具重新提取最新 40 位 auth_token 会话凭证";
      return {
        mainTitle: "X (Twitter) 使用教程",
        subTitle,
        desc,
      };
    }
    case "facebook":
      return {
        mainTitle: "Facebook 使用教程",
        subTitle: "FB通过2FA的登录教程",
        desc: "Facebook 账号卡密格式解析、2FA 双重身份验证码获取与安全登录全流程指引",
      };
    case "gemini":
      return {
        mainTitle: "Gemini 使用教程",
        subTitle: "Gemini 无法使用教程",
        desc: "排查提示「在你所在的国家/地区不可用」与页面显示「Something went wrong」的完整解决方法",
      };
    case "google-region": {
      if (googleGuide === "student-discount") {
        return {
          mainTitle: "Google 使用教程",
          subTitle: "Google 学生优惠订阅教程",
          desc: "Google AI Pro（含 5 TB 存储与高阶 AI 权益）大学生优惠申请、SheerID 认证及 Google Play 绑卡订阅全流程",
        };
      }
      if (googleGuide === "appeal") {
        return {
          mainTitle: "Google 使用教程",
          subTitle: "Google 账号被停用申诉教程",
          desc: "谷歌账号提示「账号已停用」的 5 步官方申诉流程与可一键复制的英文申诉模板",
        };
      }
      const isQrSms = googleGuide === "qr-sms";
      return {
        mainTitle: "Google 使用教程",
        subTitle: isQrSms
          ? "Google 扫码降级为短信验证码教程"
          : "Google 账号修改国家/地区完整指南",
        desc: isQrSms
          ? "使用 Google QR SMS Helper 插件将桌面端强制扫码验证一键降级回输入手机号接收 6 位验证码"
          : "Google 账号服务条款归属地、Play 商店地区区分与锁定海外全套指南",
      };
    }
    case "one-nz": {
      const isUsage = oneNzGuide === "usage" || oneNzGuide === "activation" || oneNzGuide === "binding";
      return {
        mainTitle: "新西兰 One NZ 使用教程",
        subTitle: isUsage ? "已激活使用与账户绑定教程" : "SIM 卡使用指南与常见问题",
        desc: isUsage
          ? "0月租、免费收短信、国内5G漫游防扣费设置与 My One NZ App 账户绑定"
          : "日常使用技巧、资费明细、每年 10 纽币充值保号规则及常见卡点排查",
      };
    }
    case "chatgpt-guide": {
      const subMap: Record<ChatGptTutorialSection, { title: string; desc: string }> = {
        login: { title: "登录与 2FA 验证", desc: "ChatGPT 账号基础登录、2FA 两步动态验证码获取与多设备兼容操作" },
        security: { title: "改密与安全设置", desc: "修改账户登录密码、增强会话安全性与官方安全设置指南" },
        rebind: { title: "设备与 2FA 换绑", desc: "剔除陌生异地设备登录态、重置或换绑两步身份验证器" },
        "anti-ban": { title: "防封与保号指南", desc: "纯净网络环境、规避 OpenAI 节点风控与长期保号技巧" },
        unban: { title: "账号解封申诉教程", desc: "遭遇误封或警告时的官方申诉模板与成功解封全流程" },
      };
      const cur = subMap[chatgptGuide] || subMap.login;
      return {
        mainTitle: "ChatGPT 使用教程",
        subTitle: cur.title,
        desc: cur.desc,
      };
    }
    case "giffgaff": {
      const isAct = giffgaffGuide === "activation";
      return {
        mainTitle: "Giffgaff 教程",
        subTitle: isAct ? "实体卡激活与使用" : "保号助手",
        desc: isAct
          ? "英国原生 SIM 卡激活、充值、首插使用与国内漫游收短信全流程"
          : "利用极小流量（约 120 KB）快速完成一次网络请求，轻松维持 6 个月活跃保号",
      };
    }
    case "haha-sim":
      return {
        mainTitle: "Haha SIM 国际 SIM 卡教程",
        subTitle: "Haha SIM 实体卡激活与保号教程",
        desc: "首次插卡、漫游设置、官方 App、故障排查与实名登记",
      };
    case "apple-id":
      if (appleGuide === "verify-failed") {
        return {
          mainTitle: "Apple ID 使用教程",
          subTitle: "Apple ID异常处理",
          desc: "「验证失败 · 发生未知错误」、无 SIM 卡/VPN 排查、账户被禁用官方解禁申诉与官网开启双重认证全步骤",
        };
      }
      if (appleGuide === "giftcard-purchase-failed") {
        return {
          mainTitle: "Apple ID 使用教程",
          subTitle: "礼品卡订阅失败解决",
          desc: "Apple ID 充值礼品卡后订阅提示「你的购买无法完成」的风控原因、6 步英文 Live Chat 官方解锁流程与常见问答",
        };
      }
      return {
        mainTitle: "Apple ID 使用教程",
        subTitle: "账号登录与卡密格式说明",
        desc: "仅登录 App Store、密保问题与答案填写、避免 iCloud 锁机安全指南",
      };
    case "binance":
      return {
        mainTitle: "币安教程",
        subTitle: "币安 · USDT 交易教程",
        desc: "Binance 注册、C2C 快捷购买 USDT 与 BEP20 充值网络提现流程",
      };
    case "rakuten-mobile":
      return {
        mainTitle: "Rakuten Mobile (日本乐天) 使用教程",
        subTitle: "Rakuten Mobile 原生卡安装与配置教程",
        desc: "日本乐天原生实体 SIM 卡从收到卡片、插卡防扣费、搜网激活到 APN 配置的全流程图文指引",
      };
    case "required":
    default:
      return {
        mainTitle: "使用必读",
        subTitle: "购买与交付指南",
        desc: "先核对商品适用范围与交付说明，减少订单信息填写错误，保障交易安全",
      };
  }
}

function ScrollProgressFab({
  isMobile,
  previewWidth,
  mobilePreview,
}: {
  isMobile: boolean;
  previewWidth?: number | null;
  mobilePreview?: boolean;
}) {
  const [scrollProgress, setScrollProgress] = useState(0);

  useEffect(() => {
    const handleScroll = () => {
      const scrollY = window.scrollY || document.documentElement.scrollTop;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? Math.min(100, Math.max(0, (scrollY / docHeight) * 100)) : 0;
      setScrollProgress(progress);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const radius = 17;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (scrollProgress / 100) * circumference;

  return (
    <button
      type="button"
      onClick={scrollToTop}
      data-testid="tutorial-scroll-top-btn"
      style={
        mobilePreview && previewWidth
          ? { right: `calc(50% - ${previewWidth / 2}px + 20px)`, bottom: "24px" }
          : { right: "20px", bottom: "24px" }
      }
      className={cn(
        "fixed z-40 flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-slate-800 shadow-lg shadow-slate-900/10 border border-orange-200/80 backdrop-blur-md transition-all active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        scrollProgress > 2 ? "opacity-100 scale-100" : "opacity-0 scale-75 pointer-events-none",
      )}
      aria-label="回到顶部"
      title={`已阅读 ${Math.round(scrollProgress)}%，点击回到顶部`}
    >
      <svg className="absolute inset-0 h-full w-full -rotate-90 pointer-events-none" viewBox="0 0 44 44">
        <circle
          cx="22"
          cy="22"
          r={radius}
          stroke="#fed7aa"
          strokeWidth="2.5"
          fill="none"
          className="opacity-50"
        />
        <circle
          cx="22"
          cy="22"
          r={radius}
          stroke="#df7334"
          strokeWidth="2.5"
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          className="transition-all duration-150"
        />
      </svg>
      <ArrowUp className="h-4 w-4 text-primary relative z-10" />
    </button>
  );
}

const TUTORIAL_CHUNK_RELOAD_KEY = "jianlian_tutorial_chunk_reload_ts";

function isTutorialChunkError(error: Error | null): boolean {
  if (!error) return false;
  const name = String(error.name || "");
  const message = String(error.message || "");
  return (
    name === "ChunkLoadError" ||
    /Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed|CSS_CHUNK_LOAD_FAILED/i.test(
      message
    )
  );
}

class TutorialContentErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    if (isTutorialChunkError(error) && typeof window !== "undefined") {
      try {
        const lastReload = Number(window.sessionStorage.getItem(TUTORIAL_CHUNK_RELOAD_KEY) || "0");
        if (!Number.isFinite(lastReload) || Date.now() - lastReload > 15_000) {
          window.sessionStorage.setItem(TUTORIAL_CHUNK_RELOAD_KEY, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // Ignore storage errors and show manual reload fallback below.
      }
    }
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const chunkErr = isTutorialChunkError(this.state.error);
    return (
      <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-2xl border border-orange-200/80 bg-orange-50/40 p-6 text-center">
        <p className="text-sm font-bold text-slate-900">
          {chunkErr ? "教程版本已更新，需要刷新页面加载最新内容" : "当前教程模块加载异常"}
        </p>
        <p className="max-w-md text-xs leading-relaxed text-slate-500">
          {chunkErr
            ? "网站刚刚发布了新版资源，点击下方按钮刷新即可正常查看全部教程。"
            : "网络波动可能导致教程资源加载中断，请重试或刷新页面。"}
        </p>
        <div className="mt-1 flex items-center gap-2.5">
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (chunkErr && typeof window !== "undefined") {
                window.location.reload();
                return;
              }
              this.setState({ error: null });
            }}
          >
            重新加载教程
          </Button>
          {!chunkErr ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                if (typeof window !== "undefined") window.location.reload();
              }}
            >
              刷新整页
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
}

function TutorialQuerySync({
  onSync,
}: {
  onSync: (paramTopic: string | null, paramGuide: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const paramTopic = searchParams?.get("topic") ?? null;
  const paramGuide = searchParams?.get("guide") ?? null;
  useEffect(() => {
    onSync(paramTopic, paramGuide);
  }, [onSync, paramTopic, paramGuide]);
  return null;
}

function TutorialsPageContent() {
  const { isMobile, previewWidth, mobilePreview } = useMobileStorefront();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<(typeof tutorialTopics)[number]["id"]>("required");
  const [expandAllOpen, setExpandAllOpen] = useState(false);
  const [appleTreeOpen, setAppleTreeOpen] = useState(false);
  const [appleGuide, setAppleGuide] = useState<"usage" | "verify-failed" | "giftcard-purchase-failed">("usage");
  const [giffgaffTreeOpen, setGiffgaffTreeOpen] = useState(false);
  const [giffgaffGuide, setGiffgaffGuide] = useState<"activation" | "keeper">("activation");
  const [oneNzTreeOpen, setOneNzTreeOpen] = useState(false);
  const [oneNzGuide, setOneNzGuide] = useState<OneNzSection>("usage");
  const [chatgptTreeOpen, setChatgptTreeOpen] = useState(false);
  const [chatgptGuide, setChatgptGuide] = useState<ChatGptTutorialSection>("login");
  const [twitterTreeOpen, setTwitterTreeOpen] = useState(false);
  const [twitterGuide, setTwitterGuide] = useState<TwitterSection>("x-token");
  const [googleTreeOpen, setGoogleTreeOpen] = useState(false);
  const [googleGuide, setGoogleGuide] = useState<"qr-sms" | "region" | "appeal" | "student-discount">("qr-sms");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [hoveredNavKey, setHoveredNavKey] = useState<string | null>(null);
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const [headerOverlayOpen, setHeaderOverlayOpen] = useState(false);
  const tutorialScrollFade = useDynamicScrollFade<HTMLDivElement>([selected, appleGuide, giffgaffGuide, oneNzGuide, chatgptGuide, twitterGuide, googleGuide, isMobile]);
  const scrollRef = tutorialScrollFade.ref;

  const handleSyncQuery = useCallback((paramTopic: string | null, paramGuide: string | null) => {
    if (paramGuide === "student-discount") {
      setSelected("google-region");
      setGoogleTreeOpen(true);
      setGoogleGuide("student-discount");
      return;
    }
    if (paramTopic && tutorialTopics.some((t) => t.id === paramTopic)) {
      setSelected(paramTopic as (typeof tutorialTopics)[number]["id"]);
      if (paramTopic === "apple-id") setAppleTreeOpen(true);
      if (paramTopic === "one-nz") setOneNzTreeOpen(true);
      if (paramTopic === "giffgaff") setGiffgaffTreeOpen(true);
      if (paramTopic === "chatgpt-guide") setChatgptTreeOpen(true);
      if (paramTopic === "twitter") setTwitterTreeOpen(true);
      if (paramTopic === "google-region") setGoogleTreeOpen(true);
    }
    if (paramGuide === "verify-failed") {
      setSelected("apple-id");
      setAppleTreeOpen(true);
      setAppleGuide("verify-failed");
      return;
    }
    if (paramGuide === "giftcard-purchase-failed") {
      setSelected("apple-id");
      setAppleTreeOpen(true);
      setAppleGuide("giftcard-purchase-failed");
      return;
    }
    if (paramGuide === "usage" && paramTopic === "apple-id") {
      setAppleGuide("usage");
    } else if (paramGuide === "usage" || paramGuide === "activation" || paramGuide === "binding") {
      setOneNzGuide("usage");
    } else if (paramGuide === "guide" || paramGuide === "rates") {
      setOneNzGuide("guide");
    } else if (paramGuide === "login" || paramGuide === "security" || paramGuide === "rebind" || paramGuide === "anti-ban" || paramGuide === "unban") {
      setChatgptGuide(paramGuide as ChatGptTutorialSection);
    } else if (paramGuide === "x-token" || paramGuide === "x-2fa" || paramGuide === "x-renew-token") {
      setTwitterGuide(paramGuide as TwitterSection);
    } else if (paramGuide === "qr-sms") {
      setGoogleGuide("qr-sms");
    } else if (paramGuide === "region") {
      setGoogleGuide("region");
    } else if (paramGuide === "appeal") {
      setGoogleGuide("appeal");
    }
  }, []);

  const query = search.trim().toLocaleLowerCase();
  const isSearching = query.length > 0;
  const matchingTopics = tutorialTopics.filter((item) => matchesTutorialTopic(item, query));
  const displayedTopics = isSearching ? matchingTopics : tutorialTopics;
  const topic = matchingTopics.find(item => item.id === selected) ?? matchingTopics[0] ?? tutorialTopics.find(item => item.id === selected)!;
  const showApple = matchingTopics.length > 0 && topic.id === "apple-id";
  const showGiffgaff = matchingTopics.length > 0 && topic.id === "giffgaff";
  const showOneNz = matchingTopics.length > 0 && topic.id === "one-nz";
  const showChatgpt = matchingTopics.length > 0 && topic.id === "chatgpt-guide";
  const showTwitter = matchingTopics.length > 0 && topic.id === "twitter";
  const showGoogle = matchingTopics.length > 0 && topic.id === "google-region";
  const resetScroll = () => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    if (isMobile && typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };
  const mobilePillStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isMobile || !mobilePillStripRef.current) return;
    const activePill = mobilePillStripRef.current.querySelector<HTMLElement>('[data-mobile-pill-active="true"]');
    if (activePill && typeof activePill.scrollIntoView === "function") {
      activePill.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }, [isMobile, topic.id]);
  const titleMeta = getTutorialTitleMeta({
    topicId: topic.id,
    appleGuide,
    giffgaffGuide,
    oneNzGuide,
    chatgptGuide,
    twitterGuide,
    googleGuide,
  });
  return <div className={tutorial.shell}><Suspense fallback={null}><TutorialQuerySync onSync={handleSyncQuery} /></Suspense><PublicLayout mobileNavigationUntilLg viewportLocked={!isMobile} contentClassName={isMobile ? "max-w-none !pt-2 !px-3 pb-6" : "max-w-none px-4 py-3 md:px-6"}>
    <div data-testid="tutorial-workspace" className={`${tutorial.workspace} ${isMobile ? "!block !h-auto !space-y-3 !overflow-visible" : ""}`}>
      <aside data-testid="tutorial-navigation" className={cn(glass.surface, styles.panel, tutorial.navigation, !isMobile && "!rounded-[26px]", isMobile && "!max-h-none !overflow-visible !p-2 !sticky !top-[65px] !z-30 bg-white/95 backdrop-blur-md shadow-xs border border-orange-100/90 rounded-2xl")}>
        {isMobile ? (
          <div className="space-y-2">
            {/* 一级教程分类胶囊栏 (横向滚动 + 右侧展开全部按钮，悬浮置顶冻结) */}
            <div className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <div ref={mobilePillStripRef} className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden py-0.5 touch-pan-x pr-10">
                  {tutorialTopics.map(({ id, label, icon: Icon }) => {
                    const current = topic.id === id && matchingTopics.length > 0;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-mobile-pill-active={current ? "true" : undefined}
                        onClick={(event) => {
                          setSelected(id);
                          setSearch("");
                          if (id === "apple-id") setAppleTreeOpen(true);
                          if (id === "giffgaff") setGiffgaffTreeOpen(true);
                          if (id === "one-nz") setOneNzTreeOpen(true);
                          if (id === "chatgpt-guide") setChatgptTreeOpen(true);
                          if (id === "twitter") setTwitterTreeOpen(true);
                          if (id === "google-region") setGoogleTreeOpen(true);
                          setExpandAllOpen(false);
                          if (typeof event.currentTarget.scrollIntoView === "function") {
                            event.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
                          }
                          resetScroll();
                        }}
                        className={`inline-flex h-[35px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all ${
                          current
                            ? "bg-slate-900 text-white shadow-xs"
                            : "bg-orange-50/70 text-slate-700 hover:bg-orange-100/80"
                        }`}
                      >
                        <Icon className={`h-3.5 w-3.5 shrink-0 ${current ? "text-orange-400" : "text-slate-500"}`} />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-white/95 via-white/60 to-transparent" />
              </div>

              {/* 右侧展开全部/收起按钮 */}
              <button
                type="button"
                onClick={() => setExpandAllOpen(!expandAllOpen)}
                className="relative z-10 inline-flex h-[35px] shrink-0 items-center gap-1 rounded-full border border-orange-200/90 bg-white/95 px-2.5 text-[11px] font-semibold text-primary shadow-2xs hover:bg-orange-50 active:scale-95 transition-all"
                title={expandAllOpen ? "收起教程分类" : "展开全部教程分类"}
              >
                <span>{expandAllOpen ? "收起" : "展开全部"}</span>
                <ChevronDown className={cn("h-3 w-3 text-primary transition-transform duration-200", expandAllOpen && "rotate-180")} />
              </button>
            </div>

            {/* 展开全部在内容框内展开 (手风琴折叠面板，非弹窗) */}
            {expandAllOpen ? (
              <div className="rounded-2xl border border-orange-200/80 bg-orange-50/30 p-2.5 shadow-2xs animate-in fade-in-50 duration-150">
                <div className="grid grid-cols-2 gap-2">
                  {tutorialTopics.map(({ id, label, icon: Icon }) => {
                    const current = topic.id === id && matchingTopics.length > 0;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setSelected(id);
                          setSearch("");
                          if (id === "apple-id") setAppleTreeOpen(true);
                          if (id === "giffgaff") setGiffgaffTreeOpen(true);
                          if (id === "one-nz") setOneNzTreeOpen(true);
                          setExpandAllOpen(false);
                          resetScroll();
                        }}
                        className={cn(
                          "flex min-h-[43px] items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-all active:scale-95",
                          current
                            ? "border-primary/60 bg-white font-semibold text-primary shadow-2xs ring-1 ring-primary/40"
                            : "border-slate-100 bg-white/80 text-slate-700 hover:bg-white"
                        )}
                      >
                        <Icon className={cn("h-3.5 w-3.5 shrink-0", current ? "text-primary" : "text-slate-500")} />
                        <span className="text-xs font-bold truncate">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* 如果当前分类是 Apple ID，显示二级小药丸 */}
            {topic.id === "apple-id" ? (
              <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-t border-orange-100/70 pt-2 touch-pan-x">
                {[
                  { guide: "usage", label: "使用与改密指南" },
                  { guide: "verify-failed", label: "Apple ID异常处理" },
                  { guide: "giftcard-purchase-failed", label: "礼品卡订阅失败解决" },
                ].map((item) => (
                  <button
                    key={item.guide}
                    type="button"
                    onClick={() => {
                      setAppleGuide(item.guide as "usage" | "verify-failed" | "giftcard-purchase-failed");
                      resetScroll();
                    }}
                    className={`inline-flex shrink-0 items-center rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      appleGuide === item.guide
                        ? "bg-primary text-white font-semibold"
                        : "bg-white text-slate-600 border border-orange-200/60"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* 如果当前分类是 Chat Gpt，显示二级小药丸 */}
            {topic.id === "chatgpt-guide" ? (
              <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-t border-orange-100/70 pt-2 touch-pan-x">
                {[
                  { guide: "login", label: "登录与 2FA 验证" },
                  { guide: "security", label: "改密与安全设置" },
                  { guide: "rebind", label: "设备与 2FA 换绑" },
                  { guide: "anti-ban", label: "防封与保号指南" },
                  { guide: "unban", label: "账号解封申诉教程" },
                ].map((item) => (
                  <button
                    key={item.guide}
                    type="button"
                    onClick={() => {
                      setChatgptGuide(item.guide as any);
                      resetScroll();
                    }}
                    className={`inline-flex shrink-0 items-center rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      chatgptGuide === item.guide
                        ? "bg-primary text-white font-semibold"
                        : "bg-white text-slate-600 border border-orange-200/60"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* 如果当前分类有子章节 (Giffgaff)，显示二级小药丸 */}
            {topic.id === "giffgaff" ? (
              <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-t border-orange-100/70 pt-2 touch-pan-x">
                {[
                  { guide: "activation", label: "实体卡激活与使用" },
                  { guide: "keeper", label: "保号助手" },
                ].map((item) => (
                  <button
                    key={item.guide}
                    type="button"
                    onClick={() => {
                      setGiffgaffGuide(item.guide as any);
                      resetScroll();
                    }}
                    className={`inline-flex shrink-0 items-center rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      giffgaffGuide === item.guide
                        ? "bg-primary text-white font-semibold"
                        : "bg-white text-slate-600 border border-orange-200/60"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* 如果当前分类是 One NZ，显示二级小药丸 */}
            {topic.id === "one-nz" ? (
              <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-t border-orange-100/70 pt-2 touch-pan-x">
                {[
                  { guide: "usage", label: "已激活使用与账户绑定教程" },
                  { guide: "guide", label: "SIM 卡使用指南与常见问题" },
                ].map((item) => (
                  <button
                    key={item.guide}
                    type="button"
                    onClick={() => {
                      setOneNzGuide(item.guide as any);
                      resetScroll();
                    }}
                    className={`inline-flex shrink-0 items-center rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      oneNzGuide === item.guide
                        ? "bg-primary text-white font-semibold"
                        : "bg-white text-slate-600 border border-orange-200/60"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* 如果当前分类是 Google，显示二级小药丸 */}
            {topic.id === "google-region" ? (
              <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-t border-orange-100/70 pt-2 touch-pan-x">
                {[
                  { guide: "qr-sms", label: "扫码降级为短信(推荐)" },
                  { guide: "region", label: "修改国家/地区教程" },
                  { guide: "appeal", label: "账号被停用申诉教程" },
                  { guide: "student-discount", label: "Google 学生优惠订阅教程" },
                ].map((item) => (
                  <button
                    key={item.guide}
                    type="button"
                    onClick={() => {
                      setGoogleGuide(item.guide as "qr-sms" | "region" | "appeal" | "student-discount");
                      resetScroll();
                    }}
                    title={item.label}
                    className={`inline-flex shrink-0 items-center rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      googleGuide === item.guide
                        ? "bg-primary text-white font-semibold"
                        : "bg-white text-slate-600 border border-orange-200/60"
                    }`}
                  >
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {/* 如果当前分类是 X (Twitter)，显示二级小药丸 */}
            {topic.id === "twitter" ? (
              <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-t border-orange-100/70 pt-2 touch-pan-x">
                {[
                  { guide: "x-token", label: "X Token 使用教程(仅电脑)" },
                  { guide: "x-2fa", label: "X 2FA 使用教程(手机/电脑)" },
                  { guide: "x-renew-token", label: "X 修改密码后重新获取Token" },
                ].map((item) => (
                  <button
                    key={item.guide}
                    type="button"
                    onClick={() => {
                      setTwitterGuide(item.guide as any);
                      resetScroll();
                    }}
                    title={item.label}
                    className={`inline-flex shrink-0 items-center max-w-[210px] rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      twitterGuide === item.guide
                        ? "bg-primary text-white font-semibold"
                        : "bg-white text-slate-600 border border-orange-200/60"
                    }`}
                  >
                    <HoverMarqueeText
                      text={item.label}
                      autoScroll
                      className="text-left"
                    />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <label htmlFor="tutorial-search" className="text-sm font-semibold text-slate-900">搜索商品教程</label>
        )}
        <div className={isMobile ? "hidden" : "mt-3 border-t border-orange-100/70 pt-3 lg:border-0 lg:pt-0"}>
          {isMobile ? <label htmlFor="tutorial-search" className="sr-only">搜索商品教程</label> : null}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3.5 z-10 h-4 w-4 text-slate-400" aria-hidden="true" />
            <MarqueePlaceholderInput
              id="tutorial-search"
              value={search}
              onChange={event => { setSearch(event.target.value); resetScroll(); }}
              placeholder="输入商品 / 模糊词（如 英国GG、哈基米）"
              className="h-11 rounded-xl border-orange-100 bg-white/80 pl-9 pr-8"
              overlayClassName="pl-9 text-sm text-slate-400"
            />
            {isSearching ? (
              <button
                type="button"
                aria-label="清空教程搜索"
                onClick={() => { setSearch(""); resetScroll(); }}
                className="absolute right-2.5 top-1/2 z-10 -translate-y-1/2 rounded-full p-1 text-slate-400 transition hover:bg-orange-50 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          {isSearching ? (
            <div className="mt-2 flex items-center justify-between px-1 text-[11px] font-medium text-slate-500">
              <span>匹配到 {matchingTopics.length} 项教程</span>
              <button
                type="button"
                onClick={() => { setSearch(""); resetScroll(); }}
                className="font-semibold text-primary hover:underline"
              >
                全部
              </button>
            </div>
          ) : null}
          <nav
            key={isSearching ? `search:${matchingTopics.map((t) => t.id).join(",")}` : "all"}
            aria-label="使用教程分类"
            className={`${tutorial.topicList} ${isSearching ? "page-turn-enter" : ""} ${isMobile ? "!grid !grid-cols-2 !gap-2 !mt-2.5" : ""}`}
            data-topic={topic.id}
          >
            {!isMobile && !isSearching ? <span aria-hidden="true" className={`${sidebar.indicator} ${tutorial.topicIndicator}`} data-ready="true" data-visible={matchingTopics.length > 0} /> : null}
            {isSearching && displayedTopics.length === 0 ? (
              <div className="rounded-xl border border-dashed border-orange-200/80 bg-white/60 px-3 py-5 text-center text-xs text-slate-500">
                未匹配到相关教程，试试「英国GG」「美区」「GPT」
              </div>
            ) : null}
            {displayedTopics.map(({ id, label, icon: Icon }, idx) => {
              const current = topic.id === id && matchingTopics.length > 0;
              const topicNavKey = `topic:${id}`;
              const renderSubGuideButton = (
                subKey: string,
                subLabel: string,
                titleAttr: string,
                isSubCurrent: boolean,
                onSelect: () => void
              ) => (
                <button
                  key={subKey}
                  type="button"
                  aria-current={isSubCurrent ? "page" : undefined}
                  title={titleAttr}
                  className={`${tutorial.contentsLink} ${selection.item}`}
                  onMouseEnter={() => setHoveredNavKey(subKey)}
                  onMouseLeave={() => setHoveredNavKey((curr) => (curr === subKey ? null : curr))}
                  onFocus={() => setHoveredNavKey(subKey)}
                  onBlur={() => setHoveredNavKey((curr) => (curr === subKey ? null : curr))}
                  onClick={() => {
                    onSelect();
                    if (isMobile) setMobileNavOpen(false);
                    resetScroll();
                  }}
                >
                  <HoverMarqueeText
                    text={subLabel}
                    hovered={hoveredNavKey === subKey}
                    autoScroll={isSubCurrent || isMobile}
                    className="text-left"
                  />
                </button>
              );
              const button = <button type="button" aria-current={current ? "true" : undefined} data-sidebar-current={current || undefined} style={isSearching ? { animationDelay: `${Math.min(idx * 28, 180)}ms` } : undefined} className={`${tutorial.navItem} ${selection.item} ${isSearching ? `catalog-enter-item ${current ? "border border-orange-200/90 bg-white/95 font-semibold text-primary shadow-xs" : ""}` : ""} ${isMobile ? `!h-10 !justify-start !rounded-xl !px-3 !text-xs border ${current ? "border-orange-300 bg-orange-50/90 font-semibold text-primary" : "border-slate-100 bg-white/80"}` : ""}`} onMouseEnter={() => setHoveredNavKey(topicNavKey)} onMouseLeave={() => setHoveredNavKey((curr) => (curr === topicNavKey ? null : curr))} onFocus={() => setHoveredNavKey(topicNavKey)} onBlur={() => setHoveredNavKey((curr) => (curr === topicNavKey ? null : curr))} onClick={() => {
                setSelected(id);
                setSearch("");
                if (id === "apple-id" && !showApple) setAppleTreeOpen(true);
                if (id === "giffgaff" && !showGiffgaff) setGiffgaffTreeOpen(true);
                if (id === "one-nz" && !showOneNz) setOneNzTreeOpen(true);
                if (id === "chatgpt-guide" && !showChatgpt) setChatgptTreeOpen(true);
                if (id === "twitter" && !showTwitter) setTwitterTreeOpen(true);
                if (id === "google-region" && !showGoogle) setGoogleTreeOpen(true);
                if (id !== "apple-id") setAppleTreeOpen(false);
                if (id !== "giffgaff") setGiffgaffTreeOpen(false);
                if (id !== "one-nz") setOneNzTreeOpen(false);
                if (id !== "chatgpt-guide") setChatgptTreeOpen(false);
                if (id !== "twitter") setTwitterTreeOpen(false);
                if (id !== "google-region") setGoogleTreeOpen(false);
                if (isMobile && id !== "apple-id" && id !== "giffgaff" && id !== "one-nz" && id !== "chatgpt-guide" && id !== "twitter" && id !== "google-region") setMobileNavOpen(false);
                resetScroll();
              }}>
                <Icon className="h-4 w-4 shrink-0 md:h-5 md:w-5" aria-hidden="true" /><HoverMarqueeText text={label} hovered={hoveredNavKey === topicNavKey} autoScroll={current || isMobile} className="text-left" />
                {id === "required" && <span className={`${styles.pill} hidden md:inline`}>必读</span>}
                {(id === "apple-id" || id === "giffgaff" || id === "one-nz" || id === "chatgpt-guide" || id === "twitter" || id === "google-region") && <span className={isMobile ? "inline" : "hidden md:inline"}><ChevronDown className={tutorial.chevron} aria-hidden="true" /></span>}
              </button>;
              if (id === "apple-id") {
                return <Collapsible.Root key={id} asChild open={showApple && appleTreeOpen} onOpenChange={setAppleTreeOpen}><div className={`${tutorial.treeItem} min-w-0 ${isMobile ? "!col-span-2" : ""}`}><Collapsible.Trigger asChild>{button}</Collapsible.Trigger><Collapsible.Content className={tutorial.tree}><nav aria-label="Apple ID 教程目录" className={`${tutorial.appleContents} ${tutorial.subtopics}`} data-guide={appleGuide}><span aria-hidden="true" className={`${sidebar.indicator} ${tutorial.subtopicIndicator}`} data-ready="true" data-visible="true" />{renderSubGuideButton("apple-usage", "使用与改密指南", "使用与改密指南", appleGuide === "usage", () => setAppleGuide("usage"))}{renderSubGuideButton("apple-verify-failed", "Apple ID异常处理", "Apple ID异常处理", appleGuide === "verify-failed", () => setAppleGuide("verify-failed"))}{renderSubGuideButton("apple-giftcard-purchase-failed", "礼品卡订阅失败解决", "Apple ID 礼品卡订阅失败解决方案", appleGuide === "giftcard-purchase-failed", () => setAppleGuide("giftcard-purchase-failed"))}</nav></Collapsible.Content></div></Collapsible.Root>;
              }
              if (id === "giffgaff") {
                return <Collapsible.Root key={id} asChild open={showGiffgaff && giffgaffTreeOpen} onOpenChange={setGiffgaffTreeOpen}><div className={`${tutorial.treeItem} min-w-0 ${isMobile ? "!col-span-2" : ""}`}><Collapsible.Trigger asChild>{button}</Collapsible.Trigger><Collapsible.Content className={tutorial.tree}><nav aria-label="Giffgaff 教程目录" className={`${tutorial.appleContents} ${tutorial.subtopics}`} data-guide={giffgaffGuide}><span aria-hidden="true" className={`${sidebar.indicator} ${tutorial.subtopicIndicator}`} data-ready="true" data-visible="true" />{renderSubGuideButton("giffgaff-activation", "实体卡激活与使用", "实体卡激活与使用", giffgaffGuide === "activation", () => setGiffgaffGuide("activation"))}{renderSubGuideButton("giffgaff-keeper", "保号助手", "保号助手", giffgaffGuide === "keeper", () => setGiffgaffGuide("keeper"))}</nav></Collapsible.Content></div></Collapsible.Root>;
              }
              if (id === "one-nz") {
                return <Collapsible.Root key={id} asChild open={showOneNz && oneNzTreeOpen} onOpenChange={setOneNzTreeOpen}><div className={`${tutorial.treeItem} min-w-0 ${isMobile ? "!col-span-2" : ""}`}><Collapsible.Trigger asChild>{button}</Collapsible.Trigger><Collapsible.Content className={tutorial.tree}><nav aria-label="One NZ 教程目录" className={`${tutorial.appleContents} ${tutorial.subtopics}`} data-guide={oneNzGuide}><span aria-hidden="true" className={`${sidebar.indicator} ${tutorial.subtopicIndicator}`} data-ready="true" data-visible="true" />{renderSubGuideButton("onenz-usage", "已激活使用与账户绑定教程", "已激活使用与账户绑定教程", oneNzGuide === "usage" || oneNzGuide === "activation" || oneNzGuide === "binding", () => setOneNzGuide("usage"))}{renderSubGuideButton("onenz-guide", "SIM 卡使用指南与常见问题", "SIM 卡使用指南与常见问题", oneNzGuide === "guide" || oneNzGuide === "rates", () => setOneNzGuide("guide"))}</nav></Collapsible.Content></div></Collapsible.Root>;
              }
              if (id === "chatgpt-guide") {
                return <Collapsible.Root key={id} asChild open={showChatgpt && chatgptTreeOpen} onOpenChange={setChatgptTreeOpen}><div className={`${tutorial.treeItem} min-w-0 ${isMobile ? "!col-span-2" : ""}`}><Collapsible.Trigger asChild>{button}</Collapsible.Trigger><Collapsible.Content className={tutorial.tree}><nav aria-label="ChatGPT 教程目录" className={`${tutorial.appleContents} ${tutorial.subtopics}`} data-guide={chatgptGuide}><span aria-hidden="true" className={`${sidebar.indicator} ${tutorial.subtopicIndicator}`} data-ready="true" data-visible="true" />{renderSubGuideButton("gpt-login", "登录与 2FA 验证", "登录与 2FA 验证", chatgptGuide === "login", () => setChatgptGuide("login"))}{renderSubGuideButton("gpt-security", "改密与安全设置", "改密与安全设置", chatgptGuide === "security", () => setChatgptGuide("security"))}{renderSubGuideButton("gpt-rebind", "设备与 2FA 换绑", "设备与 2FA 换绑", chatgptGuide === "rebind", () => setChatgptGuide("rebind"))}{renderSubGuideButton("gpt-anti-ban", "防封与保号指南", "防封与保号指南", chatgptGuide === "anti-ban", () => setChatgptGuide("anti-ban"))}{renderSubGuideButton("gpt-unban", "账号解封申诉教程", "账号解封申诉教程", chatgptGuide === "unban", () => setChatgptGuide("unban"))}</nav></Collapsible.Content></div></Collapsible.Root>;
              }
              if (id === "google-region") {
                return <Collapsible.Root key={id} asChild open={showGoogle && googleTreeOpen} onOpenChange={setGoogleTreeOpen}><div className={`${tutorial.treeItem} min-w-0 ${isMobile ? "!col-span-2" : ""}`}><Collapsible.Trigger asChild>{button}</Collapsible.Trigger><Collapsible.Content className={tutorial.tree}><nav aria-label="Google 教程目录" className={`${tutorial.appleContents} ${tutorial.subtopics}`} data-guide={googleGuide}><span aria-hidden="true" className={`${sidebar.indicator} ${tutorial.subtopicIndicator}`} data-ready="true" data-visible="true" />{renderSubGuideButton("google-qr-sms", "扫码降级为短信(推荐)", "Google 扫码降级为短信验证码", googleGuide === "qr-sms", () => setGoogleGuide("qr-sms"))}{renderSubGuideButton("google-region", "修改国家/地区教程", "修改国家/地区教程", googleGuide === "region", () => setGoogleGuide("region"))}{renderSubGuideButton("google-appeal", "账号被停用申诉教程", "Google 账号被停用申诉教程", googleGuide === "appeal", () => setGoogleGuide("appeal"))}{renderSubGuideButton("google-student", "Google 学生优惠订阅教程", "Google 学生优惠订阅教程", googleGuide === "student-discount", () => setGoogleGuide("student-discount"))}</nav></Collapsible.Content></div></Collapsible.Root>;
              }
              if (id === "twitter") {
                return <Collapsible.Root key={id} asChild open={showTwitter && twitterTreeOpen} onOpenChange={setTwitterTreeOpen}><div className={`${tutorial.treeItem} min-w-0 ${isMobile ? "!col-span-2" : ""}`}><Collapsible.Trigger asChild>{button}</Collapsible.Trigger><Collapsible.Content className={tutorial.tree}><nav aria-label="X (Twitter) 教程目录" className={`${tutorial.appleContents} ${tutorial.subtopics}`} data-guide={twitterGuide}><span aria-hidden="true" className={`${sidebar.indicator} ${tutorial.subtopicIndicator}`} data-ready="true" data-visible="true" />{renderSubGuideButton("x-token", "X Token 使用教程(仅电脑)", "X Token 使用教程(仅电脑)", twitterGuide === "x-token", () => setTwitterGuide("x-token"))}{renderSubGuideButton("x-2fa", "X 2FA 使用教程(手机/电脑)", "X 2FA 使用教程(手机/电脑)", twitterGuide === "x-2fa", () => setTwitterGuide("x-2fa"))}{renderSubGuideButton("x-renew-token", "X 修改密码后重新获取Token", "X 修改密码后重新获取Token", twitterGuide === "x-renew-token", () => setTwitterGuide("x-renew-token"))}</nav></Collapsible.Content></div></Collapsible.Root>;
              }
              return <div className="min-w-0" key={id}>{button}</div>;
            })}
          </nav>
        </div>
      </aside>
      <section data-testid="tutorial-content" className={`relative ${glass.surface} ${styles.panel} ${tutorial.content} ${isMobile ? "!overflow-visible" : ""}`}>
        {!isMobile && headerCollapsed && !headerOverlayOpen ? (
          <button
            type="button"
            onClick={() => setHeaderOverlayOpen(true)}
            aria-label="展开教程标题栏"
            title="展开教程标题与购买入口"
            className="absolute right-4 top-2.5 z-30 inline-flex items-center gap-1 rounded-full border border-orange-200/90 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-primary shadow-md shadow-orange-900/10 backdrop-blur transition hover:bg-orange-50"
          >
            <span>展开顶栏</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        ) : null}
        <header
          className={cn(
            glass.hero,
            tutorial.header,
            isMobile && "!px-4 !py-3.5",
            !isMobile && "max-h-[260px] overflow-hidden transition-[max-height,opacity,padding,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
            !isMobile && headerCollapsed && !headerOverlayOpen && "!max-h-0 !border-0 !py-0 -translate-y-2 opacity-0 pointer-events-none",
            !isMobile && headerCollapsed && headerOverlayOpen && "absolute inset-x-0 top-0 z-30 rounded-t-[26px] translate-y-0 opacity-100 shadow-xl backdrop-blur-md"
          )}
        >
          {!isMobile && headerCollapsed && headerOverlayOpen ? (
            <button
              type="button"
              onClick={() => setHeaderOverlayOpen(false)}
              aria-label="收起教程标题栏"
              className="absolute right-4 top-2.5 z-40 inline-flex items-center gap-1 rounded-full border border-orange-200 bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-600 shadow-xs hover:text-primary"
            >
              <span>收起</span>
              <ChevronDown className="h-3.5 w-3.5 rotate-180" />
            </button>
          ) : null}
          <div
            key={`${topic.id}-${showApple ? appleGuide : showGiffgaff ? giffgaffGuide : showOneNz ? oneNzGuide : topic.id === "chatgpt-guide" ? chatgptGuide : showGoogle ? googleGuide : showTwitter ? twitterGuide : ""}`}
            className={`${tutorial.topicEnter} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}
          >
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl md:text-2xl">
                {titleMeta.mainTitle}
              </h1>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-primary sm:text-sm md:text-base">
                  {titleMeta.subTitle}
                </span>
              </div>
              {titleMeta.desc ? (
                <p className="mt-0.5 text-xs leading-5 text-slate-500 sm:text-sm sm:leading-6">
                  {titleMeta.desc}
                </p>
              ) : null}
            </div>
            {(() => {
              const purchaseAction = getTutorialPurchaseAction(topic.id);
              if (!purchaseAction) return null;
              return (
                <Link
                  href={purchaseAction.href}
                  data-testid="tutorial-go-buy-button"
                  className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-full bg-gradient-to-r from-[#df7334] to-[#c85f22] px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-orange-900/15 transition-all hover:-translate-y-0.5 hover:from-[#d26728] hover:to-[#b85319] hover:shadow-lg sm:self-center sm:text-sm"
                >
                  <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{purchaseAction.label}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </Link>
              );
            })()}
          </div>
        </header>
        <div
          ref={scrollRef}
          {...(!isMobile ? tutorialScrollFade.scrollFadeProps : {})}
          data-testid="tutorial-scroll"
          onScroll={(e) => {
            if (isMobile) return;
            const top = e.currentTarget.scrollTop;
            if (top > 48 && !headerCollapsed) {
              setHeaderCollapsed(true);
              setHeaderOverlayOpen(false);
            } else if (top < 16 && headerCollapsed) {
              setHeaderCollapsed(false);
              setHeaderOverlayOpen(false);
            }
          }}
          className={`${tutorial.scroll} overflow-y-auto ${isMobile ? "!overflow-visible !p-3.5" : "detail-scroll-fade"}`}
          tabIndex={0}
          role="region"
          aria-label={`${topic.label}正文`}
        >
          <div key={matchingTopics.length ? `${topic.id}-${showApple ? appleGuide : showGiffgaff ? giffgaffGuide : showOneNz ? oneNzGuide : topic.id === "chatgpt-guide" ? chatgptGuide : showGoogle ? googleGuide : showTwitter ? twitterGuide : ""}` : "empty"} className={tutorial.topicEnter}>
          <TutorialContentErrorBoundary resetKey={`${topic.id}-${appleGuide}-${giffgaffGuide}-${oneNzGuide}-${chatgptGuide}-${googleGuide}-${twitterGuide}`}>
          {!matchingTopics.length ? <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-4 text-center"><p className="font-medium text-slate-700">暂无匹配教程</p><p className="max-w-full break-words text-sm text-slate-500">没有找到与“{search.trim()}”相关的内容。</p><Button variant="outline" onClick={() => { setSearch(""); resetScroll(); }}>清空搜索</Button></div> : topic.id === "binance" ? <BinanceTutorial /> : topic.id === "apple-id" ? (appleGuide === "verify-failed" ? <AppleIdVerifyFailedTutorial onSwitchToUsage={() => { setAppleGuide("usage"); resetScroll(); }} /> : appleGuide === "giftcard-purchase-failed" ? <AppleIdGiftCardSubFailedTutorial onSwitchToUsage={() => { setAppleGuide("usage"); resetScroll(); }} onSwitchToVerifyFailed={() => { setAppleGuide("verify-failed"); resetScroll(); }} /> : <AppleIdTutorial onSwitchToVerifyFailed={() => { setAppleGuide("verify-failed"); resetScroll(); }} />) : topic.id === "giffgaff" ? giffgaffGuide === "activation" ? <GiffgaffActivationTutorial /> : <GiffgaffTutorial /> : topic.id === "haha-sim" ? <HahaSimTutorial /> : topic.id === "one-nz" ? <OneNzTutorial activeSection={oneNzGuide} onSelectSection={setOneNzGuide} /> : topic.id === "chatgpt-guide" ? <ChatGptAccountGuideTutorial activeSection={chatgptGuide} onSelectSection={setChatgptGuide} /> : topic.id === "gemini" ? <GeminiTutorial onGoToGoogleRegion={() => { setSelected("google-region"); setSearch(""); setGoogleTreeOpen(true); setGoogleGuide("region"); setAppleTreeOpen(false); setGiffgaffTreeOpen(false); setOneNzTreeOpen(false); setChatgptTreeOpen(false); setTwitterTreeOpen(false); resetScroll(); }} /> : topic.id === "google-region" ? (googleGuide === "qr-sms" ? <GoogleQrSmsTutorial /> : googleGuide === "appeal" ? <GoogleAppealTutorial onSwitchToQrSms={() => { setGoogleGuide("qr-sms"); resetScroll(); }} onSwitchToRegion={() => { setGoogleGuide("region"); resetScroll(); }} /> : googleGuide === "student-discount" ? <GeminiStudentDiscountTutorial onGoToGoogleRegion={() => { setGoogleGuide("region"); resetScroll(); }} /> : <GoogleRegionTutorial onSwitchToQrSms={() => { setGoogleGuide("qr-sms"); resetScroll(); }} />) : topic.id === "facebook" ? <FacebookTutorial /> : topic.id === "twitter" ? <TwitterTutorial activeSection={twitterGuide} onSelectSection={setTwitterGuide} /> : topic.id === "rakuten-mobile" ? <RakutenMobileTutorial /> : (
            <RequiredReadingTutorial
              onSelectTopic={(targetId) => {
                setSelected(targetId);
                setSearch("");
                setAppleTreeOpen(targetId === "apple-id");
                setGiffgaffTreeOpen(targetId === "giffgaff");
                setOneNzTreeOpen(targetId === "one-nz");
                setChatgptTreeOpen(targetId === "chatgpt-guide");
                setTwitterTreeOpen(targetId === "twitter");
                setGoogleTreeOpen(targetId === "google-region");
                resetScroll();
              }}
            />
          )}
          </TutorialContentErrorBoundary>
          {matchingTopics.length > 0 && (() => {
            const bottomPurchaseAction = getTutorialPurchaseAction(topic.id);
            if (!bottomPurchaseAction) return null;
            return (
              <div
                data-testid="tutorial-bottom-purchase-card"
                className="mt-6 flex flex-col gap-3 rounded-2xl border border-orange-200/80 bg-gradient-to-r from-[#fff8f0] via-[#fff2e3] to-[#ffebd6] p-4 shadow-sm shadow-orange-900/5 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4"
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 sm:text-[15px]">
                    看懂流程了？立即选购对应商品
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    支持游客免登录直接下单 · 绑定邮箱秒收卡密与进度通知
                  </p>
                </div>
                <Link
                  href={bottomPurchaseAction.href}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-full bg-gradient-to-r from-[#df7334] to-[#c85f22] px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-orange-900/15 transition-all hover:-translate-y-0.5 hover:from-[#d26728] hover:to-[#b85319] hover:shadow-lg sm:self-center sm:text-sm"
                >
                  <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{bottomPurchaseAction.label}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            );
          })()}
          </div>
        </div>
      </section>
    </div>

    {/* 教程专用回到顶部环形进度浮动按钮 (右侧，不与左侧客服重叠) */}
    <ScrollProgressFab isMobile={isMobile} previewWidth={previewWidth} mobilePreview={mobilePreview} />
  </PublicLayout></div>;
}

export default function TutorialsPage() {
  return <TutorialsPageContent />;
}
