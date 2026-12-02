"use client";

import * as React from "react";

import { Input, type InputProps } from "@/components/ui/input";
import HoverMarqueeText from "@/components/ui/HoverMarqueeText";
import { cn } from "@/lib/utils";

export interface MarqueePlaceholderInputProps extends InputProps {
  /** Extra classes for the placeholder overlay positioning (e.g. matching pl-9 pr-3) */
  overlayClassName?: string;
  /** Extra classes for the outer wrapper div */
  wrapperClassName?: string;
}

/**
 * Input wrapper that renders a smooth auto-scrolling marquee placeholder
 * whenever the input is empty, unfocused, and the placeholder text overflows
 * the available input width.
 */
export const MarqueePlaceholderInput = React.forwardRef<HTMLInputElement, MarqueePlaceholderInputProps>(
  ({ className, overlayClassName, wrapperClassName, placeholder, value, defaultValue, onFocus, onBlur, ...props }, ref) => {
    const [focused, setFocused] = React.useState(false);
    const hasValue =
      value !== undefined
        ? String(value).length > 0
        : defaultValue !== undefined
          ? String(defaultValue).length > 0
          : false;
    const showOverlay = Boolean(placeholder) && !focused && !hasValue;

    return (
      <div className={cn("relative min-w-0 w-full", wrapperClassName)}>
        <Input
          ref={ref}
          value={value}
          defaultValue={defaultValue}
          placeholder={showOverlay ? "" : placeholder}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          className={className}
          {...props}
        />
        {showOverlay && placeholder ? (
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-y-0 left-0 right-0 flex items-center overflow-hidden px-3 text-sm text-muted-foreground/85",
              overlayClassName
            )}
          >
            <HoverMarqueeText
              text={placeholder}
              autoScroll
              enabled
              speedPxPerSec={24}
              className="w-full text-left"
            />
          </div>
        ) : null}
      </div>
    );
  }
);
MarqueePlaceholderInput.displayName = "MarqueePlaceholderInput";
