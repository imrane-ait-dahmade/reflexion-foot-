import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CSRF_COOKIE,
  CSRF_HEADER,
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
} from "@/lib/auth-bff/constants";

type JarEntry = { value: string; options?: Record<string, unknown> };
const jar = new Map<string, JarEntry>();
const setCalls: Array<{ name: string; value: string; options?: Record<string, unknown> }> = [];

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      setCalls.push({ name, value, options });
      jar.set(name, { value, options });
    },
  }),
}));

const fastApiMock = vi.fn();
vi.mock("@/lib/server/backend/fastapi", () => ({
  serverFastApiFetch: (...args: unknown[]) => fastApiMock(...args),
  ServerFastApiError: class ServerFastApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));

const TOKENS = {
  access_token: "acc-secret",
  refresh_token: "ref-secret",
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

function bffRequest(path: string, body?: unknown) {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", [CSRF_HEADER]: "csrf-1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("BFF auth routes never return tokens in the body", () => {
  beforeEach(() => {
    jar.clear();
    setCalls.length = 0;
    fastApiMock.mockReset();
    jar.set(CSRF_COOKIE, { value: "csrf-1" });
  });

  it("POST /api/bff/auth/login returns only { user } and sets httpOnly cookies on /", async () => {
    fastApiMock.mockResolvedValueOnce(TOKENS);
    const { POST } = await import("@/app/api/bff/auth/login/route");

    const response = await POST(
      bffRequest("/api/bff/auth/login", { email: "coach@example.com", password: "password12" }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(Object.keys(body)).toEqual(["user"]);
    expect(body).not.toHaveProperty("access_token");
    expect(body).not.toHaveProperty("refresh_token");
    expect(JSON.stringify(body)).not.toContain("acc-secret");
    expect(JSON.stringify(body)).not.toContain("ref-secret");

    const access = setCalls.find((c) => c.name === STAFF_ACCESS_COOKIE);
    const refresh = setCalls.find((c) => c.name === STAFF_REFRESH_COOKIE);
    expect(access?.value).toBe("acc-secret");
    expect(access?.options).toMatchObject({ httpOnly: true, path: "/" });
    expect(refresh?.value).toBe("ref-secret");
    expect(refresh?.options).toMatchObject({ httpOnly: true, path: "/" });
  });

  it("POST /api/bff/auth/refresh returns only { user }", async () => {
    jar.set(STAFF_REFRESH_COOKIE, { value: "ref-old" });
    fastApiMock.mockResolvedValueOnce(TOKENS);
    const { POST } = await import("@/app/api/bff/auth/refresh/route");

    const response = await POST(bffRequest("/api/bff/auth/refresh"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(Object.keys(body)).toEqual(["user"]);
  });

  it("POST /api/bff/auth/logout expires the refresh cookie on Path=/", async () => {
    jar.set(STAFF_ACCESS_COOKIE, { value: "acc" });
    jar.set(STAFF_REFRESH_COOKIE, { value: "ref" });
    fastApiMock.mockResolvedValueOnce(null);
    const { POST } = await import("@/app/api/bff/auth/logout/route");

    const response = await POST(bffRequest("/api/bff/auth/logout"));
    const setCookies = response.headers.getSetCookie();

    expect(response.status).toBe(200);
    const rootRefresh = setCookies.find(
      (h) =>
        h.startsWith(`${STAFF_REFRESH_COOKIE}=;`) &&
        /Path=\/(;|$)/.test(h) &&
        /Max-Age=0/.test(h),
    );
    expect(rootRefresh).toBeDefined();
    expect(
      setCookies.some((h) => h.startsWith(`${STAFF_ACCESS_COOKIE}=;`) && /Path=\/(;|$)/.test(h)),
    ).toBe(true);
    expect(fastApiMock).toHaveBeenCalledOnce();
  });
});
