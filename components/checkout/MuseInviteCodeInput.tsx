"use client";

import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

const CODE_LENGTH = 6;

function sanitizeCodeChars(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, CODE_LENGTH);
}

export default function MuseInviteCodeInput({
  value,
  onChange,
  disabled = false,
  error = false,
  onBlurComplete,
}: {
  value: string;
  onChange: (nextCode: string) => void;
  disabled?: boolean;
  error?: boolean;
  onBlurComplete?: () => void;
}) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length: CODE_LENGTH }, (_, idx) => value[idx] ?? "");

  const updateAt = (index: number, raw: string) => {
    const cleaned = sanitizeCodeChars(raw);
    if (!cleaned) {
      const next = [...chars];
      next[index] = "";
      onChange(next.join("").slice(0, CODE_LENGTH));
      return;
    }

    if (cleaned.length > 1) {
      const next = [...chars];
      for (let i = 0; i < cleaned.length && index + i < CODE_LENGTH; i += 1) {
        next[index + i] = cleaned[i];
      }
      const joined = next.join("").slice(0, CODE_LENGTH);
      onChange(joined);
      const focusIdx = Math.min(index + cleaned.length, CODE_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...chars];
    next[index] = cleaned[0];
    onChange(next.join("").slice(0, CODE_LENGTH));
    if (index < CODE_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      if (chars[index]) {
        event.preventDefault();
        const next = [...chars];
        next[index] = "";
        onChange(next.join(""));
        return;
      }
      if (index > 0) {
        event.preventDefault();
        const next = [...chars];
        next[index - 1] = "";
        onChange(next.join(""));
        inputRefs.current[index - 1]?.focus();
      }
      return;
    }
    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (event.key === "ArrowRight" && index < CODE_LENGTH - 1) {
      event.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = sanitizeCodeChars(event.clipboardData.getData("text"));
    if (!pasted) return;
    event.preventDefault();
    onChange(pasted);
    const focusIdx = Math.min(pasted.length, CODE_LENGTH - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  const showError = error && value.length < CODE_LENGTH;

  return (
    <div data-testid="muse-invite-code-field" className="shrink-0">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-800">
          <span className="text-red-500">*</span>Muse 邀请码
        </label>
        <span className="text-[11px] text-slate-400">支持直接粘贴 6 位码</span>
      </div>
      <div className="grid grid-cols-6 gap-1.5 sm:gap-2">
        {chars.map((char, index) => (
          <input
            key={index}
            ref={(el) => {
              inputRefs.current[index] = el;
            }}
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={CODE_LENGTH}
            disabled={disabled}
            value={char}
            aria-label={`Muse 邀请码第 ${index + 1} 位`}
            onChange={(event) => updateAt(index, event.target.value)}
            onKeyDown={(event) => handleKeyDown(index, event)}
            onPaste={handlePaste}
            onBlur={() => {
              if (index === CODE_LENGTH - 1 && onBlurComplete) {
                onBlurComplete();
              }
            }}
            className={cn(
              "h-10 w-full rounded-xl border bg-slate-50 text-center font-mono text-base md:text-sm font-bold uppercase tracking-wider text-slate-900 outline-none transition-all focus:bg-white focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60",
              showError
                ? "border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-rose-200"
                : char
                  ? "border-blue-400/90 bg-blue-50/35 text-blue-950 focus:border-blue-500 focus:ring-blue-100"
                  : "border-slate-200/95 hover:border-blue-300 focus:border-blue-500 focus:ring-blue-100"
            )}
          />
        ))}
      </div>
      {showError ? (
        <p className="mt-1.5 text-xs font-medium text-rose-500">请填写完整的 6 位 Muse 邀请码</p>
      ) : (
        <p className="mt-1 text-[11px] text-slate-500">
          下单后将使用您填写的 6 位邀请码自动完成助力，无需提供账号密码。
        </p>
      )}
    </div>
  );
}
