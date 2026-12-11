/** Shared Auth BFF cookie / header names (safe for client + server). */

export const STAFF_ACCESS_COOKIE = "ccf_staff_access";
export const STAFF_REFRESH_COOKIE = "ccf_staff_refresh";
export const CSRF_COOKIE = "ccf_csrf";
export const CSRF_HEADER = "x-csrf-token";
/** Marks a browser `/api/v1/*` call that `proxy.ts` must authenticate from the staff cookie. */
export const STAFF_API_HEADER = "x-ccf-staff-api";
