/**
 * English UI translations for Apple ID tutorials:
 * - AppleIdTutorial (delivery formats, App Store login, recovery, account settings, FAQ)
 * - AppleIdVerifyFailedTutorial (verification failed / unknown error & 2FA troubleshooting)
 * - AppleIdGiftCardSubFailedTutorial (gift card top-up & subscription failure guide)
 */
export const TUTORIAL_BODY_APPLE_EN_MAP: Record<string, string> = {
  // --- AppleIdTutorial.tsx ---
  "格式 A · 带标注": "Format A · Labeled",
  "密码和密保答案只复制冒号后的值。「朋友」「工作」「父母」等标签用于辨认对应项。":
    "For the password and security answers, copy only the value after the colon. Labels such as \"Friend\", \"Job\", and \"Parents\" identify each field.",
  "登录账号": "Login Account",
  "朋友答案": "Friend Answer",
  "工作答案": "Job Answer",
  "父母答案": "Parents Answer",
  "生日": "Birthday",
  "store@example.com----密码：ExamplePass1----朋友：ExampleFriend----工作：ExampleJob----父母：ExampleParents----2000/1/1----美国----已购备注":
    "store@example.com----Password: ExamplePass1----Friend: ExampleFriend----Job: ExampleJob----Parents: ExampleParents----2000/1/1----US----Purchased Notes",
  "格式 B · 按顺序": "Format B · Sequential",
  "按图中第 1–6 项读取，依次为账号、密码、三个密保答案和生日。":
    "Read items 1–6 in order: account, password, three security answers, and birthday.",
  "格式 C · 密保问题与答案": "Format C · Security Q&A",
  "按顺序读取账号、密码、密保问题、答案和生日。若有多组密保，请按交付内容逐一对应。":
    "Read the account, password, security question, answer, and birthday in order. If multiple Q&A pairs are included, match each one as delivered.",
  "密保问题": "Security Question",
  "答案": "Answer",
  "Apple ID 也叫 Apple 账户。App Store、iCloud 和其他 Apple 服务的可用范围取决于账号类型和商品说明。":
    "An Apple ID is also known as an Apple Account. Access to the App Store, iCloud, and other Apple services depends on the account type and product listing.",
  "下载号": "Download Account",
  "用于 App Store 下载对应地区可用的应用。":
    "Used to download apps available in the corresponding App Store region.",
  "iCloud 号": "iCloud Account",
  "是否支持 iCloud 以商品单独标注为准。":
    "Whether iCloud is supported depends on the specific product listing.",
  "成品号": "Ready-Made Account",
  "可能已购指定应用，请核对商品详情或交付备注。":
    "May already include specific purchased apps—check the product details or delivery notes.",
  "下单前核对地区、用途和售后说明。下载账号通常用于「媒体与购买项目」，请保留设备上自己的 iCloud 账号。":
    "Check the region, intended use, and after-sales terms before ordering. Download accounts are normally used under \"Media & Purchases\"—keep your own personal iCloud account signed in on your device.",
  "看懂订单交付格式": "Understanding Your Delivery Format",
  "打开订单里的卡密信息，对照下面三种格式，按实际交付内容填写。":
    "Open the credentials in your order details and match them against the three formats below based on what was delivered.",
  "共": "Total",
  "段信息": "fields",
  "字段顺序对照：": "Field order reference:",
  "字段顺序": " field order",
  "示例对照（虚构数据）": "Sample format (dummy data)",
  "以订单实际卡密为准": "Refer to your actual order credentials",
  "附加信息": "Extra Info",
  "生日后如有地区或已购备注，仅用于核对订单。":
    "Any region or purchased-app notes after the birthday are for order reference only.",
  "通过设置登录 App Store": "Sign In to the App Store via Settings",
  "设置 → 你的姓名 → 媒体与购买项目": "Settings → Your Name → Media & Purchases",
  "仅切换购买账号，保留原来的 iCloud 主账号。菜单名称以设备实际显示为准。":
    "Switch only the purchasing account while keeping your main iCloud account signed in. Exact menu labels may vary slightly by iOS version.",
  "打开设置，进入自己的 Apple 账户": "Open Settings and tap your Apple Account",
  "步骤 1 · 点设置顶部自己的姓名": "Step 1 · Tap your name at the top of Settings",
  "打开 iPhone 设置，点顶部自己的姓名。如果顶部显示「登录 iPhone」或「Apple 账户」，先用自己的个人账号完成设备设置。":
    "Open Settings on your iPhone and tap your name at the top. If you see \"Sign in to your iPhone\" or \"Apple Account\", finish setting up the device with your own personal account first.",
  "找到「媒体与购买项目」": "Find \"Media & Purchases\"",
  "步骤 2 · 找到媒体与购买项目": "Step 2 · Locate Media & Purchases",
  "在 Apple 账户页面点「媒体与购买项目」。iCloud 入口和整个 Apple 账户页面底部的退出登录会影响设备账号，请保留当前设备设置。":
    "Tap \"Media & Purchases\" on your Apple Account screen. Do not use the iCloud section or the \"Sign Out\" button at the very bottom of the Apple Account screen, as those affect your device's main account.",
  "需要换账号时，仅退出当前购买账号": "Sign out of the current purchasing account only",
  "步骤 3 · 在弹出菜单退出购买账号": "Step 3 · Sign out of Media & Purchases in the pop-up",
  "如果购买项目已登录其他账号，在弹出菜单中点「退出登录」并确认。未登录可直接进入下一步，已登录目标账号则继续使用。":
    "If another account is signed in under Media & Purchases, tap \"Sign Out\" in the pop-up menu and confirm. If none is signed in, proceed to the next step; if the target account is already active, you're good to go.",
  "选择「不是你的姓名？」登录": "Tap \"Not [Your Name]?\" to sign in",
  "步骤 4 · 选择其他账号并登录": "Step 4 · Choose another account and sign in",
  "再次打开「媒体与购买项目」。若系统询问是否继续使用设备主账号，点「不是 [你的姓名]？」。进入输入页后，填写用于 App Store 的账号和密码。":
    "Tap \"Media & Purchases\" again. If prompted to continue with your main device account, tap \"Not [Your Name]?\". On the sign-in screen, enter the App Store account email and password.",
  "处理账户安全提示": "Handle account security prompts",
  "图 5A · 选择其他选项": "Fig. 5A · Tap Other Options",
  "图 5B · 可选升级提示中的不升级按钮": "Fig. 5B · Tap Don't Upgrade on the optional security prompt",
  "如果页面提供可选升级，可按图选择「其他选项 → 不升级」。已开启双重认证的账号仍须完成原有验证。":
    "If an optional security upgrade appears, select \"Other Options → Don't Upgrade\" as shown. Accounts that already have two-factor authentication enabled must still complete verification.",
  "若系统要求绑定手机号才能继续，按提示选「继续」或「绑定手机号」，填写自己长期使用且可接收验证码的号码，选择对应区号（中国大陆为 +86）并完成验证。":
    "If the system requires linking a phone number to continue, tap \"Continue\" or \"Add a Phone Number\", enter a personal number you can reliably receive SMS codes on, pick the matching country code (e.g., +86 for Mainland China), and finish verification.",
  "完成验证，再去 App Store 下载": "Finish verification, then download in the App Store",
  "按页面提示使用这个账号的受信任号码或设备完成验证，回到「媒体与购买项目」核对登录邮箱，再打开 App Store 搜索并下载应用。":
    "Follow the prompts to verify with the account's trusted phone number or device, return to \"Media & Purchases\" to confirm the signed-in email, then open the App Store to search for and download apps.",
  "下载完成后可切回自己的购买账号。设备顶部仍使用原来的个人 iCloud 账号。":
    "Once your downloads finish, you can switch back to your own purchasing account. Your personal iCloud account at the top of Settings remains untouched.",
  "账号被锁定、停用或处于非活跃状态": "Account Locked, Disabled, or Inactive",
  "因安全原因锁定或停用。前往": "Locked or disabled for security reasons. Go to the",
  "Apple 密码恢复页面": "Apple Password Recovery page",
  "，按提示验证身份并重设密码。": ", verify your identity, and reset your password as prompted.",
  "显示被锁定或处于非活跃状态。点提醒里的「请求访问」，或提交":
    "Shown as locked or inactive. Tap \"Request Access\" in the alert, or submit an",
  "Apple 账户解锁申请": "Apple Account unlock request",
  "「媒体与购买项目」或「App Store 和 iTunes」账户被停用。点提醒里的「继续」，或前往":
    "Your Media & Purchases or App Store and iTunes account is disabled. Tap \"Continue\" in the alert, or visit the",
  "Apple 重新激活入口": "Apple Account Reactivation page",
  "恢复结果以 Apple 页面提示和审核为准。重装 App 无法解除账户停用。":
    "Recovery depends on Apple's on-screen prompts and review. Reinstalling the app will not lift an account disablement.",
  "修改密码、邮箱与密保": "Change Password, Email, and Security Info",
  "收到可修改资料的账号后，建议尽快更换为自己的邮箱、密码及可用安全资料。可修改的项目以账号页面为准。":
    "If your account supports profile changes, we recommend updating the email, password, and security details to your own as soon as possible. Editable fields depend on what Apple displays for the account.",
  "登录 Apple 账户管理页面": "Sign in to the Apple Account portal",
  "网页步骤 1 · 登录要修改资料的账号": "Web Step 1 · Sign in to the account you want to update",
  "Apple 官方账号管理页面": "the official Apple Account management page",
  "，用本次购买收到的账号与密码登录，先核对邮箱再修改。":
    ", sign in with the email and password from your order, and verify the account email before making changes.",
  "填写对应的密保答案": "Enter the matching security answers",
  "以订单卡密为准，对照题目填写各自答案。带标注的交付格式只填写标签后的值。":
    "Use the credentials from your order and enter the answer matching each question. For labeled delivery formats, enter only the value after the label.",
  "完成网页端的安全验证": "Complete web security verification",
  "网页步骤 3 · 可选升级提示与手机号设置": "Web Step 3 · Optional upgrade prompt and phone number setup",
  "可选升级按界面选「其他选项 → 不升级」。要求绑定手机号时，使用自己可接收验证码的号码和对应区号；现有双重认证仍按提示完成。":
    "For an optional upgrade prompt, choose \"Other Options → Don't Upgrade\". If asked to link a phone number, use your own number with the matching country code to receive SMS codes; if two-factor authentication is already enabled, complete it as prompted.",
  "更改登录邮箱": "Change the login email",
  "网页步骤 4 · 更新并核对账户邮箱": "Web Step 4 · Update and verify the account email",
  "在「登录与安全」中选择 Apple ID 或邮箱设置，填写自己可访问、且未被其他 Apple 账号使用的邮箱并完成验证。确认页面显示新邮箱后，使用更新后的登录信息。":
    "Under \"Sign-In and Security\", select Apple ID / Email, enter an email address you control that isn't linked to another Apple Account, and verify it. Once the new email appears on the page, use it for future sign-ins.",
  "更改密码与安全信息": "Change the password and security details",
  "网页步骤 5 · 更改密码与安全资料": "Web Step 5 · Update password and security settings",
  "打开「密码」更改登录密码，在「账户安全」中更新密保或受信任号码。可用选项取决于账户的验证方式。系统要求再次确认时，输入当前 Apple 账户密码。":
    "Open \"Password\" to change your login password, and update security questions or trusted phone numbers under \"Account Security\". Available options depend on the account's verification method. Enter the current Apple Account password if prompted to confirm.",
  "登录提示「验证失败 · 发生未知错误」、无法登录或一直转圈":
    "\"Verification Failed · An unknown error occurred\", unable to sign in, or endless loading spinner",
  "请立即停止连续重试密码，避免触发账户锁定。先核对「媒体与购买项目」当前账号并切换纯净网络；若为未开启双重认证的账号，可前往 Apple 官网绑定受信任手机号开启双重认证后再回 App Store 登录。":
    "Stop retrying the password immediately so you don't trigger an account lock. Check which account is currently signed in under \"Media & Purchases\" and switch to a clean network; if two-factor authentication isn't enabled yet, bind a trusted phone number on Apple's website to turn on 2FA, then sign in to the App Store again.",
  "查看「Apple ID异常处理」图文教程": "View the \"Apple ID Troubleshooting\" illustrated guide",
  "更新 App 时要求输入原账号": "Prompted for the original account when updating an app",
  "用原下载账号更新。若要改用当前账号重新下载，先备份应用数据并确认该账号及所在商店能下载该 App，再决定是否删除旧版本。":
    "Sign in with the original account used to download the app to update it. If you'd rather re-download it under your current account, back up your app data first and confirm the app is available in that account's storefront before uninstalling the old copy.",
  "提示密码错误": "\"Incorrect Password\" error",
  "先确认在": "First make sure you are signing in under",
  "「媒体与购买项目」登录": "\"Media & Purchases\"",
  "，并核对输入的是正确账号。新购账号可从卡密复制对应值，避免带上标签、空格或分隔符；Apple 官网验证仍失败时联系订单客服。已修改过资料的账号应使用更新后的邮箱和密码，忘记密码可走 Apple 官方恢复流程。":
    ", and double-check that you entered the right account. For newly purchased accounts, copy only the exact value from your credentials without labels, spaces, or separators; contact order support if it still fails on Apple's website. If you already updated the account details, use your new email and password, or follow Apple's official recovery flow if forgotten.",
  "账号锁定、非活跃或 App Store 账户停用": "Account locked, inactive, or App Store account disabled",
  "按屏幕提示选择对应的": "Follow the on-screen message and use the matching",
  "Apple 账户恢复入口": "Apple Account recovery link",

  // --- AppleIdVerifyFailedTutorial.tsx ---
  "「验证失败 · 发生未知错误」与账户禁用排查":
    "Troubleshooting \"Verification Failed · An Unknown Error Occurred\" & Disabled Accounts",
  "典型报错：无 SIM 卡 + VPN 环境下提示「验证失败 · 发生未知错误」（底部可见 iCloud 云备份提示）":
    "Typical error: \"Verification Failed · An Unknown Error Occurred\" on a No-SIM device with VPN enabled (note the iCloud Backup prompt at the bottom)",
  "操作前自检：代理节点与 VPN 排查": "Pre-Check: Proxy Node & VPN Troubleshooting",
  "原因：": "Cause: ",
  "如果当前代理节点使用的是共享廉价机场 / 数据中心 IP，或者分流规则没有放行苹果验证域名，苹果的设备认证服务器（GSA）会直接拒绝握手并返回":
    "If your current proxy uses a shared low-cost VPN or datacenter IP, or its routing rules block Apple's verification domains, Apple's Grand Slam Authentication (GSA) server will reject the handshake and return ",
  "「验证失败 / 发生未知错误」": "\"Verification Failed / An Unknown Error Occurred\"",
  "解决：": "Fix: ",
  "先": "First, ",
  "彻底关闭 VPN": "turn off your VPN completely",
  "（很多时候直连国内网络登录海外 App Store ID 反而比用脏机场 IP 更容易通过苹果验证）；如果直连不行必须开代理，请切换成干净的原生 / 住宅节点，或把代理模式改为":
    " (a direct local connection often passes Apple's check more easily when signing in to an overseas App Store ID than a flagged proxy IP). If a direct connection doesn't work and you must use a proxy, switch to a clean native/residential node or set the proxy mode to ",
  "全局（Global）": "Global",
  "后再点登录。": " before tapping Sign In.",
  "无 SIM 卡设备的网络与系统时间校准": "Network & System Clock Calibration for No-SIM Devices",
  "还原网络设置：": "Reset Network Settings: ",
  "由于设备当前显示「无 SIM 卡」仅靠 Wi-Fi 联网，如果 Wi-Fi DNS 缓存异常或 IPv6 冲突也会报未知错误。可以进入":
    "When a device shows \"No SIM\" and relies solely on Wi-Fi, stale DNS cache or IPv6 conflicts can also trigger unknown errors. Go to",
  "设置 → 通用 → 传输或还原 iPhone → 还原 → 还原网络设置":
    "Settings → General → Transfer or Reset iPhone → Reset → Reset Network Settings",
  "（不会删手机资料，只需重连 Wi-Fi），或者连一下另一台手机的 4G/5G 热点登录。":
    " (this won't erase your data—you'll just need to reconnect to Wi-Fi), or connect to another phone's 4G/5G hotspot to sign in.",
  "检查日期与时间：": "Check Date & Time: ",
  "进入": "Go to",
  "设置 → 通用 → 日期与时间": "Settings → General → Date & Time",
  "，确认已开启": ", and make sure ",
  "「自动设置」": "\"Set Automatically\"",
  "；如果系统时间与真实时间偏差超过几分钟，SSL 证书验证会直接报未知错误。":
    " is turned on; if the device clock is off by more than a few minutes, SSL certificate validation will fail with an unknown error.",
  "提示：检查设备风控与登录入口": "Tip: Check Device Risk Limits & Sign-In Entry Point",
  "确认登录入口正确：": "Use the right sign-in entry point: ",
  "如左侧截图底部出现「iCloud 云备份」提示，注意":
    "If you see an \"iCloud Backup\" prompt at the bottom like in the screenshot on the left, ",
  "不要在手机「设置」最顶部的 iCloud 处登录外来 ID":
    "do NOT sign in to an external Apple ID via iCloud at the top of Settings",
  "，请直接打开桌面上的": ". Instead, open the",
  "App Store 图标 → 右上角头像": "App Store app → profile icon (top right)",
  "处登录。": "to sign in.",
  "账号或设备频次限制：": "Account or device rate limits: ",
  "如果这台测试机短时间内连续切换登录了多个不同的 Apple ID（超过 3～5 个），设备硬件序列号会被苹果临时冷却风控；换一个干净的 IP 网络环境后，通常静置":
    "If the device has switched between multiple Apple IDs (more than 3–5) in a short window, Apple may temporarily rate-limit its hardware serial number. Switch to a clean IP network and wait",
  "1～2 小时": "1–2 hours",
  "即可恢复正常。": "for normal access to resume.",
  "账户在 App Store 和 iTunes 中被禁用（官方解禁）":
    "Account Disabled in the App Store and iTunes (Official Reactivation)",
  "访问": "Visit",
  "苹果官方支持页面": "the official Apple Support page",
  "→ 选择": "→ select",
  "「账户在 App Store 和 iTunes 中被禁用」":
    "\"Your account has been disabled in the App Store and iTunes\"",
  "，预约电话回拨或在线客服，提供 Apple ID 邮箱与安全提示问题 / 受信任手机号核实身份；客服人工核查无违规充值后，一般":
    ", schedule a callback or start a live chat, and verify your identity with your Apple ID email and security questions or trusted phone number. Once support confirms no billing violations, reactivation is typically completed within",
  "24～48 小时": "24–48 hours",
  "内可以申请解禁（": "of your request (",
  "解禁后务必重设一次密码": "be sure to reset your password after reactivation",
  "现象说明与首要止损原则": "Error Overview & First Rule: Stop Retrying",
  "部分用户在 iPhone / iPad 的 App Store（或「设置 → 媒体与购买项目」）登录外区 Apple ID 时，可能会弹出":
    "When signing in to an overseas Apple ID in the App Store (or Settings → Media & Purchases) on iPhone or iPad, some users see ",
  "「验证失败 · 发生未知错误」": "\"Verification Failed · An Unknown Error Occurred\"",
  "或提示账户被停用 / 禁用，导致无法正常登录。":
    " or a message stating that the account is disabled, preventing normal sign-in.",
  "重要提醒：遇到报错请立刻停止连续重试！":
    "Important: Stop retrying immediately when you see this error!",
  "在出现「验证失败」后如果短时间内反复输入密码尝试登录，极易触发苹果安全风控并升级为":
    "Repeatedly re-entering the password after seeing \"Verification Failed\" can easily trigger Apple's security lock and escalate the issue to ",
  "「Apple 账户已锁定（Reset Password）」": "\"Apple Account Locked (Reset Password)\"",
  "。建议第一时间停手，按上方步骤逐项排查环境、入口或前往官网完成验证。":
    ". Stop right away and follow the steps above to check your network and sign-in entry point, or verify the account on Apple's website.",
  "常见报错对比：左为 App Store 登录「验证失败 · 发生未知错误」，右为连续重试触发的「Apple 账户已锁定」":
    "Common error comparison: App Store \"Verification Failed · An Unknown Error Occurred\" (left) vs. \"Apple Account Locked\" triggered by repeated retries (right)",
  "常见触发原因排查": "Common Causes",
  "结合近期实际反馈，这类「未知错误」通常与密码本身无关，主要集中在以下三类安全校验与环境因素：":
    "Based on recent user reports, this \"unknown error\" is rarely caused by a wrong password. It usually stems from one of these three security or network factors:",
  "1. 未开启双重认证（最常见）": "1. Two-Factor Authentication Not Enabled (Most Common)",
  "问题高发于尚未开启双重认证（2FA）的密保型 Apple ID。苹果收紧账户安全校验策略时，App Store 端可能直接拒绝此类登录会话，需在官网补全受信任手机号验证。":
    "Most common on security-question Apple IDs that do not yet have two-factor authentication (2FA) enabled. When Apple tightens security checks, the App Store may reject sign-in sessions until a trusted phone number is verified on Apple's website.",
  "2. 多设备共用同一网络 IP": "2. Multiple Devices Sharing the Same IP",
  "如果多台苹果设备处于同一共享代理节点或公共 Wi-Fi 下频繁切换登录账号，容易被风控识别为异常环境。建议切换至本机 4G/5G 蜂窝网络，或更换独立纯净 IP 后再操作。":
    "Frequently switching accounts across multiple Apple devices on the same shared proxy node or public Wi-Fi can be flagged as suspicious activity. Switch to your phone's 4G/5G cellular data or a clean, dedicated IP before trying again.",
  "3. 设备或账号临时受限": "3. Temporary Device or Account Restriction",
  "部分设备在短期内登录过多账号，或原账号本身被苹果临时限制访问，也会出现类似弹窗。先登录苹果官网确认账号状态是否正常，是最准确的区分方式。":
    "Devices that sign in to too many accounts in a short time—or accounts temporarily restricted by Apple—can trigger similar alerts. Signing in on Apple's official website first is the most reliable way to check the account's status.",
  "推荐解决方法：官网绑定手机号开启双重认证":
    "Recommended Fix: Link a Phone Number & Enable 2FA on Apple's Website",
  "核心思路（三步走）：": "Core approach (3 steps): ",
  "前往": "Go to",
  "Apple 账户官网": "the official Apple Account website",
  "登录账号 → 按提示绑定受信任手机号并开启双重认证 → 完成验证后返回 iPhone":
    "and sign in → follow the prompts to link a trusted phone number and enable 2FA → once verified, return to",
  "「设置 → 媒体与购买项目」": "\"Settings → Media & Purchases\"",
  "重新登录 App Store。": "on your iPhone to sign in to the App Store again.",
  "打开 Apple 账户官网登录并点击「继续」": "Sign in on the Apple Account website and click \"Continue\"",
  "步骤 1 · 登录 Apple 账户官网进入「Apple 账户安全」引导后点击蓝色「继续」":
    "Step 1 · Sign in to the Apple Account website and click the blue \"Continue\" button on the Apple Account Security prompt",
  "使用手机或电脑浏览器打开": "Open",
  "，输入您的 Apple ID 邮箱与密码登录（如弹出密保核验，按订单卡密对应填写即可）。":
    " in your phone or computer browser, then sign in with your Apple ID email and password (if security questions appear, enter the matching answers from your order credentials).",
  "进入「Apple 账户安全」双重认证开启引导页后，直接点击蓝色":
    "On the \"Apple Account Security\" 2FA setup screen, click the blue",
  "「继续」": "\"Continue\"",
  "按钮。": "button.",
  "填写任意可正常接收短信的手机号": "Enter any phone number that can receive SMS",
  "步骤 2 · 选择对应国家/地区区号（如 +86 中国大陆），输入手机号并保持「短信」验证":
    "Step 2 · Select your country/region code (e.g., +86 for Mainland China), enter your phone number, and keep \"Text message\" selected",
  "在「添加受信任电话号码」界面，先核对国家或地区区号（无需海外号）。":
    "On the \"Add a Trusted Phone Number\" screen, confirm your country or region code first (an overseas number is not required).",
  "在电话号码框中填入自己长期可用、能正常收到验证码的手机号，下方验证方法默认保持勾选":
    "Enter a personal phone number you can reliably use to receive verification codes, and leave the verification method set to",
  "「短信」": "\"Text message\"",
  "核对号码无误后点击「继续」发送验证码": "Verify the number and click \"Continue\" to send the code",
  "步骤 3 · 确认电话号码右侧出现绿色对勾后，点击右下角「继续」触发短信下发":
    "Step 3 · Once a green checkmark appears next to your number, click \"Continue\" at the bottom right to receive the SMS",
  "输入完整手机号且输入框右侧出现绿色校验对勾后，点击右下角蓝色":
    "After entering your full phone number and seeing the green checkmark on the right, click the blue",
  "按钮，苹果系统会立即向该号码发送一条 6 位数字验证码短信。":
    "button in the bottom-right corner. Apple will immediately send a 6-digit SMS verification code to that number.",
  "填入 6 位短信验证码并完成启用": "Enter the 6-digit SMS code to finish enabling 2FA",
  "步骤 4 · 在 6 格验证码输入框填入收到的苹果短信验证码，点击「继续」完成双重认证":
    "Step 4 · Enter the 6-digit SMS code from Apple into the boxes and click \"Continue\" to complete 2FA setup",
  "查收来自 Apple 的验证短信，将 6 位数字验证码按顺序填入页面输入框中，随后点击蓝色":
    "Check your messages for the code from Apple, enter the 6 digits in order, and click the blue",
  "完成受信任手机号绑定与双重认证启用。":
    "button to finish binding your trusted phone number and enabling two-factor authentication.",
  "官网提示设置完成后，回到 iPhone 的":
    "Once the website confirms setup is complete, return to",
  "「设置 → 你的姓名 → 媒体与购买项目」": "\"Settings → Your Name → Media & Purchases\"",
  "重新登录 App Store 即可。": "on your iPhone and sign in to the App Store again.",
  "注意事项与延伸排查": "Important Notes & Further Troubleshooting",
  "适用范围说明：": "Scope of this fix: ",
  "大量实测反馈表明，为未开启双重认证的账号在官网补全受信任手机号后，App Store 可恢复正常登录；但由于不同账号与设备风控状态存在差异，此方法无法保证 100% 适用于所有账号，最终结果以 Apple 页面提示为准。":
    "Extensive testing shows that adding a trusted phone number on Apple's website restores App Store sign-in for most accounts without 2FA. However, because risk controls vary by account and device, this cannot be guaranteed 100% of the time—final results depend on Apple's on-screen prompts.",
  "切勿在「设置顶部 iCloud」直接登录下载号：":
    "Never sign in to a download account via iCloud at the top of Settings: ",
  "完成双重认证后，仍建议通过": "Even after enabling 2FA, always sign in separately via",
  "「媒体与购买项目」": "\"Media & Purchases\"",
  "或桌面 App Store 单独登录，保留自己设备原有的 iCloud 主账号，避免同步隐私数据或触发锁机风险。":
    "or the App Store app on your Home Screen. Keep your own personal iCloud account on the device to avoid syncing private data or risking an Activation Lock.",
  "如果已经提示「Apple 账户已锁定」：": "If you already see \"Apple Account Locked\": ",
  "请先前往": "Go to",
  "Apple 官方密码与解锁页面": "the official Apple Password & Unlock page",
  "按密保或受信任手机号完成解锁重置；如需核对交付格式或登录位置，":
    "first to unlock and reset the account via security questions or your trusted phone number. To review delivery formats or sign-in steps,",
  "点击返回「Apple ID 使用与改密指南」": "return to the \"Apple ID Usage & Password Guide\"",
  "可切换至左侧「Apple ID 使用与改密指南」查看完整步骤。":
    " switch to the \"Apple ID Usage & Password Guide\" on the left for full instructions.",

  // --- AppleIdGiftCardSubFailedTutorial.tsx ---
  "更换另一部 iPhone / iPad 登录同一个 Apple ID，能直接绕过失败提示吗？":
    "Can I bypass this error by signing in to the same Apple ID on another iPhone or iPad?",
  "通常不能。这类购买限制绑定在 Apple ID 账户的风控状态上，而不是单一设备的故障；在未完成苹果人工复核解限前，换设备直接支付仍会触发同样的拦截提示。":
    "Usually not. This purchasing restriction is tied to the Apple ID's risk status rather than a single device issue. Until Apple's support team reviews and lifts the restriction, trying to pay on another device will trigger the same block.",
  "需要把 Apple ID 切换国家/地区来解决吗？":
    "Do I need to change my Apple ID's country or region to fix this?",
  "不需要，而且系统本身也不允许在账户留有未消费礼品卡余额的情况下更换国家/地区。保持原归属地并直接联系该地区对应的苹果官方客服即可。":
    "No—and Apple does not allow changing an account's country or region while there is remaining gift card balance anyway. Keep the original region and contact Apple Support for that region directly.",
  "账号里已经充入的礼品卡余额会不会丢失或作废？":
    "Will the gift card balance already redeemed to my account be lost or voided?",
  "不会。触发风控仅临时暂停该账号的支付通道，已兑换入账的礼品卡余额会一直安全保留在 Apple ID 账户中，等官方后台解除限制后即可照常抵扣订阅或购买 App。":
    "No. The security check only pauses purchasing temporarily. Your redeemed gift card balance stays safely in your Apple ID and can be used normally for subscriptions or app purchases once the restriction is lifted.",
  "重新注册一个全新的 Apple ID 重新买卡充值，会不会比找客服更快？":
    "Would registering a brand-new Apple ID and redeeming another gift card be faster than contacting support?",
  "不建议这样做。新注册账号本身信用沉淀更低，当天刚注册就充值礼品卡并立刻发起订阅，更容易再次触发相同的自动风控；直接解锁当前已有余额的账号是最省心、成本最低的方案。":
    "We don't recommend it. Brand-new accounts have no trust history—redeeming a gift card and subscribing on day one is even more likely to trigger the exact same automated block. Unlocking the account that already holds your balance is easier and cheaper.",
  "联系客服提交升级处理后，大概要等多久才能恢复订阅？":
    "After support submits an escalation, how long does it take before I can subscribe again?",
  "多数账号在提交审核后的 24～48 小时内即可恢复正常扣款，部分案例客服会提示最长等待 72 小时。请务必在等待期间克制手痒，不要反复点击购买或试付，以免重新触发安全策略延长解锁周期。":
    "Most accounts can complete purchases again within 24–48 hours of submission, though advisors sometimes quote up to 72 hours. Resist the urge to retry purchasing during the wait, as repeated attempts can re-trigger the restriction and extend the cooldown.",
  "如果等待满 48～72 小时后，原设备依然提示无法完成购买怎么办？":
    "What if the original device still says the purchase cannot be completed after 48–72 hours?",
  "在确认已超过客服告知的解限时间后，可先退出当前设备的媒体与购买项目重新登录，或更换另一台干净网络环境下的苹果设备登录该 Apple ID 尝试发起一次购买；若依旧受限，凭上次的 Case Number 再次接入 Live Chat 追问进度即可。":
    "Once the timeframe given by support has passed, sign out of Media & Purchases on your device and sign back in, or try making one purchase from another Apple device on a clean network. If it's still blocked, start a new Live Chat with your previous Case Number to follow up.",
  "第一次接入的在线客服只回复了标准套话、没有帮我提交解限怎么办？":
    "What if the first Live Chat agent only gives a canned response and doesn't submit an account review?",
  "不同班次客服的受理尺度略有差异。礼貌结束当前对话后，重新走一遍 Live Chat 通道换一位英文客服接入，清晰说明「使用正规礼品卡充值余额但被系统误限制购买，请协助复核账户状态（review my account）」即可。":
    "Advisors vary in how they handle these cases. Politely end the chat, open a new Live Chat session to connect with a different English-speaking advisor, and clearly state that you topped up with a legitimate gift card, were mistakenly restricted from purchasing, and need them to review your account.",
  "外区 Apple ID 充值订阅排障指南": "Overseas Apple ID Top-Up & Subscription Troubleshooting",
  "余额安全 · 官方渠道解锁": "Balance Safe · Official Support Unlock",
  "Apple ID 礼品卡充值后订阅失败（你的购买无法完成）完整解决攻略":
    "Complete Fix for Subscription Failures After Redeeming an Apple Gift Card (\"Your Purchase Could Not Be Completed\")",
  "使用外区 Apple ID 兑换礼品卡并订阅 ChatGPT Plus、Claude、Telegram、YouTube、X 等海外服务时，不少用户会在付款弹窗阶段遇到":
    "When redeeming a gift card on an overseas Apple ID to subscribe to services like ChatGPT Plus, Claude, Telegram, YouTube, or X, many users hit the error",
  "「你的购买无法完成 / Your Purchase Could Not Be Completed」":
    "\"Your Purchase Could Not Be Completed\"",
  "。先放心：这不是封号，也不是礼品卡作废，只要按本文 6 步联系苹果官方英文在线客服核验账户，即可稳妥恢复购买。":
    ". Don't worry: your account isn't banned and your gift card isn't voided. Follow the 6 steps below to verify your account with Apple's official English Live Chat support and restore purchases safely.",
  "账号与余额均安全": "Account & Balance Are Safe",
  "属于苹果支付风控临时拦截，礼品卡余额仍在账户中，不会凭空扣损或清零。":
    "This is only a temporary payment security hold. Your gift card balance remains intact in your account and will not disappear.",
  "唯一有效路径": "The Only Reliable Fix",
  "直接通过 Apple 官方支持页的英文": "Verify your account via Apple Support's English",
  "人工核验并提交后台解限。": "so an advisor can submit a backend restriction lift.",
  "恢复周期参考": "Typical Recovery Time",
  "客服核验登记后通常 24～48 小时恢复（部分工单 72 小时），期间切勿反复试付。":
    "Usually restored within 24–48 hours after verification (up to 72 hours for some cases). Do not retry payment while waiting.",
  "为什么会出现「你的购买无法完成」？":
    "Why Does \"Your Purchase Could Not Be Completed\" Appear?",
  "当你明明在 App Store 账号里充入了充足的礼品卡余额，却在点击开通会员或内购时弹出下方提示（中文显示":
    "When your App Store account has plenty of gift card balance yet tapping Subscribe or Buy triggers the alert below (displayed in Chinese as",
  "「你的购买无法完成，如需帮助，请联系 iTunes 支持」":
    "\"Your purchase could not be completed. For assistance, contact iTunes Support\"",
  "，英文显示": ", and in English as",
  "），本质上是触发了苹果支付系统的自动化反欺诈风控。":
    "), it means Apple's automated anti-fraud payment system has flagged the transaction.",
  "典型报错示例：使用外区 Apple ID 余额订阅 ChatGPT Plus 等应用时提示「你的购买无法完成」":
    "Typical error example: \"Your Purchase Could Not Be Completed\" when subscribing to ChatGPT Plus or similar apps with an overseas Apple ID balance",
  "1. 新号刚激活就立刻充值消费": "1. Brand-New Account Redeeming & Spending Immediately",
  "刚注册或刚拿到手的外区账号几乎没有历史活跃记录，如果当天兑换大额礼品卡并马上订阅会员，风控模型会优先拦截等待人工复核。":
    "Newly created or recently acquired overseas accounts have almost no activity history. Redeeming a large gift card and subscribing the same day often triggers an automatic hold pending manual review.",
  "2. 仅使用礼品卡余额（无绑卡）": "2. Gift Card Balance Only (No Payment Card Linked)",
  "付款方式为「无」、完全依赖预付礼品卡余额购买自动续订类服务（如 AI 会员），是苹果风控重点核查的高敏场景之一。":
    "Accounts with Payment Method set to \"None\" that rely solely on prepaid gift card balance for auto-renewing subscriptions (such as AI plans) are closely scrutinized by Apple's risk engine.",
  "3. 网络 IP、设备与账号地区不一致": "3. Mismatched IP, Device & Account Region",
  "账号归属美区或土区，但操作时代理节点频繁跨国切换，或设备近期登录过多个外区账号，都会提高异常交易判定概率。":
    "Frequent proxy country switches on a US or Turkey account—or signing in to multiple overseas Apple IDs on the same device—increases the chance of a transaction being flagged.",
  "4. 报错后连续反复点击重试": "4. Repeatedly Retrying After the First Error",
  "第一次弹窗后如果没有停手，而是在几分钟内多次重复点击订阅，系统会将临时风控升级为持续锁定，必须人工介入才能解除。":
    "If you keep tapping Subscribe multiple times within a few minutes instead of stopping after the first alert, the system escalates the temporary hold into a persistent lock requiring human review.",
  "先定心：": "Rest assured: ",
  "该提示既": "This alert is ",
  "不是礼品卡有假": "NOT a fake gift card",
  "，也": ", ",
  "不是目标 App 故障": "NOT a bug in the app",
  "，更": ", and ",
  "不是账号被封禁": "NOT an account ban",
  "——仅仅是购买通道被风控临时冻结，按下方流程解锁后即可正常使用余额。":
    "—your purchasing channel is simply on a temporary security hold. Once unlocked using the steps below, your balance will work normally.",
  "最省心的解决思路：直接联系苹果人工客服":
    "Easiest Solution: Contact Apple Live Support Directly",
  "遇到购买限制后，很多用户会尝试重启手机、切换 Wi-Fi、卸载重装 App 甚至重新买一张礼品卡，这些操作都无法解除账户级限制。对照下表可以避免走弯路：":
    "When hitting a purchase block, many users restart their phone, switch Wi-Fi, reinstall the app, or even buy another gift card—none of which can clear an account-level restriction. Check the comparison below to save time:",
  "不建议做的无效尝试": "Ineffective Attempts to Avoid",
  "• 反复点击「订阅 / 购买」碰运气（只会加重风控）":
    "• Repeatedly tapping Subscribe / Buy hoping it works (only worsens the block)",
  "• 频繁更换设备、重启或重装 App": "• Switching devices, rebooting, or reinstalling the app",
  "• 尝试修改 Apple ID 地区（有余额无法换区）":
    "• Trying to change your Apple ID region (blocked while you have a balance)",
  "• 放弃当前余额重新注册新号再充一次卡":
    "• Abandoning your balance to register a new account and buy another card",
  "唯一高效解法（实测成功率极高）": "The Proven Solution (High Success Rate)",
  "• 访问苹果官方支持中心，将站点切至账号对应地区与英文界面":
    "• Open Apple Support and switch the site to your account's region in English",
  "• 登录受限 Apple ID，进入 App Store → 无法购买 → Live Chat":
    "• Sign in to the restricted Apple ID, go to App Store → Unable to purchase → Live Chat",
  "• 发送简洁英文说明并配合完成账户弹窗验证":
    "• Send a brief English message and approve the device verification prompt",
  "• 等待官方后台 24～72 小时完成策略刷新后重新订阅":
    "• Wait 24–72 hours for Apple's backend refresh, then subscribe again",
  "苹果官方人工客服解锁 6 步完整图文流程":
    "6-Step Illustrated Guide to Unlock via Apple Support",
  "整个提单过程在电脑或手机浏览器均可完成，全程约 5～10 分钟。英文沟通只需照搬第 6 步提供的一键复制模板即可，无需担心英语水平。":
    "You can complete the entire request in a desktop or mobile browser in about 5–10 minutes. Just use the one-click message template in Step 6—no advanced English needed.",
  "打开 Apple 官方支持页，并切换至对应地区与 English 语言":
    "Open Apple Support and switch to your account's region & English",
  "图 1-1 · 进入 Apple 支持页面后，务必在页面底部将语言切换为 English":
    "Fig. 1-1 · On the Apple Support page, be sure to switch the language at the bottom to English",
  "图 1-2 · 如需切换其他国家/地区，可在 support.apple.com 最底部右下角选择账号归属地":
    "Fig. 1-2 · To choose another country or region, click the region selector in the bottom-right corner of support.apple.com",
  "在浏览器打开": "Open the",
  "Apple 官方支持解决方案页面": "Apple Support Solutions page",
  "。若页面默认显示中文，请拉到下方将语言点击切换为":
    " in your browser. If it loads in Chinese by default, scroll to the bottom and switch the language to",
  "（这一步非常关键，中文通道通常无法受理外区账户的支付解限）。":
    " (this step is crucial—Chinese support channels usually cannot lift payment restrictions on overseas accounts).",
  "如果你的 Apple ID 属于美区以外的区域（例如港区、日区、土区等），可以先访问":
    "If your Apple ID belongs to a region outside the US (such as Hong Kong, Japan, or Turkey), first visit the",
  "Apple 官方支持首页": "Apple Support homepage",
  "，滚动到网页最底部右下角点击当前地区名称，将其切换为与你账号一致的国家/地区，再保持英文界面操作。":
    ", scroll to the bottom-right corner, click the current region name to switch to the country/region matching your account, and keep the interface in English.",
  "登录报错的 Apple ID，并在服务列表中选择「App Store」":
    "Sign in to the affected Apple ID and select \"App Store\"",
  "图 2 · 在 Apps & Services 分类下点击 App Store 卡片":
    "Fig. 2 · Click the App Store card under Apps & Services",
  "点击页面右上角蓝色": "Click the blue",
  "按钮，登录出现购买失败的那个 Apple ID。随后在页面下方的":
    "button in the top-right corner and sign in with the Apple ID experiencing the purchase error. Then under",
  "Apps &amp; Services（应用与服务）": "Apps & Services",
  "列表中，找到并点击": "below, find and click",
  "进入「Subscriptions & Purchases（订阅与购买）」": "Select \"Subscriptions & Purchases\"",
  "图 3 · 在 What's going on? 列表中选择 Subscriptions & Purchases":
    "Fig. 3 · Select Subscriptions & Purchases under What's going on?",
  "在 App Store 支持页面的": "Under",
  "选项组中，点击左上角的": "on the App Store support page, click",
  "选择具体主题「Unable to purchase（无法购买）」": "Choose the topic \"Unable to purchase\"",
  "图 4 · 在 Choose a topic 中点选 Unable to purchase 并点击 Continue 继续":
    "Fig. 4 · Select Unable to purchase under Choose a topic and click Continue",
  "展开": "Expand",
  "菜单后，点击": "menu, select",
  "，随后点击页面下方的": ", then click the",
  "按钮进入下一步。（不同地区页面措辞可能略有细微差别，选择含义最接近购买或订阅失败的选项即可。）":
    "button below to proceed. (Exact wording may vary slightly by region—choose the option closest to purchase or subscription failure.)",
  "拉至页面底部点击「Get more help」，选择「Live Chat」":
    "Scroll down, click \"Get more help\", and choose \"Live Chat\"",
  "图 5-1 · 跳过上方自助文章，滚动到左下角点击 Get more help":
    "Fig. 5-1 · Skip the self-help articles and click Get more help at the bottom left",
  "图 5-2 · 在弹出的 Contact Options 窗口中点击 Live Chat（在线聊天）":
    "Fig. 5-2 · Click Live Chat in the Contact Options pop-up",
  "系统默认会先展示「Add or Edit Payment Method」和若干常见文章，直接忽略并向下滚动到左下角，点击":
    "Ignore \"Add or Edit Payment Method\" and the suggested help articles—scroll down to the bottom left and click",
  "。在弹出的": ". In the",
  "弹窗中点击": "pop-up window, click",
  "，即可进入实时文字客服渠道。": " to start a real-time text chat with an advisor.",
  "填写联系信息、粘贴英文说明并与客服完成核验":
    "Fill in your details, paste the message template, and verify with support",
  "图 6-1 · Optional 选填项留空即可，在底部 Additional Details 填入英文问题描述":
    "Fig. 6-1 · Leave the Optional fields blank and enter the English description under Additional Details",
  "图 6-2 · 接入人工客服后按提示提供报错的 Apple ID 邮箱并发送英文说明":
    "Fig. 6-2 · Once connected to an advisor, provide your Apple ID email as asked and send the English explanation",
  "图 6-3 · 同意设备端验证弹窗后，客服提交后台解限工单并提示等待周期与注意事项":
    "Fig. 6-3 · After approving the device verification prompt, the advisor submits a backend unlock request and shares the wait time",
  "在聊天前的联系表单中，": "In the pre-chat contact form, fill in ",
  "按报错的 Apple ID 账户信息如实填写；标有":
    "using the affected Apple ID's actual details; fields marked",
  "的": "such as",
  "可直接留空，最后在": "can be left blank; finally, in the",
  "栏粘贴下方英文话术提交即可：": "field, paste the English message below and submit:",
  "英文客服沟通模板（建议直接复制使用）": "English Support Message Template (Ready to Copy)",
  "已复制到剪贴板": "Copied to clipboard",
  "一键复制英文话术": "Copy English Template",
  "中文参考：您好，我使用礼品卡为我的 Apple ID 充值了余额，但在尝试购买/订阅时提示「Your purchase could not be completed」。麻烦帮我复核一下账户状态，我怀疑账户被系统临时限制了购买。":
    "Summary: Hi, I topped up my Apple ID with a gift card, but when trying to purchase or subscribe it says \"Your purchase could not be completed\". Please review my account status—I suspect purchases have been temporarily restricted by the system.",
  "与人工顾问沟通小贴士：": "Tips for chatting with a live advisor: ",
  "接入后客服通常会请您确认": "Once connected, the advisor will usually ask you to confirm your",
  "iCloud / Apple ID 邮箱": "iCloud / Apple ID email",
  "，并向您的苹果设备或受信任号码推送一次身份验证弹窗（提示":
    ", and send a verification pop-up to your Apple device or trusted phone number (prompting",
  "）。点击允许确认后回复": "). Tap Allow to confirm and reply",
  "即可；若客服确认已为您提交后台解限升级（Escalation），请留意记录对话顶部的":
    "to proceed. Once the advisor confirms an escalation has been submitted to lift the restriction, save the",
  "并耐心等待 24～72 小时。": "shown at the top of the chat and wait patiently for 24–72 hours.",
  "底层原理：为什么人工客服审核后就能恢复？":
    "How It Works: Why Does Manual Support Review Fix It?",
  "苹果针对预付礼品卡交易有一套高度自动化的风控网关。当新号充值、异地节点或高频订阅触发阈值时，系统会出于防盗刷保护自动挂起该账户的消费权限，且不向普通用户提供自助解封开关。":
    "Apple runs a highly automated risk-control gateway for prepaid gift card purchases. When a new account top-up, foreign proxy node, or frequent subscription attempts trip a threshold, the system automatically pauses purchasing to prevent fraud—with no self-service toggle to unlock it.",
  "通过 Live Chat 接入人工顾问后，客服会结合您的身份弹窗校验与后台日志核查三件事：":
    "Once connected via Live Chat, an advisor uses your device verification prompt and backend logs to check three things: ",
  "① 确认账户由持有人本人操作": "① the account is operated by its rightful holder",
  "② 确认礼品卡余额正常入账": "② the gift card balance was credited properly",
  "③ 排除黑卡或异常盗刷特征": "③ there are no signs of fraudulent cards or unauthorized activity",
  "。核实无误后，顾问会向后台系统发起账户状态刷新工单，策略同步完成后购买通道便会自动放行。":
    ". Once verified, the advisor submits a backend account status refresh ticket, and purchasing automatically resumes after the policy syncs.",
  "常见问题解答（FAQ）与避坑总结": "FAQ & Key Takeaways",
  "三句话总结最稳操作法": "3-Step Summary for the Safest Fix",
  "1. 碰到「你的购买无法完成」立刻停手，不要连点重试，余额不会丢；2. 直接进苹果官方支持切对应地区 + English，找 Live Chat 发送模板并完成弹窗验证；3. 等满客服告知的 24～72 小时再重新订阅，期间切勿试付。":
    "1. Stop immediately if you see \"Your Purchase Could Not Be Completed\"—do not keep retrying; your balance is safe. 2. Open Apple Support, switch to your account's region + English, start a Live Chat, send the template, and approve the verification pop-up. 3. Wait the full 24–72 hours quoted by support without attempting any payments, then subscribe again.",
  "查看「Apple ID 使用与改密指南」→": "View \"Apple ID Usage & Password Guide\" →",
  "遇到登录异常或账号被禁用？查看「Apple ID异常处理」教程 →":
    "Sign-in error or disabled account? View \"Apple ID Troubleshooting\" →",
};
