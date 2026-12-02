"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, MapPin, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";

import ToolGlassModalShell, { copyToolText } from "./ToolGlassModalShell";
import { cn } from "@/lib/utils";

type RegionPreset = {
  id: string;
  label: string;
  country: string;
  countryCode: string;
  taxFree?: boolean;
  state: string;
  stateCode: string;
  cities: Array<{
    city: string;
    zipPrefix: string;
    zipDigits: number;
    areaCode: string;
    streets: string[];
  }>;
  phoneFormat: (areaCode: string, rand: (min: number, max: number) => number) => string;
  firstNames: string[];
  lastNames: string[];
};

const US_FIRST = [
  "Liam", "Noah", "Oliver", "Ethan", "Lucas", "Mason", "Logan", "James",
  "Emma", "Olivia", "Ava", "Sophia", "Mia", "Amelia", "Harper", "Chloe",
];
const US_LAST = [
  "Miller", "Anderson", "Taylor", "Thomas", "Moore", "Martin", "Jackson",
  "White", "Harris", "Clark", "Lewis", "Walker", "Hall", "Young", "King", "Wright",
];

const REGION_PRESETS: RegionPreset[] = [
  {
    id: "us-or",
    label: "美国 · 俄勒冈 (OR)",
    country: "United States",
    countryCode: "US",
    taxFree: true,
    state: "Oregon",
    stateCode: "OR",
    cities: [
      {
        city: "Portland",
        zipPrefix: "972",
        zipDigits: 2,
        areaCode: "503",
        streets: ["NW Glisan St", "SE Hawthorne Blvd", "SW Morrison St", "NE Alberta St", "NW 23rd Ave"],
      },
      {
        city: "Beaverton",
        zipPrefix: "970",
        zipDigits: 2,
        areaCode: "971",
        streets: ["SW Cedar Hills Blvd", "SW Canyon Rd", "NW Cornell Rd", "SW Hall Blvd"],
      },
    ],
    phoneFormat: (a, r) => `+1 (${a}) ${r(210, 899)}-${r(1000, 9999)}`,
    firstNames: US_FIRST,
    lastNames: US_LAST,
  },
  {
    id: "us-de",
    label: "美国 · 特拉华 (DE)",
    country: "United States",
    countryCode: "US",
    taxFree: true,
    state: "Delaware",
    stateCode: "DE",
    cities: [
      {
        city: "Wilmington",
        zipPrefix: "198",
        zipDigits: 2,
        areaCode: "302",
        streets: ["N Market St", "Delaware Ave", "W 9th St", "Concord Pike", "Trolley Square"],
      },
      {
        city: "Newark",
        zipPrefix: "197",
        zipDigits: 2,
        areaCode: "302",
        streets: ["E Main St", "S College Ave", "Elkton Rd", "Kirkwood Hwy"],
      },
    ],
    phoneFormat: (a, r) => `+1 (${a}) ${r(210, 899)}-${r(1000, 9999)}`,
    firstNames: US_FIRST,
    lastNames: US_LAST,
  },
  {
    id: "us-mt",
    label: "美国 · 蒙大拿 (MT)",
    country: "United States",
    countryCode: "US",
    taxFree: true,
    state: "Montana",
    stateCode: "MT",
    cities: [
      {
        city: "Billings",
        zipPrefix: "591",
        zipDigits: 2,
        areaCode: "406",
        streets: ["Grand Ave", "Central Ave", "N 27th St", "King Ave W", "Shiloh Rd"],
      },
      {
        city: "Bozeman",
        zipPrefix: "597",
        zipDigits: 2,
        areaCode: "406",
        streets: ["W Main St", "E Babcock St", "N 19th Ave", "S Willson Ave"],
      },
    ],
    phoneFormat: (a, r) => `+1 (${a}) ${r(210, 899)}-${r(1000, 9999)}`,
    firstNames: US_FIRST,
    lastNames: US_LAST,
  },
  {
    id: "us-nh",
    label: "美国 · 新罕布什尔 (NH)",
    country: "United States",
    countryCode: "US",
    taxFree: true,
    state: "New Hampshire",
    stateCode: "NH",
    cities: [
      {
        city: "Nashua",
        zipPrefix: "030",
        zipDigits: 2,
        areaCode: "603",
        streets: ["Daniel Webster Hwy", "Amherst St", "Main St", "Broad St"],
      },
      {
        city: "Manchester",
        zipPrefix: "031",
        zipDigits: 2,
        areaCode: "603",
        streets: ["Elm St", "Hanover St", "Bridge St", "South Willow St"],
      },
    ],
    phoneFormat: (a, r) => `+1 (${a}) ${r(210, 899)}-${r(1000, 9999)}`,
    firstNames: US_FIRST,
    lastNames: US_LAST,
  },
  {
    id: "us-ak",
    label: "美国 · 阿拉斯加 (AK)",
    country: "United States",
    countryCode: "US",
    taxFree: true,
    state: "Alaska",
    stateCode: "AK",
    cities: [
      {
        city: "Anchorage",
        zipPrefix: "995",
        zipDigits: 2,
        areaCode: "907",
        streets: ["W 4th Ave", "Northern Lights Blvd", "Tudor Rd", "Benson Blvd", "Dimond Blvd"],
      },
    ],
    phoneFormat: (a, r) => `+1 (${a}) ${r(210, 899)}-${r(1000, 9999)}`,
    firstNames: US_FIRST,
    lastNames: US_LAST,
  },
  {
    id: "jp-tokyo",
    label: "日本 · 东京 (JP)",
    country: "Japan",
    countryCode: "JP",
    state: "Tokyo",
    stateCode: "13",
    cities: [
      {
        city: "Shibuya-ku",
        zipPrefix: "150-00",
        zipDigits: 2,
        areaCode: "03",
        streets: ["Dogenzaka 2-chome", "Jinnan 1-chome", "Jingumae 4-chome", "Ebisu 1-chome"],
      },
      {
        city: "Shinjuku-ku",
        zipPrefix: "160-00",
        zipDigits: 2,
        areaCode: "03",
        streets: ["Nishishinjuku 3-chome", "Kabukicho 1-chome", "Shinjuku 5-chome"],
      },
    ],
    phoneFormat: (a, r) => `+81 ${a}-${r(3100, 6999)}-${r(1000, 9999)}`,
    firstNames: ["Haruto", "Ren", "Sora", "Yuto", "Yui", "Hina", "Aoi", "Sakura"],
    lastNames: ["Sato", "Suzuki", "Takahashi", "Tanaka", "Watanabe", "Ito", "Yamamoto", "Nakamura"],
  },
  {
    id: "uk-london",
    label: "英国 · 伦敦 (UK)",
    country: "United Kingdom",
    countryCode: "GB",
    state: "Greater London",
    stateCode: "LDN",
    cities: [
      {
        city: "London",
        zipPrefix: "SW1A ",
        zipDigits: 0,
        areaCode: "20",
        streets: ["Baker Street", "Oxford Street", "Kensington High St", "King's Road", "Regent Street"],
      },
    ],
    phoneFormat: (a, r) => `+44 ${a} ${r(7100, 7999)} ${r(1000, 9999)}`,
    firstNames: ["Arthur", "George", "Harry", "Jack", "Amelia", "Isla", "Grace", "Freya"],
    lastNames: ["Smith", "Jones", "Williams", "Brown", "Davies", "Evans", "Wilson", "Thomas"],
  },
  {
    id: "hk",
    label: "中国香港 (HK)",
    country: "Hong Kong",
    countryCode: "HK",
    taxFree: true,
    state: "Hong Kong Island",
    stateCode: "HK",
    cities: [
      {
        city: "Central",
        zipPrefix: "999077",
        zipDigits: 0,
        areaCode: "852",
        streets: ["Queen's Road Central", "Des Voeux Road Central", "Connaught Road Central", "Wellington Street"],
      },
      {
        city: "Tsim Sha Tsui",
        zipPrefix: "999077",
        zipDigits: 0,
        areaCode: "852",
        streets: ["Nathan Road", "Canton Road", "Cameron Road", "Mody Road"],
      },
    ],
    phoneFormat: (a, r) => `+${a} ${r(5100, 9899)} ${r(1000, 9999)}`,
    firstNames: ["Kelvin", "Jason", "Raymond", "Marcus", "Wing", "Chloe", "Suki", "Tiffany"],
    lastNames: ["Chan", "Lee", "Wong", "Cheung", "Lau", "Lam", "Ng", "Ho"],
  },
  {
    id: "tr-ist",
    label: "土耳其 · 伊斯坦布尔 (TR)",
    country: "Turkey",
    countryCode: "TR",
    state: "Istanbul",
    stateCode: "34",
    cities: [
      {
        city: "Kadikoy",
        zipPrefix: "347",
        zipDigits: 2,
        areaCode: "216",
        streets: ["Bagdat Caddesi", "Bahariye Caddesi", "Moda Caddesi", "Sogutlucesme Caddesi"],
      },
      {
        city: "Besiktas",
        zipPrefix: "343",
        zipDigits: 2,
        areaCode: "212",
        streets: ["Barbaros Bulvari", "Nispetiye Caddesi", "Ciragan Caddesi"],
      },
    ],
    phoneFormat: (a, r) => `+90 ${a} ${r(210, 599)} ${r(10, 99)} ${r(10, 99)}`,
    firstNames: ["Emre", "Can", "Kerem", "Mert", "Elif", "Zeynep", "Defne", "Selin"],
    lastNames: ["Yilmaz", "Kaya", "Demir", "Celik", "Sahin", "Yildiz", "Aydin", "Ozdemir"],
  },
];

type GeneratedAddress = {
  fullName: string;
  firstName: string;
  lastName: string;
  street: string;
  city: string;
  state: string;
  stateCode: string;
  zip: string;
  phone: string;
  country: string;
  countryCode: string;
  birthday: string;
};

function secureInt(min: number, max: number): number {
  const range = max - min + 1;
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return min + (arr[0] % range);
  }
  return min + Math.floor(Math.random() * range);
}

function pick<T>(list: readonly T[]): T {
  return list[secureInt(0, list.length - 1)];
}

function buildAddress(preset: RegionPreset): GeneratedAddress {
  const cityInfo = pick(preset.cities);
  const firstName = pick(preset.firstNames);
  const lastName = pick(preset.lastNames);
  const streetNo = secureInt(101, 4899);
  const apt = secureInt(1, 3) === 1 ? `, Apt ${secureInt(101, 908)}` : "";
  const street =
    preset.countryCode === "JP"
      ? `${pick(cityInfo.streets)}-${secureInt(1, 18)}-${secureInt(1, 12)}`
      : `${streetNo} ${pick(cityInfo.streets)}${apt}`;

  let zip = cityInfo.zipPrefix;
  if (preset.countryCode === "GB") {
    const letters = "ABCDEFGHJKLMNPRSTUWXYZ";
    zip = `${pick(["SW1A", "W1D", "EC2R", "NW1", "SE1"])} ${secureInt(1, 9)}${letters[secureInt(0, letters.length - 1)]}${letters[secureInt(0, letters.length - 1)]}`;
  } else if (cityInfo.zipDigits > 0) {
    const min = Math.pow(10, cityInfo.zipDigits - 1);
    const max = Math.pow(10, cityInfo.zipDigits) - 1;
    zip = `${cityInfo.zipPrefix}${secureInt(min, max)}`;
  }

  const year = secureInt(1988, 2002);
  const month = String(secureInt(1, 12)).padStart(2, "0");
  const day = String(secureInt(1, 28)).padStart(2, "0");

  return {
    fullName: `${firstName} ${lastName}`,
    firstName,
    lastName,
    street,
    city: cityInfo.city,
    state: preset.state,
    stateCode: preset.stateCode,
    zip,
    phone: preset.phoneFormat(cityInfo.areaCode, secureInt),
    country: preset.country,
    countryCode: preset.countryCode,
    birthday: `${year}-${month}-${day}`,
  };
}

export default function TaxFreeAddressToolModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [regionId, setRegionId] = useState<string>("us-or");
  const [record, setRecord] = useState<GeneratedAddress | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const preset = REGION_PRESETS.find((r) => r.id === regionId) ?? REGION_PRESETS[0];

  const regenerate = useCallback(
    (targetPreset: RegionPreset = preset) => {
      setRecord(buildAddress(targetPreset));
    },
    [preset],
  );

  useEffect(() => {
    if (open) {
      setRecord(buildAddress(preset));
    }
  }, [open, preset]);

  const handleCopy = async (key: string, value: string, label: string) => {
    const ok = await copyToolText(value);
    if (ok) {
      setCopiedKey(key);
      toast.success(`已复制${label}`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
    } else {
      toast.error("复制失败，请手动选中复制");
    }
  };

  const handleCopyAll = async () => {
    if (!record) return;
    const text = [
      `Name: ${record.fullName}`,
      `Street: ${record.street}`,
      `City: ${record.city}`,
      `State/Province: ${record.state} (${record.stateCode})`,
      `Postal Code: ${record.zip}`,
      `Country: ${record.country} (${record.countryCode})`,
      `Phone: ${record.phone}`,
      `Birthday: ${record.birthday}`,
    ].join("\n");
    await handleCopy("all", text, "整套账单地址");
  };

  const fields = record
    ? [
        { key: "fullName", label: "姓名 (Full Name)", value: record.fullName },
        { key: "firstLast", label: "名 / 姓 (First / Last)", value: `${record.firstName} / ${record.lastName}` },
        { key: "street", label: "街道地址 (Street Address)", value: record.street },
        { key: "city", label: "城市 (City)", value: record.city },
        { key: "state", label: "州 / 省 (State)", value: `${record.state} (${record.stateCode})` },
        { key: "zip", label: "邮编 (ZIP / Postal Code)", value: record.zip },
        { key: "phone", label: "电话号码 (Phone)", value: record.phone },
        { key: "country", label: "国家 / 地区 (Country)", value: `${record.country} (${record.countryCode})` },
        { key: "birthday", label: "参考出生日期 (DOB)", value: record.birthday },
      ]
    : [];

  return (
    <ToolGlassModalShell
      open={open}
      onClose={onClose}
      title="海外免税州账单地址生成器"
      subtitle="专为美区/日区/英区/港区/土区 Apple ID、AI 订阅与礼品卡账单地址打造"
      icon={<MapPin className="h-5 w-5" />}
      iconGradient="from-amber-500 to-orange-600"
      testId="tool-modal-address"
    >
      <div className="space-y-4">
        {/* 地区选择 */}
        <div className="rounded-2xl border border-orange-100/90 bg-white/80 p-3.5 sm:p-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">选择国家 / 免税州地区</span>
            <span className="text-[11px] text-slate-400">标注「免税」的美国州在 App Store / 消费订阅时免收州销售税</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REGION_PRESETS.map((item) => {
              const active = item.id === regionId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRegionId(item.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition",
                    active
                      ? "border-orange-400 bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white shadow-sm"
                      : "border-slate-200/90 bg-white text-slate-700 hover:border-orange-300 hover:bg-orange-50/50",
                  )}
                >
                  <span>{item.label}</span>
                  {item.taxFree ? (
                    <span
                      className={cn(
                        "rounded px-1 py-0.5 text-[10px] font-semibold leading-none",
                        active ? "bg-white/25 text-white" : "bg-emerald-50 text-emerald-700",
                      )}
                    >
                      免税
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* 操作条 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <Sparkles className="h-3.5 w-3.5 text-orange-500" />
            <span>点击任意字段右侧即可单项复制，格式符合当地邮编与区号规范</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => regenerate()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:text-orange-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              换一套地址
            </button>
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
            >
              {copiedKey === "all" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              复制整套资料
            </button>
          </div>
        </div>

        {/* 字段卡片 */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map((field) => (
            <div
              key={field.key}
              className="group flex items-center justify-between gap-2 rounded-xl border border-orange-100/90 bg-white/90 px-3.5 py-2.5 transition hover:border-orange-300/90"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-400">{field.label}</div>
                <div className="mt-0.5 truncate font-mono text-[13px] font-semibold text-slate-900">
                  {field.value}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(field.key, field.value, field.label.split(" ")[0])}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50 text-slate-500 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
                title={`复制${field.label}`}
              >
                {copiedKey === field.key ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          ))}
        </div>

        <p className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-5 text-amber-900">
          提示：生成资料仅供海外数字服务账单地址填写、开发测试与账号区域匹配参考，请勿用于任何违法或欺诈用途。
        </p>
      </div>
    </ToolGlassModalShell>
  );
}
