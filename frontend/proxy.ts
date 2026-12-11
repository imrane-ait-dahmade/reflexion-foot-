import { NextRequest, NextResponse } from "next/server";
import {
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
} from "@/lib/auth-bff/constants";
import type { TokenResponse } from "@/lib/api/types";
import { refreshStaffTokensViaFastApi } from "@/lib/server/auth/refresh-tokens";
import {
  applyStaffAuthCookiesToResponse,
  clearStaffAuthCookiesOnResponse,
  mergeStaffCookiesIntoRequestHeader,
} from "@/lib/server/auth/response-cookies";

function isPublicCoachAuth(pathname: string) {
  return pathname === "/coach/login";
}

function isCoachArea(pathname: string) {
  return (
    pathname === "/coach" ||
    pathname.startsWith("/coach/sessions") ||
    pathname.startsWith("/coach/players")
  );
}

function loginRedirect(request: NextRequest, nextPath: string) {
  const loginUrl = new URL("/coach/login", request.url);
  loginUrl.searchParams.set("next", nextPath);
  return NextResponse.redirect(loginUrl);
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

/**
 * Silent refresh when access cookie is gone but refresh cookie remains.
 * Cookies are mutated only on NextResponse (never from a Server Component).
 */
async function trySilentStaffRefresh(request: NextRequest): Promise<
  | { kind: "refreshed"; tokens: TokenResponse }
  | { kind: "cleared"; response: NextResponse }
  | { kind: "missing" }
> {
  const refresh = request.cookies.get(STAFF_REFRESH_COOKIE)?.value;
  if (!refresh) return { kind: "missing" };

  const tokens = await refreshStaffTokensViaFastApi(refresh);
  if (!tokens) {
    const response = loginRedirect(request, request.nextUrl.pathname);
    clearStaffAuthCookiesOnResponse(response);
    return { kind: "cleared", response };
  }
  return { kind: "refreshed", tokens };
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

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasAccess = Boolean(request.cookies.get(STAFF_ACCESS_COOKIE)?.value);
  const hasRefresh = Boolean(request.cookies.get(STAFF_REFRESH_COOKIE)?.value);
  const hasStaffSession = hasAccess || hasRefresh;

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
    if (!hasAccess && hasRefresh) {
      const result = await trySilentStaffRefresh(request);
      if (result.kind === "refreshed") {
        return redirectWithStaffCookies(request, "/coach", result.tokens);
      }
      if (result.kind === "cleared") return result.response;
    }
    return NextResponse.redirect(new URL("/coach", request.url));
  }

  if (isPublicCoachAuth(pathname) && hasStaffSession) {
    if (!hasAccess && hasRefresh) {
      const result = await trySilentStaffRefresh(request);
      if (result.kind === "refreshed") {
        return redirectWithStaffCookies(request, "/coach", result.tokens);
      }
      if (result.kind === "cleared") return result.response;
    }
    return NextResponse.redirect(new URL("/coach", request.url));
  }

  if (isCoachArea(pathname) && !hasAccess) {
    if (hasRefresh) {
      const result = await trySilentStaffRefresh(request);
      if (result.kind === "refreshed") {
        return continueWithRefreshedCookies(request, result.tokens);
      }
      if (result.kind === "cleared") return result.response;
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
  ],
};
