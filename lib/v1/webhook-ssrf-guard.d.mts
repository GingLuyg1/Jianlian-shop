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
