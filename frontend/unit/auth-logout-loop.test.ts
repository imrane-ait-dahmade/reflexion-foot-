import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import {
  CSRF_COOKIE,
  CSRF_HEADER,
  STAFF_ACCESS_COOKIE,
  STAFF_API_HEADER,
  STAFF_REFRESH_COOKIE,
} from "@/lib/auth-bff/constants";
import {
  authCookieOptions,
  clearAuthCookieOptions,
  legacyRefreshCookieClearHeader,
} from "@/lib/server/auth/cookies";
import {
  applyStaffAuthCookiesToResponse,
  clearStaffAuthCookiesOnResponse,
} from "@/lib/server/auth/response-cookies";
import { proxy } from "@/proxy";

const fetchMock = vi.fn();

function unsignedJwt(payload: Record<string, unknown>) {
  const header = Buffer.from(
    JSON.stringify({ alg: "none", typ: "JWT" }),
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

function liveAccessToken() {
  return unsignedJwt({ exp: Math.floor(Date.now() / 1000) + 900 });
}

const TOKENS = {
  access_token: liveAccessToken(),
  refresh_token: "ref-1",
  token_type: "bearer",
  expires_in: 900,
  user: {
    id: "u1",
    full_name: "Coach",
    email: "coach@example.com",
    is_active: true,
    roles: ["coach"],
    permissions: [],
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
};

/** Minimal browser cookie jar keyed by (name, path), applying Set-Cookie headers. */
class BrowserJar {
  private cookies = new Map<string, { value: string; path: string }>();

  apply(response: Response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attrs] = header.split(";").map((part) => part.trim());
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const attr = (key: string) =>
        attrs
          .find((a) => a.toLowerCase().startsWith(`${key.toLowerCase()}=`))
          ?.split("=")[1];
      const path = attr("Path") ?? "/";
      const maxAge = attr("Max-Age");
      const expired =
        maxAge === "0" || (attr("Expires") ?? "").includes("1970");
      const key = `${name}|${path}`;
      if (expired) this.cookies.delete(key);
      else this.cookies.set(key, { value, path });
    }
  }

  has(name: string, path = "/") {
    return this.cookies.has(`${name}|${path}`);
  }

  /** Cookie header the browser would send for a request to `pathname`. */
  header(pathname: string) {
    return [...this.cookies.entries()]
      .filter(([, c]) => pathname.startsWith(c.path))
      .map(([key, c]) => `${key.split("|")[0]}=${c.value}`)
      .join("; ");
  }
}

function request(
  path: string,
  jar?: BrowserJar,
  init: { method?: string; headers?: HeadersInit; body?: string } = {},
) {
  const pathname = path.split("?")[0];
  const cookie = jar?.header(pathname);
  const headers = new Headers(init.headers);
  if (cookie) headers.set("cookie", cookie);
  return new NextRequest(`http://localhost:3000${path}`, { ...init, headers });
}

describe("auth cookie options are shared by set and clear", () => {
  it("uses Path=/ for access, refresh and csrf, on set and on clear", () => {
    for (const name of [STAFF_ACCESS_COOKIE, STAFF_REFRESH_COOKIE, CSRF_COOKIE] as const) {
      const set = authCookieOptions(name);
      const clear = clearAuthCookieOptions(name);
      expect(set.path).toBe("/");
      expect(clear.path).toBe(set.path);
      expect(clear.domain).toBe(set.domain);
      expect(clear.secure).toBe(set.secure);
      expect(clear.sameSite).toBe(set.sameSite);
      expect(clear.httpOnly).toBe(set.httpOnly);
      expect(clear.maxAge).toBe(0);
    }
  });

  it("emits a Path=/ deletion for the refresh cookie (not only the legacy path)", () => {
    const response = NextResponse.json({ ok: true });
    clearStaffAuthCookiesOnResponse(response);
    const setCookies = response.headers.getSetCookie();
    const refresh = setCookies.filter((h) => h.startsWith(`${STAFF_REFRESH_COOKIE}=`));
    expect(refresh.some((h) => /Path=\/(;|$)/.test(h) && /Max-Age=0/.test(h))).toBe(true);
    expect(refresh).toContain(legacyRefreshCookieClearHeader());
    expect(setCookies.some((h) => h.startsWith(`${STAFF_ACCESS_COOKIE}=;`))).toBe(true);
    expect(setCookies.some((h) => h.startsWith(`${CSRF_COOKIE}=;`))).toBe(true);
  });
});

describe("logout → /coach → login, without redirect loop", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("full flow: login, /coach ok, logout clears refresh, single redirect, re-login", async () => {
    const jar = new BrowserJar();

    // Login (BFF) sets the cookies on Path=/.
    const login = NextResponse.json({ user: TOKENS.user });
    applyStaffAuthCookiesToResponse(login, TOKENS);
    jar.apply(login);
    expect(jar.has(STAFF_REFRESH_COOKIE)).toBe(true);

    // /coach is served.
    const coach = await proxy(request("/coach", jar));
    expect(coach.status).toBe(200);

    // Logout clears every auth cookie.
    const logout = NextResponse.json({ ok: true });
    clearStaffAuthCookiesOnResponse(logout);
    jar.apply(logout);
    expect(jar.has(STAFF_REFRESH_COOKIE)).toBe(false);
    expect(jar.has(STAFF_ACCESS_COOKIE)).toBe(false);

    // /coach redirects exactly once to the login page...
    const afterLogout = await proxy(request("/coach", jar));
    expect(afterLogout.status).toBe(307);
    const location = new URL(afterLogout.headers.get("location") ?? "");
    expect(location.pathname).toBe("/coach/login");
    expect(location.searchParams.get("next")).toBe("/coach");

    // ...which renders instead of redirecting again.
    const loginPage = await proxy(request(`${location.pathname}${location.search}`, jar));
    expect(loginPage.status).toBe(200);
    expect(loginPage.headers.get("location")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // Re-login works.
    const relogin = NextResponse.json({ user: TOKENS.user });
    applyStaffAuthCookiesToResponse(relogin, TOKENS);
    jar.apply(relogin);
    expect((await proxy(request("/coach", jar))).status).toBe(200);
  });

  it("login page with a revoked refresh cookie clears cookies and renders (no self-redirect)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "revoked" }), { status: 401 }),
    );
    const jar = new BrowserJar();
    const stale = NextResponse.json({});
    stale.cookies.set(STAFF_REFRESH_COOKIE, "revoked", authCookieOptions(STAFF_REFRESH_COOKIE));
    jar.apply(stale);

    const response = await proxy(request("/coach/login?next=%2Fcoach%2Flogin", jar));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    jar.apply(response);
    expect(jar.has(STAFF_REFRESH_COOKIE)).toBe(false);
    // Downstream page no longer sees the dead cookie.
    expect(response.headers.get("x-middleware-request-cookie") ?? "").not.toContain(
      STAFF_REFRESH_COOKIE,
    );
  });

  it("login page with a still-valid access cookie lets the page validate it (no redirect)", async () => {
    const response = await proxy(
      request("/coach/login", undefined, {
        headers: { cookie: `${STAFF_ACCESS_COOKIE}=${liveAccessToken()}` },
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("login page with a garbage access cookie clears it and renders (no bounce to /coach)", async () => {
    const jar = new BrowserJar();
    const stale = NextResponse.json({});
    stale.cookies.set(
      STAFF_ACCESS_COOKIE,
      "garbage-token",
      authCookieOptions(STAFF_ACCESS_COOKIE),
    );
    jar.apply(stale);

    const response = await proxy(request("/coach/login", jar));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    jar.apply(response);
    expect(jar.has(STAFF_ACCESS_COOKIE)).toBe(false);
    expect(response.headers.get("x-middleware-request-cookie") ?? "").not.toContain(
      STAFF_ACCESS_COOKIE,
    );
  });

  it("login page with expired access + dead refresh clears cookies once (no self-redirect loop)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "revoked" }), { status: 401 }),
    );
    const jar = new BrowserJar();
    const stale = NextResponse.json({});
    stale.cookies.set(
      STAFF_ACCESS_COOKIE,
      unsignedJwt({ exp: Math.floor(Date.now() / 1000) - 120 }),
      authCookieOptions(STAFF_ACCESS_COOKIE),
    );
    stale.cookies.set(
      STAFF_REFRESH_COOKIE,
      "dead-refresh",
      authCookieOptions(STAFF_REFRESH_COOKIE),
    );
    jar.apply(stale);

    // First hit: refresh fails, cookies cleared, form renders (status 200).
    const first = await proxy(request("/coach/login?next=%2Fcoach%2Flogin", jar));
    expect(first.status).toBe(200);
    expect(first.headers.get("location")).toBeNull();
    jar.apply(first);
    expect(jar.has(STAFF_ACCESS_COOKIE)).toBe(false);
    expect(jar.has(STAFF_REFRESH_COOKIE)).toBe(false);

    // Second hit: still renders, no further refresh call, no redirect.
    const second = await proxy(request("/coach/login", jar));
    expect(second.status).toBe(200);
    expect(second.headers.get("location")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never builds a login redirect whose next is the login page", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "revoked" }), { status: 401 }),
    );
    const response = await proxy(
      request("/coach", undefined, { headers: { cookie: `${STAFF_REFRESH_COOKIE}=dead` } }),
    );
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/coach/login");
    expect(location.searchParams.get("next")).toBe("/coach");
    const jar = new BrowserJar();
    jar.apply(response);
    expect(jar.has(STAFF_REFRESH_COOKIE)).toBe(false);
  });
});

describe("staff /api/v1 calls authenticate from the httpOnly cookie", () => {
  it("injects Authorization from the access cookie and strips cookies", async () => {
    const response = await proxy(
      request("/api/v1/sessions?page=1", undefined, {
        headers: {
          cookie: `${STAFF_ACCESS_COOKIE}=live-access; ${CSRF_COOKIE}=c1`,
          [STAFF_API_HEADER]: "1",
        },
      }),
    );
    expect(response.headers.get("x-middleware-rewrite")).toMatch(
      /\/api\/v1\/sessions\?page=1$/,
    );
    expect(response.headers.get("x-middleware-request-authorization")).toBe(
      "Bearer live-access",
    );
    expect(response.headers.get("x-middleware-request-cookie")).toBeNull();
  });

  it("rejects cookie-authenticated mutations without a matching CSRF header", async () => {
    const response = await proxy(
      request("/api/v1/sessions", undefined, {
        method: "POST",
        headers: {
          cookie: `${STAFF_ACCESS_COOKIE}=live-access; ${CSRF_COOKIE}=c1`,
          [STAFF_API_HEADER]: "1",
          [CSRF_HEADER]: "wrong",
        },
      }),
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("forwards mutations with a matching CSRF header", async () => {
    const response = await proxy(
      request("/api/v1/sessions", undefined, {
        method: "POST",
        headers: {
          cookie: `${STAFF_ACCESS_COOKIE}=live-access; ${CSRF_COOKIE}=c1`,
          [STAFF_API_HEADER]: "1",
          [CSRF_HEADER]: "c1",
        },
      }),
    );
    expect(response.headers.get("x-middleware-request-authorization")).toBe(
      "Bearer live-access",
    );
  });

  it("leaves unmarked (player) calls untouched", async () => {
    const response = await proxy(
      request("/api/v1/player/session", undefined, {
        headers: {
          cookie: `${STAFF_ACCESS_COOKIE}=live-access`,
          authorization: "Bearer player-jwt",
        },
      }),
    );
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(response.headers.get("x-middleware-request-authorization")).toBeNull();
  });
});
