import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function EnEsimPage() {
  permanentRedirect("/en/products/sim-cards");
}
