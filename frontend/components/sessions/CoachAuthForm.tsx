"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { authBffClient } from "@/lib/api/auth-bff.client";

type CoachAuthFormProps = {
  nextPath?: string;
};

/** Soft client navigations right after Set-Cookie can flash not-found under cacheComponents. */
function safeCoachDestination(path: string) {
  if (
    path.startsWith("/") &&
    !path.startsWith("//") &&
    path !== "/coach/login" &&
    !path.startsWith("/coach/login/") &&
    !path.startsWith("/coach/login?")
  ) {
    return path;
  }
  return "/coach";
}

function frenchAuthError(message: string) {
  const lower = message.toLowerCase();
  if (
    lower.includes("invalid email or password") ||
    lower.includes("invalid credentials")
  ) {
    return "Email ou mot de passe incorrect.";
  }
  if (
    lower.includes("password") &&
    (lower.includes("8") || lower.includes("short") || lower.includes("least"))
  ) {
    return "Le mot de passe doit contenir au moins 8 caractères.";
  }
  if (lower.includes("too many") || lower.includes("rate limit")) {
    return "Trop de tentatives. Réessaie dans un moment.";
  }
  if (lower.includes("csrf")) {
    return "Session de sécurité expirée. Recharge la page.";
  }
  if (/[àâéèêëïîôùûüç]/i.test(message)) return message;
  return "Connexion impossible. Réessaie.";
}

export function CoachAuthForm({ nextPath = "/coach" }: CoachAuthFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const destination = safeCoachDestination(nextPath);

  const onSubmit = async () => {
    setLoading(true);
    setError("");
    try {
      await authBffClient.login(email.trim(), password);
      // Full reload so httpOnly cookies are on the first /coach RSC request.
      window.location.assign(destination);
    } catch (err) {
      setError(frenchAuthError(err instanceof Error ? err.message : ""));
      setLoading(false);
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        Email
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="min-h-12 rounded-lg border border-border bg-transparent px-3"
          autoComplete="email"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Mot de passe
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="min-h-12 rounded-lg border border-border bg-transparent px-3"
          autoComplete="current-password"
          aria-describedby="password-hint"
        />
      </label>
      <p id="password-hint" className="-mt-2 text-xs text-muted">
        8 caractères minimum.
      </p>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-danger/40 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      )}
      <Button
        onClick={onSubmit}
        disabled={loading || !email.trim() || password.length < 8}
      >
        {loading ? "Patiente…" : "Se connecter"}
      </Button>
      <p className="text-sm text-muted">
        Accès réservé au staff. Les comptes entraîneur sont créés par un
        administrateur.
      </p>
    </section>
  );
}
