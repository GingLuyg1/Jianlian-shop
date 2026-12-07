import AccountRechargeContent from "@/components/account/AccountRechargeContent";
import { productCategoryMetadata } from "@/lib/product-category-metadata";

export const metadata = productCategoryMetadata({
  title: "Account Balance Top-Up — USDT (BEP20 / TRC20), Alipay & WeChat Pay",
  description:
    "Top up your Jianlian Shop account balance via USDT (BEP20/TRC20), Alipay or WeChat Pay for instant automated digital product checkout.",
  path: "/en/products/account-recharge",
  locale: "en",
});

export default function EnAccountRechargePage() {
  return <AccountRechargeContent />;
}
