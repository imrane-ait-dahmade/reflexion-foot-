import {
  CSRF_COOKIE,
  CSRF_HEADER,
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
} from "@/lib/auth-bff/constants";

export {
  CSRF_COOKIE,
  CSRF_HEADER,
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
};

export type AuthCookieName =
  | typeof STAFF_ACCESS_COOKIE
  | typeof STAFF_REFRESH_COOKIE
  | typeof CSRF_COOKIE;

export const AUTH_COOKIE_NAMES: readonly AuthCookieName[] = [
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
  CSRF_COOKIE,
];

/**
 * Every auth cookie lives on `/` so `proxy.ts` can read/rotate them on
 * `/coach/*` navigations. Set and clear MUST use the same path/domain or the
 * browser keeps the original cookie.
 */
export const AUTH_COOKIE_PATH = "/";

/** Path used by an earlier BFF iteration for the refresh cookie. */
export const LEGACY_REFRESH_COOKIE_PATH = "/api/bff/auth";

export type CookieOptions = {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "lax" | "strict" | "none";
  path?: string;
  domain?: string;
  maxAge?: number;
  expires?: Date;
};

const DEFAULT_MAX_AGE_SECONDS: Record<AuthCookieName, number> = {
  [STAFF_ACCESS_COOKIE]: 900,
  [STAFF_REFRESH_COOKIE]: 60 * 60 * 24 * 14,
  [CSRF_COOKIE]: 60 * 60 * 8,
};

function isProd() {
  return process.env.NODE_ENV === "production";
}

/** Optional shared cookie domain; host-only cookies when unset. */
function authCookieDomain(): string | undefined {
  return process.env.AUTH_COOKIE_DOMAIN?.trim() || undefined;
}

/** Single source of truth for auth cookie attributes (set and clear). */
export function authCookieOptions(
  name: AuthCookieName,
  maxAgeSeconds: number = DEFAULT_MAX_AGE_SECONDS[name],
): CookieOptions {
  const domain = authCookieDomain();
  return {
    // CSRF stays readable for the double-submit header.
    httpOnly: name !== CSRF_COOKIE,
    secure: isProd(),
    sameSite: "lax",
    path: AUTH_COOKIE_PATH,
    ...(domain ? { domain } : {}),
    maxAge: Math.max(1, maxAgeSeconds),
  };
}

/** Same attributes as {@link authCookieOptions}, expired immediately. */
export function clearAuthCookieOptions(name: AuthCookieName): CookieOptions {
  return { ...authCookieOptions(name), maxAge: 0, expires: new Date(0) };
}

export function staffAccessCookieOptions(maxAgeSeconds: number): CookieOptions {
  return authCookieOptions(STAFF_ACCESS_COOKIE, maxAgeSeconds);
}

export function staffRefreshCookieOptions(
  maxAgeSeconds = DEFAULT_MAX_AGE_SECONDS[STAFF_REFRESH_COOKIE],
): CookieOptions {
  return authCookieOptions(STAFF_REFRESH_COOKIE, maxAgeSeconds);
}

export function csrfCookieOptions(
  maxAgeSeconds = DEFAULT_MAX_AGE_SECONDS[CSRF_COOKIE],
): CookieOptions {
  return authCookieOptions(CSRF_COOKIE, maxAgeSeconds);
}

/**
 * Raw `Set-Cookie` expiring the legacy path-scoped refresh cookie.
 * Must be appended as a header AFTER all `cookies.set` calls: Next's cookie
 * jar is keyed by name, so setting the same name twice keeps only the last
 * path and would leave the `/` cookie alive.
 */
export function legacyRefreshCookieClearHeader(): string {
  const options = clearAuthCookieOptions(STAFF_REFRESH_COOKIE);
  const parts = [
    `${STAFF_REFRESH_COOKIE}=`,
    `Path=${LEGACY_REFRESH_COOKIE_PATH}`,
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (options.domain) parts.push(`Domain=${options.domain}`);
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}
