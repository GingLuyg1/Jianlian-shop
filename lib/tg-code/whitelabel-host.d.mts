export const DEFAULT_TG_CODE_WHITELABEL_HOSTS: string[];

export function getTgCodeDedicatedHosts(env?: Record<string, string | undefined>): Set<string>;
export function isTgCodeDedicatedHost(
  hostHeader: string | null | undefined,
  env?: Record<string, string | undefined>
): boolean;
export function isTgCodeDedicatedHostAllowedPath(pathname: string): boolean;
