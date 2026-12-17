/**
 * Edge/proxy helpers for staff access JWTs.
 * Signature is NOT verified here — only shape + `exp` so middleware can treat
 * expired/garbage cookies as missing and fall through to refresh or login.
 */

type JwtPayload = {
  exp?: unknown;
};

/** Decode JWT payload without verifying the signature (Edge-safe). */
export function decodeJwtPayload(token: string): JwtPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    const json = atob(b64 + pad);
    const payload = JSON.parse(json) as JwtPayload;
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

/**
 * True when the cookie cannot be a still-valid access token: missing, malformed,
 * or past `exp`. Unexpired but revoked tokens still look usable here — the page
 * / FastAPI validate those.
 */
export function accessTokenLooksUnusable(
  token: string | undefined | null,
  nowMs: number = Date.now(),
): boolean {
  if (!token) return true;
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== "number") return true;
  return payload.exp * 1000 <= nowMs;
}
