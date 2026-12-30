export const ADMIN_NAV_START_EVENT = "jianlian-admin-nav-start";

export type AdminNavStartDetail = {
  href?: string;
};

export function dispatchAdminNavStart(href?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<AdminNavStartDetail>(ADMIN_NAV_START_EVENT, {
      detail: { href },
    })
  );
}
