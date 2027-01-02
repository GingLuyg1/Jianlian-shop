"use client";

import type { TicketItem } from "@/lib/tickets/types";

const SOUND_MUTED_STORAGE_KEY = "jianlian_support_sound_muted_v1";
const SOUND_PREF_EVENT = "jianlian-support-sound-pref";
const MAX_SEEN_IDS = 300;
const CHIME_THROTTLE_MS = 1500;
const TITLE_FLASH_INTERVAL_MS = 1200;

export interface DetectedSupportReply {
  ticketId: string;
  messageId: string;
  excerpt: string;
}

type AudioContextCtor = new () => AudioContext;

let sharedAudioCtx: AudioContext | null = null;
let lastChimeAt = 0;
let seenSupportMsgIds = new Set<string>();
let seenSupportMsgOrder: string[] = [];

let titleFlashTimer: number | null = null;
let originalTabTitle: string | null = null;
let titleFlashToggle = false;
let titleVisibilityBound = false;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== "closed") {
    return sharedAudioCtx;
  }
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function isSupportSoundMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SOUND_MUTED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSupportSoundMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (muted) {
      window.localStorage.setItem(SOUND_MUTED_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(SOUND_MUTED_STORAGE_KEY);
    }
  } catch {
    // Ignore storage write failures
  }
  try {
    window.dispatchEvent(new CustomEvent(SOUND_PREF_EVENT, { detail: { muted } }));
  } catch {
    // Ignore event dispatch failures
  }
}

export function subscribeSupportSoundPref(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onPref = () => callback();
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SOUND_MUTED_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener(SOUND_PREF_EVENT, onPref);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(SOUND_PREF_EVENT, onPref);
    window.removeEventListener("storage", onStorage);
  };
}

export function installSupportAudioUnlock(): () => void {
  if (typeof window === "undefined") return () => undefined;
  const unlock = () => {
    try {
      const ctx = getOrCreateAudioContext();
      if (ctx && ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
    } catch {
      // Ignore unlock failures on restricted browsers
    }
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
}

/**
 * Play a soft, crisp two-tone chime (E5 -> A5) via Web Audio API.
 * Silently returns false if muted, throttled, or blocked by autoplay policy.
 */
export function playSupportReplyChime(options?: { bypassThrottle?: boolean }): boolean {
  if (typeof window === "undefined") return false;
  if (isSupportSoundMuted()) return false;
  const nowMs = Date.now();
  if (!options?.bypassThrottle && nowMs - lastChimeAt < CHIME_THROTTLE_MS) {
    return false;
  }
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }
    const base = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, base + startOffset);
      gain.gain.setValueAtTime(0.0001, base + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, base + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, base + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(base + startOffset);
      osc.stop(base + startOffset + duration + 0.02);
    };

    playTone(659.25, 0, 0.14, 0.12);
    playTone(880, 0.095, 0.24, 0.14);
    lastChimeAt = nowMs;
    return true;
  } catch {
    return false;
  }
}

function rememberSeenId(id: string): void {
  if (seenSupportMsgIds.has(id)) return;
  seenSupportMsgIds.add(id);
  seenSupportMsgOrder.push(id);
  while (seenSupportMsgOrder.length > MAX_SEEN_IDS) {
    const oldest = seenSupportMsgOrder.shift();
    if (oldest !== undefined) {
      seenSupportMsgIds.delete(oldest);
    }
  }
}

function isEligibleSupportReply(message: {
  id?: string;
  sender?: string;
  recalled?: boolean;
}): boolean {
  if (!message || message.sender !== "support") return false;
  if (message.recalled) return false;
  const id = String(message.id ?? "").trim();
  if (!id || id.startsWith("msg-ack-")) return false;
  return true;
}

export function seedKnownSupportMessageIds(tickets: TicketItem[]): void {
  if (!Array.isArray(tickets)) return;
  for (const ticket of tickets) {
    if (!ticket || !Array.isArray(ticket.messages)) continue;
    for (const msg of ticket.messages) {
      if (isEligibleSupportReply(msg)) {
        rememberSeenId(msg.id);
      }
    }
  }
}

export function detectNewSupportReplies(tickets: TicketItem[]): DetectedSupportReply[] {
  if (!Array.isArray(tickets)) return [];
  const fresh: DetectedSupportReply[] = [];
  for (const ticket of tickets) {
    if (!ticket || !Array.isArray(ticket.messages)) continue;
    for (const msg of ticket.messages) {
      if (!isEligibleSupportReply(msg)) continue;
      if (seenSupportMsgIds.has(msg.id)) continue;
      rememberSeenId(msg.id);
      const rawText = String(msg.content ?? "").replace(/\s+/g, " ").trim();
      const excerpt = rawText
        ? rawText.slice(0, 48)
        : msg.images?.length
          ? "[图片回复]"
          : "[附件回复]";
      fresh.push({
        ticketId: ticket.id,
        messageId: msg.id,
        excerpt,
      });
    }
  }
  return fresh;
}

export function clearTabTitleSupportFlash(): void {
  if (typeof document === "undefined") return;
  if (titleFlashTimer !== null) {
    window.clearInterval(titleFlashTimer);
    titleFlashTimer = null;
  }
  if (originalTabTitle !== null) {
    document.title = originalTabTitle;
    originalTabTitle = null;
  }
  titleFlashToggle = false;
}

function handleTabRestore() {
  if (typeof document === "undefined") return;
  if (document.visibilityState === "visible") {
    clearTabTitleSupportFlash();
  }
}

function ensureTitleRestoreListeners(): void {
  if (titleVisibilityBound || typeof window === "undefined" || typeof document === "undefined") return;
  titleVisibilityBound = true;
  document.addEventListener("visibilitychange", handleTabRestore);
  window.addEventListener("focus", handleTabRestore);
}

export function flashTabTitleForSupportReply(prefix = "【新客服回复】"): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (!document.hidden) return;
  ensureTitleRestoreListeners();
  if (originalTabTitle === null) {
    originalTabTitle = document.title;
  }
  if (titleFlashTimer !== null) return;
  titleFlashToggle = true;
  document.title = `${prefix}${originalTabTitle}`;
  titleFlashTimer = window.setInterval(() => {
    if (!document.hidden || originalTabTitle === null) {
      clearTabTitleSupportFlash();
      return;
    }
    titleFlashToggle = !titleFlashToggle;
    document.title = titleFlashToggle ? `${prefix}${originalTabTitle}` : originalTabTitle;
  }, TITLE_FLASH_INTERVAL_MS);
}

/** Test-only helper to clear module state between unit test cases. */
export function __resetSupportSoundStateForTests(): void {
  seenSupportMsgIds = new Set<string>();
  seenSupportMsgOrder = [];
  lastChimeAt = 0;
  clearTabTitleSupportFlash();
}
