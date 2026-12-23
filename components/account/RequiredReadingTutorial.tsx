"use client";

import { useMemo, useState, type ComponentType } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  CreditCard,
  Headphones,
  MailCheck,
  PackageCheck,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Zap,
} from "lucide-react";

import {
  AppleWireframeIcon,
  BinanceWireframeIcon,
  ChatGptWireframeIcon,
  FacebookWireframeIcon,
  GeminiWireframeIcon,
  GiffgaffWireframeIcon,
  GoogleWireframeIcon,
  HahaSimWireframeIcon,
  OneNzWireframeIcon,
  TwitterWireframeIcon,
} from "@/components/icons/TutorialBrandWireframeIcons";
import { Button } from "@/components/ui/button";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

type GuideFilterCategory = "all" | "accounts" | "sim" | "payment";

interface QuickGuideItem {
  topicId:
    | "binance"
    | "apple-id"
    | "giffgaff"
    | "haha-sim"
    | "one-nz"
    | "chatgpt-guide"
    | "gemini"
    | "google-region"
    | "facebook"
    | "twitter"
    | "rakuten-mobile";
  category: Exclude<GuideFilterCategory, "all">;
  badge: string;
  title: string;
  summary: string;
  icon: ComponentType<{ className?: string }>;
}

const GUIDE_FILTER_TABS: Array<{ id: GuideFilterCategory; label: string }> = [
  { id: "all", label: "全部专题" },
  { id: "accounts", label: "AI 与数字账号" },
  { id: "sim", label: "国际 SIM 卡" },
  { id: "payment", label: "USDT 与充值" },
];

const QUICK_GUIDES: QuickGuideItem[] = [
  {
    topicId: "apple-id",
    category: "accounts",
    badge: "高频必看",
    title: "Apple ID 登录与防锁机",
    summary: "卡密格式解析、仅登 App Store、Apple ID异常处理与双重认证",
    icon: AppleWireframeIcon,
  },
  {
    topicId: "chatgpt-guide",
    category: "accounts",
    badge: "AI 热门",
    title: "ChatGPT 登录、2FA 与保号",
    summary: "2FA 动态码获取、改密踢设备、节点防封与官方解封申诉",
    icon: ChatGptWireframeIcon,
  },
  {
    topicId: "google-region",
    category: "accounts",
    badge: "进阶指南",
    title: "Google 扫码降级、改区与学生优惠",
    summary: "扫码降级短信验证码、锁定海外地区、停用申诉与 AI Pro 订阅",
    icon: GoogleWireframeIcon,
  },
  {
    topicId: "gemini",
    category: "accounts",
    badge: "排障速查",
    title: "Gemini 地区不可用排查",
    summary: "解决「所在国家/地区不可用」与 Something went wrong 报错",
    icon: GeminiWireframeIcon,
  },
  {
    topicId: "giffgaff",
    category: "sim",
    badge: "英国原生卡",
    title: "Giffgaff 激活与 120KB 保号",
    summary: "英国实体卡首插激活、漫游收短信及低成本长期保号助手",
    icon: GiffgaffWireframeIcon,
  },
  {
    topicId: "one-nz",
    category: "sim",
    badge: "0 月租",
    title: "新西兰 One NZ SIM 卡指南",
    summary: "0 月租免费收短信、国内 5G 防扣费设置与 App 绑定",
    icon: OneNzWireframeIcon,
  },
  {
    topicId: "haha-sim",
    category: "sim",
    badge: "香港实体卡",
    title: "Haha SIM 激活、APN 与实名",
    summary: "首次插卡漫游配置、官方 App 管理与常见无信号排查",
    icon: HahaSimWireframeIcon,
  },
  {
    topicId: "rakuten-mobile",
    category: "sim",
    badge: "日本原生卡",
    title: "日本乐天 Rakuten Mobile 配置",
    summary: "原生实体卡插卡防扣费、搜网激活与 APN 配置全流程",
    icon: Smartphone,
  },
  {
    topicId: "twitter",
    category: "accounts",
    badge: "社媒账号",
    title: "X (Twitter) Token 与 2FA 登录",
    summary: "电脑端 Token 免密直登、2FA 验证码与改密后重提 Token",
    icon: TwitterWireframeIcon,
  },
  {
    topicId: "facebook",
    category: "accounts",
    badge: "社媒账号",
    title: "Facebook 2FA 安全登录",
    summary: "卡密字段解析、TOTP 动态验证码获取与稳定养号建议",
    icon: FacebookWireframeIcon,
  },
  {
    topicId: "binance",
    category: "payment",
    badge: "0 手续费推荐",
    title: "币安购买 USDT 与 BEP20 充值",
    summary: "Binance C2C 购币、BEP20/TRC20 网络提现与本站余额充值",
    icon: BinanceWireframeIcon,
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "选品与核对规格",
    tag: "看地区与库存",
    text: "通过左侧分类或「全部商品」搜索目标商品，确认归属地区、套餐规格、库存状态与实时售价。",
    icon: Search,
  },
  {
    step: "02",
    title: "细读商品详情说明",
    tag: "详情优先于通则",
    text: "重点查看交付方式（自动发卡/人工处理）、网络环境要求与售后时效；详情页专属规则优先于通用指南。",
    icon: ClipboardCheck,
  },
  {
    step: "03",
    title: "填常用邮箱并下单",
    tag: "支持游客直购",
    text: "填写可正常收信的联系邮箱（用于接收卡密与物流/处理通知），选择余额、USDT 或支付宝/微信完成支付。",
    icon: CreditCard,
  },
  {
    step: "04",
    title: "即时核验与安全保存",
    tag: "售后期内先验号",
    text: "付款成功后可在订单页与邮箱查看交付内容；请第一时间核验可用性，再按对应教程修改密码或绑定 2FA。",
    icon: PackageCheck,
  },
];

const DELIVERY_MODES = [
  {
    badge: "即时交付",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    title: "自动发货（卡密 / 成品账号）",
    desc: "支付完成后系统秒级出货，页面弹窗与绑定邮箱同步展示完整卡密，随时可在「订单查询」复查。",
  },
  {
    badge: "官方直供",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-700",
    title: "礼品卡 / 国际话费 PIN 直供",
    desc: "下单后系统秒级提取官方正版原始兑换码，通常数秒至 1 分钟内交付，原码一次有效请注意核对地区。",
  },
  {
    badge: "专人跟进",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    title: "实体 SIM 物流 / 人工代充",
    desc: "实体卡按详情页承诺时效发出并同步运单号；人工充值类按备注信息处理，大额或批量采购可先咨询客服。",
  },
];

const CRITICAL_PITFALLS = [
  {
    title: "Apple ID 严禁登录 iCloud / 设置",
    text: "所有成品 Apple ID 仅建议在 App Store 登录下载软件，切勿在系统「设置」或 iCloud 登录，避免触发设备锁机。",
  },
  {
    title: "海外 SIM 卡首插先关闭数据漫游",
    text: "国内漫游环境下收短信通常免费，插卡前务必关闭「数据漫游」与蜂窝数据，避免后台自动联网产生高额流量扣费。",
  },
  {
    title: "收到账号先验可用再改密换绑",
    text: "请在商品详情页标注的售后时效内第一时间核对账号、密码与 2FA 密钥；确认无异常后再按对应教程完成安全改密。",
  },
  {
    title: "合规使用与凭证防泄露",
    text: "本站商品仅限合法正当的学习、跨境电商及个人合规业务使用，请勿将交付的密码、Token 或 2FA 密钥泄露给第三方。",
  },
];

export default function RequiredReadingTutorial({
  onSelectTopic,
}: {
  onSelectTopic: (topicId: QuickGuideItem["topicId"]) => void;
}) {
  const [activeCategory, setActiveCategory] = useState<GuideFilterCategory>("all");
  const {
    containerRef: filterTabsRef,
    setItemRef: setFilterTabRef,
    indicator: filterTabIndicator,
  } = useSlidingIndicator<GuideFilterCategory>(activeCategory);

  const visibleGuides = useMemo(() => {
    if (activeCategory === "all") return QUICK_GUIDES;
    return QUICK_GUIDES.filter((item) => item.category === activeCategory);
  }, [activeCategory]);

  return (
    <div data-testid="tutorial-required-reading" className="space-y-6 pb-2">
      {/* 1. 旗舰欢迎导览 Hero 卡 */}
      <section
        aria-labelledby="tutorial-service-title"
        className="relative overflow-hidden rounded-[24px] border border-orange-200/80 bg-[radial-gradient(120%_110%_at_95%_0%,rgba(255,213,165,0.48)_0%,rgba(255,248,238,0.88)_48%,rgba(255,255,255,0.96)_100%)] p-5 shadow-[inset_0_1px_0_#fff,0_16px_34px_-26px_rgba(164,84,26,0.38)] sm:p-7"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-14 -top-14 h-48 w-48 rounded-full bg-gradient-to-br from-orange-300/30 via-amber-200/20 to-transparent blur-2xl"
        />

        <div className="relative grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(290px,0.75fr)] xl:items-center">
          <div className="min-w-0 space-y-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200/90 bg-white/90 px-3 py-1 text-[11px] font-bold text-primary shadow-2xs">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Jianlian 官方使用必读 · 2 分钟上手</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50/90 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                <span>详情页说明优先于通用指南</span>
              </span>
            </div>

            <div className="space-y-1.5">
              <h2
                id="tutorial-service-title"
                className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl"
              >
                先核对规格与交付说明，下单零踩坑
              </h2>
              <p className="text-xs leading-6 text-slate-600 sm:text-sm">
                Jianlian 专注提供高纯净度<strong>海外数字 / 社媒账号</strong>、<strong>国际原生 SIM 实体卡</strong>、<strong>全球礼品卡 / 话费充值</strong>与 <strong>AI 会员服务</strong>。购买前请先确认地区归属、网络环境及交付方式，收货后按下方对应专题教程操作更稳妥。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              <Link
                href="/products/all"
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#df7334] to-[#c85f22] px-4 py-2 text-xs font-bold text-white shadow-sm shadow-orange-900/15 transition-all hover:-translate-y-0.5 hover:from-[#d26728] hover:to-[#b85319] active:scale-[0.98]"
              >
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>浏览全部商品</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link
                href="/account/orders"
                className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200/90 bg-white/95 px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-orange-300 hover:bg-orange-50/70 hover:text-primary active:scale-[0.98]"
              >
                <MailCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>查询订单与卡密</span>
              </Link>
              <button
                type="button"
                onClick={() => openPublicSupport()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/85 px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-orange-200 hover:bg-white hover:text-primary active:scale-[0.98]"
              >
                <Headphones className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>售前 / 批量咨询</span>
              </button>
            </div>
          </div>

          {/* 右侧 3 条核心交易保障微卡 */}
          <div className="grid gap-2.5 sm:grid-cols-3 xl:grid-cols-1">
            {[
              {
                icon: Zap,
                title: "7×24h 自动发卡交付",
                desc: "现货卡密支付后秒级呈现，并同步推送至联系邮箱",
              },
              {
                icon: ShieldCheck,
                title: "支持游客免登录直购",
                desc: "无需繁琐注册也能直接购买，随时凭订单号+邮箱查单",
              },
              {
                icon: CreditCard,
                title: "多通道安全结算",
                desc: "支持账户余额（0 手续费）、USDT 及支付宝 / 微信支付",
              },
            ].map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="flex items-start gap-3 rounded-2xl border border-white/95 bg-white/85 px-3.5 py-3 shadow-[inset_0_1px_0_#fff,0_6px_16px_-14px_rgba(120,72,30,0.28)]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-100/80 text-primary">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900">{title}</div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. 全站热门专题教程直达矩阵（带平滑滑动分类胶囊） */}
      <section aria-labelledby="tutorial-hub-title" className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-orange-200/80 bg-orange-50 text-primary shadow-2xs">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="tutorial-hub-title" className="text-base font-bold text-slate-950">
                专题实操教程直达
              </h2>
              <p className="text-xs text-slate-500">
                点击任意卡片即可直接跳转到对应商品的图文教程与排障指南
              </p>
            </div>
          </div>

          <div
            ref={filterTabsRef}
            role="tablist"
            aria-label="教程专题分类筛选"
            className="relative inline-flex max-w-full shrink-0 items-center rounded-2xl border border-orange-200/70 bg-orange-50/75 p-1 pr-1.5"
          >
            {filterTabIndicator.visible ? (
              <span
                aria-hidden="true"
                data-testid="required-guide-filter-indicator"
                className={cn(
                  "pointer-events-none absolute top-1 bottom-1 rounded-xl bg-white shadow-xs ring-1 ring-orange-200/80",
                  filterTabIndicator.animated && "transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                )}
                style={{
                  left: `${filterTabIndicator.left}px`,
                  width: `${filterTabIndicator.width}px`,
                }}
              />
            ) : null}
            {GUIDE_FILTER_TABS.map((tab) => {
              const active = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={setFilterTabRef(tab.id)}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveCategory(tab.id)}
                  className={cn(
                    "relative z-10 whitespace-nowrap rounded-xl px-2 py-1.5 text-[11px] font-semibold transition-colors duration-200 sm:px-3 sm:text-xs",
                    active ? "text-primary font-bold" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          key={activeCategory}
          className="auth-panel-enter grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3"
        >
          {visibleGuides.map(({ topicId, badge, title, summary, icon: Icon }) => (
            <button
              key={topicId}
              type="button"
              onClick={() => onSelectTopic(topicId)}
              className="group flex flex-col justify-between rounded-2xl border border-orange-100/90 bg-white/95 p-4 text-left shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-orange-300 hover:bg-gradient-to-br hover:from-white hover:to-orange-50/60 hover:shadow-[0_12px_26px_-18px_rgba(180,88,26,0.35)] active:scale-[0.985]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-orange-100 bg-orange-50/70 text-primary transition-colors group-hover:border-orange-200 group-hover:bg-orange-100/80">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="rounded-full border border-orange-200/70 bg-orange-50/80 px-2 py-0.5 text-[10px] font-semibold text-[#b85a20]">
                    {badge}
                  </span>
                </div>
                <h3 className="mt-3 text-sm font-bold text-slate-900 transition-colors group-hover:text-primary">
                  {title}
                </h3>
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">
                  {summary}
                </p>
              </div>
              <div className="mt-3 flex items-center gap-1 text-[11px] font-semibold text-primary">
                <span>阅读完整教程</span>
                <ArrowRight className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 3. 四步标准下单与交付流程 */}
      <section aria-labelledby="tutorial-purchase-title" className="space-y-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-orange-200/80 bg-orange-50 text-primary shadow-2xs">
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 id="tutorial-purchase-title" className="text-base font-bold text-slate-950">
              四步标准核对流程
            </h2>
            <p className="text-xs text-slate-500">
              按步骤核对商品、邮箱与交付说明，大幅减少错填与使用卡点
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {WORKFLOW_STEPS.map(({ step, title, tag, text, icon: Icon }) => (
            <article
              key={step}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-2xs transition-all hover:border-orange-200 hover:shadow-sm"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-7 items-center justify-center rounded-lg border border-orange-200/70 bg-orange-50 px-2 font-mono text-xs font-extrabold text-primary">
                    {step}
                  </span>
                  <span className="rounded-full bg-slate-100/90 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                    {tag}
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-slate-900">{title}</h3>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">{text}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 4. 交付模式对照 + 高频避坑红线（双栏一屏看清） */}
      <section className="grid gap-4 xl:grid-cols-2">
        {/* 左栏：三种交付模式 */}
        <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock3 className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-950">交付方式与时效说明</h2>
            </div>
            <span className="text-[11px] text-slate-400">以商品详情页为准</span>
          </div>

          <div className="space-y-2.5">
            {DELIVERY_MODES.map((mode) => (
              <div
                key={mode.title}
                className="rounded-xl border border-slate-100 bg-slate-50/75 p-3.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-bold",
                      mode.badgeClass
                    )}
                  >
                    {mode.badge}
                  </span>
                  <h3 className="text-xs font-bold text-slate-900">{mode.title}</h3>
                </div>
                <p className="mt-1.5 text-xs leading-5 text-slate-600">{mode.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* 右栏：高频避坑红线 */}
        <div className="rounded-2xl border border-amber-200/85 bg-gradient-to-br from-amber-50/70 via-orange-50/35 to-white p-5 shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
              <h2 className="text-sm font-bold text-amber-950">下单与使用高频避坑红线</h2>
            </div>
            <span className="rounded-full bg-amber-100/90 px-2 py-0.5 text-[10px] font-bold text-amber-800">
              强烈建议先看
            </span>
          </div>

          <div className="space-y-2.5">
            {CRITICAL_PITFALLS.map((item, idx) => (
              <div
                key={item.title}
                className="flex items-start gap-2.5 rounded-xl border border-amber-200/60 bg-white/85 p-3"
              >
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-100 font-mono text-[11px] font-bold text-amber-800">
                  {idx + 1}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900">{item.title}</div>
                  <p className="mt-0.5 text-[11px] leading-5 text-slate-600">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. 底部售后与批量协助条 */}
      <section className="flex flex-col gap-3 rounded-2xl border border-orange-200/80 bg-gradient-to-r from-[#fff8f0] via-[#fff2e4] to-white p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="space-y-0.5">
          <div className="text-sm font-bold text-slate-900">
            库存为 0、需要批量采购，或拿不准该选哪个规格？
          </div>
          <p className="text-xs text-slate-600">
            联系在线客服可协助确认库存、批次价格、适用地区与专属交付方案；也可先查阅工单与常见问题中心。
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            href="/faq"
            className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-primary"
          >
            <span>常见问题</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Link
            href="/tickets"
            className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-primary"
          >
            <span>工单中心</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Button
            type="button"
            size="sm"
            onClick={() => openPublicSupport()}
            className="h-9 rounded-xl px-4 text-xs font-bold"
          >
            <Headphones className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            联系在线客服
          </Button>
        </div>
      </section>
    </div>
  );
}
