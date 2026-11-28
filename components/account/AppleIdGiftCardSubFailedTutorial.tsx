"use client";

import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  HelpCircle,
  MessageSquareText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wallet,
  XCircle,
} from "lucide-react";

import TutorialImage from "./TutorialImage";
import tutorial from "./TutorialsGlass.module.css";

const ENGLISH_SUPPORT_TEMPLATE =
  'Hi, I topped up my Apple ID with a gift card, but when I try to make a purchase, it shows "Your purchase could not be completed". Could you please help review my account? I believe it may be restricted by the system.';

const FAQ_ITEMS: Array<{ q: string; a: string }> = [
  {
    q: "更换另一部 iPhone / iPad 登录同一个 Apple ID，能直接绕过失败提示吗？",
    a: "通常不能。这类购买限制绑定在 Apple ID 账户的风控状态上，而不是单一设备的故障；在未完成苹果人工复核解限前，换设备直接支付仍会触发同样的拦截提示。",
  },
  {
    q: "需要把 Apple ID 切换国家/地区来解决吗？",
    a: "不需要，而且系统本身也不允许在账户留有未消费礼品卡余额的情况下更换国家/地区。保持原归属地并直接联系该地区对应的苹果官方客服即可。",
  },
  {
    q: "账号里已经充入的礼品卡余额会不会丢失或作废？",
    a: "不会。触发风控仅临时暂停该账号的支付通道，已兑换入账的礼品卡余额会一直安全保留在 Apple ID 账户中，等官方后台解除限制后即可照常抵扣订阅或购买 App。",
  },
  {
    q: "重新注册一个全新的 Apple ID 重新买卡充值，会不会比找客服更快？",
    a: "不建议这样做。新注册账号本身信用沉淀更低，当天刚注册就充值礼品卡并立刻发起订阅，更容易再次触发相同的自动风控；直接解锁当前已有余额的账号是最省心、成本最低的方案。",
  },
  {
    q: "联系客服提交升级处理后，大概要等多久才能恢复订阅？",
    a: "多数账号在提交审核后的 24～48 小时内即可恢复正常扣款，部分案例客服会提示最长等待 72 小时。请务必在等待期间克制手痒，不要反复点击购买或试付，以免重新触发安全策略延长解锁周期。",
  },
  {
    q: "如果等待满 48～72 小时后，原设备依然提示无法完成购买怎么办？",
    a: "在确认已超过客服告知的解限时间后，可先退出当前设备的媒体与购买项目重新登录，或更换另一台干净网络环境下的苹果设备登录该 Apple ID 尝试发起一次购买；若依旧受限，凭上次的 Case Number 再次接入 Live Chat 追问进度即可。",
  },
  {
    q: "第一次接入的在线客服只回复了标准套话、没有帮我提交解限怎么办？",
    a: "不同班次客服的受理尺度略有差异。礼貌结束当前对话后，重新走一遍 Live Chat 通道换一位英文客服接入，清晰说明「使用正规礼品卡充值余额但被系统误限制购买，请协助复核账户状态（review my account）」即可。",
  },
];

function AppleLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-semibold text-sky-800 underline decoration-sky-300 underline-offset-4 hover:text-sky-950 hover:decoration-sky-600"
    >
      <span>{children}</span>
      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    </a>
  );
}

function SectionHeading({ number, id, children }: { number: string; id: string; children: ReactNode }) {
  return (
    <h2 id={id} tabIndex={-1} className="flex scroll-mt-36 items-center gap-3 text-lg font-semibold text-slate-900">
      <span className={`${tutorial.appleBadge} h-9 w-9`}>{number}</span>
      <span>{children}</span>
    </h2>
  );
}

function StepCard({
  number,
  title,
  children,
  image,
}: {
  number: number;
  title: string;
  children: ReactNode;
  image?: ReactNode;
}) {
  return (
    <li className="min-w-0 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className={`${tutorial.appleBadge} h-7 w-7 shrink-0`}>{number}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <div className="mt-2 space-y-2 text-sm leading-7 text-slate-600">{children}</div>
        </div>
      </div>
      {image ? <div className="mt-4">{image}</div> : null}
    </li>
  );
}

export default function AppleIdGiftCardSubFailedTutorial({
  onSwitchToUsage,
  onSwitchToVerifyFailed,
}: {
  onSwitchToUsage?: () => void;
  onSwitchToVerifyFailed?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(ENGLISH_SUPPORT_TEMPLATE);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = ENGLISH_SUPPORT_TEMPLATE;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2400);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  return (
    <div className={`${tutorial.appleArticle} space-y-6`} data-testid="apple-giftcard-sub-failed-tutorial">
      {/* 顶部导览卡 */}
      <section className={tutorial.guideHero}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200/80 bg-white/90 px-3 py-1 text-xs font-semibold text-primary">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>外区 Apple ID 充值订阅排障指南</span>
          </span>
          <span className="inline-flex items-center rounded-full border border-emerald-200/80 bg-emerald-50/90 px-2.5 py-1 text-xs font-medium text-emerald-700">
            余额安全 · 官方渠道解锁
          </span>
        </div>

        <h2 className="mt-3 text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
          Apple ID 礼品卡充值后订阅失败（你的购买无法完成）完整解决攻略
        </h2>
        <p className="mt-2 text-sm leading-7 text-slate-600">
          使用外区 Apple ID 兑换礼品卡并订阅 ChatGPT Plus、Claude、Telegram、YouTube、X 等海外服务时，不少用户会在付款弹窗阶段遇到{" "}
          <strong className="font-semibold text-slate-900">「你的购买无法完成 / Your Purchase Could Not Be Completed」</strong>
          。先放心：这不是封号，也不是礼品卡作废，只要按本文 6 步联系苹果官方英文在线客服核验账户，即可稳妥恢复购买。
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-emerald-200/75 bg-white/90 p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
              <Wallet className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>账号与余额均安全</span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">
              属于苹果支付风控临时拦截，礼品卡余额仍在账户中，不会凭空扣损或清零。
            </p>
          </div>
          <div className="rounded-xl border border-sky-200/75 bg-white/90 p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-900">
              <MessageSquareText className="h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
              <span>唯一有效路径</span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">
              直接通过 Apple 官方支持页的英文 <strong>Live Chat</strong> 人工核验并提交后台解限。
            </p>
          </div>
          <div className="rounded-xl border border-orange-200/75 bg-white/90 p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
              <Clock className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>恢复周期参考</span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">
              客服核验登记后通常 24～48 小时恢复（部分工单 72 小时），期间切勿反复试付。
            </p>
          </div>
        </div>
      </section>

      {/* 01. 报错现象与风控原因 */}
      <section aria-labelledby="apple-gc-causes" className={`${tutorial.appleCard} p-5 sm:p-6`}>
        <SectionHeading number="01" id="apple-gc-causes">
          为什么会出现「你的购买无法完成」？
        </SectionHeading>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          当你明明在 App Store 账号里充入了充足的礼品卡余额，却在点击开通会员或内购时弹出下方提示（中文显示{" "}
          <strong className="font-semibold text-slate-900">「你的购买无法完成，如需帮助，请联系 iTunes 支持」</strong>
          ，英文显示{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-800">
            Your Purchase Could Not Be Completed
          </code>
          ），本质上是触发了苹果支付系统的自动化反欺诈风控。
        </p>

        <div className="mt-4">
          <TutorialImage
            src="/assets/tutorials/apple-id/apple-giftcard-01-error.png"
            caption="典型报错示例：使用外区 Apple ID 余额订阅 ChatGPT Plus 等应用时提示「你的购买无法完成」"
            width={1566}
            height={1079}
          />
        </div>

        <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
          <article className="rounded-xl border border-orange-100 bg-orange-50/45 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ShieldAlert className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>1. 新号刚激活就立刻充值消费</span>
            </div>
            <p className="mt-1.5 text-xs leading-6 text-slate-600">
              刚注册或刚拿到手的外区账号几乎没有历史活跃记录，如果当天兑换大额礼品卡并马上订阅会员，风控模型会优先拦截等待人工复核。
            </p>
          </article>

          <article className="rounded-xl border border-amber-100 bg-amber-50/45 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Wallet className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>2. 仅使用礼品卡余额（无绑卡）</span>
            </div>
            <p className="mt-1.5 text-xs leading-6 text-slate-600">
              付款方式为「无」、完全依赖预付礼品卡余额购买自动续订类服务（如 AI 会员），是苹果风控重点核查的高敏场景之一。
            </p>
          </article>

          <article className="rounded-xl border border-sky-100 bg-sky-50/45 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Globe className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
              <span>3. 网络 IP、设备与账号地区不一致</span>
            </div>
            <p className="mt-1.5 text-xs leading-6 text-slate-600">
              账号归属美区或土区，但操作时代理节点频繁跨国切换，或设备近期登录过多个外区账号，都会提高异常交易判定概率。
            </p>
          </article>

          <article className="rounded-xl border border-rose-100 bg-rose-50/45 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span>4. 报错后连续反复点击重试</span>
            </div>
            <p className="mt-1.5 text-xs leading-6 text-slate-600">
              第一次弹窗后如果没有停手，而是在几分钟内多次重复点击订阅，系统会将临时风控升级为持续锁定，必须人工介入才能解除。
            </p>
          </article>
        </div>

        <div className="mt-4 rounded-xl border border-emerald-200/80 bg-emerald-50/65 p-4 text-sm leading-7 text-emerald-950">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-1 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <div>
              <strong>先定心：</strong>
              该提示既<strong>不是礼品卡有假</strong>，也<strong>不是目标 App 故障</strong>，更<strong>不是账号被封禁</strong>——仅仅是购买通道被风控临时冻结，按下方流程解锁后即可正常使用余额。
            </div>
          </div>
        </div>
      </section>

      {/* 02. 解决思路对比 */}
      <section aria-labelledby="apple-gc-strategy" className={`${tutorial.appleCard} p-5 sm:p-6`}>
        <SectionHeading number="02" id="apple-gc-strategy">
          最省心的解决思路：直接联系苹果人工客服
        </SectionHeading>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          遇到购买限制后，很多用户会尝试重启手机、切换 Wi-Fi、卸载重装 App 甚至重新买一张礼品卡，这些操作都无法解除账户级限制。对照下表可以避免走弯路：
        </p>

        <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
          <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-900">
              <XCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span>不建议做的无效尝试</span>
            </div>
            <ul className="mt-2.5 space-y-1.5 text-xs leading-6 text-rose-900/90">
              <li>• 反复点击「订阅 / 购买」碰运气（只会加重风控）</li>
              <li>• 频繁更换设备、重启或重装 App</li>
              <li>• 尝试修改 Apple ID 地区（有余额无法换区）</li>
              <li>• 放弃当前余额重新注册新号再充一次卡</li>
            </ul>
          </div>

          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/55 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>唯一高效解法（实测成功率极高）</span>
            </div>
            <ul className="mt-2.5 space-y-1.5 text-xs leading-6 text-emerald-950/90">
              <li>• 访问苹果官方支持中心，将站点切至账号对应地区与英文界面</li>
              <li>• 登录受限 Apple ID，进入 App Store → 无法购买 → Live Chat</li>
              <li>• 发送简洁英文说明并配合完成账户弹窗验证</li>
              <li>• 等待官方后台 24～72 小时完成策略刷新后重新订阅</li>
            </ul>
          </div>
        </div>
      </section>

      {/* 03. 6 步图文流程 */}
      <section aria-labelledby="apple-gc-steps" className={`${tutorial.appleCard} p-5 sm:p-6`}>
        <SectionHeading number="03" id="apple-gc-steps">
          苹果官方人工客服解锁 6 步完整图文流程
        </SectionHeading>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          整个提单过程在电脑或手机浏览器均可完成，全程约 5～10 分钟。英文沟通只需照搬第 6 步提供的一键复制模板即可，无需担心英语水平。
        </p>

        <ol className="mt-5 space-y-4">
          <StepCard
            number={1}
            title="打开 Apple 官方支持页，并切换至对应地区与 English 语言"
            image={
              <div className="grid gap-4 lg:grid-cols-2">
                <TutorialImage
                  src="/assets/tutorials/apple-id/apple-giftcard-02-us-lang.png"
                  caption="图 1-1 · 进入 Apple 支持页面后，务必在页面底部将语言切换为 English"
                  width={1667}
                  height={937}
                />
                <TutorialImage
                  src="/assets/tutorials/apple-id/apple-giftcard-03-region-switch.png"
                  caption="图 1-2 · 如需切换其他国家/地区，可在 support.apple.com 最底部右下角选择账号归属地"
                  width={1328}
                  height={924}
                />
              </div>
            }
          >
            <p>
              在浏览器打开 Apple 官方支持入口：
              <AppleLink href="https://getsupport.apple.com/solutions">
                https://getsupport.apple.com/solutions
              </AppleLink>
              。若页面默认显示中文，请拉到下方将语言点击切换为 <strong>English</strong>（这一步非常关键，中文通道通常无法受理外区账户的支付解限）。
            </p>
            <p>
              如果你的 Apple ID 属于美区以外的区域（例如港区、日区、土区等），可以先访问{" "}
              <AppleLink href="https://support.apple.com/">https://support.apple.com/</AppleLink>
              ，滚动到网页最底部右下角点击当前地区名称，将其切换为与你账号一致的国家/地区，再保持英文界面操作。
            </p>
          </StepCard>

          <StepCard
            number={2}
            title="登录报错的 Apple ID，并在服务列表中选择「App Store」"
            image={
              <TutorialImage
                src="/assets/tutorials/apple-id/apple-giftcard-04-appstore.png"
                caption="图 2 · 在 Apps & Services 分类下点击 App Store 卡片"
                width={1526}
                height={901}
              />
            }
          >
            <p>
              点击页面右上角蓝色 <strong>Sign in</strong> 按钮，登录出现购买失败的那个 Apple ID。随后在页面下方的{" "}
              <strong>Apps &amp; Services（应用与服务）</strong> 列表中，找到并点击 <strong>App Store</strong>。
            </p>
          </StepCard>

          <StepCard
            number={3}
            title="进入「Subscriptions & Purchases（订阅与购买）」"
            image={
              <TutorialImage
                src="/assets/tutorials/apple-id/apple-giftcard-05-subs-purchases.png"
                caption="图 3 · 在 What's going on? 列表中选择 Subscriptions & Purchases"
                width={1395}
                height={918}
              />
            }
          >
            <p>
              在 App Store 支持页面的 <strong>What&apos;s going on?</strong> 选项组中，点击左上角的{" "}
              <strong>Subscriptions &amp; Purchases</strong>。
            </p>
          </StepCard>

          <StepCard
            number={4}
            title="选择具体主题「Unable to purchase（无法购买）」"
            image={
              <TutorialImage
                src="/assets/tutorials/apple-id/apple-giftcard-06-unable-purchase.png"
                caption="图 4 · 在 Choose a topic 中点选 Unable to purchase 并点击 Continue 继续"
                width={1190}
                height={893}
              />
            }
          >
            <p>
              展开 <strong>Choose a topic</strong> 菜单后，点击 <strong>Unable to purchase</strong>，随后点击页面下方的{" "}
              <strong>Continue</strong> 按钮进入下一步。（不同地区页面措辞可能略有细微差别，选择含义最接近购买或订阅失败的选项即可。）
            </p>
          </StepCard>

          <StepCard
            number={5}
            title="拉至页面底部点击「Get more help」，选择「Live Chat」"
            image={
              <div className="grid gap-4 lg:grid-cols-2">
                <TutorialImage
                  src="/assets/tutorials/apple-id/apple-giftcard-07-get-more-help.png"
                  caption="图 5-1 · 跳过上方自助文章，滚动到左下角点击 Get more help"
                  width={1510}
                  height={893}
                />
                <TutorialImage
                  src="/assets/tutorials/apple-id/apple-giftcard-08-live-chat.png"
                  caption="图 5-2 · 在弹出的 Contact Options 窗口中点击 Live Chat（在线聊天）"
                  width={1261}
                  height={685}
                />
              </div>
            }
          >
            <p>
              系统默认会先展示「Add or Edit Payment Method」和若干常见文章，直接忽略并向下滚动到左下角，点击{" "}
              <strong>Get more help</strong>。在弹出的 <strong>Contact Options</strong> 弹窗中点击{" "}
              <strong>Live Chat</strong>，即可进入实时文字客服渠道。
            </p>
          </StepCard>

          <StepCard
            number={6}
            title="填写联系信息、粘贴英文说明并与客服完成核验"
            image={
              <div className="space-y-4">
                <TutorialImage
                  src="/assets/tutorials/apple-id/apple-giftcard-09-contact-form.png"
                  caption="图 6-1 · Optional 选填项留空即可，在底部 Additional Details 填入英文问题描述"
                  width={499}
                  height={394}
                />
                <div className="grid gap-4 lg:grid-cols-2">
                  <TutorialImage
                    src="/assets/tutorials/apple-id/apple-giftcard-10-chat-1.png"
                    caption="图 6-2 · 接入人工客服后按提示提供报错的 Apple ID 邮箱并发送英文说明"
                    width={870}
                    height={835}
                  />
                  <TutorialImage
                    src="/assets/tutorials/apple-id/apple-giftcard-11-chat-2.png"
                    caption="图 6-3 · 同意设备端验证弹窗后，客服提交后台解限工单并提示等待周期与注意事项"
                    width={870}
                    height={835}
                  />
                </div>
              </div>
            }
          >
            <p>
              在聊天前的联系表单中，<code>First Name</code>、<code>Last Name</code> 与 <code>Email</code> 按报错的 Apple ID 账户信息如实填写；标有{" "}
              <code>(Optional)</code> 的 <code>Item title</code> 和 <code>Order number</code> 可直接留空，最后在{" "}
              <strong>Additional Details</strong> 栏粘贴下方英文话术提交即可：
            </p>

            {/* 可一键复制的英文沟通模板 */}
            <div className="mt-3 rounded-xl border border-orange-200/85 bg-white p-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">英文客服沟通模板（建议直接复制使用）</span>
                <button
                  type="button"
                  onClick={handleCopyTemplate}
                  data-testid="copy-apple-support-template"
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                    copied
                      ? "bg-emerald-600 text-white"
                      : "bg-orange-50 text-primary border border-orange-200/90 hover:bg-orange-100"
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>已复制到剪贴板</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>一键复制英文话术</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="mt-2.5 overflow-x-auto whitespace-pre-wrap rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-3 font-mono text-xs leading-6 text-slate-800">
                {ENGLISH_SUPPORT_TEMPLATE}
              </pre>
              <p className="mt-2 text-xs leading-5 text-slate-500">
                中文参考：您好，我使用礼品卡为我的 Apple ID 充值了余额，但在尝试购买/订阅时提示「Your purchase could not be completed」。麻烦帮我复核一下账户状态，我怀疑账户被系统临时限制了购买。
              </p>
            </div>

            <div className="mt-3 rounded-xl border border-sky-200/80 bg-sky-50/70 p-3.5 text-xs leading-6 text-slate-700">
              <strong className="text-slate-900">与人工顾问沟通小贴士：</strong>
              接入后客服通常会请您确认 <strong>iCloud / Apple ID 邮箱</strong>，并向您的苹果设备或受信任号码推送一次身份验证弹窗（提示{" "}
              <code>please accept the pop up notification</code>）。点击允许确认后回复 <code>done</code>{" "}
              即可；若客服确认已为您提交后台解限升级（Escalation），请留意记录对话顶部的 <strong>Case Number</strong> 并耐心等待 24～72 小时。
            </div>
          </StepCard>
        </ol>
      </section>

      {/* 04. 为什么人工客服才能解锁 */}
      <section aria-labelledby="apple-gc-why" className={`${tutorial.appleCard} p-5 sm:p-6`}>
        <SectionHeading number="04" id="apple-gc-why">
          底层原理：为什么人工客服审核后就能恢复？
        </SectionHeading>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          苹果针对预付礼品卡交易有一套高度自动化的风控网关。当新号充值、异地节点或高频订阅触发阈值时，系统会出于防盗刷保护自动挂起该账户的消费权限，且不向普通用户提供自助解封开关。
        </p>
        <p className="mt-2 text-sm leading-7 text-slate-600">
          通过 Live Chat 接入人工顾问后，客服会结合您的身份弹窗校验与后台日志核查三件事：
          <strong className="font-semibold text-slate-900">① 确认账户由持有人本人操作</strong>、
          <strong className="font-semibold text-slate-900">② 确认礼品卡余额正常入账</strong>、
          <strong className="font-semibold text-slate-900">③ 排除黑卡或异常盗刷特征</strong>
          。核实无误后，顾问会向后台系统发起账户状态刷新工单，策略同步完成后购买通道便会自动放行。
        </p>
      </section>

      {/* 05. 7 条高频 FAQ 与总结 */}
      <section aria-labelledby="apple-gc-faq" className={`${tutorial.appleCard} p-5 sm:p-6`}>
        <SectionHeading number="05" id="apple-gc-faq">
          常见问题解答（FAQ）与避坑总结
        </SectionHeading>
        <div className={`${tutorial.guideFaq} mt-4 space-y-3`}>
          {FAQ_ITEMS.map((item, idx) => (
            <details key={item.q} open={idx === 0}>
              <summary className="text-sm">
                <span className={tutorial.questionBadge}>Q{idx + 1}</span>
                <span className="flex-1">{item.q}</span>
              </summary>
              <p className="text-sm leading-7 text-slate-600">
                <span className={tutorial.answerBadge}>A</span>
                <span className="flex-1">{item.a}</span>
              </p>
            </details>
          ))}
        </div>

        <div className="mt-5 rounded-xl border border-orange-200/80 bg-orange-50/55 p-4 text-sm leading-7 text-slate-700">
          <div className="flex items-start gap-2.5">
            <HelpCircle className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="space-y-1.5">
              <p className="font-semibold text-slate-900">三句话总结最稳操作法</p>
              <p className="text-xs leading-6 text-slate-600">
                1. 碰到「你的购买无法完成」立刻停手，不要连点重试，余额不会丢；2. 直接进苹果官方支持切对应地区 + English，找 Live Chat 发送模板并完成弹窗验证；3. 等满客服告知的 24～72 小时再重新订阅，期间切勿试付。
              </p>
              {(onSwitchToUsage || onSwitchToVerifyFailed) ? (
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                  {onSwitchToUsage ? (
                    <button
                      type="button"
                      onClick={onSwitchToUsage}
                      className="font-semibold text-primary underline underline-offset-4 hover:text-orange-700"
                    >
                      查看「Apple ID 使用与改密指南」→
                    </button>
                  ) : null}
                  {onSwitchToVerifyFailed ? (
                    <button
                      type="button"
                      onClick={onSwitchToVerifyFailed}
                      className="font-semibold text-sky-700 underline underline-offset-4 hover:text-sky-900"
                    >
                      遇到登录验证失败？查看 2FA 解决教程 →
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
