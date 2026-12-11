/**
 * Browser client for the Auth BFF. Staff JWTs live only in httpOnly cookies;
 * responses carry the user profile, never tokens.
 */

import type { UserResponse } from "@/lib/api/types";
import { notifyStaffTokenChange } from "@/lib/api/staff-token-events";
import { tokenStore } from "@/lib/api/token-store";
import { CSRF_HEADER } from "@/lib/auth-bff/constants";
import { ensureCsrf } from "@/lib/auth-bff/csrf-client";

export type BffAuthSession = {
  user: UserResponse;
};

async function bffFetch<T>(
  path: string,
  init: RequestInit & { csrf?: boolean } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (init.csrf) {
    const token = await ensureCsrf();
    headers.set(CSRF_HEADER, token);
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });

  const data = (await response.json().catch(() => ({}))) as T & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(
      typeof data.error === "string" ? data.error : `BFF error ${response.status}`,
    );
  }
  return data;
}

/** Drop staff tokens an earlier client version stored in localStorage. */
function onStaffSessionChanged() {
  tokenStore.clearStaffTokens();
  notifyStaffTokenChange();
}

/** Primary coach auth client (FastAPI BFF). */
export const authBffClient = {
  ensureCsrf,

  async login(email: string, password: string): Promise<BffAuthSession> {
    const session = await bffFetch<BffAuthSession>("/api/bff/auth/login", {
      method: "POST",
      csrf: true,
      body: JSON.stringify({ email, password }),
    });
    onStaffSessionChanged();
    return { user: session.user };
  },

  async refresh(): Promise<BffAuthSession> {
    const session = await bffFetch<BffAuthSession>("/api/bff/auth/refresh", {
      method: "POST",
      csrf: true,
    });
    // Same identity, rotated cookies: no session-change event (avoids re-fetch loops).
    tokenStore.clearStaffTokens();
    return { user: session.user };
  },

  async logout(): Promise<void> {
    try {
      await bffFetch<{ ok: boolean }>("/api/bff/auth/logout", {
        method: "POST",
        csrf: true,
      });
    } finally {
      onStaffSessionChanged();
    }
  },

  me(): Promise<{ user: UserResponse | null }> {
    return bffFetch<{ user: UserResponse | null }>("/api/bff/auth/me", {
      method: "GET",
    });
  },
};
