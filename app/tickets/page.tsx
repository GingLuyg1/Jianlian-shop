import { Suspense } from "react";

import TicketsCenterClient from "@/components/support/TicketsCenterClient";

export default function TicketsPage() {
  return (
    <Suspense fallback={null}>
      <TicketsCenterClient />
    </Suspense>
  );
}
