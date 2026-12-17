import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
} from "@/lib/auth-bff/constants";
import {
  applyStaffAuthCookiesToResponse,
  clearStaffAuthCookiesOnResponse,
  mergeStaffCookiesIntoRequestHeader,
} from "@/lib/server/auth/response-cookies";
import { refreshStaffTokensViaFastApi } from "@/lib/server/auth/refresh-tokens";
import { proxy } from "@/proxy";
import { NextResponse } from "next/server";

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

function expiredAccessToken() {
  return unsignedJwt({ exp: Math.floor(Date.now() / 1000) - 60 });
}

function makeTokens(access = "access-2", refresh = "refresh-2") {
  return {
    access_token: access,
    refresh_token: refresh,
    token_type: "bearer",
    expires_in: 900,
    user: {
      id: "u1",
      full_name: "Coach",
      email: "coach@example.com",
      is_active: true,
      roles: ["coach"],
      permissions: ["sessions.view"],
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  };
}

function coachRequest(path: string, cookieHeader?: string) {
  return new NextRequest(`http://localhost:3000${path}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

describe("response cookie helpers", () => {
  it("merges rotated staff cookies into the request Cookie header", () => {
    const merged = mergeStaffCookiesIntoRequestHeader(
      "ccf_csrf=abc; other=1",
      makeTokens("A", "R"),
    );
    expect(merged).toContain(`${STAFF_ACCESS_COOKIE}=A`);
    expect(merged).toContain(`${STAFF_REFRESH_COOKIE}=R`);
    expect(merged).toContain("ccf_csrf=abc");
    expect(merged).toContain("other=1");
  });

  it("applies and clears staff cookies on a NextResponse", () => {
    const response = NextResponse.next();
    applyStaffAuthCookiesToResponse(response, makeTokens());
    expect(response.cookies.get(STAFF_ACCESS_COOKIE)?.value).toBe("access-2");
    expect(response.cookies.get(STAFF_REFRESH_COOKIE)?.value).toBe("refresh-2");

    clearStaffAuthCookiesOnResponse(response);
    expect(response.cookies.get(STAFF_ACCESS_COOKIE)?.value ?? "").toBe("");
  });
});

describe("refreshStaffTokensViaFastApi", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns null when FastAPI rejects the refresh token", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Refresh token expired" }), {
        status: 401,
      }),
    );
    await expect(refreshStaffTokensViaFastApi("dead")).resolves.toBeNull();
  });

  it("dedupes concurrent refresh calls for the same token", async () => {
    let calls = 0;
    fetchMock.mockImplementation(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(JSON.stringify(makeTokens("A", "R")), { status: 200 });
    });

    const [a, b] = await Promise.all([
      refreshStaffTokensViaFastApi("same-refresh"),
      refreshStaffTokensViaFastApi("same-refresh"),
    ]);

    expect(calls).toBe(1);
    expect(a?.access_token).toBe("A");
    expect(b?.access_token).toBe("A");
  });
});

describe("proxy silent refresh", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("redirects unauthenticated coach pages to login", async () => {
    const response = await proxy(coachRequest("/coach"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/coach/login");
    expect(response.headers.get("location")).toContain("next=%2Fcoach");
  });

  it("allows coach pages when a still-valid access cookie is present", async () => {
    const response = await proxy(
      coachRequest("/coach", `${STAFF_ACCESS_COOKIE}=${liveAccessToken()}`),
    );
    expect(response.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats garbage/expired access as missing and redirects to login (clears cookies)", async () => {
    const response = await proxy(
      coachRequest("/coach", `${STAFF_ACCESS_COOKIE}=not-a-jwt`),
    );
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/coach/login");
    expect(location.searchParams.get("next")).toBe("/coach");
    expect(response.cookies.get(STAFF_ACCESS_COOKIE)?.value ?? "").toBe("");

    const expired = await proxy(
      coachRequest("/coach", `${STAFF_ACCESS_COOKIE}=${expiredAccessToken()}`),
    );
    expect(expired.status).toBe(307);
    expect(new URL(expired.headers.get("location") ?? "").pathname).toBe(
      "/coach/login",
    );
  });

  it("silently refreshes when access is missing but refresh is valid", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(makeTokens("new-a", "new-r")), {
        status: 200,
      }),
    );

    const response = await proxy(
      coachRequest("/coach/players", `${STAFF_REFRESH_COOKIE}=still-valid`),
    );

    expect(response.status).toBe(200);
    expect(response.cookies.get(STAFF_ACCESS_COOKIE)?.value).toBe("new-a");
    expect(response.cookies.get(STAFF_REFRESH_COOKIE)?.value).toBe("new-r");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("clears cookies and redirects to login when refresh is revoked/expired", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Refresh token reuse detected" }), {
        status: 401,
      }),
    );

    const response = await proxy(
      coachRequest("/coach", `${STAFF_REFRESH_COOKIE}=revoked`),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/coach/login");
    expect(response.cookies.get(STAFF_ACCESS_COOKIE)?.value ?? "").toBe("");
  });

  it("redirects free test paths to /join", async () => {
    const response = await proxy(coachRequest("/tests/reaction-time"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/join");
  });
});
