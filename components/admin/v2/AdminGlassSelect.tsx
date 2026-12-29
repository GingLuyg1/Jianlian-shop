"use client";

import { Children, isValidElement, type ReactNode } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { cn } from "@/lib/utils";

export type AdminGlassSelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

const EMPTY_VALUE_SENTINEL = "__admin_glass_select_empty__";

function extractOptionsFromChildren(children: ReactNode): AdminGlassSelectOption[] {
  const result: AdminGlassSelectOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<{ value?: unknown; disabled?: boolean; children?: ReactNode }>(child)) {
      return;
    }
    if (child.type === "option") {
      const value = child.props.value !== undefined ? String(child.props.value) : "";
      const label = Children.toArray(child.props.children)
        .map((node) => (typeof node === "string" || typeof node === "number" ? String(node) : ""))
        .join("")
        .trim();
      result.push({
        value,
        label: label || value,
        disabled: Boolean(child.props.disabled),
      });
    }
  });
  return result;
}

export function AdminGlassSelect({
  value,
  onChange,
  options,
  children,
  ariaLabel,
  placeholder,
  disabled = false,
  compact = false,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options?: ReadonlyArray<AdminGlassSelectOption>;
  children?: ReactNode;
  ariaLabel: string;
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const resolvedOptions = options ?? extractOptionsFromChildren(children);
  const encodeValue = (raw: string) => (raw === "" ? EMPTY_VALUE_SENTINEL : raw);
  const decodeValue = (encoded: string) => (encoded === EMPTY_VALUE_SENTINEL ? "" : encoded);

  return (
    <Select
      value={encodeValue(value)}
      onValueChange={(next) => onChange(decodeValue(next))}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn(
          compact ? "h-8 min-w-[108px] px-2.5 text-xs" : "h-9 w-full min-w-0 px-3 text-xs sm:text-sm",
          "rounded-xl border border-[#dce3ee] bg-white/90 font-medium text-[var(--admin-v2-text-primary)] shadow-[inset_0_1px_0_#fff] transition-[border-color,box-shadow,background-color] duration-200 hover:border-[#bfd0ef] hover:bg-white focus:border-[#3f63dc] focus:outline-none focus:ring-2 focus:ring-[#3f63dc]/20 focus:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:truncate",
          className
        )}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent
        position="popper"
        sideOffset={6}
        className={cn(
          glass.liquidPopover,
          "z-[70] max-h-72 min-w-[var(--radix-select-trigger-width)] border-white/95 p-1.5 text-[var(--admin-v2-text-primary)]"
        )}
      >
        {resolvedOptions.map((item) => (
          <SelectItem
            key={encodeValue(item.value)}
            value={encodeValue(item.value)}
            disabled={item.disabled}
            className="cursor-pointer rounded-lg py-2 pl-8 pr-3 text-xs text-slate-700 transition-colors focus:bg-[#eef4ff] focus:text-[#2f51bc] data-[state=checked]:bg-[#eef4ff]/60 data-[state=checked]:font-semibold data-[state=checked]:text-[#2f51bc] sm:text-sm"
          >
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
