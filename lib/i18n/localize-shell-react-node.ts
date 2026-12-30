import React, { cloneElement, isValidElement, type ReactNode } from "react";
import { containsCjk, translateShellTextToEnglishSync } from "./en-shell-translator";

const TRANSLATABLE_ATTRS = [
  "title",
  "placeholder",
  "aria-label",
  "alt",
  "text",
  "label",
  "subtitle",
  "buttonText",
  "ctaLabel",
  "actionText",
] as const;
const SKIP_TAG_NAMES = new Set(["script", "style", "svg", "path", "circle", "rect", "polygon", "polyline", "line"]);

/**
 * Lightweight React tree localizer backed by `en-shell-translator.ts`.
 * Zero-cost identity pass-through when `isEn === false` so Chinese pages remain untouched.
 */
export function localizeShellReactNodeForEn(isEn: boolean, node: ReactNode): ReactNode {
  if (!isEn || node === null || node === undefined || typeof node === "boolean") {
    return node;
  }

  if (typeof node === "string") {
    return containsCjk(node) ? translateShellTextToEnglishSync(node) : node;
  }

  if (typeof node === "number") {
    return node;
  }

  if (Array.isArray(node)) {
    let changed = false;
    const mapped = node.map((child) => {
      const next = localizeShellReactNodeForEn(true, child);
      if (next !== child) changed = true;
      return next;
    });
    return changed ? mapped : node;
  }

  if (!isValidElement(node)) {
    return node;
  }

  const props = (node.props ?? {}) as Record<string, unknown>;
  if (props["data-no-translate"] !== undefined) {
    return node;
  }

  if (typeof node.type === "string" && SKIP_TAG_NAMES.has(node.type.toLowerCase())) {
    return node;
  }

  const updates: Record<string, unknown> = {};
  let hasUpdate = false;

  for (const attr of TRANSLATABLE_ATTRS) {
    const val = props[attr];
    if (typeof val === "string" && containsCjk(val)) {
      const nextVal = translateShellTextToEnglishSync(val);
      if (nextVal !== val) {
        updates[attr] = nextVal;
        hasUpdate = true;
      }
    }
  }

  if ("children" in props && props.children !== undefined) {
    const nextChildren = localizeShellReactNodeForEn(true, props.children as ReactNode);
    if (nextChildren !== props.children) {
      updates.children = nextChildren;
      hasUpdate = true;
    }
  }

  if (!hasUpdate) return node;
  return cloneElement(node as React.ReactElement<Record<string, unknown>>, updates);
}
