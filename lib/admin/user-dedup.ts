export type DedupableAdminUser = {
  id: string;
  email: string | null;
  isGuest?: boolean;
  displayName: string | null;
  role: string;
  accountStatus: string;
  riskStatus: string;
  balance: number;
  totalSpend?: number;
  paidOrderCount?: number;
  createdAt: string | null;
  updatedAt: string | null;
  lastLoginAt: string | null;
  statusReason: string | null;
  riskReason: string | null;
  mergedGuestIds?: string[];
  mergedUserIds?: string[];
};

function getRolePriority(user: DedupableAdminUser): number {
  const role = String(user.role ?? "user").toLowerCase();
  if (role === "super_admin") return 4;
  if (role === "admin") return 3;
  if (user.isGuest) return 1;
  return 2;
}

function toTimestamp(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function pickEarliestIso(values: Array<string | null | undefined>): string | null {
  let bestIso: string | null = null;
  let bestMs = Number.POSITIVE_INFINITY;
  for (const iso of values) {
    const ms = toTimestamp(iso);
    if (ms !== null && ms < bestMs) {
      bestMs = ms;
      bestIso = iso ?? null;
    }
  }
  return bestIso;
}

function pickLatestIso(values: Array<string | null | undefined>): string | null {
  let bestIso: string | null = null;
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const iso of values) {
    const ms = toTimestamp(iso);
    if (ms !== null && ms > bestMs) {
      bestMs = ms;
      bestIso = iso ?? null;
    }
  }
  return bestIso;
}

/**
 * Merges duplicate admin user rows that share the same normalized email across roles
 * (e.g. an earlier guest checkout account + a later registered standard user account):
 * - Keeps the highest-priority account as primary (super_admin > admin > registered user > guest)
 * - Preserves the earliest registration timestamp (`createdAt`) across the same email
 * - Keeps the latest activity timestamp (`lastLoginAt`) and sums balances safely
 * - Records absorbed guest IDs in `mergedGuestIds` without deleting DB rows
 */
export function mergeSameEmailUsers<T extends DedupableAdminUser>(users: T[]): T[] {
  const groupedByEmail = new Map<string, T[]>();
  const noEmailUsers: T[] = [];
  const positions = new Map(users.map((user, index) => [user.id, index]));

  for (const user of users) {
    const normalizedEmail = typeof user.email === "string" ? user.email.trim().toLowerCase() : "";
    if (!normalizedEmail || user.role !== "user") {
      noEmailUsers.push(user);
      continue;
    }
    const list = groupedByEmail.get(normalizedEmail);
    if (list) list.push(user);
    else groupedByEmail.set(normalizedEmail, [user]);
  }

  const merged: T[] = [...noEmailUsers];

  for (const group of Array.from(groupedByEmail.values())) {
    if (group.length === 1) {
      merged.push(group[0]);
      continue;
    }

    const sorted = [...group].sort((a, b) => {
      const prioDiff = getRolePriority(b) - getRolePriority(a);
      if (prioDiff !== 0) return prioDiff;
      const balDiff = (Number(b.balance) || 0) - (Number(a.balance) || 0);
      if (balDiff !== 0) return balDiff;
      const updA = toTimestamp(a.updatedAt) ?? toTimestamp(a.createdAt) ?? 0;
      const updB = toTimestamp(b.updatedAt) ?? toTimestamp(b.createdAt) ?? 0;
      return updB - updA;
    });

    const primary = sorted[0];
    const others = sorted.slice(1);

    const earliestCreatedAt = pickEarliestIso(group.map((u) => u.createdAt)) ?? primary.createdAt;
    const latestLastLoginAt = pickLatestIso(group.map((u) => u.lastLoginAt)) ?? primary.lastLoginAt;
    const latestUpdatedAt = pickLatestIso(group.map((u) => u.updatedAt)) ?? primary.updatedAt;
    const primaryBalance = Number((Number(primary.balance) || 0).toFixed(6));
    const unmergedGuestBalance = Number(
      others.reduce((sum, u) => sum + (Number(u.balance) || 0), 0).toFixed(6)
    );
    const mergedDisplayName =
      primary.displayName ??
      others.find((u) => !u.isGuest && u.displayName)?.displayName ??
      null;
    const mergedGuestIds = others.filter((u) => u.isGuest).map((u) => u.id);
    const mergedUserIds = others.map((u) => u.id);

    merged.push({
      ...primary,
      isGuest: Boolean(primary.isGuest),
      displayName: mergedDisplayName,
      balance: primaryBalance,
      ...(unmergedGuestBalance > 0 ? { unmergedGuestBalance } : {}),
      createdAt: earliestCreatedAt,
      updatedAt: latestUpdatedAt,
      lastLoginAt: latestLastLoginAt,
      ...(mergedGuestIds.length > 0 ? { mergedGuestIds } : {}),
      ...(mergedUserIds.length > 0 ? { mergedUserIds } : {}),
    });
  }

  return merged.sort((a, b) => positions.get(a.id)! - positions.get(b.id)!);
}
