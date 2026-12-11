/**
 * Apply / clear staff auth cookies on a NextResponse (proxy / middleware path).
 * Never use next/headers cookies() here — that API is for Route Handlers / Server Actions.
 */

import type { NextResponse } from "next/server";
import type { TokenResponse } from "@/lib/api/types";
import {
  AUTH_COOKIE_NAMES,
  CSRF_COOKIE,
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
  authCookieOptions,
  clearAuthCookieOptions,
  legacyRefreshCookieClearHeader,
} from "@/lib/server/auth/cookies";

/** Lightweight CSRF token for Set-Cookie from Edge/proxy (no Node crypto). */
function edgeCsrfToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

export function applyStaffAuthCookiesToResponse(
  response: NextResponse,
  tokens: TokenResponse,
) {
  response.cookies.set(
    STAFF_ACCESS_COOKIE,
    tokens.access_token,
    authCookieOptions(STAFF_ACCESS_COOKIE, tokens.expires_in ?? 900),
  );
  response.cookies.set(
    STAFF_REFRESH_COOKIE,
    tokens.refresh_token,
    authCookieOptions(STAFF_REFRESH_COOKIE),
  );
  response.cookies.set(CSRF_COOKIE, edgeCsrfToken(), authCookieOptions(CSRF_COOKIE));
}

/**
 * Expire every auth cookie on `/` (same attributes as when set), then the
 * legacy `/api/bff/auth` refresh cookie via a raw header. Call last: a later
 * `response.cookies.set` rewrites the Set-Cookie headers from the jar.
 */
export function clearStaffAuthCookiesOnResponse(response: NextResponse) {
  for (const name of AUTH_COOKIE_NAMES) {
    response.cookies.set(name, "", clearAuthCookieOptions(name));
  }
  response.headers.append("Set-Cookie", legacyRefreshCookieClearHeader());
}

/** Drop auth cookies from a forwarded request Cookie header. */
export function stripStaffCookiesFromRequestHeader(
  existingCookieHeader: string | null,
): string {
  if (!existingCookieHeader) return "";
  const names = new Set<string>(AUTH_COOKIE_NAMES);
  return existingCookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false;
      const eq = part.indexOf("=");
      return !names.has(eq > 0 ? part.slice(0, eq) : part);
    })
    .join("; ");
}

/**
 * Rebuild the Cookie request header so downstream RSC/route handlers see
 * the freshly rotated access + refresh tokens on this same request.
 */
export function mergeStaffCookiesIntoRequestHeader(
  existingCookieHeader: string | null,
  tokens: TokenResponse,
): string {
  const jar = new Map<string, string>();
  if (existingCookieHeader) {
    for (const part of existingCookieHeader.split(";")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
    }
  }
  jar.set(STAFF_ACCESS_COOKIE, tokens.access_token);
  jar.set(STAFF_REFRESH_COOKIE, tokens.refresh_token);
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}
