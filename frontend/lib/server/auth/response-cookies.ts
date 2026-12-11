/**
 * Apply / clear staff auth cookies on a NextResponse (proxy / middleware path).
 * Never use next/headers cookies() here — that API is for Route Handlers / Server Actions.
 */

import type { NextResponse } from "next/server";
import type { TokenResponse } from "@/lib/api/types";
import {
  CSRF_COOKIE,
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
  csrfCookieOptions,
  staffAccessCookieOptions,
  staffRefreshCookieOptions,
  clearCookieOptions,
} from "@/lib/server/auth/cookies";

const REFRESH_MAX_AGE = 60 * 60 * 24 * 14;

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
    staffAccessCookieOptions(tokens.expires_in ?? 900),
  );
  response.cookies.set(
    STAFF_REFRESH_COOKIE,
    tokens.refresh_token,
    staffRefreshCookieOptions(REFRESH_MAX_AGE),
  );
  response.cookies.set(CSRF_COOKIE, edgeCsrfToken(), csrfCookieOptions());
}

export function clearStaffAuthCookiesOnResponse(response: NextResponse) {
  response.cookies.set(STAFF_ACCESS_COOKIE, "", clearCookieOptions("/"));
  response.cookies.set(STAFF_REFRESH_COOKIE, "", clearCookieOptions("/"));
  response.cookies.set(STAFF_REFRESH_COOKIE, "", {
    ...clearCookieOptions("/api/bff/auth"),
    httpOnly: true,
  });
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
