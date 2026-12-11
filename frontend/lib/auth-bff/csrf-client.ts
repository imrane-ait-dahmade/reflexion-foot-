/** Browser-side CSRF double-submit token (readable `ccf_csrf` cookie). */

import { CSRF_COOKIE } from "@/lib/auth-bff/constants";

export function readCsrfFromDocument(): string {
  if (typeof document === "undefined") return "";
  const prefix = `${CSRF_COOKIE}=`;
  const match = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  if (!match) return "";
  return decodeURIComponent(match.slice(prefix.length));
}

export async function ensureCsrf(): Promise<string> {
  const existing = readCsrfFromDocument();
  if (existing) return existing;
  const res = await fetch("/api/bff/auth/csrf", { credentials: "same-origin" });
  const data = (await res.json()) as { csrf_token?: string };
  return data.csrf_token ?? readCsrfFromDocument();
}
