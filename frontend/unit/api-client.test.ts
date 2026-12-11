import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "@/lib/api/client";
import { ApiError, isApiError } from "@/lib/api/errors";
import { tokenStore } from "@/lib/api/token-store";
import { CSRF_HEADER, STAFF_API_HEADER } from "@/lib/auth-bff/constants";

const fetchMock = vi.fn();

const USER = {
  id: "1",
  full_name: "Coach",
  email: "c@example.com",
  is_active: true,
  roles: ["coach"],
  permissions: [],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function stubBrowser() {
  vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
  vi.stubGlobal("document", { cookie: "ccf_csrf=csrf-tok-1" });
}

describe("api client", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    tokenStore.clearAll();
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses JSON success responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, id: "1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const data = await apiRequest<{ ok: boolean; id: string }>("/api/v1/health-like", {
      auth: "none",
    });

    expect(data).toEqual({ ok: true, id: "1" });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("GET");
    expect(init.headers.Accept).toBe("application/json");
  });

  it("serializes JSON bodies and attaches staff bearer tokens server-side", async () => {
    tokenStore.setStaffTokens("access-abc", "refresh-xyz");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "u1" }), { status: 201 }),
    );

    await apiRequest("/api/v1/users", {
      method: "POST",
      auth: "staff",
      body: { email: "a@b.com", password: "password1" },
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer access-abc");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({
      email: "a@b.com",
      password: "password1",
    });
  });

  it("browser staff calls are cookie-authenticated: no bearer, marker + CSRF", async () => {
    stubBrowser();
    tokenStore.setStaffTokens("leaked-access", "leaked-refresh");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "u1" }), { status: 201 }),
    );

    await apiRequest("/api/v1/users", {
      method: "POST",
      auth: "staff",
      body: { email: "a@b.com" },
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://localhost:3000/api/v1/users");
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.headers[STAFF_API_HEADER]).toBe("1");
    expect(init.headers[CSRF_HEADER]).toBe("csrf-tok-1");
    expect(init.credentials).toBe("same-origin");
  });

  it("browser staff GET carries the marker without a CSRF header", async () => {
    stubBrowser();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [] }), { status: 200 }),
    );

    await apiRequest("/api/v1/sessions", { auth: "staff" });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers[STAFF_API_HEADER]).toBe("1");
    expect(init.headers[CSRF_HEADER]).toBeUndefined();
  });

  it("maps FastAPI error bodies to ApiError", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Missing bearer token", code: "auth" }), {
        status: 401,
      }),
    );

    await expect(
      apiRequest("/api/v1/auth/me", { auth: "staff", skipRefreshRetry: true }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "authentication_error",
      message: "Missing bearer token",
      backendCode: "auth",
    });
  });

  it("maps network failures", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    try {
      await apiRequest("/api/v1/sessions", { auth: "none" });
      expect.fail("should throw");
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      expect((error as ApiError).code).toBe("network_error");
    }
  });

  it("refreshes the staff cookie session once on 401 via the BFF", async () => {
    stubBrowser();

    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "expired" }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ user: USER }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [] }), { status: 200 }),
      );

    const data = await apiRequest<{ items: unknown[] }>("/api/v1/sessions", {
      auth: "staff",
    });

    expect(data).toEqual({ items: [] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[1][0])).toContain("/api/bff/auth/refresh");
    expect(tokenStore.getStaffAccessToken()).toBeNull();
    const lastInit = fetchMock.mock.calls[2][1];
    expect(lastInit.headers.Authorization).toBeUndefined();
    expect(lastInit.headers[STAFF_API_HEADER]).toBe("1");
  });

  it("dedupes concurrent staff refresh attempts on parallel 401s", async () => {
    stubBrowser();

    let refreshResolvers = 0;
    let sessionsHits = 0;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/bff/auth/refresh")) {
        refreshResolvers += 1;
        await new Promise((r) => setTimeout(r, 20));
        return new Response(JSON.stringify({ user: USER }), { status: 200 });
      }
      if (url.includes("/api/v1/sessions")) {
        sessionsHits += 1;
        // First wave of concurrent calls still hit an expired access cookie.
        if (sessionsHits <= 2) {
          return new Response(JSON.stringify({ detail: "expired" }), {
            status: 401,
          });
        }
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const [a, b] = await Promise.all([
      apiRequest("/api/v1/sessions", { auth: "staff" }),
      apiRequest("/api/v1/sessions", { auth: "staff" }),
    ]);

    expect(a).toEqual({ items: [] });
    expect(b).toEqual({ items: [] });
    expect(refreshResolvers).toBe(1);
  });

  it("sends FormData without forcing JSON content-type", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ total_rows: 1 }), { status: 200 }),
    );
    const formData = new FormData();
    formData.append("file", new Blob(["x"]), "players.xlsx");

    await apiRequest("/api/v1/players/import/preview", {
      method: "POST",
      auth: "staff",
      formData,
      accessToken: "tok",
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.body).toBe(formData);
    expect(init.headers["Content-Type"]).toBeUndefined();
  });
});
