/**
 * Lazy-loaded English dictionary for SIM tutorial pages:
 * Giffgaff Keep-Alive Helper, Giffgaff Activation & eSIM, Haha SIM (haha TRAVEL),
 * New Zealand One NZ (Usage/Binding & FAQ), and Japan Rakuten Mobile.
 * Loaded dynamically only when storefront locale === "en" (0 kB overhead for zh-CN).
 */
export const TUTORIAL_BODY_SIM_EN_MAP: Record<string, string> = {
  // === GiffgaffTutorial.tsx (Keep-Alive Helper) ===
  "准备好 SIM": "Prepare Your SIM",
  "插入 Giffgaff SIM，确认号码仍有效、账户有余额。先在 Wi-Fi 下查看当前漫游资费与教程。":
    "Insert your Giffgaff SIM and confirm that your number is active and has credit. Review the current roaming rates and guide over Wi-Fi first.",
  "只用这张卡联网": "Use Only This SIM for Data",
  "关闭 Wi-Fi，将 Giffgaff 设为移动数据卡；需要时开启数据漫游，并暂停其他应用的后台流量。":
    "Turn off Wi-Fi, set Giffgaff as your mobile data SIM, enable Data Roaming if required, and pause background data for other apps.",
  "打开保号助手": "Open Keep-Alive Helper",
  "用手机浏览器打开助手，点击一次「开始保号」，等待下载完成。请勿因账单延迟而连续点击。":
    "Open the helper in your mobile browser, tap \"Start Keep-Alive\" once, and wait for the download to finish. Do not tap repeatedly due to billing delays.",
  "关闭数据并核对": "Turn Off Data & Verify",
  "立即关闭移动数据，再到 Giffgaff App 或账户核对使用记录；当地支持时也可拨打 *100# 查询余额。":
    "Turn off mobile data right away, then check your usage history in the Giffgaff app or account. Where supported locally, you can also dial *100# to check your balance.",
  "Wi-Fi 能测试吗？": "Can I test it over Wi-Fi?",
  "可以测试网页能否打开，但 Wi-Fi 流量不算 Giffgaff SIM 的移动数据使用。":
    "You can test whether the webpage opens, but Wi-Fi traffic does not count as Giffgaff SIM mobile data usage.",
  "为什么要限制其他应用联网？": "Why should I restrict data for other apps?",
  "消息同步、更新和云备份可能产生额外流量。iOS 系统服务也无法保证完全停止联网。":
    "Message syncing, app updates, and cloud backups can consume extra data. Even iOS system services cannot be guaranteed to stay completely offline.",
  "网页显示成功就算保号吗？": "Does a success message on the webpage guarantee keep-alive?",
  "网页只确认本次下载完成；号码是否保持活跃仍需核对运营商记录。余额可能不会即时更新。":
    "The webpage only confirms the download finished; you must still verify carrier records to confirm activity. Your balance may not update immediately.",
  "多久操作一次？": "How often should I do this?",
  "Giffgaff 可能停用连续 6 个月没有符合条件活动的号码。请自行提前提醒，避免压到最后一天。":
    "Giffgaff may deactivate numbers with no qualifying activity for 6 consecutive months. Set your own reminder in advance instead of waiting until the last day.",
  "Giffgaff 保号助手教程": "Giffgaff Keep-Alive Helper Guide",
  "Giffgaff 在线保号助手": "Giffgaff Online Keep-Alive Helper",
  "用 Giffgaff SIM 的移动数据完成一次真实联网。助手标称下载约 120 KB；实际流量和扣费还会受网页、系统后台及运营商计费方式影响，用于维持连续 6 个月活跃保号。":
    "Trigger a real mobile data connection using your Giffgaff SIM. The helper downloads a nominal ~120 KB file; actual data usage and charges also depend on webpage overhead, background services, and carrier billing. Helps maintain qualifying activity within each 6-month window.",
  "按顺序操作": "Follow These Steps in Order",
  "流量、费用与保号时间": "Data, Cost & Keep-Alive Window",
  "约 120 KB": "Approx. 120 KB",
  "这是助手文件的标称大小，不等于手机全部计费流量。":
    "This is the nominal size of the helper file, not necessarily the total billed traffic from your phone.",
  "费用看账单": "Check Your Statement for Cost",
  "中国漫游当前标价 20p/MB。仅按文件估算约 2.46 便士，实际费用可能不同。":
    "China roaming is currently listed at 20p/MB. Based on file size alone, that is roughly 2.46p, though actual charges may vary.",
  "提前核对活跃状态": "Check Activity Ahead of Time",
  "连续 6 个月没有符合条件的使用，号码可能被停用。":
    "Numbers with no qualifying usage for 6 consecutive months may be deactivated.",
  "使用提醒": "Important Reminder",
  "这是第三方工具，不是 Giffgaff 官方服务。不要输入账号密码、验证码或卡密；不要将网页提示当作运营商保号确认。使用前请核对当前资费。":
    "This is a third-party tool, not an official Giffgaff service. Never enter your password, verification codes, or voucher PINs, and do not treat webpage messages as carrier confirmation. Check current rates before use.",
  "官方漫游资费": "Official Roaming Rates",
  "官方号码活跃说明": "Official Number Activity Policy",

  // === GiffgaffActivationTutorial.tsx (Activation, Usage & eSIM) ===
  "输入激活码": "Enter the Activation Code",
  "先准备一张未激活的 Giffgaff 实体卡，可以联系客服购买。打开官方激活页，按卡片上印制的激活码填写并点击 Activate your SIM；不同卡片可能显示 6 位或 13 位。":
    "Prepare an unactivated Giffgaff physical SIM (contact support if you need one). Open the official activation page, enter the code printed on the card, and click Activate your SIM (codes may be 6 or 13 digits depending on the card).",
  "找到卡片激活码，打开激活入口": "Locate the SIM activation code and open the activation page",
  "验证邮箱": "Verify Your Email",
  "填写自己长期使用的邮箱，点击 Next，输入收到的验证码，再创建账户密码。":
    "Enter an email address you use long-term, click Next, enter the verification code you receive, and then create an account password.",
  "填写邮箱并接收验证码": "Enter your email and receive the verification code",
  "确认邮箱验证码": "Confirm Email Verification Code",
  "按页面提示完成邮箱验证；验证码只填写在 Giffgaff 官方页面，不要发送给客服或其他人。":
    "Follow the on-screen prompts to complete email verification. Only enter verification codes on official Giffgaff pages—never share them with support or anyone else.",
  "创建账户密码": "Create an Account Password",
  "设置仅用于 Giffgaff 的账户密码，完成后保存好登录信息。":
    "Set a unique password exclusively for Giffgaff and save your login details securely.",
  "继续账户设置": "Continue Account Setup",
  "核对账户资料和服务条款，按页面提示继续激活流程。":
    "Review your account details and terms of service, then follow the prompts to continue activation.",
  "选择方案": "Choose a Plan",
  "按实际需要选择 Pay as you go 或其他可用方案，核对页面实时金额和适用地区。":
    "Select Pay as you go or another available plan based on your needs, and verify the live pricing and coverage shown on the page.",
  "选择按量付费方案": "Select the Pay as you go plan",
  "选择充值或兑换充值券": "Top Up or Redeem a Voucher",
  "需要充值时使用官方充值入口；使用充值券时在兑换入口填写，提交前确认金额和有效期。":
    "Use the official top-up portal to add credit, or enter your voucher code on the redemption screen. Confirm the amount and validity before submitting.",
  "填写资料并核对订单": "Enter Details & Review Order",
  "填写本人真实资料，核对支付信息、条款和账户归属后再提交。":
    "Enter your accurate personal information and review the payment details, terms, and account ownership before submitting.",
  "填写本人资料并核对订单": "Fill in your personal details and review the order",
  "确认付款信息": "Confirm Payment Details",
  "确认付款金额和方案后完成付款。付款页面可能因地区、方案和时间变化，请以当前页面为准。":
    "Confirm the payment amount and selected plan, then complete checkout. Payment screens may vary by region, plan, and time—always follow what is shown live.",
  "查看英国号码": "View Your UK Number",
  "激活页会分配英国号码。回到账户首页或号码页面核对号码、余额和套餐状态。":
    "A UK mobile number will be assigned on the activation page. Return to your account dashboard or number page to check your number, balance, and plan status.",
  "查看分配的英国号码": "Check your assigned UK mobile number",
  "插卡并核对激活状态": "Insert SIM & Check Activation Status",
  "将卡插入没有运营商锁的手机，按需开启数据漫游，等待信号和激活通知。不要反复提交替换或激活请求。":
    "Insert the SIM into a carrier-unlocked phone, enable Data Roaming if needed, and wait for signal and activation notices. Do not submit duplicate SIM swap or activation requests.",
  "回到账户核对激活状态": "Return to your account to verify activation status",
  "Giffgaff 实体卡激活与使用教程": "Giffgaff Physical SIM Activation & Usage Guide",
  "先在官网激活卡片并绑定充值，再插卡等待网络连接（页面按钮和资费以 Giffgaff 官方当前显示为准）。":
    "Activate your SIM and add credit on the official website first, then insert the card and wait for network connection (buttons and rates are subject to Giffgaff's live pages).",
  "打开 Giffgaff 官方激活页": "Open Official Giffgaff Activation Page",
  "激活实体卡": "Activate Your Physical SIM",
  "激活图解": "Activation Guide",
  "二、资费": "2. Rates & Pricing",
  "短信、通话、移动数据和套餐价格会随地区与方案变化。使用前在":
    "SMS, call, mobile data, and plan rates vary by region and plan. Check the",
  "核对；账户中的余额、套餐和有效期以官方页面为准。":
    "before use; your account balance, plan, and validity are governed by the official page.",
  "三、保号": "3. Keeping Your Number Active",
  "号码需要保持符合运营商要求的活动记录。可通过短信、通话、移动数据或充值等方式维持活跃；完成后到":
    "Your number must maintain qualifying carrier activity. Stay active via SMS, calls, mobile data, or top-ups, then verify in your",
  "使用记录": "Usage Statement",
  "核对，避免只凭网页提示判断。": "instead of relying solely on webpage notices.",
  "建议提前安排一次符合条件的使用，具体停用规则以官方账户页面和帮助中心为准。":
    "Schedule a qualifying activity ahead of time; refer to your official account page and Help Center for exact deactivation rules.",
  "四、发短信、打电话格式": "4. SMS & Calling Format",
  "国际号码通常使用「+国家代码 + 号码」。例如英国号码可写为":
    "International numbers typically use \"+country code + number\". For example, a UK number is written as",
  "；实际短信和通话资费按漫游地区计费。":
    "; actual SMS and call charges depend on your roaming region.",
  "拨号键长按 0 通常可输入「+」。若通话提示受到限制，可检查网络选择、漫游状态和国际拨号格式。":
    "Press and hold 0 on the dial pad to enter \"+\". If calls show as restricted, check your network selection, roaming status, and international dialing format.",
  "五、查询本机号码": "5. Checking Your Phone Number",
  "可在": "You can check on the",
  "Giffgaff 官网": "Giffgaff Website",
  "或 App 查询号码、余额和套餐。部分教程介绍将短信":
    "or App to view your number, balance, and plan. Some guides mention texting",
  "发往": "to",
  "查询本机号码，操作前请确认短信费用。":
    "to retrieve your phone number—confirm SMS charges before sending.",
  "查询后将号码保存到手机联系人，避免在切换 SIM 时混淆。":
    "Save your number to your phone contacts afterward to avoid confusion when swapping SIMs.",
  "六、更改邮箱、密码": "6. Changing Email & Password",
  "更改邮箱可进入": "To update your email, go to the",
  "官方邮箱设置": "Official Email Settings",
  "；密码请在官方账户安全设置中修改或使用找回流程。":
    "; change your password in official account security settings or use the recovery flow.",
  "修改资料时不要复用其他网站密码，也不要把验证码发给他人。":
    "Do not reuse passwords from other websites when updating your account, and never share verification codes with anyone.",
  "七、收不到短信": "7. Not Receiving SMS",
  "先确认有信号，能收到官方短信表示号码可以正常使用，例如登录官网时收到验证码短信。":
    "First confirm you have signal. Receiving official texts (such as website login OTPs) confirms that your number works normally.",
  "如果只有注册平台收不到短信，常见原因是当前网络环境或共享出口 IP 质量问题，请更换更干净的网络后重试；仍有问题时联系平台客服或 Giffgaff 官方支持。":
    "If only third-party registration platforms fail to deliver SMS, it is usually caused by your current network or shared exit IP reputation. Switch to a cleaner network and retry; if the issue persists, contact the platform or Giffgaff official support.",
  "八、更换号码": "8. Changing Your Number",
  "如需随机更换号码，可查看": "To switch to a random new number, see the",
  "官方更换号码页面": "Official Number Change Page",
  "。操作前确认页面的次数、时段与生效规则。":
    ". Check the page for change limits, service hours, and activation rules before proceeding.",
  "九、SIM 转 eSIM": "9. Switching from Physical SIM to eSIM",
  "准备": "Prerequisites",
  "支持 eSIM 的手机，例如支持 eSIM 的外版 iPhone。":
    "An eSIM-compatible phone, such as an overseas iPhone model with eSIM support.",
  "安装好": "Install the",
  "，并连接 Wi-Fi。": ", and connect to Wi-Fi.",
  "操作时间：北京时间 12:30 至次日凌晨 4:30。":
    "Available hours: 12:30 PM to 4:30 AM (Beijing Time, UTC+8).",
  "步骤": "Steps",
  "登录 App，进入换卡入口": "Sign In to the App & Open SIM Swap",
  "依次点击 Account → SIM → Replace my SIM → Switch to a new eSIM。":
    "Tap Account → SIM → Replace my SIM → Switch to a new eSIM.",
  "确认切换须知": "Confirm Switch Notice",
  "勾选 I understand and accept this，点击 Start the switch。":
    "Check \"I understand and accept this\" and tap Start the switch.",
  "完成短信验证": "Complete SMS Verification",
  "输入短信验证码，点击 Confirm。": "Enter the SMS verification code and tap Confirm.",
  "再次确认开始切换": "Confirm Again to Start the Switch",
  "安装 eSIM": "Install the eSIM",
  "点击 Install eSIM。在弹出的激活 eSIM 提示中点击「激活」，再点击「继续」。":
    "Tap Install eSIM. In the Activate eSIM popup, tap \"Activate\" and then tap \"Continue\".",
  "完成套餐设置": "Complete Plan Setup",
  "套餐选择「语音和数据」，依次点击「继续」→「完成」→ Close。":
    "Select \"Voice & Data\" for your plan, then tap \"Continue\" → \"Done\" → Close.",
  "启用号码，等待信号": "Enable the Line & Wait for Signal",
  "打开手机「设置 → 蜂窝网络」，在 SIM 卡中打开「启用此号码」。一般 1 小时内激活，最慢可能需要 24 小时。":
    "Open Settings → Cellular, select the SIM, and toggle on \"Turn On This Line\". Activation usually completes within 1 hour, though it can take up to 24 hours.",
  "十、eSIM 转回实体卡": "10. Switching from eSIM Back to Physical SIM",
  "先准备一张未激活的 Giffgaff 实体卡，并确认卡片上的激活码。":
    "Prepare an unactivated Giffgaff physical SIM and check the activation code printed on it.",
  "个人资料和设置": "Profile and Settings",
  "，找到 Replace my SIM，选择 Activate your SIM。":
    ", locate Replace my SIM, and select Activate your SIM.",
  "按卡片实际标注输入激活码，核对替换目标后确认「Yes, I want to replace my SIM」及后续确认提示。":
    "Enter the activation code printed on the card, verify the replacement target, and confirm \"Yes, I want to replace my SIM\" along with any follow-up prompts.",
  "等待官方完成切换，再检查实体卡是否有信号；期间不要反复提交替换请求。":
    "Wait for Giffgaff to complete the swap before checking your physical SIM for signal; do not submit repeated swap requests.",
  "操作界面、处理时间和激活码位数请以":
    "For exact screens, processing times, and activation code length, refer to",
  "Giffgaff 官方帮助": "Giffgaff Official Help",
  "为准。": " as the authoritative source.",
  "十一、Wi-Fi Calling": "11. Wi-Fi Calling",
  "如果设备和套餐支持 Wi-Fi Calling，请先在 Giffgaff 官方帮助中心确认资格、开通条件和所在地区支持情况，再按手机系统中的「电话」或「移动网络」设置开启。":
    "If your device and plan support Wi-Fi Calling, check eligibility, activation requirements, and regional availability in the Giffgaff Help Center first, then enable it under your phone's Phone or Mobile Network settings.",
  "Wi-Fi Calling 的可用性会受设备、账户、网络和地区影响；开启后仍应保留正常的移动网络设置，遇到无法注册时先重启设备并检查系统更新。":
    "Wi-Fi Calling availability depends on your device, account, network, and region. Keep standard mobile network settings enabled after turning it on; if registration fails, restart your phone and check for OS updates.",
  "其他帮助": "Additional Help",
  "官方客服": "Official Support",
  "服务条款": "Terms of Service",
  "eSIM 常见问题": "eSIM FAQ",
  "不要在教程或客服聊天中公开密码、验证码和完整卡号。激活、换卡、充值前请核对官方页面显示的账户与金额。":
    "Never share passwords, verification codes, or full card numbers in tutorials or support chats. Always verify the account and amount on official pages before activating, swapping SIMs, or topping up.",

  // === HahaSimTutorial.tsx (haha TRAVEL SIM) ===
  "插入实体卡": "Insert the Physical SIM",
  "准备一台无运营商锁的手机，将 haha TRAVEL SIM 插入卡槽；双卡手机先选中对应线路。":
    "Use a carrier-unlocked phone and insert the haha TRAVEL SIM into the tray; on dual-SIM devices, select the corresponding line first.",
  "打开数据漫游": "Turn On Data Roaming",
  "需要漫游联网时，进入「设置 → 蜂窝网络 → 对应 SIM → 数据漫游」。先确认当前套餐和所在地区。":
    "When you need roaming data, go to Settings → Cellular → select the SIM → Data Roaming. Confirm your active plan and region first.",
  "等待激活短信": "Wait for the Activation SMS",
  "关闭 Wi-Fi，让卡片连接移动网络。激活短信通常包含号码或后续操作提示；以你收到的真实短信为准。":
    "Turn off Wi-Fi so the SIM connects to the mobile network. The activation SMS usually includes your phone number or next steps—follow the actual SMS you receive.",
  "登录 haha TRAVEL": "Sign In to haha TRAVEL",
  "通过官方渠道安装 App，按提示使用号码及卡背面 ICCID 绑定；不要把 ICCID、密码或短信验证码发给商家。":
    "Install the app from official stores and follow the prompts to link your number and the ICCID printed on the back of the card. Never share your ICCID, password, or SMS codes with merchants.",
  "核对套餐后再付款": "Verify Plan Before Paying",
  "在 App 中选择目的地套餐，确认覆盖地区、有效期及购物车金额，付款后在账户页检查套餐已生效。":
    "Choose your destination plan in the app, verify coverage, validity, and cart total, then check your account page after payment to confirm the plan is active.",
  "开卡余额": "Initial Credit",
  "部分实体卡版本为 HK$50": "HK$50 on select physical SIM editions",
  "日包示例": "Day Pass Example",
  "HK$10 / 天、500 MB 高速流量": "HK$10/day with 500 MB high-speed data",
  "月包示例": "Monthly Pass Example",
  "HK$138 / 30 天、15 GB 高速流量": "HK$138 / 30 days with 15 GB high-speed data",
  "流量包示例": "Data Pack Examples",
  "HK$60 / 5 天 / 5 GB；HK$120 / 10 天 / 10 GB":
    "HK$60 / 5 days / 5 GB; HK$120 / 10 days / 10 GB",
  "套餐与费用": "Plans & Rates",
  "日包、月包、流量包的有效期与高速流量额度可能因版本和目的地变化；请在 haha TRAVEL App 的结算页核对。通话和短信按实际资费计费。":
    "Validity and high-speed data allowances for day passes, monthly passes, and data packs may vary by edition and destination; confirm on the haha TRAVEL app checkout screen. Calls and SMS are billed at standard rates.",
  "激活步骤": "Activation Steps",
  "插卡后没有信号怎么办？": "What if there is no signal after inserting the SIM?",
  "确认卡片已启用、设备无运营商锁，并放在卡槽 1；尝试自动选网、飞行模式或重启。仍无法连接时，按官方 App 指示选择可用网络。":
    "Confirm the SIM is enabled, your device is carrier-unlocked, and the card is in SIM Slot 1. Try automatic network selection, toggling Airplane Mode, or restarting. If it still won't connect, follow the official app to pick an available network.",
  "有信号但无法上网怎么办？": "What if I have signal but cannot access the internet?",
  "核对目的地套餐已生效、数据漫游已开启。官方 FAQ 提供的 APN 是":
    "Verify that your destination plan is active and Data Roaming is turned on. The APN listed in the official FAQ is",
  "；修改前请核对当前卡片说明。": "; check your current SIM card instructions before editing.",
  "为什么收不到短信？": "Why am I not receiving SMS?",
  "先检查信号、号码有效期和账户余额。部分地区或平台还有限制；购买数据包可能产生费用，也不能保证收到特定平台验证码。":
    "First check signal strength, number validity, and account balance. Certain regions or platforms impose restrictions; purchasing a data pack may incur fees and does not guarantee delivery of specific platform OTPs.",
  "有效期与保号": "Validity & Keep-Alive",
  "官方 FAQ 记载：卡片激活后有效期为 365 天；充值 HK$10 或更多可延长 365 天。购买数据套餐本身不等于延长期限，具体以 App 的有效期显示为准。":
    "According to the official FAQ, the SIM is valid for 365 days upon activation, and topping up HK$10 or more extends validity by 365 days. Buying a data pack alone does not automatically extend validity—check the expiry date displayed in the app.",
  "使用香港本地通信服务时需按规定实名；境外使用也应遵守目的地规则。收到登记提示时，只从官方 App 或官方登记页面操作。":
    "Real-name registration is required by law for local Hong Kong telecom services, and overseas use must follow local regulations. If prompted to register, only use the official app or official registration portal.",
  "官方实名登记入口": "Official Real-Name Registration Portal",
  "请在付款前核对套餐、地区和费用；不要将手机号、ICCID 或验证码公开。官方 App 中的实时状态优先于本页示意。":
    "Confirm the plan, region, and price before paying, and never disclose your phone number, ICCID, or verification codes publicly. Live status in the official app takes precedence over examples on this page.",

  // === OneNzTutorial.tsx (New Zealand One NZ) ===
  "平时不打电话、不发短信即完全 0 月租，不用不花钱":
    "Completely NZ$0 monthly fee when you don't make calls or send texts—pay nothing if unused",
  "国内接入移动/联通 5G 漫游，接收海内外平台验证码短信完全免费":
    "Roams on China Mobile / China Unicom 5G in mainland China with 100% free incoming SMS from domestic and overseas platforms",
  "海外原生预付费 SIM 物理卡，即插即用，保障个人隐私安全":
    "Native overseas prepaid physical SIM—plug and play for strong personal privacy",
  "每年 10 NZD 轻松保号": "Easy Annual Keep-Alive at NZ$10",
  "每次充值 10 纽币自动延长 360 天有效期，一年仅需约 40 余元":
    "Each NZ$10 top-up automatically extends validity by 360 days—only about 40+ CNY (~$6 USD) per year",
  "插卡与选网准备": "Insert SIM & Connect to Network",
  "将 One NZ 实体三合一 SIM 卡插入无运营商网络锁的全网通手机卡槽（双卡手机建议插在卡槽 1）。等待手机自动接入中国移动或中国联通漫游网络（状态栏显示 4G 或 5G 信号）。":
    "Insert the 3-in-1 One NZ physical SIM into an unlocked phone (SIM Slot 1 is recommended for dual-SIM devices). Wait for automatic roaming registration on China Mobile or China Unicom (4G or 5G appears in the status bar).",
  "如果等待 1-2 分钟仍无信号，可在手机网络设置中关闭「自动选择」，手动搜索并勾选「中国移动」或「中国联通」，然后开关一次飞行模式。":
    "If no signal appears after 1–2 minutes, turn off Automatic Network Selection in mobile settings, manually select China Mobile or China Unicom, then toggle Airplane Mode off and on.",
  "【极度重要】关闭数据漫游防偷跑": "[Critical] Turn Off Data Roaming to Prevent Charges",
  "插卡后务必第一时间进入手机「设置 → 蜂窝网络/移动网络 → One NZ 蜂窝号码」，确保【数据漫游】开关处于【关闭】状态！":
    "Immediately after inserting the SIM, go to Settings → Cellular / Mobile Network → One NZ line and make sure Data Roaming is switched OFF!",
  "防扣费重点：国际数据漫游费用昂贵（约 11.5 NZD/MB），若误开数据漫游，后台应用偷跑哪怕几 KB 流量都会触发扣费！仅在接收短信时，切勿开启漫游数据。":
    "Avoid unwanted charges: International data roaming is very expensive (approx. 11.5 NZD/MB). Even a few KB of background app traffic will trigger a charge if left on! Never enable roaming data when only receiving SMS.",
  "【iPhone 专属】取消 iMessage / FaceTime 激活":
    "[iPhone Only] Cancel iMessage / FaceTime Activation",
  "iPhone 用户插卡后，iOS 系统通常会弹出弹窗提示：「运营商可能会针对用于激活 iMessage 与 FaceTime 的 SMS 短信收费。是否激活？」，请务必果断点击【取消】！":
    "On iPhone, iOS usually displays a prompt: \"Your carrier may charge for SMS messages used to activate iMessage and FaceTime.\" Always tap Cancel immediately!",
  "防扣费重点：若点击“好/激活”，iPhone 将在后台自动向境外 Apple 服务器发送验证国际短信产生费用。直接点取消完全不影响正常接收验证码短信。":
    "Avoid unwanted charges: Tapping OK/Activate sends a background international SMS to Apple's overseas servers, incurring a charge. Tapping Cancel has zero impact on receiving normal verification SMS.",
  "获取本机号码（免费发短信）": "Retrieve Your Phone Number (Free SMS)",
  "确保有移动/联通信号后，打开手机短信功能，新建短信发送内容「mynum」或「mytype」（全部小写，无空格）至号码「521」。":
    "Once connected to China Mobile or China Unicom, open your Messages app and text \"mynum\" or \"mytype\" (all lowercase, no spaces) to 521.",
  "One NZ 系统会在几秒内免费下发短信回复，短信中包含您的新西兰本机手机号码（格式如 +64 21 xxx xxxx）及当前预付费套餐名称。":
    "One NZ will reply free of charge within seconds with your New Zealand mobile number (e.g., +64 21 xxx xxxx) and current prepaid plan name.",
  "下载 App 并点击 Register 注册": "Download the App & Tap Register",
  "在应用商店下载「My One NZ」App，打开后切换至「Register」（注册）标签。输入邮箱、设置至少 6 位包含数字的密码、输入英文名与姓，勾选隐私政策后点击「Register」创建账户。":
    "Download the \"My One NZ\" app from your app store and switch to the \"Register\" tab. Enter your email, create a password (at least 6 characters including a number), enter your first and last name in English, accept the privacy policy, and tap \"Register\".",
  "图 1：Register 注册页面与信息填写": "Figure 1: Register screen and account details",
  "点击 Add a service 绑定手机号": "Tap Add a service to Link Your Number",
  "登录成功后进入 My One NZ 首页。在欢迎卡片下方点击绿色的「Add a service」按钮，开始将手中的实体卡号码绑定至账户中。":
    "After signing in to the My One NZ home screen, tap the green \"Add a service\" button below the welcome card to link your physical SIM number to your account.",
  "图 2：点击 Add a service 开始绑定": "Figure 2: Tap Add a service to start linking",
  "选择业务类型为 Prepay Mobile": "Select Prepay Mobile as the Service Type",
  "在服务类型选择列表（Choose your service）中，点击第一项「Prepay Mobile - A mobile service that you top up」（预付费手机业务）。":
    "In the \"Choose your service\" list, tap the first option: \"Prepay Mobile - A mobile service that you top up\".",
  "图 3：选择 Prepay Mobile 业务": "Figure 3: Choose the Prepay Mobile service",
  "输入新西兰本机号码": "Enter Your New Zealand Mobile Number",
  "在 Mobile number 输入框中填入您的 021 开头新西兰本机手机号码（格式如：021xxxxxxx），确认无误后点击「Next」。":
    "Enter your New Zealand mobile number starting with 021 (e.g., 021xxxxxxx) in the Mobile number field, double-check it, and tap \"Next\".",
  "图 4：输入 021 开头新西兰手机号": "Figure 4: Enter your 021 New Zealand mobile number",
  "填写 5 位短信验证码完成绑定": "Enter the 5-Digit SMS Code to Finish Linking",
  "One NZ 系统会向您的手机发送一条包含 5 位数字的短信验证码。在 App 中填入 5 位验证码，勾选授权复选框，点击「Add service」即可成功绑定。":
    "One NZ will text a 5-digit verification code to your phone. Enter the code in the app, tick the authorization checkbox, and tap \"Add service\" to complete linking.",
  "图 5：输入 5 位短信验证码完成绑定": "Figure 5: Enter the 5-digit SMS code to link",
  "查看手机号、余额与有效期": "View Number, Balance & Expiry Date",
  "绑定成功后返回 App 首页，可随时查看：1. 顶部 021 手机号；2. 账户余额；3. 有效期（Credit expires，日月年格式，如 29 Sep 27 表示 2027年9月29日）；4. 下方为「Top up & pay bill」充值入口（到期前充值保号即可）。":
    "Once linked, return to the app home screen to view: 1. Your 021 number at the top; 2. Account balance; 3. Expiry date (Credit expires in DD MMM YY format, e.g., 29 Sep 27 means September 29, 2027); 4. The \"Top up & pay bill\" option below to top up before expiry.",
  "图 6：App 首页查看余额与有效期（日月年格式）":
    "Figure 6: App home screen showing balance and expiry date (DD MMM YY format)",
  "月租费用": "Monthly Fee",
  "0 NZD / 月": "0 NZD / month",
  "无最低消费，不产生消费不扣费": "No minimum spend; no charge when unused",
  "中国大陆接收短信": "Receiving SMS in Mainland China",
  "完全免费": "100% Free",
  "接入移动/联通漫游，收短信不扣除余额":
    "Roams on China Mobile / China Unicom; incoming SMS uses zero credit",
  "中国大陆发送短信": "Sending SMS in Mainland China",
  "约 0.89 NZD / 条": "Approx. 0.89 NZD / SMS",
  "非必要不建议主动向外发短信": "Avoid sending outgoing texts unless necessary",
  "中国大陆接打通话": "Making / Receiving Calls in Mainland China",
  "约 2.89 NZD / 分钟": "Approx. 2.89 NZD / min",
  "建议来电直接挂断，避免产生漫游通话费":
    "Decline incoming calls to avoid roaming voice charges",
  "中国大陆漫游流量": "Roaming Data in Mainland China",
  "约 11.5 NZD / MB": "Approx. 11.5 NZD / MB",
  "极度昂贵！务必关闭手机数据漫游": "Extremely expensive! Always keep Data Roaming OFF",
  "每年保号充值额度": "Annual Keep-Alive Top-Up",
  "每次 10 NZD": "10 NZD per top-up",
  "充值后有效期自动延长 360 天，余额留存":
    "Automatically extends validity by 360 days; balance stays in your account",
  "TikTok 国际版": "TikTok (Global)",
  "Telegram 电报": "Telegram",
  "WhatsApp 商业版": "WhatsApp Business",
  "One NZ 电话卡教程": "One NZ SIM Card Guide",
  "核心特性与说明": "Key Features & Overview",
  "新手插卡必看：两大防扣费雷区！":
    "Must-Read Before Inserting SIM: Two Major Billing Pitfalls!",
  "1. 严禁开启「数据漫游」：": "1. Never enable Data Roaming: ",
  "国际数据漫游费用昂贵（约 11.5 NZD/MB），后台自动推送几 KB 流量都可能扣费。国内使用仅收短信，务必在手机设置中关闭数据漫游！":
    "International data roaming is very expensive (approx. 11.5 NZD/MB), and even a few KB of background traffic can trigger charges. When using it in China strictly for SMS, keep Data Roaming turned off in Settings!",
  "2. iPhone 提示激活 iMessage / FaceTime 务必选【取消】：":
    "2. Always tap Cancel on iPhone iMessage / FaceTime activation prompts: ",
  "若点击确认，苹果会自动向国际服务器发送验证短信产生费用，点击取消不影响任何短信接收。":
    "Tapping OK causes Apple to send an international verification SMS in the background and incur a charge. Tapping Cancel does not affect normal SMS reception.",
  "插卡与日常使用步骤": "SIM Insertion & Daily Use Steps",
  "My One NZ 账户注册与手机号绑定（随时查余额与保号期）":
    "My One NZ Account Registration & Number Linking (Check Balance & Expiry Anytime)",
  "建议绑定官方 App 账户，可随时在线查询余额、流量用量以及号码有效期，便于后续保号充值。":
    "We recommend linking your number in the official app so you can check your balance, usage, and expiry date online anytime for easy keep-alive top-ups.",
  "境外服务平台注册与实测": "Verified Overseas Platform Compatibility",
  "One NZ 属于新西兰原生三大运营商真实移动号码段（非 VoIP 虚拟小号），在海内外各大平台的风控系统中有极高权重：":
    "One NZ belongs to one of New Zealand's top three native mobile carriers (not a VoIP virtual number), giving it high trust across major global platform risk controls:",
  "相关指南推荐": "Related Guide",
  "下一篇教程": "Next Guide",
  "新西兰 One NZ SIM 卡使用指南与常见问题": "New Zealand One NZ SIM Usage Guide & FAQ",
  "了解漫游短信资费、发送 mynum 到 521 排错、每年 10 NZD 充值保号及常见故障排错。":
    "Learn about roaming SMS rates, troubleshooting mynum to 521, annual NZ$10 keep-alive top-ups, and common fixes.",
  "查看 SIM 卡使用指南与常见问题": "View SIM Usage Guide & FAQ",
  "快速上手须知": "Quick-Start Essentials",
  "已预先激活": "Pre-Activated",
  "卡片发货前已完成官方激活，到手直接插卡即可搜索网络使用。":
    "Officially activated before dispatch—just insert the SIM upon arrival to connect and start using.",
  "漫游网络支持": "Roaming Network Support",
  "在中国大陆漫游时，通常自动连接中国移动或中国联通基站。":
    "When roaming in mainland China, the SIM typically connects automatically to China Mobile or China Unicom.",
  "基本计费逻辑": "Billing Basics",
  "预付费卡无欠费风险。境外漫游免费接收短信；接打电话、发送短信按量扣费。":
    "Prepaid SIM with no risk of overdraft. Incoming SMS abroad is free; calls and outgoing SMS are pay-as-you-go.",
  "防跑流量提醒": "Prevent Background Data Drain",
  "漫游数据资费昂贵，平时请务必关闭手机设置中的“数据漫游”开关。":
    "Roaming data is very expensive—always keep the \"Data Roaming\" toggle turned off in your phone settings.",
  "查号与号码格式换算": "Number Lookup & International Formatting",
  "如何查询自己的手机号？": "How do I check my phone number?",
  "方法 1（短信直查）：": "Method 1 (Direct SMS):",
  "发送短信内容": "Text",
  "到": "to",
  "方法 2（App 查看）：": "Method 2 (Via App):",
  "登录 My One NZ 官方 App，在已绑定的 Prepay Mobile 服务主页查看。":
    "Sign in to the official My One NZ app and check your linked Prepay Mobile dashboard.",
  "方法 3（系统设置）：": "Method 3 (Phone Settings):",
  "在手机设置中的“蜂窝网络”或“SIM 卡”一栏查看本机号码。":
    "View your number under \"Cellular\" or \"SIM Cards\" in your phone settings.",
  "方法 4（包装核对）：": "Method 4 (Packaging Label):",
  "查看随卡附带的外包装卡托上的条码标签。":
    "Check the barcode label printed on the original SIM packaging holder.",
  "国际格式换算规范": "International Format Conversion",
  "新西兰国家代码为": "New Zealand's country code is",
  "。若本机号码在本土显示为": ". If your local number appears as",
  "，在国内外平台填写注册时需": ", when registering on platforms you must ",
  "去掉开头的 0": "drop the leading 0",
  "，填写为：": " and enter:",
  "+64 21 xxx xxxx （或 0064 21 xxx xxxx）": "+64 21 xxx xxxx (or 0064 21 xxx xxxx)",
  "保号与有效期": "Keep-Alive & Validity",
  "如何查看号码有效期？": "How do I check my number's expiry date?",
  "登录 One NZ 官方 App，进入已绑定的移动服务详情页（Credit expires 项，格式为日月年，如":
    "Sign in to the official My One NZ app and open your linked mobile service details (under Credit expires in DD MMM YY format, e.g.,",
  "代表 2027年9月29日）即可直观看到到期日期。建议在手机日历中添加提前 7~14 天的日程提醒。":
    "means September 29, 2027) to see your expiry date. We recommend setting a calendar reminder 7–14 days in advance.",
  "如何以最低成本长期保号？": "How can I keep my number active long-term at the lowest cost?",
  "• One NZ 每次充值后，有效期通常会": "• After each One NZ top-up, validity is typically ",
  "从充值当天起重新顺延 360 天": "extended by 360 days from the top-up date",
  "（非原有效期向后累加）。": " (rather than stacking on top of the previous expiry date).",
  "最佳策略": "Best Strategy",
  "：在卡片": ": Wait until ",
  "临近到期前几天": "a few days before your SIM expires",
  "再充值最低档位金额（10 NZD）。充值的 10 纽币不会被系统扣除，沉淀在卡内余额中，可用于紧急发短信或开通漫游包。":
    " to top up the minimum amount (NZ$10). The NZ$10 stays in your account balance without being deducted and can be used for urgent SMS or roaming packs.",
  "充值续费渠道指引：": "How to Top Up & Renew:",
  "可在 One NZ 官网（one.nz/prepaid-top-up）使用具有外币支付功能的 Visa / MasterCard 信用卡充值；":
    "You can top up on the official One NZ website (one.nz/prepaid-top-up) using an international Visa or MasterCard; ",
  "如无外币信用卡，可直接联系本站在线客服代充，或在本站购买充值礼品卡/充值券进行充值续费保号":
    "if you don't have one, contact our live support for assisted top-up or purchase a top-up gift card/voucher on our site",
  "（极速到账顺延 360 天）。": " (fast delivery, extending validity by 360 days).",
  "联系在线客服代充保号": "Contact Live Support for Top-Up",
  "网络与信号问题": "Network & Signal Issues",
  "插卡后显示“无服务”或没有网络怎么办？":
    "What if it shows \"No Service\" or has no signal after inserting the SIM?",
  "确认使用的手机没有运营商网络锁（非合约机），双卡手机建议将 One NZ 实体卡插在":
    "Confirm your phone is carrier-unlocked; for dual-SIM phones, place the One NZ physical SIM in ",
  "卡槽 1": "SIM Slot 1",
  "插卡后等待 1~3 分钟，尝试开启飞行模式等待 10 秒后再关闭，或直接重启手机；":
    "Wait 1–3 minutes after inserting the SIM, try enabling Airplane Mode for 10 seconds then turning it off, or restart your phone;",
  "进入手机「设置 → 蜂窝网络/移动网络 → 网络运营商」，关闭“自动选择”，手动搜索并勾选「中国移动」或「中国联通」；":
    "Go to Settings → Cellular / Mobile Network → Network Selection, turn off \"Automatic\", and manually choose China Mobile or China Unicom;",
  "尝试更换手机卡槽或换另一部手机交叉测试，并尽量避开地下室、电梯等信号屏蔽死角。":
    "Try another SIM slot or test in a different phone, and avoid signal dead zones such as basements or elevators.",
  "支持开启 Wi-Fi 通话（VoWiFi）吗？": "Does it support Wi-Fi Calling (VoWiFi)?",
  "支持。": "Yes. ",
  "若手机系统及运营商固件支持 Wi-Fi 通话，可在手机设置「蜂窝网络 → Wi-Fi 通话」中开启。连接 Wi-Fi 后能显著改善室内接收短信和通话的稳定性，在弱信号环境下依然稳定接码。":
    "If your device OS and carrier firmware support Wi-Fi Calling, enable it under Settings → Cellular → Wi-Fi Calling. Connecting to Wi-Fi significantly improves indoor SMS and call reliability, even in weak-signal areas.",
  "短信与电话问题": "SMS & Call Issues",
  "发送 mynum 到 521 失败怎么办？": "What if sending mynum to 521 fails?",
  "进入“设置” -&gt; “信息”，临时": "Go to Settings → Messages, temporarily ",
  "关闭 iMessage": "turn off iMessage",
  "功能后重新发送短信。": "and try sending the SMS again.",
  "打开自带短信 App 的设置 -&gt; 高级/更多设置 -&gt; 短信中心号码（SMSC），检查号码是否缺少 + 号。若显示为":
    "Open your default Messages app Settings → Advanced / More Settings → SMS Center (SMSC) and check if the + sign is missing. If it shows",
  "，请手动修改为": ", manually change it to",
  "保存，检查无误后重启手机重试。":
    "and save, then verify and restart your phone before retrying.",
  "发送内容为": "Send",
  "或": "or",
  "（全小写、无空格），接收方直接填": " (all lowercase, no spaces) directly to",
  "，无需加任何区号。": " without adding any area or country code.",
  "为什么收不到某些平台的验证码？":
    "Why am I not receiving verification codes from certain platforms?",
  "骚扰拦截检查": "Check Spam Filters",
  "：检查手机系统自带的骚扰拦截、垃圾短信过滤文件夹，部分系统可能误判境外短信；":
    ": Check your phone's built-in spam blocker and junk SMS folder, as overseas messages are sometimes filtered by mistake;",
  "号码格式核对": "Verify Number Format",
  "：确认平台填写的手机号格式已正确去除首位 0（格式必须为":
    ": Ensure you dropped the leading 0 when entering your number on the platform (it must follow",
  "平台风控环境": "Platform Risk Controls",
  "：部分境外互联网平台（如某些金融、社交平台）会根据当前登录设备的 IP、地理位置或网络风控环境决定是否下发短信。若多次未收到，建议更换干净的网络节点或代理环境重试。":
    ": Some overseas platforms (such as financial or social apps) decide whether to send SMS based on your device IP, location, or network reputation. If repeated attempts fail, switch to a cleaner network or proxy and try again.",
  "为什么别人拨打我的号码提示空号或接不通？":
    "Why do callers hear \"invalid number\" or fail to reach me?",
  "核对卡内余额": "Check Account Balance",
  "：境外漫游接听电话为收费项目（约 2.89 NZD/分钟），卡内余额为 0 时系统可能限制呼入；":
    ": Receiving roaming calls abroad is chargeable (approx. 2.89 NZD/min), so incoming calls may be blocked if your balance is 0;",
  "核对呼叫格式": "Check Dialing Format",
  "：主叫方拨号必须加上新西兰区号，如":
    ": The caller must include New Zealand's country code, such as",
  "主叫方权限": "Caller Permissions",
  "：拨打方的手机号码需开通国际长途呼出权限。":
    ": The caller's line must have international calling enabled.",
  "刚插卡余额为什么被扣了约 0.89 ~ 0.92 NZD？":
    "Why was ~0.89–0.92 NZD deducted right after inserting the SIM?",
  "这是": "This is due to",
  "iPhone 的系统机制": "iPhone's built-in activation behavior",
  "：插入新卡后系统尝试激活 iMessage 或 FaceTime 时，会在后台自动向境外 Apple 服务器发送一条国际验证短信产生扣费。":
    ": when a new SIM is inserted and iOS attempts to activate iMessage or FaceTime, it automatically sends an international verification SMS to Apple's overseas servers in the background, incurring a fee.",
  "避坑建议": "Tip",
  "：iPhone 用户在插卡前或弹出提示时，务必果断点击【取消】，或在“设置 → 信息”中临时关闭 iMessage，插卡后仅收短信完全不影响正常使用。":
    ": Always tap Cancel when prompted (or temporarily turn off iMessage under Settings → Messages before inserting the SIM). Receiving SMS is completely unaffected.",
  "资费与账户安全": "Rates & Account Security",
  "常闭数据漫游": "Keep Data Roaming Off",
  "绝大多数情况下仅需用此卡接收验证码（国内收短信完全免费）。新西兰漫游数据极其昂贵（约 11.5 NZD/MB），请务必在手机设置中始终关闭该卡的数据漫游，杜绝后台应用流量偷跑。":
    "In most cases, you only need this SIM to receive verification codes (incoming SMS in China is completely free). New Zealand roaming data is extremely expensive (approx. 11.5 NZD/MB)—always keep Data Roaming turned off for this SIM to prevent background data drain.",
  "正规充值渠道": "Use Authorized Top-Up Channels",
  "建议使用官方支持的外币信用卡，或联系本站正规客服代充 / 购买官方充值礼品卡，切勿轻信来历不明的超低价黑卡代充，防止被运营商直接封号回收。":
    "Use an officially supported international credit card, or contact our live support for assisted top-ups / official gift cards. Avoid suspicious ultra-cheap third-party top-ups that risk carrier suspension and number reclamation.",
  "信息保密防盗": "Protect Your Account Credentials",
  "请妥善保管好卡套上的手机号、PUK 码、PIN 码及 One NZ 官方账户密码。切勿随意透露给第三方，切勿将平台登录短信验证码发送给任何人。":
    "Safeguard the phone number, PUK code, PIN code on your SIM holder, and your My One NZ password. Never disclose them to third parties or share login verification codes with anyone.",
  "漫游资费明细速查": "Roaming Rates Quick Reference",
  "代充客服支持": "Assisted Top-Up Support",
  "需要代充 One NZ 纽币或购买充值礼品卡？":
    "Need an assisted One NZ NZD top-up or a top-up gift card?",
  "客服工作时间在线为您提供代充延期、礼品卡充值与技术指导。":
    "Our support team is online during business hours for assisted renewals, gift card top-ups, and technical help.",
  "联系在线客服代充": "Contact Live Support to Top Up",
  "返回上篇教程": "Back to Previous Guide",
  "上一篇教程": "Previous Guide",
  "新西兰 One NZ卡 已激活使用与账户绑定教程":
    "New Zealand One NZ Pre-Activated SIM Setup & Account Linking Guide",
  "查看使用与绑定教程": "View Setup & Linking Guide",
  "收到物理卡后请妥善保管卡板上的 PUK 码和卡套资料；插卡前请务必确认关闭数据漫游。如有使用或充值疑问，随时可联系站内客服。":
    "Keep the PUK code and SIM packaging safe after receiving your physical SIM, and ensure Data Roaming is turned off before inserting it. Contact live support anytime if you have usage or top-up questions.",

  // === RakutenMobileTutorial.tsx (Japan Rakuten Mobile) ===
  "在手机蜂窝网络设置中，务必确认【关闭数据漫游】。平时在国内接收验证码完全不需要开流量，关闭可彻底防止后台 App 偷跑国际流量产生扣费。":
    "Make sure Data Roaming is turned OFF in your phone's cellular settings. Receiving verification codes in China requires zero mobile data, and keeping it off prevents background apps from incurring international roaming charges.",
  "装入 Nano SIM 手机卡槽": "Insert into the Nano SIM Slot",
  "取下 Nano 最小规格芯片放入卡槽 1（建议使用无锁全网通机型，双卡手机建议优先卡槽 1）。":
    "Pop out the smallest Nano SIM cutout and insert it into SIM Slot 1 (an unlocked phone is recommended; use Slot 1 first on dual-SIM devices).",
  "开机自动搜网与信号注册": "Power On & Auto-Register on Network",
  "开机后等待 1~3 分钟，手机将自动漫游接入中国移动或中国联通 4G/5G 网络，状态栏出现正常信号。":
    "Wait 1–3 minutes after powering on. Your phone will automatically roam onto China Mobile or China Unicom 4G/5G and display signal bars.",
  "畅享日区各类应用与验证码接收": "Use Japanese Apps & Receive Verification Codes",
  "在煤炉 Mercari、Line、演唱会抽票、日区 Apple ID 等平台填写您的 +81 手机号码，秒速接收短信验证码。":
    "Enter your +81 phone number on Mercari, LINE, concert lottery portals, Japanese Apple ID, and more to receive SMS verification codes within seconds.",
  "用户名 (User)": "Username (User)",
  "无需填写（留空）": "Leave blank",
  "密码 (Password)": "Password",
  "日本本土原生 +81 本土号段": "Native Japanese +81 Carrier Number",
  "日淘海淘 · 煤炉 Mercari · 抽票神卡": "Japan Shopping · Mercari · Concert Lotteries",
  "日本乐天移动 Rakuten Mobile 安装配置教程":
    "Japan Rakuten Mobile SIM Setup & Configuration Guide",
  "本文汇总日本乐天移动原生实体 SIM 卡从收到卡片、插卡防扣费、搜网激活到 iOS / Android APN 配置的全套图文实操指引。":
    "Complete step-by-step setup guide for native Japan Rakuten Mobile physical SIM cards—from unboxing and billing protection to network registration and iOS / Android APN configuration.",
  "乐天移动 iOS / Android 双端插卡与搜网实操要点":
    "Rakuten Mobile iOS & Android Setup Essentials",
  "包含：插卡准备、国内漫游选网、短信接收验证与信号排错步骤":
    "Covers SIM insertion, mainland China roaming selection, SMS OTP reception, and signal troubleshooting",
  "图文标准规范": "Standard Setup Guide",
  "Step A · iOS (iPhone) 设置": "Step A · iOS (iPhone) Setup",
  "插入 SIM 卡后若弹出「激活 iMessage 与 FaceTime」提示，请点击":
    "If prompted to activate iMessage and FaceTime after inserting the SIM, tap ",
  "【取消】": "Cancel",
  "。随后进入「设置 → 蜂窝网络」，确认": ". Then go to Settings → Cellular, make sure ",
  "关闭数据漫游": "Data Roaming is turned off",
  "，等待状态栏自动接入中国移动或中国联通信号。":
    ", and wait for your status bar to connect automatically to China Mobile or China Unicom.",
  "Step B · Android (安卓) 设置": "Step B · Android Setup",
  "建议将 SIM 卡装入": "We recommend placing the SIM in ",
  "。进入「设置 → 移动网络」，确认": ". Go to Settings → Mobile Network and make sure ",
  "。如遇未自动出信号，可关闭「自动选择网络」，手动选择「中国移动」或「中国联通」。":
    ". If no signal appears automatically, turn off Automatic Network Selection and manually choose China Mobile or China Unicom.",
  "Step C · 接收日区平台验证码": "Step C · Receive Japanese Platform Codes",
  "驻网成功后即可免费接收短信。在 Mercari 煤炉、Line、日区 Apple ID 或票务平台填写您的":
    "Once connected, incoming SMS is free. On Mercari, LINE, Japanese Apple ID, or ticketing platforms, enter your",
  "）号码即可秒收验证码。": ") number to receive verification codes right away.",
  "国际数据漫游费用昂贵。平时在国内接收验证码完全不需要开漫游数据！在手机蜂窝网络设置中务必保持【关闭数据漫游】，防止手机后台 App 偷跑流量产生扣费。":
    "International data roaming is very expensive, and receiving verification codes in China requires no roaming data at all! Always keep Data Roaming turned OFF in cellular settings to prevent background apps from incurring charges.",
  "插卡与搜网四步流程": "4-Step SIM Insertion & Network Setup",
  "备用：APN (接入点) 设置参数": "Fallback: APN (Access Point Name) Settings",
  "大多数手机插入后会自动完成配置。如遇部分机型未自动识别，可手动在手机蜂窝网络设置中填入以下 APN 参数：":
    "Most phones configure APN settings automatically upon inserting the SIM. If your device does not detect them automatically, enter the following APN parameters manually in cellular settings:",
};
