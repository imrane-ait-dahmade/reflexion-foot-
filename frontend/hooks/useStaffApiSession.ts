"use client";

import { useCallback, useEffect, useState } from "react";
import { authBffClient } from "@/lib/api/auth-bff.client";
import { authService } from "@/lib/api/auth.service";
import { isApiError } from "@/lib/api/errors";
import { subscribeStaffTokenChanges } from "@/lib/api/staff-token-events";
import type { UserResponse } from "@/lib/api/types";

export { notifyStaffTokenChange } from "@/lib/api/staff-token-events";

/**
 * FastAPI staff session backed by httpOnly BFF cookies. The browser never sees
 * the JWT: `authService.me()` goes through proxy.ts, and a 401 triggers one
 * silent BFF refresh inside `apiClient`.
 */
export function useStaffApiSession() {
  const [user, setUser] = useState<UserResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshMe = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const me = await authService.me();
      setUser(me);
      return me;
    } catch (err) {
      setUser(null);
      if (!(isApiError(err) && err.code === "authentication_error")) {
        setError(
          isApiError(err)
            ? err.message
            : err instanceof Error
              ? err.message
              : "Session API indisponible.",
        );
      }
      return null;
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void refreshMe();
    });
    return subscribeStaffTokenChanges(() => {
      void refreshMe();
    });
  }, [refreshMe]);

  const login = useCallback(async (email: string, password: string) => {
    setError(null);
    setChecking(true);
    try {
      await authBffClient.login(email.trim(), password);
      const me = await authService.me();
      setUser(me);
      return me;
    } catch (err) {
      const message = isApiError(err)
        ? err.message
        : err instanceof Error
          ? err.message
          : "Connexion API impossible.";
      setError(message);
      throw err;
    } finally {
      setChecking(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await authBffClient.logout();
    setUser(null);
  }, []);

  return {
    ready: Boolean(user),
    user,
    checking,
    error,
    login,
    logout,
    refreshMe,
  };
}
