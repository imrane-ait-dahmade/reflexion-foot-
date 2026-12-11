/**
 * Server-side coach session via FastAPI Auth BFF (httpOnly cookies).
 *
 * IMPORTANT: This module runs in Server Components. It must NEVER mutate
 * cookies (set/clear). Silent refresh + Set-Cookie happens in `proxy.ts`
 * and in Route Handlers under `/api/bff/auth/*`.
 */

import { endpoints } from "@/lib/api/endpoints";
import type { UserResponse } from "@/lib/api/types";
import { getStaffAccessTokenFromCookies } from "@/lib/server/auth/session";
import {
  ServerFastApiError,
  serverFastApiFetch,
} from "@/lib/server/backend/fastapi";

/** Roles allowed to use the coach UI (not plain `staff` alone). */
const COACH_AREA_ROLES = new Set(["coach", "admin"]);

export type CoachRecord = {
  /** FastAPI staff user id (UUID string). */
  id: string;
  displayName: string;
  email: string;
  isActive: boolean;
  roles: string[];
  permissions: string[];
};

export type CoachAuth = {
  user: UserResponse;
  coach: CoachRecord;
};

function toCoachRecord(user: UserResponse): CoachRecord {
  return {
    id: String(user.id),
    displayName: user.full_name,
    email: user.email,
    isActive: user.is_active,
    roles: user.roles ?? [],
    permissions: user.permissions ?? [],
  };
}

function isCoachAreaUser(user: UserResponse): boolean {
  if (!user.is_active) return false;
  return (user.roles ?? []).some((role) => COACH_AREA_ROLES.has(role));
}

async function loadStaffUser(): Promise<UserResponse | null> {
  const access = await getStaffAccessTokenFromCookies();
  if (!access) return null;

  try {
    return await serverFastApiFetch<UserResponse>(endpoints.auth.me, {
      accessToken: access,
    });
  } catch (err) {
    // Do not refresh or clear cookies here — RSC cannot mutate cookies.
    // proxy.ts refreshes before the page runs when only refresh remains.
    if (err instanceof ServerFastApiError && err.status === 401) {
      return null;
    }
    throw err;
  }
}

/**
 * Authenticated FastAPI staff user allowed in the coach area, or null.
 * Soft-fails (null) on backend/network errors so public pages never crash.
 */
export async function requireCoach(): Promise<CoachAuth | null> {
  try {
    const user = await loadStaffUser();
    if (!user || !isCoachAreaUser(user)) return null;
    return { user, coach: toCoachRecord(user) };
  } catch {
    return null;
  }
}
