import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authBffClient } from "@/lib/api/auth-bff.client";
import { tokenStore } from "@/lib/api/token-store";
import { CSRF_COOKIE, CSRF_HEADER } from "@/lib/auth-bff/constants";

const fetchMock = vi.fn();

function makeSessionPayload(accessToken: string, refreshToken: string) {
  return {
    user: {
      id: "u1",
      full_name: "Coach Test",
      email: "coach@example.com",
      is_active: true,
      roles: ["coach"],
      permissions: ["sessions.view"],
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    expires_in: 900,
    token_type: "bearer",
    access_token: accessToken,
    refresh_token: refreshToken,
  };
}

describe("authBffClient", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("document", { cookie: `${CSRF_COOKIE}=csrf-tok-1` });
    tokenStore.clearAll();
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not expose public registration", () => {
    expect("register" in authBffClient).toBe(false);
  });

  it("login posts credentials with CSRF header and never stores tokens", async () => {
    tokenStore.setStaffTokens("legacy-acc", "legacy-ref");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ user: makeSessionPayload("a", "r").user }), {
        status: 200,
      }),
    );

    const session = await authBffClient.login("coach@example.com", "secret1234");
    expect(session.user.email).toBe("coach@example.com");
    expect(Object.keys(session)).toEqual(["user"]);
    // Legacy localStorage tokens from older clients are purged.
    expect(tokenStore.getStaffAccessToken()).toBeNull();
    expect(tokenStore.getStaffRefreshToken()).toBeNull();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/bff/auth/login");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get(CSRF_HEADER)).toBe("csrf-tok-1");
  });

  it("ignores tokens even if an old BFF still returns them", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(makeSessionPayload("acc-1", "ref-1")), {
        status: 200,
      }),
    );

    const session = await authBffClient.login("coach@example.com", "secret1234");
    expect(session).not.toHaveProperty("access_token");
    expect(session).not.toHaveProperty("refresh_token");
    expect(tokenStore.getStaffAccessToken()).toBeNull();
  });

  it("refresh posts to /api/bff/auth/refresh and returns only the user", async () => {
    tokenStore.setStaffTokens("acc-old", "ref-old");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ user: makeSessionPayload("a", "r").user }), {
        status: 200,
      }),
    );

    const session = await authBffClient.refresh();
    expect(Object.keys(session)).toEqual(["user"]);
    expect(tokenStore.getStaffAccessToken()).toBeNull();
    expect(tokenStore.getStaffRefreshToken()).toBeNull();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/bff/auth/refresh");
    expect(init.method).toBe("POST");
  });

  it("logout clears tokenStore even if BFF returns an error", async () => {
    tokenStore.setStaffTokens("acc-1", "ref-1");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Network" }), { status: 500 }),
    );

    await expect(authBffClient.logout()).rejects.toThrow("Network");
    expect(tokenStore.getStaffAccessToken()).toBeNull();
    expect(tokenStore.getStaffRefreshToken()).toBeNull();
  });

  it("me queries /api/bff/auth/me", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ user: makeSessionPayload("a", "r").user }),
        { status: 200 },
      ),
    );

    const res = await authBffClient.me();
    expect(res.user?.id).toBe("u1");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/bff/auth/me");
  });
});
