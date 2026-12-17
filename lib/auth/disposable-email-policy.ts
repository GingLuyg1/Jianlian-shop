/**
 * Single source of truth for blocking disposable / temporary / throwaway email
 * providers during registration, signup OTP dispatch, and new-email binding.
 *
 * Shared across client (AuthScreen popup) and server API routes so rules never drift.
 */

export const BLOCKED_EMAIL_DOMAINS_SETTING_KEY = "blocked_email_domains";

export const DISPOSABLE_EMAIL_BLOCK_CODE = "DISPOSABLE_EMAIL_BLOCKED";

export const DISPOSABLE_EMAIL_BLOCK_MESSAGE =
  "此邮箱不可用，请更换常用邮箱注册（如 QQ、163、Gmail、Outlook、iCloud 等）。";

/**
 * Mainstream legitimate providers that must NEVER be falsely matched by heuristic rules.
 */
const SAFE_MAINSTREAM_DOMAINS = new Set<string>([
  "gmail.com",
  "googlemail.com",
  "qq.com",
  "vip.qq.com",
  "foxmail.com",
  "163.com",
  "126.com",
  "yeah.net",
  "188.com",
  "sina.com",
  "sina.cn",
  "sohu.com",
  "139.com",
  "189.cn",
  "wo.cn",
  "aliyun.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "yahoo.com",
  "yahoo.co.jp",
  "yahoo.com.hk",
  "yahoo.com.tw",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "zoho.com",
  "zohomail.com",
  "aol.com",
  "gmx.com",
  "gmx.de",
  "gmx.net",
  "mail.ru",
  "yandex.ru",
  "yandex.com",
  "naver.com",
  "daum.net",
  "hanmail.net",
  "fastmail.com",
  "tuta.com",
  "tutanota.com",
  "hey.com",
]);

/**
 * Curated blocklist of known disposable / temporary / throwaway email domains.
 * Subdomains of any listed domain are also automatically rejected.
 */
export const DISPOSABLE_EMAIL_DOMAINS: ReadonlySet<string> = new Set<string>([
  // Observed abuse & popular global / Chinese temporary inbox services
  "blogwoman.com",
  "euploading.com",
  "euploading.net",
  "euploading.org",
  "linshi-email.com",
  "linshiyouxiang.net",
  "linshiyouxiang.com",
  "bccto.me",
  "chacuo.net",
  "027168.com",
  "snapmail.cc",
  "moakt.com",
  "moakt.cc",
  "moakt.ws",
  "tmail.ws",
  "tmailor.com",
  "tmpmail.org",
  "tmpmail.net",
  "mail.tm",
  "mail.gw",
  "fviainboxes.com",
  "fviamail.com",
  "inboxes.com",
  "inboxkitten.com",
  "inboxbear.com",
  "mail7.io",
  "mailpoof.com",
  "emailfake.com",
  "generator.email",
  "fakemail.net",
  "fakeinbox.com",
  "fakemailgenerator.com",
  "tempail.com",
  "minuteinbox.com",
  "emailnax.com",
  "luxusmail.org",
  "cmail.club",
  "cmail.net",
  "cmail.org",
  "zetmail.com",
  "nwytg.net",
  "dropjar.com",
  "gufum.com",
  "tafmail.com",
  "vomoto.com",
  "clrmail.com",
  "emlhub.com",
  "emlpro.com",
  "emltmp.com",
  "zeroe.ml",
  "fexbox.org",
  "fexbox.ru",
  "fexpost.com",
  "mailto.plus",
  "rover.info",
  "chitthi.in",
  "vjuum.com",
  "byom.de",
  "tempr.email",
  "throwam.com",
  "mvrht.net",
  "mvrht.com",
  "haribu.net",

  // 1secmail & rotating temp-mail pool
  "1secmail.com",
  "1secmail.org",
  "1secmail.net",
  "esiix.com",
  "wwjmp.com",
  "vddaz.com",
  "qiott.com",
  "dcctb.com",
  "kzccv.com",
  "laafd.com",
  "txcct.com",
  "dpptd.com",
  "rteet.com",
  "icznn.com",
  "ezztt.com",
  "xojxe.com",
  "yoggm.com",

  // FakeMailGenerator / Armyspy family
  "armyspy.com",
  "cuvox.de",
  "dayrep.com",
  "einrot.com",
  "fleckens.hu",
  "gustr.com",
  "jourrapide.com",
  "rhyta.com",
  "superrito.com",
  "teleworm.com",
  "teleworm.us",

  // Guerrilla Mail family
  "guerrillamail.com",
  "guerrillamail.org",
  "guerrillamail.net",
  "guerrillamail.biz",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamailblock.com",
  "sharklasers.com",
  "grr.la",
  "pokemail.net",
  "spam4.me",

  // Mailinator / YOPmail / 10MinuteMail / Temp-Mail / TrashMail families
  "mailinator.com",
  "mailinator.net",
  "mailinator.org",
  "mailinator2.com",
  "mailin8r.com",
  "mailinater.com",
  "notmailinator.com",
  "tmailinator.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "cool.fr.nf",
  "jetable.fr.nf",
  "courriel.fr.nf",
  "moncourrier.fr.nf",
  "monemail.fr.nf",
  "monmail.fr.nf",
  "10minutemail.com",
  "10minutemail.net",
  "10minutemail.org",
  "10minutemail.co.uk",
  "10minutemail.de",
  "10minmail.de",
  "10mail.org",
  "20minutemail.com",
  "20minutemail.it",
  "20email.eu",
  "30minutemail.com",
  "temp-mail.org",
  "temp-mail.io",
  "temp-mail.ru",
  "tempmail.com",
  "tempmail.net",
  "tempmail.org",
  "tempmail.plus",
  "tempmail.de",
  "tempmail.dev",
  "tempmail.ninja",
  "tempmailo.com",
  "tempmailaddress.com",
  "tempemail.com",
  "tempemail.net",
  "tempinbox.com",
  "tempinbox.co.uk",
  "tempalias.com",
  "tempe-mail.com",
  "tempomail.fr",
  "temporarily.de",
  "temporarioemail.com.br",
  "temporaryemail.net",
  "temporaryforwarding.com",
  "temporaryinbox.com",
  "mytemp.email",
  "trashmail.com",
  "trashmail.net",
  "trashmail.org",
  "trashmail.de",
  "trashmail.at",
  "trashmail.me",
  "trash-mail.com",
  "trash-mail.de",
  "trash-amil.com",
  "trashemail.de",
  "trashmailer.com",
  "trashymail.com",
  "trashymail.net",
  "mytrashmail.com",
  "throwawaymail.com",
  "throwawayemailaddress.com",
  "dispostable.com",
  "disposablemail.com",
  "discard.email",
  "discardmail.com",
  "discardmail.de",
  "maildrop.cc",
  "getnada.com",
  "nada.email",
  "mohmal.com",
  "mailnesia.com",
  "mintemail.com",
  "emailondeck.com",
  "mailcatch.com",
  "mailsac.com",
  "burnermail.io",
  "harakirimail.com",
  "crazymailing.com",
  "dropmail.me",
  "getairmail.com",
  "getonemail.com",
  "mailnull.com",
  "mailscrap.com",
  "mailshell.com",
  "mailsiphon.com",
  "mailslite.com",
  "mailtothis.com",
  "mailzilla.com",
  "mailzilla.org",
  "mailmetrash.com",
  "mailmoat.com",
  "maileater.com",
  "mailexpire.com",
  "mailfreeonline.com",
  "mailincubator.com",
  "mailblocks.com",
  "mailbidon.com",
  "mail-temporaire.fr",
  "mailhero.io",
  "mailtome.de",
  "meltmail.com",
  "mierdamail.com",
  "anonbox.net",
  "binkmail.com",
  "bobmail.info",
  "bspamfree.org",
  "deadaddress.com",
  "dodgeit.com",
  "dodgit.com",
  "dump-email.info",
  "e4ward.com",
  "email60.com",
  "emailias.com",
  "emailtemporario.com.br",
  "ephemail.net",
  "etranquil.com",
  "etranquil.net",
  "etranquil.org",
  "filzmail.com",
  "gishpuppy.com",
  "hmamail.com",
  "incognitomail.com",
  "incognitomail.net",
  "incognitomail.org",
  "jetable.com",
  "jetable.net",
  "jetable.org",
  "kasmail.com",
  "klzlk.com",
  "kurzepost.de",
  "letthemeatspam.com",
  "lhsdv.com",
  "lifebyfood.com",
  "link2mail.net",
  "litedrop.com",
  "lookugly.com",
  "lr78.com",
  "m4ilweb.info",
  "mbx.cc",
  "meinspamschutz.de",
  "messagebeamer.de",
  "mt2009.com",
  "mt2014.com",
  "mycleaninbox.net",
  "myphantomemail.com",
  "myspamless.com",
  "nepwk.com",
  "nervmich.net",
  "nervtmich.net",
  "neverbox.com",
  "no-spam.ws",
  "nobulk.com",
  "noclickemail.com",
  "nomail2me.com",
  "nomorespamemails.com",
  "nospam4.us",
  "nospamfor.us",
  "nospamthanks.info",
  "nowmymail.com",
  "nurfuerspam.de",
  "nwldx.com",
  "objectmail.com",
  "obobbo.com",
  "oneoffemail.com",
  "onewaymail.com",
  "otherinbox.com",
  "outlawspam.com",
  "owlpic.com",
  "pancakemail.com",
  "pjjkp.com",
  "poofy.org",
  "pookmail.com",
  "proxymail.eu",
  "prtnx.com",
  "quickinbox.com",
  "rcpt.at",
  "recode.me",
  "recursor.net",
  "regbypass.com",
  "rmqkr.net",
  "rppkn.com",
  "rtrtr.com",
  "s0ny.net",
  "safetymail.info",
  "safetypost.de",
  "sandelf.de",
  "saynotospams.com",
  "selfdestructingmail.com",
  "sendspamhere.com",
  "shiftmail.com",
  "shitmail.me",
  "shortmail.net",
  "skeefmail.com",
  "slaskpost.se",
  "slopsbox.com",
  "smellfear.com",
  "snakemail.com",
  "sneakemail.com",
  "snkmail.com",
  "sofimail.com",
  "sofort-mail.de",
  "sogetthis.com",
  "soodonims.com",
  "spam.la",
  "spam.su",
  "spamavert.com",
  "spambob.com",
  "spambob.net",
  "spambob.org",
  "spambog.com",
  "spambog.de",
  "spambog.ru",
  "spambox.me",
  "spambox.us",
  "spamcannon.com",
  "spamcannon.net",
  "spamcero.com",
  "spamcon.org",
  "spamcorptastic.com",
  "spamcowboy.com",
  "spamcowboy.net",
  "spamcowboy.org",
  "spamday.com",
  "spamex.com",
  "spamfree24.com",
  "spamfree24.de",
  "spamfree24.eu",
  "spamfree24.info",
  "spamfree24.net",
  "spamfree24.org",
  "spamgourmet.com",
  "spamgourmet.net",
  "spamgourmet.org",
  "spamherelots.com",
  "spamhereplease.com",
  "spamhole.com",
  "spamify.com",
  "spaminator.de",
  "spamkill.info",
  "spaml.com",
  "spaml.de",
  "spammotel.com",
  "spamobox.com",
  "spamoff.de",
  "spamslicer.com",
  "spamspot.com",
  "spamthis.co.uk",
  "spamthisplease.com",
  "spamtrail.com",
  "supergreatmail.com",
  "suremail.info",
  "teewars.org",
  "thanksnospam.info",
  "thisisnotmyrealemail.com",
  "tilien.com",
  "tradermail.info",
  "tyldd.com",
  "uggsrock.com",
  "upliftnow.com",
  "uplipht.com",
  "venompen.com",
  "veryrealemail.com",
  "wegwerfadresse.de",
  "wegwerfemail.com",
  "wegwerfemail.de",
  "wegwerfmail.de",
  "wegwerfmail.net",
  "wegwerfmail.org",
  "wh4f.org",
  "whyspam.me",
  "willselfdestruct.com",
  "wronghead.com",
  "wuzup.net",
  "wuzupmail.net",
  "xagloo.com",
  "xemaps.com",
  "xents.com",
  "xmaily.com",
  "xoxy.net",
  "yep.it",
  "yuurok.com",
  "zehnminutenmail.de",
  "zippymail.info",
  "zoaxe.com",
  "zoemail.org",
]);

/**
 * High-precision domain-label heuristics for obvious throwaway-mail clones
 * (only applied when domain is NOT in SAFE_MAINSTREAM_DOMAINS).
 */
const DISPOSABLE_DOMAIN_PATTERNS: readonly RegExp[] = [
  /(^|[.-])euploading\.[a-z0-9-]+$/i,
  /(^|[.-])(temp-?mail|tmpmail|10min(ute)?mail|20min(ute)?mail|guerrillamail|trash-?mail|throwaway-?mail|disposable-?mail|fake-?mail|yopmail|mailinator|linshi-?(email|youxiang)|burnermail|minuteinbox)\.[a-z0-9.-]+$/i,
];

export function extractEmailDomain(email: string | null | undefined): string {
  const normalized = String(email ?? "").trim().toLowerCase();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === normalized.length - 1) return "";
  return normalized.slice(atIndex + 1).replace(/\.+$/, "");
}

function normalizeExtraBlockedDomains(extraDomains?: readonly string[] | null): Set<string> | null {
  if (!extraDomains || extraDomains.length === 0) return null;
  const set = new Set<string>();
  for (const raw of extraDomains) {
    const cleaned = String(raw ?? "")
      .trim()
      .toLowerCase()
      .replace(/^@+/, "")
      .replace(/\.+$/, "");
    if (cleaned && cleaned.includes(".")) {
      set.add(cleaned);
    }
  }
  return set.size > 0 ? set : null;
}

function matchesDomainOrParent(domain: string, blockSet: ReadonlySet<string>): boolean {
  if (blockSet.has(domain)) return true;
  const parts = domain.split(".");
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join(".");
    if (blockSet.has(parent)) return true;
  }
  return false;
}

export function isDisposableEmail(
  email: string | null | undefined,
  extraBlockedDomains?: readonly string[] | null
): boolean {
  const domain = extractEmailDomain(email);
  if (!domain || !domain.includes(".")) return false;

  // Never allow internal synthetic guest domain to register as a real user
  if (domain === "guest.jianlian.shop" || domain.endsWith(".guest.jianlian.shop")) {
    return true;
  }

  // Always check explicit admin-configured dynamic blocklist first
  const extraSet = normalizeExtraBlockedDomains(extraBlockedDomains);
  if (extraSet && matchesDomainOrParent(domain, extraSet)) {
    return true;
  }

  if (SAFE_MAINSTREAM_DOMAINS.has(domain)) {
    return false;
  }

  if (matchesDomainOrParent(domain, DISPOSABLE_EMAIL_DOMAINS)) {
    return true;
  }

  return DISPOSABLE_DOMAIN_PATTERNS.some((pattern) => pattern.test(domain));
}

export type RegistrationEmailValidationResult =
  | { allowed: true; domain: string }
  | { allowed: false; domain: string; code: typeof DISPOSABLE_EMAIL_BLOCK_CODE; message: string };

export function validateRegistrationEmail(
  email: string | null | undefined,
  extraBlockedDomains?: readonly string[] | null
): RegistrationEmailValidationResult {
  const domain = extractEmailDomain(email);
  if (isDisposableEmail(email, extraBlockedDomains)) {
    return {
      allowed: false,
      domain,
      code: DISPOSABLE_EMAIL_BLOCK_CODE,
      message: DISPOSABLE_EMAIL_BLOCK_MESSAGE,
    };
  }
  return { allowed: true, domain };
}

export function parseBlockedEmailDomainsSetting(settingValue: unknown): string[] {
  if (!settingValue) return [];
  if (Array.isArray(settingValue)) {
    return settingValue.map((v) => String(v ?? "").trim()).filter(Boolean);
  }
  if (typeof settingValue === "string") {
    return settingValue
      .split(/[\s,;]+/)
      .map((v) => v.trim())
      .filter(Boolean);
  }
  if (typeof settingValue === "object" && "domains" in (settingValue as Record<string, unknown>)) {
    const domains = (settingValue as { domains?: unknown }).domains;
    if (Array.isArray(domains)) {
      return domains.map((v) => String(v ?? "").trim()).filter(Boolean);
    }
  }
  return [];
}
