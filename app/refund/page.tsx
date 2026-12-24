import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, CreditCard, PackageCheck, RotateCcw, ShieldAlert } from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
import glass from "@/components/account/AccountGlass.module.css";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "退款政策与售后规则",
  description: "Jianlian Shop 数字商品、礼品卡密、国际实体 SIM 卡、增值服务及支付手续费的完整退款政策与售后申诉说明。",
  path: "/refund",
});

const sections = [
  {
    icon: ShieldAlert,
    title: "一、数字商品与一次性卡密退款规则",
    items: [
      "数字账号、充值卡密（PIN / CDK）、礼品卡及一次性激活码属于即时交付的可复制数字商品，订单完成发货后，非商品本身质量或有效性问题（如买错国家/运营商/面额、个人网络环境受限、未按指引操作等）不支持无理由退换。",
      "若商品在交付前已失效、卡密无法核销、初始密码错误或与页面描述不符，请在对应质保期内保留完整报错截图及订单号，通过「工单中心」或「在线客服」提交核验；切勿在公开渠道泄露完整卡密。",
      "经平台与上游渠道核实确属商品有效性问题后，我们将优先为您免费补发/换新，或按订单商品本金退赔。",
    ],
  },
  {
    icon: PackageCheck,
    title: "二、国际实体 SIM 卡退款与售后规则",
    items: [
      "未发货订单：实体 SIM 卡在尚未打包发出前，如需取消订单或修改收货信息，请第一时间联系在线客服处理。",
      "已发货订单：实体 SIM 卡发货前均经过严格检验，卡片一经拆封、插卡激活、刮开激活码或因人为弯折损坏，不支持无理由退货。",
      "异常补发/退款：如遇物流确认丢件、错发商品或未拆封状态下卡片本身存在物理芯片损坏导致无法读卡，请提供快递面单与开箱凭证联系客服，核实后免费补发或安排退款。",
    ],
  },
  {
    icon: CreditCard,
    title: "三、退款金额范围与通道手续费说明",
    items: [
      "第三方支付通道（如微信支付、支付宝等）收取的支付通道手续费由支付渠道侧直接扣收，不计入商品售价；发生退款时，仅退还订单对应的商品售价本金。",
      "订单可选的增值服务（如额外质保/人工代办服务）在订单进入履约后属于独立服务费用，不包含在商品退款范围内，退款仅退还商品本身售价。",
      "退款经审核通过后，默认退回至您的本站账户余额（便于即时复用或继续选购）；未发货订单或经核实属于特殊情况的，支持按原支付方式原路退回。",
    ],
  },
  {
    icon: AlertTriangle,
    title: "四、不适用退款的情形",
    items: [
      "超过商品页面明确标注的质保期（如首登质保、24 小时包换等）后反馈的账号异常或封禁。",
      "因买家使用受污染的公共代理/高风险 IP、多账号混登触发第三方平台风控、或违反第三方服务条款导致的封号或限流。",
      "买家已自行使用、绑定、转赠或泄露卡密/账号凭证导致无法核实原始归属状态。",
    ],
  },
  {
    icon: CheckCircle2,
    title: "五、售后申请流程与处理时效",
    items: [
      "请先准备好订单编号（JL 开头）、下单邮箱、问题现象描述及完整时间线截图。",
      "登录后可在「我的订单」或「工单中心」提交售后工单，游客订单可先通过「订单查询」核验订单信息后联系在线客服。",
      "客服工作时间为 12:00 - 24:00（GMT+8），工单一般在 24 小时内回复并给出处理结果；如遇紧急问题，请直接联系 Telegram 在线客服加急处理。",
    ],
  },
];

export default function RefundPolicyPage() {
  return (
    <PublicLayout contentClassName="w-full max-w-none px-4 py-3 md:px-6">
      <div className={`mx-auto flex w-full max-w-[1540px] flex-col overflow-visible md:min-h-0 md:overflow-hidden lg:w-[calc(100%-50px)] lg:max-w-[1490px] ${publicMainPanelHeightClassName}`}>
        <Card className={cn(glass.surface, "flex h-full min-h-0 flex-col overflow-hidden rounded-[24px]")}>
          <div className={cn(glass.hero, "shrink-0 border-b border-orange-100/80 px-6 py-4 sm:px-8 sm:py-5")}>
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-200/80 bg-white px-3 py-1 text-xs font-semibold text-primary shadow-2xs">
              <RotateCcw className="h-3.5 w-3.5" />
              <span>官方售后条款 · 透明退款边界</span>
            </div>
            <h1 className="mt-2 text-xl font-black tracking-tight text-slate-950 sm:text-2xl">
              退款政策与售后规则
            </h1>
            <p className="mt-1 text-xs leading-5 text-slate-500 sm:text-sm">
              适用范围：Jianlian Shop 全站数字商品、海外话费充值卡（PIN 卡密）、礼品卡、AI 会员及国际实体 SIM 卡订单。
            </p>
          </div>

          <CardContent className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6 sidebar-scroll sm:p-8">
            {sections.map((section) => {
              const Icon = section.icon;
              return (
                <section
                  key={section.title}
                  className={cn(glass.inset, "rounded-2xl p-5 sm:p-6")}
                >
                  <h2 className="flex items-center gap-2.5 text-base font-bold text-slate-900 sm:text-lg">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-100/80 text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span>{section.title}</span>
                  </h2>
                  <ul className="mt-3.5 space-y-2.5 text-xs leading-6 text-slate-600 sm:text-sm">
                    {section.items.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-orange-100 bg-orange-50/40 px-5 py-4 text-xs text-slate-600 sm:text-sm">
              <span>下单前您还可以查阅完整的《用户协议》与《隐私政策》，如有疑问请随时联系客服确认。</span>
              <div className="flex flex-wrap items-center gap-3 font-semibold text-primary">
                <Link href="/terms" className="underline underline-offset-4 hover:opacity-80">
                  用户协议
                </Link>
                <span>·</span>
                <Link href="/privacy" className="underline underline-offset-4 hover:opacity-80">
                  隐私政策
                </Link>
                <span>·</span>
                <Link href="/account/orders" className="underline underline-offset-4 hover:opacity-80">
                  订单查询
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </PublicLayout>
  );
}
