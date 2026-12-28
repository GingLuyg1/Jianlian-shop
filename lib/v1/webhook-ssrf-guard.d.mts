export function isPublicIpAddress(rawIp: string): boolean;

export function validateWebhookUrlSyntax(rawUrl: string):
  | { ok: true; url: URL; normalizedUrl: string; hostname: string }
  | { ok: false; error: string };

export function assertPublicWebhookHost(
  urlOrString: string | URL,
  lookupFn?: (hostname: string, options: { all: true; verbatim: true }) => Promise<Array<{ address: string }>>
): Promise<
  | { ok: true; url: URL; normalizedUrl: string; ips: string[] }
  | { ok: false; error: string }
>;

export type PinnedDnsLookupCallback = (
  err: NodeJS.ErrnoException | null,
  address?: string | Array<{ address: string; family: number }>,
  family?: number
) => void;

export function createPinnedDnsLookup(
  pinnedIps: string[]
): (
  hostname: string,
  optsOrCallback: { family?: number; all?: boolean; hints?: number; verbatim?: boolean } | PinnedDnsLookupCallback,
  maybeCallback?: PinnedDnsLookupCallback
) => void;

export function postPinnedWebhookHttps(input: {
  url: string | URL;
  pinnedIps: string[];
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  requestImpl?: typeof import("node:https").request;
}): Promise<{ status: number }>;
