// Fine-grained admin module permissions (P2-1).
// Pure, side-effect free decision helpers shared by admin Route Handlers and tests.
//
// Rules (fail closed):
// - An active super_admin is always allowed (no behaviour change for super admins).
// - A regular active admin is allowed ONLY when admin_users.permissions[key] === true
//   (own property, strict boolean; strings such as "true" are rejected).
// - Missing authorization rows (legacy profiles.role fallback), disabled rows,
//   unknown levels and unknown permission keys are denied.
//
// No database schema change: admin_users.permissions (jsonb object, default '{}')
// already exists and is written only through the super-admin-only manage_admin_user RPC.

export const ADMIN_MODULE_PERMISSION_KEYS = Object.freeze([
  "inventory.write",
  "orders.status",
  "orders.delivery",
  "reports.export",
]);

const KNOWN_KEYS = new Set(ADMIN_MODULE_PERMISSION_KEYS);

export function isKnownAdminModulePermission(key) {
  return typeof key === "string" && KNOWN_KEYS.has(key);
}

export function hasAdminModulePermission(authorization, key) {
  if (!isKnownAdminModulePermission(key)) return false;
  if (!authorization || typeof authorization !== "object") return false;
  if (authorization.status !== "active") return false;
  if (authorization.admin_level === "super_admin") return true;
  if (authorization.admin_level !== "admin") return false;
  const permissions = authorization.permissions;
  if (!permissions || typeof permissions !== "object" || Array.isArray(permissions)) return false;
  return Object.prototype.hasOwnProperty.call(permissions, key) && permissions[key] === true;
}

// Validates a permissions object submitted by a super admin. Only known keys with
// strict boolean values are accepted, so typos can never silently grant nothing
// (or be mistaken for a grant) and prototype keys are rejected.
export function validateAdminModulePermissionsInput(input) {
  if (input === undefined || input === null) return { ok: true, value: {} };
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "permissions 必须是对象" };
  }
  const value = {};
  for (const key of Object.keys(input)) {
    if (!isKnownAdminModulePermission(key)) {
      return { ok: false, error: `未知的模块权限：${key.slice(0, 64)}` };
    }
    if (typeof input[key] !== "boolean") {
      return { ok: false, error: `模块权限 ${key} 的值必须是 true 或 false` };
    }
    value[key] = input[key];
  }
  return { ok: true, value };
}
