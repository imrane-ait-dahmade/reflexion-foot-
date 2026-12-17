import { describe, expect, it } from "vitest";
import {
  accessTokenLooksUnusable,
  decodeJwtPayload,
} from "@/lib/server/auth/access-token";

function unsignedJwt(payload: Record<string, unknown>) {
  const header = Buffer.from(
    JSON.stringify({ alg: "none", typ: "JWT" }),
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

describe("accessTokenLooksUnusable", () => {
  it("treats missing, empty and garbage tokens as unusable", () => {
    expect(accessTokenLooksUnusable(undefined)).toBe(true);
    expect(accessTokenLooksUnusable("")).toBe(true);
    expect(accessTokenLooksUnusable("not-a-jwt")).toBe(true);
    expect(accessTokenLooksUnusable("a.b")).toBe(true);
  });

  it("treats expired JWTs as unusable and future exp as usable", () => {
    const now = 1_700_000_000_000;
    const expired = unsignedJwt({ exp: Math.floor(now / 1000) - 10 });
    const live = unsignedJwt({ exp: Math.floor(now / 1000) + 600 });
    expect(accessTokenLooksUnusable(expired, now)).toBe(true);
    expect(accessTokenLooksUnusable(live, now)).toBe(false);
  });

  it("decodes base64url payloads", () => {
    const token = unsignedJwt({ exp: 123, sub: "u1" });
    expect(decodeJwtPayload(token)).toEqual({ exp: 123, sub: "u1" });
  });
});
