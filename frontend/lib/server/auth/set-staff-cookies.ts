import { cookies } from "next/headers";
import type { TokenResponse } from "@/lib/api/types";
import {
  AUTH_COOKIE_NAMES,
  authCookieOptions,
  clearAuthCookieOptions,
  CSRF_COOKIE,
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
} from "@/lib/server/auth/cookies";
import { generateCsrfToken } from "@/lib/server/auth/csrf";

export async function setStaffAuthCookies(tokens: TokenResponse) {
  const jar = await cookies();
  jar.set(
    STAFF_ACCESS_COOKIE,
    tokens.access_token,
    authCookieOptions(STAFF_ACCESS_COOKIE, tokens.expires_in ?? 900),
  );
  jar.set(
    STAFF_REFRESH_COOKIE,
    tokens.refresh_token,
    authCookieOptions(STAFF_REFRESH_COOKIE),
  );
  // Rotate CSRF on login
  jar.set(CSRF_COOKIE, generateCsrfToken(), authCookieOptions(CSRF_COOKIE));
}

/**
 * Clear access, refresh and CSRF cookies with the exact attributes used to set
 * them. Route handlers that must also expire the legacy path-scoped refresh
 * cookie use `clearStaffAuthCookiesOnResponse` instead.
 */
export async function clearStaffAuthCookies() {
  const jar = await cookies();
  for (const name of AUTH_COOKIE_NAMES) {
    jar.set(name, "", clearAuthCookieOptions(name));
  }
}

export async function ensureCsrfCookie(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(CSRF_COOKIE)?.value;
  if (existing) return existing;
  const token = generateCsrfToken();
  jar.set(CSRF_COOKIE, token, authCookieOptions(CSRF_COOKIE));
  return token;
}
