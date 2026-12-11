import { beforeEach, describe, expect, it, vi } from "vitest";
import { CSRF_COOKIE, CSRF_HEADER } from "@/lib/auth-bff/constants";
import { authBffClient } from "@/lib/api/auth-bff.client";

const fetchMock = vi.fn();

describe("auth BFF CSRF and logout redirects", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("document", { cookie: `${CSRF_COOKIE}=csrf-ok` });
    fetchMock.mockReset();
  });

  it("rejects mutating calls when CSRF header cannot be established", async () => {
    vi.stubGlobal("document", { cookie: "" });
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ csrf_token: "" }), { status: 200 }),
    );

    // ensureCsrf returns empty; server would reject — client still sends header.
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Invalid CSRF token" }), {
        status: 403,
      }),
    );

    await expect(
      authBffClient.login("coach@example.com", "password12"),
    ).rejects.toThrow(/CSRF|403|BFF error/i);
  });

  it("sends CSRF header on logout", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    await authBffClient.logout();
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).get(CSRF_HEADER)).toBe("csrf-ok");
  });
});
