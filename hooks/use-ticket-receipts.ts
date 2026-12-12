"use client";

import { useEffect, type Dispatch, type SetStateAction } from "react";
import { applyTicketReceipts, type TicketItem, type TicketReceipt } from "@/lib/tickets/types";

// Only acknowledge incoming bubbles visible in this particular window.
// Keep the original (ticket, message) pair even in a merged conversation.
export function useTicketReceipts(
  surface: "admin" | "faq" | "chat",
  activeId: string | undefined,
  tickets: TicketItem[],
  setTickets: Dispatch<SetStateAction<TicketItem[]>>,
  action: "mark_read",
) {
  useEffect(() => {
    if (!activeId || typeof IntersectionObserver === "undefined") return;
    const visible = new Set<HTMLElement>();
    let timer: number | undefined;
    let stopped = false;
    let busy = false;
    const admin = surface === "admin";
    const schedule = (delay = 400) => {
      if (stopped || busy || document.hidden || !visible.size || timer !== undefined) return;
      timer = window.setTimeout(flush, delay);
    };
    const flush = async () => {
      timer = undefined;
      if (stopped || document.hidden || !visible.size) return;
      const nodes = Array.from(visible).filter(node => node.isConnected).slice(0, 100);
      if (!nodes.length) return;
      const receipts: TicketReceipt[] = nodes.map(node => ({
        ticketId: node.dataset.sourceTicket!, messageId: node.dataset.receiptMessage!,
      }));
      busy = true;
      try {
        const response = await fetch(admin ? "/api/admin/tickets" : "/api/tickets", {
          method: admin ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, receipts }),
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) return;
        const { readAt } = await response.json();
        if (stopped || typeof readAt !== "string") return;
        nodes.forEach(node => visible.delete(node));
        const grouped = new Map<string, Set<string>>();
        for (const { ticketId, messageId } of receipts) {
          const ids = grouped.get(ticketId) ?? new Set<string>();
          ids.add(messageId);
          grouped.set(ticketId, ids);
        }
        setTickets(previous => previous.map(ticket => {
          const ids = grouped.get(ticket.id);
          return ids ? applyTicketReceipts(ticket, ids, admin ? "support" : "user", readAt) : ticket;
        }));
      } catch {
        // Keep unread until a successful acknowledgement.
      } finally {
        busy = false;
        schedule(5000);
      }
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const node = entry.target as HTMLElement;
        if (entry.isIntersecting && entry.intersectionRect.height > 0) visible.add(node);
        else visible.delete(node);
      }
      schedule();
    });
    document.querySelectorAll<HTMLElement>('[data-receipt-surface="' + surface + '"][data-receipt-message]')
      .forEach(node => observer.observe(node));
    const resume = () => schedule();
    document.addEventListener("visibilitychange", resume);
    return () => {
      stopped = true;
      observer.disconnect();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [activeId, surface, tickets, setTickets, action]);
}
