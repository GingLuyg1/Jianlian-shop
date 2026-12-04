import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getServerAdminContext } from "@/lib/auth/require-admin";

export const dynamic = "force-dynamic";

export default async function PreviewLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    notFound();
  }
  return <>{children}</>;
}
