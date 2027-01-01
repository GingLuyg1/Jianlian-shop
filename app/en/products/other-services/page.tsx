import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function EnOtherServicesRedirectPage() {
  permanentRedirect("/en/products/category/other-services");
}
