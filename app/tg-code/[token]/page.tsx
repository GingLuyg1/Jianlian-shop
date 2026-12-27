import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert, ArrowLeft } from "lucide-react";

import { TgCodeClient } from "@/components/tg-code/TgCodeClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Telegram 安全接码工作台 · Jianlian",
  description: "Jianlian 官方白标加密中转接码页面，支持实时刷新、自动轮询与一键复制。",
  robots: {
    index: false,
    follow: false,
  },
};

const PUBLIC_TOKEN_PATTERN = /^[a-f0-9]{24,64}$/i;

type PageProps = {
  params: Promise<{
    token: string;
  }>;
};

export default async function TgCodePage({ params }: PageProps) {
  const { token: rawToken } = await params;
  const token = String(rawToken ?? "").trim();

  if (!PUBLIC_TOKEN_PATTERN.test(token)) {
    return (
      <main className="min-h-screen bg-[#FBF7F2] text-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-amber-200/70 bg-[#FFFDF9]/95 p-8 shadow-[0_20px_50px_-20px_rgba(120,76,28,0.18)] text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200/70">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">接码链接无效</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            该接码凭证格式不正确或地址被截断，请返回您的订单详情页重新复制完整链接。
          </p>
          <div className="pt-2">
            <Link
              href="/orders"
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-700 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              返回订单查询
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return <TgCodeClient token={token} />;
}
