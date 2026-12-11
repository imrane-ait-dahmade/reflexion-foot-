/**
 * Edge/proxy-safe staff token refresh against FastAPI.
 * Does not touch Next.js cookies() — callers apply Set-Cookie on NextResponse.
 */

import { endpoints } from "@/lib/api/endpoints";
import type { TokenResponse } from "@/lib/api/types";
import { getServerFastApiBaseUrl } from "@/lib/server/backend/config";

const REFRESH_TIMEOUT_MS = 12_000;

/** In-flight dedupe per refresh token (same isolate). */
const inFlight = new Map<string, Promise<TokenResponse | null>>();

function buildUrl(path: string): string {
  const base = getServerFastApiBaseUrl();
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return new URL(normalized, `${base}/`).toString();
}

async function callFastApiRefresh(
  refreshToken: string,
): Promise<TokenResponse | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
  try {
    const response = await fetch(buildUrl(endpoints.auth.refresh), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as TokenResponse;
    if (!data?.access_token || !data?.refresh_token) return null;
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Rotate staff tokens via FastAPI. Dedupes concurrent calls for the same
 * refresh token to avoid family-wide revocation on reuse detection.
 */
export function refreshStaffTokensViaFastApi(
  refreshToken: string,
): Promise<TokenResponse | null> {
  const existing = inFlight.get(refreshToken);
  if (existing) return existing;

  const promise = callFastApiRefresh(refreshToken).finally(() => {
    inFlight.delete(refreshToken);
  });
  inFlight.set(refreshToken, promise);
  return promise;
}
