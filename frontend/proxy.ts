import { NextRequest, NextResponse } from "next/server";
import {
  CSRF_COOKIE,
  CSRF_HEADER,
  STAFF_ACCESS_COOKIE,
  STAFF_API_HEADER,
  STAFF_REFRESH_COOKIE,
} from "@/lib/auth-bff/constants";
import type { TokenResponse } from "@/lib/api/types";
import { accessTokenLooksUnusable } from "@/lib/server/auth/access-token";
import { refreshStaffTokensViaFastApi } from "@/lib/server/auth/refresh-tokens";
import {
  applyStaffAuthCookiesToResponse,
  clearStaffAuthCookiesOnResponse,
  mergeStaffCookiesIntoRequestHeader,
  stripStaffCookiesFromRequestHeader,
} from "@/lib/server/auth/response-cookies";
import { getServerFastApiBaseUrl } from "@/lib/server/backend/config";

const LOGIN_PATH = "/coach/login";

function isPublicCoachAuth(pathname: string) {
  return pathname === LOGIN_PATH;
}

function isCoachArea(pathname: string) {
  return (
    pathname === "/coach" ||
    pathname.startsWith("/coach/sessions") ||
    pathname.startsWith("/coach/players")
  );
}

/** Reject login (and open-redirect) targets for the `next` query param. */
function isSafePostLoginPath(path: string) {
  return (
    path.startsWith("/") &&
    !path.startsWith("//") &&
    path !== LOGIN_PATH &&
    !path.startsWith(`${LOGIN_PATH}/`) &&
    !path.startsWith(`${LOGIN_PATH}?`)
  );
}

function loginRedirect(request: NextRequest, nextPath: string) {
  const loginUrl = new URL(LOGIN_PATH, request.url);
  // Never point the login page back at itself (redirect loop / ?next=/coach/login).
  if (isSafePostLoginPath(nextPath)) {
    loginUrl.searchParams.set("next", nextPath);
  }
  return NextResponse.redirect(loginUrl);
}

/** Render the requested public page with every auth cookie removed (request + response). */
function continueWithoutStaffCookies(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(
    "cookie",
    stripStaffCookiesFromRequestHeader(request.headers.get("cookie")),
  );
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  clearStaffAuthCookiesOnResponse(response);
  return response;
}

function redirectWithStaffCookies(
  request: NextRequest,
  destination: string,
  tokens: TokenResponse,
) {
  const response = NextResponse.redirect(new URL(destination, request.url));
  applyStaffAuthCookiesToResponse(response, tokens);
  return response;
}

async function trySilentStaffRefresh(
  request: NextRequest,
): Promise<TokenResponse | null> {
  const refresh = request.cookies.get(STAFF_REFRESH_COOKIE)?.value;
  if (!refresh) return null;
  return refreshStaffTokensViaFastApi(refresh);
}

function continueWithRefreshedCookies(
  request: NextRequest,
  tokens: TokenResponse,
) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(
    "cookie",
    mergeStaffCookiesIntoRequestHeader(request.headers.get("cookie"), tokens),
  );
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  applyStaffAuthCookiesToResponse(response, tokens);
  return response;
}

function sameToken(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Staff `/api/v1/*` calls from the browser carry no token: the access JWT is
 * read from the httpOnly cookie and forwarded as `Authorization`. Mutating
 * calls must pass the CSRF double-submit check because they are now
 * cookie-authenticated.
 */
function forwardStaffApi(request: NextRequest) {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    const cookieToken = request.cookies.get(CSRF_COOKIE)?.value ?? "";
    const headerToken = request.headers.get(CSRF_HEADER) ?? "";
    if (!sameToken(cookieToken, headerToken)) {
      return NextResponse.json(
        { detail: "Invalid CSRF token", code: "csrf_error" },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const headers = new Headers(request.headers);
  headers.delete(STAFF_API_HEADER);
  headers.delete("cookie");
  headers.delete(CSRF_HEADER);
  headers.delete("authorization");
  const access = request.cookies.get(STAFF_ACCESS_COOKIE)?.value;
  if (access) headers.set("authorization", `Bearer ${access}`);

  const target = new URL(
    `${request.nextUrl.pathname}${request.nextUrl.search}`,
    `${getServerFastApiBaseUrl()}/`,
  );
  return NextResponse.rewrite(target, { request: { headers } });
}

/**
 * Presence alone is not enough: an expired or garbage access cookie used to
 * make the login page bounce to /coach (and back). Treat those as missing so
 * we refresh or clear instead.
 */
function readStaffSessionFlags(request: NextRequest) {
  const accessValue = request.cookies.get(STAFF_ACCESS_COOKIE)?.value;
  const refreshValue = request.cookies.get(STAFF_REFRESH_COOKIE)?.value;
  const hasUsableAccess = Boolean(
    accessValue && !accessTokenLooksUnusable(accessValue),
  );
  const hasStaleAccess = Boolean(accessValue) && !hasUsableAccess;
  const hasRefresh = Boolean(refreshValue);
  return { hasUsableAccess, hasStaleAccess, hasRefresh };
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/v1/")) {
    if (request.headers.get(STAFF_API_HEADER) === "1") {
      return forwardStaffApi(request);
    }
    return NextResponse.next();
  }

  const { hasUsableAccess, hasStaleAccess, hasRefresh } =
    readStaffSessionFlags(request);
  const hasStaffSession = hasUsableAccess || hasRefresh || hasStaleAccess;

  // Free tests are disabled — players must join with a session code.
  if (
    pathname === "/tests" ||
    pathname.startsWith("/tests/") ||
    pathname === "/exercises" ||
    pathname.startsWith("/exercises/")
  ) {
    return NextResponse.redirect(new URL("/join", request.url));
  }

  // Logged-in coaches skip the public home without a database round-trip.
  if (pathname === "/" && hasStaffSession) {
    if (!hasUsableAccess) {
      const tokens = await trySilentStaffRefresh(request);
      if (tokens) return redirectWithStaffCookies(request, "/coach", tokens);
      return continueWithoutStaffCookies(request);
    }
    return NextResponse.redirect(new URL("/coach", request.url));
  }

  // Login must always render (or send a *valid* session to /coach). Never
  // redirect login → login, and always clear dead cookies before the form.
  if (isPublicCoachAuth(pathname)) {
    if (hasUsableAccess) {
      // Unexpired JWT: page (requireCoach) confirms roles / revocation.
      return NextResponse.next();
    }
    if (hasRefresh) {
      const tokens = await trySilentStaffRefresh(request);
      if (tokens) return redirectWithStaffCookies(request, "/coach", tokens);
      return continueWithoutStaffCookies(request);
    }
    if (hasStaleAccess) {
      return continueWithoutStaffCookies(request);
    }
    return NextResponse.next();
  }

  if (isCoachArea(pathname) && !hasUsableAccess) {
    if (hasRefresh) {
      const tokens = await trySilentStaffRefresh(request);
      if (tokens) return continueWithRefreshedCookies(request, tokens);
      const response = loginRedirect(request, pathname);
      clearStaffAuthCookiesOnResponse(response);
      return response;
    }
    if (hasStaleAccess) {
      const response = loginRedirect(request, pathname);
      clearStaffAuthCookiesOnResponse(response);
      return response;
    }
    return loginRedirect(request, pathname);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/coach",
    "/coach/login",
    "/coach/sessions/:path*",
    "/coach/players",
    "/coach/players/:path*",
    "/tests",
    "/tests/:path*",
    "/exercises",
    "/exercises/:path*",
    "/api/v1/:path*",
  ],
};
