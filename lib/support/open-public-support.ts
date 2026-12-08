export const OPEN_PUBLIC_SUPPORT_EVENT = "jianlian:open-public-support";
export const OPEN_LIVE_CHAT_EVENT = "jianlian:open-live-chat";

export function openPublicSupport() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_PUBLIC_SUPPORT_EVENT));
}

export function openLiveChat() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_LIVE_CHAT_EVENT));
}
