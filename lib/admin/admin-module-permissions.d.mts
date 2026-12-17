export type AdminModulePermissionKey = "inventory.write" | "orders.status" | "orders.delivery" | "reports.export";

export const ADMIN_MODULE_PERMISSION_KEYS: readonly AdminModulePermissionKey[];

export function isKnownAdminModulePermission(key: unknown): key is AdminModulePermissionKey;

export function hasAdminModulePermission(
  authorization:
    | {
        admin_level?: string | null;
        status?: string | null;
        permissions?: Record<string, unknown> | null;
      }
    | null
    | undefined,
  key: AdminModulePermissionKey
): boolean;

export function validateAdminModulePermissionsInput(
  input: unknown
): { ok: true; value: Partial<Record<AdminModulePermissionKey, boolean>> } | { ok: false; error: string };
