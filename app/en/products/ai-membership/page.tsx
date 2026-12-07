import AiMembershipMallContent from "@/components/products/AiMembershipMallContent";
import { productCategoryMetadata } from "@/lib/product-category-metadata";

export const metadata = productCategoryMetadata({
  title: "AI Memberships & Subscriptions (ChatGPT Plus, Gemini Pro, Claude) — Pay with USDT",
  description:
    "Buy ChatGPT Plus, ChatGPT Pro, Google Gemini Pro, Claude & Grok AI accounts and warranty subscriptions with USDT (BEP20/TRC20), Alipay or WeChat Pay. Instant delivery.",
  path: "/en/products/ai-membership",
  locale: "en",
});

export default function EnAiMembershipPage() {
  return <AiMembershipMallContent />;
}
