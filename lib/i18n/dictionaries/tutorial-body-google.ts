/**
 * English translations for Google tutorial pages:
 * - Google Country/Region Change Guide (GoogleRegionTutorial)
 * - Google QR-to-SMS Verification Helper Guide (GoogleQrSmsTutorial)
 * - Disabled Google Account Appeal Guide (GoogleAppealTutorial)
 */
export const TUTORIAL_BODY_GOOGLE_EN_MAP: Record<string, string> = {
  // GoogleRegionTutorial.tsx
  "遇到 Google 桌面端强制要求手机扫码验证 (MO-SMS)？":
    "Stuck on Google desktop's mandatory phone QR verification (MO-SMS)?",
  "推荐使用开源神器": "Try the open-source",
  "扩展插件，一键降级回传统的 6 位短信验证码。":
    "browser extension to downgrade back to classic 6-digit SMS verification codes in one click.",
  "查看扫码降级教程": "View QR-to-SMS Guide",
  "核心前提准备（必看）": "Essential Prerequisites (Read First)",
  "关闭定位权限": "Disable Location Services",
  "：在操作前，请关闭电脑或手机的系统定位服务，尤其是关闭浏览器和 Google 相关 App 的位置权限，防止 IP 与物理 GPS 冲突。":
    ": Before starting, turn off system location services on your computer or phone—especially location permissions for your browser and Google apps—to prevent conflicts between your IP and physical GPS.",
  "目标国家 IP 养号": "Warm Up Your Account on a Target-Country IP",
  "：必须全程使用您希望转入的":
    ": You must sign in throughout the entire process using a ",
  "目标国家（如美国）纯净原生节点":
    "clean, native IP node in your target country (e.g., United States)",
  "登录。建议提前稳定登录并日常使用几天，避免节点频繁变动或被判定为异常代理，可大幅提升修改成功率。":
    ". We recommend staying signed in steadily for a few days of normal use beforehand and avoiding frequent IP switching or suspicious proxies—this significantly improves your success rate.",
  "第一阶段：修改 Google 账户服务条款区域（主账号国家）":
    "Phase 1: Change Google Account Terms of Service Region (Primary Country)",
  "步骤 1": "Step 1",
  "检查当前账号归属地": "Check Your Current Account Country",
  "保持目标国家网络环境，浏览器打开 Google 服务条款页面。滑动至页面最底部，查看左下角的":
    "While connected to your target country's network, open the Google Terms of Service page in your browser. Scroll to the very bottom and check the ",
  "「国家/地区版本」": "Country version",
  "。若已显示为目标国家（如美国），说明主条款已自动对齐；若仍为其他地区，请继续进行步骤 2。":
    " in the bottom-left corner. If it already shows your target country (e.g., United States), your primary Terms are already aligned; if it still shows another region, proceed to Step 2.",
  "访问 Google 服务条款页面": "Open Google Terms of Service",
  "图 1：查看服务条款底部的国家/地区版本":
    "Figure 1: Check the Country version at the bottom of the Terms of Service page",
  "步骤 2": "Step 2",
  "提交官方国家/地区关联更改表单":
    "Submit the Official Country Association Change Form",
  "若未自动切换，请登录后访问 Google 官方提供的「账号关联地区更改请求」表单。":
    "If it did not switch automatically, sign in and open Google's official Country Association Change Request form.",
  "表单填写技巧：": "Tips for Filling Out the Form:",
  "选择国家/地区": "Select Country/Region",
  "：选择目标国家（如：美国）。":
    ": Choose your target country (e.g., United States).",
  "选择州": "Select State",
  "：建议选择": ": We recommend selecting a ",
  "免税州": "tax-free state",
  "（如俄勒冈 Oregon、特拉华 Delaware、蒙大拿 Montana、阿拉斯加 Alaska 等）。":
    " (such as Oregon, Delaware, Montana, or Alaska).",
  "更改原因": "Reason for Change",
  "：勾选「其他原因」或「我住在这里」。":
    ': Select "Other reason" or "I live here".',
  "原因陈述": "Explanation",
  "：可简要填写“因长期在当地生活与工作，需使用美区特定服务（如 Gemini / Google Voice），申请将账号关联归属地变更为当前地区”。":
    ': You can briefly write: "I have been living and working locally long-term and need access to US-region services (such as Gemini / Google Voice), so I am requesting to update my account\'s associated country to my current region."',
  "打开 Google 国家/地区关联更改表单":
    "Open Google Country Association Change Form",
  "图 2：填写账号关联地区更改请求表单":
    "Figure 2: Fill out the Country Association Change Request form",
  "第二阶段：修改 Google Play 商店与锁区/转区（关键步骤）":
    "Phase 2: Change & Lock Your Google Play Store Region (Key Steps)",
  "清理与关闭旧的付款资料": "Clean Up & Close Your Old Payments Profile",
  "Google 付款中心 (pay.google.com)": "Google Payments Center (pay.google.com)",
  "，点击顶部导航栏的": ", click ",
  "【设置】": "Settings",
  "，滑动到最下方找到「支付资料状态」，点击":
    ' in the top navigation bar, scroll to the bottom to find "Payments profile status", and click ',
  "【关闭支付资料】": "Close payments profile",
  "，按提示确认关闭。": ", then follow the prompts to confirm.",
  "图 3：在付款中心设置中关闭旧的支付资料":
    "Figure 3: Close your old payments profile in Payments Center settings",
  "进入钱包添加支付方式": "Add a Payment Method",
  "关闭旧资料并刷新页面后，点击进入":
    "After closing the old profile and refreshing the page, go to the ",
  "【支付方式】": "Payment methods",
  "选项卡，页面将提示「尚未添加付款方式？」，点击蓝色的":
    ' tab. The page will show "No payment methods yet?" — click the blue ',
  "【添加支付方式】": "Add a payment method",
  "图 4：点击添加支付方式进入锁区绑定流程":
    "Figure 4: Click Add a payment method to begin the region-lock binding process",
  "步骤 3：绑定目标国家卡片（核心要点）":
    "Step 3: Bind a Target-Country Card (Core Step)",
  "境外银行卡与虚拟信用卡获取说明：":
    "How to Get an International Card or Virtual Credit Card:",
  "如果你有境外银行卡": "If you have an international bank card",
  "，直接输入卡号、持卡人姓名并配合目标地区真实账单地址即可；":
    ", simply enter the card number and cardholder name along with a real billing address in your target region;",
  "如果你没有境外银行卡": "If you don't have an international bank card",
  "，可以联系我们在线客服购买虚拟信用卡（专门配套用于 Google 绑卡、锁区、改区与海外订阅消费）。":
    ", you can contact our live support to purchase a virtual credit card (specifically compatible with Google card binding, region locking, region switching, and international subscriptions).",
  "联系在线客服购买虚拟信用卡": "Contact Live Support for a Virtual Card",
  "账单地址填写提示": "Billing Address Tips",
  "：国家/地区选择美国（US），街道地址、市/区、州和邮编建议通过真实地址生成工具生成对应免税州的真实地址填入。":
    ": Set Country/Region to United States (US), and use a real-address generator to fill in a valid street address, city, state, and ZIP code from a tax-free state.",
  "* 小技巧：在最后点击保存时，即使由于风控或预授权提示发卡机构拒绝，也":
    "* Pro Tip: When clicking Save at the end, even if the issuer declines the card due to risk checks or pre-authorization, simply ",
  "直接点击取消": "click Cancel",
  "。此时后台已将该 Google 账号的 Play 商店档案成功固定锁定为该目标国家！":
    ". By that point, Google's backend has already locked your Google account's Play Store profile to the target country!",
  "图 5：填写卡号及目标国家账单地址进行锁区":
    "Figure 5: Enter card details and a target-country billing address to lock the region",
  "第三阶段：手机端 Google Play 查验与注意事项":
    "Phase 3: Verify on Mobile Google Play & Important Notes",
  "手机端 Google Play 查验": "Verify on Mobile Google Play",
  "稍等片刻让数据同步完成，在安卓手机上打开":
    "Wait a moment for the data to sync, then on your Android phone open",
  "Google Play 商店": "Google Play Store",
  "→ 点击右上角头像 →": "→ tap your profile icon in the top-right corner →",
  "【常规】": "General",
  "【账号和设备偏好设置】": "Account and device preferences",
  "此时在「国家/地区和个人资料」一栏中，即可看到已显示为":
    'Under "Country and profiles", you should now see your ',
  "目标国家（如美国）并带有蓝色勾选图标":
    "target country (e.g., United States) with a blue checkmark",
  "，证明换区已大功告成！": ", confirming that the region change is complete!",
  "图 6：Google Play 成功切换为目标国家并锁定":
    "Figure 6: Google Play successfully switched and locked to the target country",
  "一年限改一次规则": "Once-Per-Year Limit",
  "：Google 官方对 Play 商店的区域切换有严格的一年周期限制，换区成功后一年内将无法再次随意切换，请谨慎确定目标区域。":
    ": Google strictly enforces a 12-month cooldown on Play Store country changes. Once switched, you cannot change your region again for one year, so choose your target country carefully.",
  "余额清空说明": "Remaining Balance Policy",
  "：如果旧区域还有 Google Play 礼品卡充值余额，关闭旧资料或换区会导致旧区域余额无法跨区转移使用，请在换区前用尽。":
    ": If you have remaining Google Play gift card balance in your old region, closing the old payments profile or switching countries will prevent you from transferring or spending it across regions. Spend any remaining balance first.",
  "家庭组影响": "Google Family Group Impact",
  "：若账号当前加入了 Google Family 家庭组，通常无法直接跨区，需先退出家庭组后再执行换区操作。":
    ": If your account is currently part of a Google Family group, you generally cannot change regions directly—leave the family group before proceeding.",

  // GoogleQrSmsTutorial.tsx
  "当前环境不支持一键复制，请手动复制":
    "One-click copy is not supported in this browser; please copy manually",
  "Google 官方降级协议 · 极客开源扩展":
    "Official Google Fallback Protocol · Open-Source Extension",
  "Google 扫码降级为短信验证码神器":
    "Google QR-to-SMS Verification Downgrade Tool",
  "解决 Google 桌面端强制要求跨设备手机扫码（MO-SMS / GMS 国际短信）卡死难题。 通过 Chrome 扩展":
    "Fix the issue where Google desktop forces cross-device phone QR verification (MO-SMS / GMS international SMS). With the Chrome extension",
  "，一键无损降级回传统的「输入手机号接收 6 位验证码」流程！":
    ', seamlessly downgrade back to the classic "enter phone number to receive a 6-digit SMS code" flow in one click!',
  "本站极速下载 (v1.1.0 ZIP)": "Direct Fast Download (v1.1.0 ZIP)",
  "GitHub 开源主页": "GitHub Open-Source Repo",
  "PAIN_POINT_ANALYSIS // 谷歌扫码风控拦路虎":
    "PAIN_POINT_ANALYSIS // GOOGLE QR VERIFICATION ROADBLOCK",
  "为什么桌面端频繁弹出无法通过的二维码？":
    "Why Does Desktop Keep Showing an Unpassable QR Code?",
  "传统卡点：强制跨设备扫码 (MO-SMS)":
    "The Roadblock: Forced Cross-Device QR Scan (MO-SMS)",
  "Google 在 PC 浏览器验证时，越来越强制推送":
    "During desktop browser verification, Google increasingly forces users onto the",
  "页面。 扫码后要求手机向海外网关发送一条带验证码的国际短信，或者要求硬件绑定的海外 GMS Android 手机，国内用户和普通接码卡几乎 100% 卡死。":
    "page. Scanning the QR code requires your phone to send an outbound international SMS with a verification token to an overseas gateway, or requires a hardware-bound overseas GMS Android device—blocking most mainland users and standard SMS-only SIM cards almost 100% of the time.",
  "本工具方案：官方 Fallback 降级短信验证":
    "The Solution: Official Fallback Downgrade to SMS",
  "插件自动读取页面二维码中的验证 Token，模拟非 Android 移动设备触发 Google 官方的降级状态码":
    "The extension automatically reads the verification token embedded in the QR code and emulates a non-Android mobile device to trigger Google's official fallback status code",
  "。 页面立即转为传统的「输入手机号接收 6 位验证码」，支持全球任意能够收短信的真实号码！":
    '. The page immediately switches to the classic "enter phone number to receive a 6-digit SMS code" screen, compatible with any real mobile number worldwide that can receive SMS!',
  "四步实操图文指南（保姆级）": "4-Step Walkthrough Guide (Beginner-Friendly)",
  "全程仅需 2 分钟，无需敲写复杂代码。":
    "Takes just 2 minutes from start to finish—no coding required.",
  "下载并安装 Google QR SMS Helper 扩展":
    "Download & Install the Google QR SMS Helper Extension",
  "点击上方按钮下载": "Click the button above to download",
  "并解压为文件夹。": "and extract it into a folder.",
  "Chrome / Edge 安装操作：": "Chrome / Edge Installation Steps:",
  "浏览器地址栏输入：": "Enter in your browser's address bar:",
  "扩展管理地址": "Extensions page URL",
  "（Edge 用户可输入": "(Edge users can enter",
  "在扩展管理页面右上角，勾选开启":
    "In the top-right corner of the Extensions page, toggle on ",
  "「开发者模式」": "Developer mode",
  "点击左上角": "In the top-left corner, click ",
  "「加载已解压的扩展程序」": "Load unpacked",
  "选择刚才解压出来的": "Select the extracted",
  "文件夹即可安装完成。": "folder to finish the installation.",
  "访问 Google Cloud Console 触发官方验证流":
    "Open Google Cloud Console to Trigger the Official Verification Flow",
  "登录您的 Google 账号，访问官方控制台页面：":
    "Sign in to your Google account and open the official console:",
  "访问 https://console.cloud.google.com/":
    "Visit https://console.cloud.google.com/",
  "核心触发操作：": "Key Trigger Steps:",
  "在页面右上角导航栏中，点击": "In the top-right navigation bar, click the ",
  "「激活 Cloud Shell」": "Activate Cloud Shell",
  "图标（形状为": " icon (shaped like the",
  "终端符号）。": "terminal symbol).",
  "（也可以直接点击插件悬浮框上的快捷按钮「1. 自动点击 Cloud Shell 终端图标」）。":
    '(You can also click the shortcut button "1. Auto-click Cloud Shell terminal icon" in the extension\'s floating panel.)',
  "页面若弹出": "If a ",
  "「需要验证您的身份」": "Verify it's you",
  "弹窗，点击蓝色的": " dialog pops up, click the blue ",
  "「验证」": "Verify",
  "（Verify）按钮。": " button.",
  "此时系统将生成一个纯净且无嵌套 OAuth 重定向污染的官方升级流凭据（Continuation Token）。":
    "This generates a clean official step-up verification Continuation Token free of nested OAuth redirect issues.",
  "在二维码扫码页面，点击「⚡ 一键降级到短信选择框」":
    'On the QR Verification Page, Click "⚡ One-Click Downgrade to SMS"',
  "如果 Google 页面跳转到了扫码验证界面（URL 包含":
    "When Google redirects to the QR code verification screen (URL contains",
  "点击屏幕右下角的悬浮按钮：":
    "Click the floating button in the bottom-right corner:",
  "点击插件注入的绿色/高亮悬浮按钮":
    "Click the green/highlighted floating button injected by the extension: ",
  "「⚡ 一键降级到短信选择框」": "⚡ One-Click Downgrade to SMS",
  "。 插件将瞬间完成二维码本地解码与跨设备 fallback 协议锁定，约 1~2 秒后页面将自动重定向！":
    ". The extension will instantly decode the QR code locally and lock the cross-device fallback protocol, automatically redirecting the page in 1–2 seconds!",
  "输入手机号，接收 6 位验证码完成解锁":
    "Enter Your Phone Number & Receive the 6-Digit SMS Code",
  "页面重定向后，将直接呈现经典的短信/语音验证码选择页（":
    "After redirecting, you will see the classic SMS / voice verification selection page (",
  "在选项中勾选": "Select ",
  "「短信 (Text message / SMS)」": "Text message (SMS)",
  "输入您的手机号码（支持您购买的实体 SIM 卡或自己的国内/海外手机号）。":
    "Enter your phone number (works with physical SIM cards you purchased or your own domestic/international mobile number).",
  "点击「下一步」，手机收到": 'Click "Next", enter the',
  "6 位验证码后回填提交，即可彻底完成 Google 账号的身份验证！":
    "6-digit verification code sent to your phone, and submit to complete Google account verification!",
  "HOW_IT_WORKS // 核心降级协议原理解密":
    "HOW_IT_WORKS // FALLBACK PROTOCOL BREAKDOWN",
  "Native BarcodeDetector 解码": "Native BarcodeDetector Decoding",
  "：插件利用现代浏览器原生 DOM API 秒级捕获并解码网页内生成的二维码 Canvas/Img，提取出真实的":
    ": Uses modern browsers' native DOM API to capture and decode the rendered QR code Canvas/Img in milliseconds, extracting the genuine",
  "验证请求。": "verification request.",
  "协议降级锁定": "Protocol Fallback Lock",
  "：向 Google 后台发送 RPC 请求，主动上报非 Android 终端环境，促使 Google 服务端返回官方 Fallback 状态":
    ": Sends an RPC request to Google's backend reporting a non-Android client environment, prompting Google's server to return the official fallback status",
  "iPadOS 全链路伪装": "Full-Chain iPadOS Spoofing",
  "：利用 Chrome 的": ": Uses Chrome's",
  "在整个身份验证链路上伪装为 iPad Mini（iOS），规避 Android GMS 的硬件静默短信强校验。":
    "API to emulate an iPad Mini (iOS) across the entire verification flow, bypassing Android GMS hardware silent-SMS enforcement.",
  "技术分享与交流须知": "Technical Sharing Notice",
  "教程仅供实操分享与经验交流":
    "For Practical Sharing & Educational Discussion Only",
  "本教程及配套开源辅助工具仅供网络运维实操与协议研究分享，旨在解析 Google 跨设备身份验证 Fallback 机制，不构成任何商业承诺或一对一技术代办。因第三方平台风控规则动态演进，若遇特定节点风控或运营商号段限制，建议优化网络环境或更换纯净号段实操。":
    "This guide and its companion open-source extension are provided solely for practical networking reference and protocol research into Google's cross-device authentication fallback mechanism. They do not constitute a commercial guarantee or 1-on-1 managed service. Because third-party risk-control policies evolve continuously, if you encounter node restrictions or carrier range blocks, we recommend improving your network environment or trying a cleaner number range.",
  "开放知识库": "Open Knowledge Base",
  "经验分享 · 自由探讨": "Community Insights · Open Discussion",

  // GoogleAppealTutorial.tsx
  "登录被停用的账号": "Sign In to the Disabled Account",
  "用被停用的账号登录 Google，页面会提示「账号已停用」。":
    'Sign in to Google with your disabled account; the page will display "Account disabled".',
  "点「开始申诉」": 'Click "Start appeal"',
  "点击页面上的「开始申诉」（英文界面显示为 Start appeal）。":
    'Click the "Start appeal" button shown on the page.',
  "验证身份": "Verify Your Identity",
  "按提示填写身份验证器动态验证码，或辅助邮箱收到的验证码。":
    "Follow the prompts to enter your authenticator app code or the verification code sent to your recovery email.",
  "粘贴申诉模板": "Paste the Appeal Template",
  "在申诉理由输入框中粘贴下方英文模板，并按实际情况微调。":
    "Paste the English template below into the appeal reason field and adjust it to match your actual situation.",
  "提交并等邮件": "Submit & Watch Your Email",
  "填一个可收信的联系邮箱，只提交一次，留意收件箱与垃圾邮件。":
    "Provide a reachable contact email, submit only once, and monitor both your inbox and spam folder.",
  "模板中的网络环境与地区变更说明，请根据自己的真实使用情况微调，内容真实、简短更容易通过审核。":
    "Tailor the network and location-change details in the template to your real situation—truthful, concise appeals are more likely to be approved.",
  "申诉理由请使用英文填写，直接复制下方英文模板修改后粘贴即可。":
    "Submit your appeal reason in English—simply copy the template below, customize it, and paste it in.",
  "只提交一次，切勿在短时间内反复重复提交，否则容易被系统直接忽略或加重风控。":
    "Submit only once. Avoid sending multiple duplicate appeals within a short period, as repeated submissions may be ignored or trigger stricter risk flags.",
  "审核结果会发送到你填写的联系邮箱，等待期间请同时检查收件箱与垃圾邮件文件夹。":
    "The review decision will be sent to the contact email you provided—check both your inbox and spam/junk folder while waiting.",
  "申诉不保证一定通过。如果首次被拒，不要立刻连续重新提交，建议间隔一段时间补充更清晰的使用说明后再尝试。":
    "Approval is not guaranteed. If your first appeal is denied, do not resubmit immediately; wait a while and try again with clearer usage details.",
  "保持节点长期稳定": "Keep Your IP Node Stable",
  "尽量固定使用支持地区的稳定纯净网络节点，避免频繁跨国家或跨地区切换 IP 地址。":
    "Stick to a clean, stable network node in a supported region and avoid frequently jumping IP addresses across countries or regions.",
  "循序渐进修改安全设置": "Update Security Settings Gradually",
  "账号恢复后先保持正常日常使用，辅助邮箱、密码、两步验证等安全设置按顺序分步慢慢修改，切忌刚解封就集中修改全部敏感资料。":
    "After recovery, use the account normally first and update sensitive security settings (recovery email, password, 2-Step Verification) one at a time over time—never change everything all at once right after reinstatement.",
  "遇到登录风控优先温和验证": "Handle Login Risk Checks Gently",
  "如果后续登录弹出桌面端强制扫码验证（MO-SMS）或地区异常提示，请勿反复暴力重试，可按站内对应教程规范处理。":
    "If future sign-ins trigger desktop forced QR verification (MO-SMS) or region alerts, do not repeatedly brute-force retries—follow our corresponding guides on this site instead.",
  "Google 账号登录提示「账号已停用」怎么申诉？":
    "How to Appeal a Disabled Google Account",
  "谷歌账号登录时提示": "When signing in to your Google account shows ",
  "「账号已停用」": '"Account disabled"',
  "，最常见原因之一是网络环境不稳定或频繁切换国家/地区，导致被 Google 安全系统判定为异常活动。遇到此情况可按以下 5 步提交官方申诉，并直接使用下方的":
    ", one of the most common causes is an unstable network or frequent country/region switching that Google's security system flags as unusual activity. Follow the 5 steps below to file an official appeal using the ",
  "英文申诉模板（支持一键复制）":
    "English appeal template below (one-click copy)",
  "在哪里提交申诉（谷歌账号申诉 5 步）":
    "Where to Submit an Appeal (5-Step Process)",
  "谷歌账号申诉 5 步流程": "5-Step Google Account Appeal Flow",
  "操作流程示意": "Step-by-Step Overview",
  "重要提醒：模板里的 xxxx@gmail.com 记得换成你被停用的真实账号！":
    "Important: Remember to replace xxxx@gmail.com in the template with your actual disabled Gmail address!",
  "英文申诉模板（可直接复制）": "English Appeal Template (Ready to Copy)",
  "输入被停用的 Google 邮箱（可选，输入后自动替换模板中的 xxxx@gmail.com）":
    "Enter your disabled Google email (optional — automatically replaces xxxx@gmail.com in the template)",
  "例如：yourname@gmail.com": "e.g. yourname@gmail.com",
  "已复制英文模板": "English Template Copied",
  "一键复制英文模板": "Copy English Template",
  "英文申诉原文（复制到申诉输入框）":
    "English Appeal Text (Paste into the Appeal Form)",
  "请记得将 xxxx@gmail.com 替换为你的账号":
    "Remember to replace xxxx@gmail.com with your account",
  "已自动填入：": "Auto-filled: ",
  "中文意思：": "Summary:",
  "您好，我的账号是": "Hello, my account is",
  "。因出行期间访问 Google 服务时网络环境不稳定、共享 IP 频繁切换，导致账号可能被系统误判停用。这个账号对我非常重要，诚恳希望您能协助复核并恢复访问，非常感谢您的帮助。":
    ". While accessing Google services during travel on an unstable network with frequently changing shared IPs, my account appears to have been mistakenly disabled. This account is very important to me—I sincerely ask that you review and help restore access. Thank you very much for your help.",
  "三": "3",
  "提交时注意事项": "Important Notes Before Submitting",
  "四": "4",
  "恢复以后怎么避免再次被停用":
    "How to Prevent Your Account From Being Disabled Again",
  "Google 扫码降级为短信教程": "Google QR-to-SMS Guide",
  "Google 修改国家/地区教程": "Google Country/Region Change Guide",
  "联系在线客服协助": "Contact Live Support",
};
