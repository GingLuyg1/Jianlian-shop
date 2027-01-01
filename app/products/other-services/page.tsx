import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function OtherServicesRedirectPage() {
  permanentRedirect("/products/category/other-services");
}
