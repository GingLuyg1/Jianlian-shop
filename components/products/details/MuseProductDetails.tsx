"use client";

import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  ShieldCheck,
  Sparkles,
  Zap,
  HelpCircle,
  AlertTriangle,
} from "lucide-react";

import type { Product } from "@/lib/types";

export function isMuseInviteBoostProduct(
  product: { name?: string | null; slug?: string | null; detail?: string | null; description?: string | null } | null | undefined
): boolean {
  if (!product) return false;
  const text = `${product.name ?? ""} ${product.slug ?? ""}`.toLowerCase();
  return text.includes("muse") && (text.includes("邀请码") || text.includes("助力") || text.includes("invite") || text.includes("boost"));
}

export default function MuseProductDetails({ product }: { product: Product }) {
  const isInviteBoost = isMuseInviteBoostProduct(product);

  if (isInviteBoost) {
    return (
      <div className="mt-6 space-y-4">
        <section className="rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/85 via-white to-sky-50/50 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
              <Zap className="h-3 w-3" />
              全自动极速助力
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-blue-700">
              10 亿 Token 额度
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
              免交账号密码
            </span>
          </div>
          <h2 className="mt-3 text-base font-bold text-slate-900 sm:text-lg">
            Muse 邀请码自动助力 · 10 亿 Token 极速到账
          </h2>
          <p className="mt-1.5 text-xs leading-6 text-slate-600 sm:text-sm">
            只需在右侧下单表单的「联系邮箱」下方填入您自己的 <strong>6 位 Muse 邀请码</strong>，支付完成后系统即自动为您提交助力，全程无需提供账号或密码，安全零风险，助力完成即可获赠 10 亿 Token。
          </p>

          <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-blue-100 bg-white/90 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-800">
                <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                <span>10 亿超高 Token</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                助力成功后对应 10 亿 Token 额度直接进入您的 Muse 个人账户。
              </p>
            </div>
            <div className="rounded-xl border border-blue-100 bg-white/90 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-800">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span>仅需邀请码更安全</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                无需共享登录密码或 Cookie，不触碰您的账号隐私与历史会话。
              </p>
            </div>
            <div className="rounded-xl border border-blue-100 bg-white/90 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-800">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                <span>进度实时可查</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                下单自动核验 6 位邀请码并进入助力队列，可在「我的订单」实时追踪执行状态。
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-rose-200/90 bg-gradient-to-br from-rose-50/90 via-white to-amber-50/45 p-4 sm:p-5">
          <div className="rounded-xl border border-rose-200 bg-rose-50/90 px-3.5 py-2.5 text-xs leading-6 text-rose-900 sm:text-sm">
            <span className="font-bold">🚨【重要声明】：</span>
            <span>卡密发出去不是产品本身问题，概不退换！</span>
          </div>

          <div className="mt-3 rounded-xl border border-blue-200/80 bg-blue-50/60 px-3.5 py-3 text-xs leading-6 text-slate-800 sm:text-sm">
            <div className="font-bold text-blue-900">【重要提醒】</div>
            <p className="mt-1">
              10亿一单，老号上限30单(310亿)、新注册号仅3单(40亿)即满！请打开官方全自动兑换网址：
              <a
                href="https://xingxuan.si/muse"
                target="_blank"
                rel="noopener noreferrer"
                className="mx-1 inline-flex items-center gap-1 font-mono font-semibold text-blue-700 underline decoration-blue-400 underline-offset-2 hover:text-blue-900"
              >
                <span>https://xingxuan.si/muse</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
              ，输入您收到的卡密 + 您的 6 位邀请码，系统全自动排队完成充值，支持实时查询进度！
            </p>
          </div>

          <div className="mt-3 rounded-xl border border-amber-200/85 bg-amber-50/75 px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 sm:text-sm">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span>【注意事项】</span>
            </div>
            <ul className="mt-1.5 space-y-1.5 text-xs leading-5 text-amber-950/90 sm:text-sm">
              <li>• 拍前请查看账号剩余可邀请额度，超上限不退；</li>
              <li>• 刷多少亿提前计算好，按单数刷；</li>
              <li>• 只保证代刷数量，不保证封号，风控属于不可抗力，请找官方申诉勿找店家。</li>
            </ul>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CheckCircle2 className="h-4 w-4 text-blue-600" />
            下单与助力流程（3 步完成）
          </h3>
          <ol className="mt-3 space-y-2.5 text-xs leading-6 text-slate-600 sm:text-sm">
            <li className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[11px] font-bold text-blue-700">1</span>
              <span>打开您的 Muse 账户「邀请好友 / 邀请有礼」页面，复制专属 <strong>6 位字母/数字邀请码</strong>。</span>
            </li>
            <li className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[11px] font-bold text-blue-700">2</span>
              <span>在右侧表单填写接收通知的<strong>联系邮箱</strong>，并在下方 6 格输入框填入或直接粘贴您的 6 位邀请码。</span>
            </li>
            <li className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[11px] font-bold text-blue-700">3</span>
              <span>完成支付后系统自动触发助力，您可在「我的订单 / 订单查询」页实时查看助力执行状态与完成进度，刷新 Muse 余额即可看到到账 Token。</span>
            </li>
          </ol>
        </section>

        <section className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-bold text-amber-900 sm:text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            重要注意事项
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs leading-5 text-amber-950/80">
            <li>• 请务必仔细核对 6 位邀请码（区分字符准确无误），因填写错误邀请码导致的助力偏差无法撤销或补发。</li>
            <li>• 请先确认您的 Muse 账号当前仍可接收邀请助力且未超出平台单账号助力上限。</li>
            <li>• 如遇高峰期队列排队或助力异常，请携带订单号联系右下角在线客服核实处理。</li>
          </ul>
        </section>
      </div>
    );
  }

  // Muse 成品号（自动适配 310亿 Token / 10亿 Token · 质保首次登录）
  const productIdentity = `${product.name ?? ""} ${product.slug ?? ""}`.toLowerCase();
  const is31Billion = productIdentity.includes("310") || productIdentity.includes("31b");
  const tokenLabel = is31Billion ? "310 亿 Token" : "10 亿 Token";
  const tokenBadgeLabel = is31Billion ? "310 亿超高 Token 成品号" : "10 亿 Token 成品号";

  return (
    <div className="mt-6 space-y-4">
      <section className="rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/85 via-white to-indigo-50/50 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
            <Sparkles className="h-3 w-3" />
            {tokenBadgeLabel}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
            <ShieldCheck className="h-3 w-3" />
            质保首次登录
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-blue-700">
            独立账号 · 自动秒发
          </span>
        </div>
        <h2 className="mt-3 text-base font-bold text-slate-900 sm:text-lg">
          Muse 成品号丨{tokenLabel}丨质保首次登录
        </h2>
        <p className="mt-1.5 text-xs leading-6 text-slate-600 sm:text-sm">
          精选已预置 <strong>{tokenLabel}</strong> 额度的 Muse 独享成品账号，下单完成即自动交付完整登录凭证，到手即可登录使用，省去自行注册与漫长攒额度流程。
        </p>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl border border-blue-100 bg-white/90 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-800">
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              <span>{tokenLabel}海量额度</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              {is31Billion
                ? "账号自带 310 亿旗舰级 Token 额度，专为重度高频对话、长文本与深度创作打造。"
                : "账号自带 10 亿 Token 额度，满足日常高频对话、长文本与多场景创作需求。"}
            </p>
          </div>
          <div className="rounded-xl border border-blue-100 bg-white/90 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-800">
              <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
              <span>独享纯净账号</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              一单一号绝不复用，交付后账号归属您独享，支持登录后自行修改密码。
            </p>
          </div>
          <div className="rounded-xl border border-blue-100 bg-white/90 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-800">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>首登质保无忧</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              质保首次正常登录及 {tokenLabel} 初始额度核验，首登异常包换。
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <HelpCircle className="h-4 w-4 text-blue-600" />
          交付内容与使用建议
        </h3>
        <ol className="mt-3 space-y-2 text-xs leading-6 text-slate-600 sm:text-sm">
          <li>1. 付款成功后，账号登录凭证将同步展示在「我的订单 / 订单查询」页并发送至您填写的联系邮箱。</li>
          <li>2. 请在收到账号后 <strong>1 小时内</strong> 完成首次登录，核对账号内 {tokenLabel} 额度无误。</li>
          <li>3. 首次登录确认正常后，建议及时修改登录密码并绑定您个人安全信息，妥善保管账号。</li>
        </ol>
      </section>

      <section className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-4">
        <h3 className="flex items-center gap-1.5 text-xs font-bold text-amber-900 sm:text-sm">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          质保说明（购买前请知悉）
        </h3>
        <ul className="mt-2 space-y-1.5 text-xs leading-5 text-amber-950/80">
          <li>• 本商品承诺 <strong>质保首次登录（1 小时内首登核验）</strong>：首登遇到密码错误、账号封禁或额度不符，请保留截图并携带订单号联系客服补换。</li>
          <li>• 虚拟数字账号一经首次登录成功或密码已修改，不支持无理由退换；请勿使用违规脚本或高风险 IP 触发风控。</li>
        </ul>
      </section>
    </div>
  );
}
