/**
 * Centralized FastAPI HTTP client (native fetch).
 * Auth: staff calls are cookie-authenticated through `proxy.ts` (the browser
 * never holds the staff JWT); player calls send their session Bearer token.
 */

import {
  DEFAULT_API_TIMEOUT_MS,
  getApiBaseUrl,
} from "@/lib/api/config";
import {
  ApiError,
  apiErrorFromResponse,
  networkApiError,
} from "@/lib/api/errors";
import { tokenStore, type AuthScope } from "@/lib/api/token-store";
import { CSRF_HEADER, STAFF_API_HEADER } from "@/lib/auth-bff/constants";

export type ApiAuthMode = AuthScope | "none";

export type ApiRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** JSON body (ignored when formData is set). */
  body?: unknown;
  /** Multipart body (e.g. Excel import). */
  formData?: FormData;
  query?: Record<
    string,
    string | number | boolean | null | undefined
  >;
  auth?: ApiAuthMode;
  /** Override bearer token for this request. */
  accessToken?: string | null;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Skip one automatic staff refresh retry on 401. */
  skipRefreshRetry?: boolean;
};

function buildUrl(
  path: string,
  query?: ApiRequestOptions["query"],
  sameOrigin = false,
): string {
  // Staff calls must stay same-origin so proxy.ts can attach the cookie JWT.
  const base = sameOrigin && typeof window !== "undefined" ? "" : getApiBaseUrl();
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const origin =
    base ||
    (typeof window !== "undefined"
      ? window.location.origin
      : DEFAULT_API_FALLBACK_ORIGIN);
  const url = path.startsWith("http")
    ? new URL(path)
    : new URL(normalized, `${origin}/`);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

const DEFAULT_API_FALLBACK_ORIGIN = "http://127.0.0.1:3000";

function mergeSignals(
  external: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onAbort = () => controller.abort();
  external?.addEventListener("abort", onAbort);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener("abort", onAbort);
    },
  };
}

async function parseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

let refreshInFlight: Promise<boolean> | null = null;

/** Rotate the staff httpOnly cookies via the Auth BFF; true when refreshed. */
async function refreshStaffSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      // Dynamic import keeps auth-bff client out of pure server bundles when unused.
      const { authBffClient } = await import("@/lib/api/auth-bff.client");
      await authBffClient.refresh();
      return true;
    } catch {
      tokenStore.clearStaffTokens();
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

function isMutating(method: string) {
  return method !== "GET";
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const {
    method = "GET",
    body,
    formData,
    query,
    auth = "none",
    accessToken,
    headers: extraHeaders,
    signal,
    timeoutMs = DEFAULT_API_TIMEOUT_MS,
    skipRefreshRetry = false,
  } = options;

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...extraHeaders,
  };

  const staffViaCookie =
    auth === "staff" && accessToken === undefined && typeof window !== "undefined";

  const token =
    accessToken !== undefined
      ? accessToken
      : auth === "player"
        ? tokenStore.getAccessToken("player")
        : auth === "staff" && !staffViaCookie
          ? tokenStore.getAccessToken("staff")
          : null;

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (staffViaCookie) {
    headers[STAFF_API_HEADER] = "1";
    if (isMutating(method)) {
      const { ensureCsrf } = await import("@/lib/auth-bff/csrf-client");
      headers[CSRF_HEADER] = await ensureCsrf();
    }
  }

  let requestBody: BodyInit | undefined;
  if (formData) {
    requestBody = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    requestBody = JSON.stringify(body);
  }

  const { signal: abortSignal, cleanup } = mergeSignals(signal, timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetch(buildUrl(path, query, staffViaCookie), {
        method,
        headers,
        body: requestBody,
        signal: abortSignal,
        ...(staffViaCookie ? { credentials: "same-origin" as const } : {}),
      });
    } catch (cause) {
      throw networkApiError(cause);
    }

    if (
      response.status === 401 &&
      auth === "staff" &&
      !skipRefreshRetry &&
      !path.includes("/auth/refresh") &&
      !path.includes("/auth/login") &&
      !path.includes("/api/bff/auth/refresh")
    ) {
      const refreshed = await refreshStaffSession();
      if (refreshed) {
        return apiRequest<T>(path, { ...options, skipRefreshRetry: true });
      }
    }

    const data = await parseBody(response);
    if (!response.ok) {
      throw apiErrorFromResponse(response.status, data);
    }
    return data as T;
  } finally {
    cleanup();
  }
}

/** Convenience helpers */
export const apiClient = {
  get: <T>(path: string, options?: Omit<ApiRequestOptions, "method" | "body" | "formData">) =>
    apiRequest<T>(path, { ...options, method: "GET" }),

  post: <T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, "method" | "body">,
  ) => apiRequest<T>(path, { ...options, method: "POST", body }),

  put: <T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, "method" | "body">,
  ) => apiRequest<T>(path, { ...options, method: "PUT", body }),

  patch: <T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, "method" | "body">,
  ) => apiRequest<T>(path, { ...options, method: "PATCH", body }),

  delete: <T>(
    path: string,
    options?: Omit<ApiRequestOptions, "method" | "body" | "formData">,
  ) => apiRequest<T>(path, { ...options, method: "DELETE" }),

  postForm: <T>(
    path: string,
    formData: FormData,
    options?: Omit<ApiRequestOptions, "method" | "body" | "formData">,
  ) => apiRequest<T>(path, { ...options, method: "POST", formData }),
};

export { ApiError };
