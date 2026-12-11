/**
 * Phase 3.3 — Reaction Time runtime configuration resolution.
 * Maps the public session snapshot into validated camelCase runtime params.
 */

import type {
  ExerciseDifficulty,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import { REACTION_TIME_CONFIG } from "@/lib/tests/reaction-time/config";

export const REACTION_TIME_SLUG = "reaction-time" as const;
export const REACTION_TIME_SUPPORTED_SCHEMA_VERSION = 1 as const;

export type ReactionTimeRuntimeParams = {
  attempts: number;
  minDelayMs: number;
  maxDelayMs: number;
};

export type ReactionTimeRuntimeResolution =
  | {
      ok: true;
      source: "legacy" | "snapshot";
      params: ReactionTimeRuntimeParams;
      difficulty: ExerciseDifficulty | null;
    }
  | {
      ok: false;
      error: string;
    };

/** Historical hardcoded Medium baseline — used only when snapshot is absent. */
export const REACTION_TIME_LEGACY_RUNTIME_PARAMS: ReactionTimeRuntimeParams = {
  attempts: REACTION_TIME_CONFIG.attempts,
  minDelayMs: REACTION_TIME_CONFIG.minDelayMs,
  maxDelayMs: REACTION_TIME_CONFIG.maxDelayMs,
};

const DIFFICULTIES = new Set<ExerciseDifficulty>(["easy", "medium", "hard"]);

const CONSTRAINTS = {
  attempts: { min: 5, max: 30 },
  minDelayMs: { min: 500, max: 8_000 },
  maxDelayMs: { min: 500, max: 10_000 },
} as const;

function isStrictInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function reject(error: string): ReactionTimeRuntimeResolution {
  return { ok: false, error };
}

function requireStrictInt(
  value: unknown,
  key: string,
  bounds: { min: number; max: number },
): number | string {
  if (!isStrictInteger(value)) {
    return `${key} doit être un entier strict.`;
  }
  if (value < bounds.min || value > bounds.max) {
    return `${key} hors limites (${bounds.min}–${bounds.max}).`;
  }
  return value;
}

/**
 * Resolve runtime params from a public snapshot projection.
 *
 * - `null` / `undefined` → legacy historical constants
 * - present snapshot → strict validation; never silent fallback
 */
export function resolveReactionTimeRuntime(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
): ReactionTimeRuntimeResolution {
  if (configuration == null) {
    return {
      ok: true,
      source: "legacy",
      params: { ...REACTION_TIME_LEGACY_RUNTIME_PARAMS },
      difficulty: null,
    };
  }

  if (configuration.slug !== REACTION_TIME_SLUG) {
    return reject(
      `Configuration invalide : slug attendu « ${REACTION_TIME_SLUG} », reçu « ${configuration.slug} ».`,
    );
  }

  if (configuration.schema_version !== REACTION_TIME_SUPPORTED_SCHEMA_VERSION) {
    return reject(
      `Version de schéma non supportée (${String(configuration.schema_version)}).`,
    );
  }

  if (
    typeof configuration.difficulty !== "string" ||
    !DIFFICULTIES.has(configuration.difficulty)
  ) {
    return reject("Difficulté de configuration invalide.");
  }

  if (
    configuration.parameters == null ||
    typeof configuration.parameters !== "object" ||
    Array.isArray(configuration.parameters)
  ) {
    return reject("Paramètres de configuration manquants ou invalides.");
  }

  const { parameters } = configuration;
  const required = ["attempts", "min_delay_ms", "max_delay_ms"] as const;
  for (const key of required) {
    if (!(key in parameters)) {
      return reject(`Paramètre manquant : ${key}.`);
    }
  }

  const attempts = requireStrictInt(
    parameters.attempts,
    "attempts",
    CONSTRAINTS.attempts,
  );
  if (typeof attempts === "string") return reject(attempts);

  const minDelayMs = requireStrictInt(
    parameters.min_delay_ms,
    "min_delay_ms",
    CONSTRAINTS.minDelayMs,
  );
  if (typeof minDelayMs === "string") return reject(minDelayMs);

  const maxDelayMs = requireStrictInt(
    parameters.max_delay_ms,
    "max_delay_ms",
    CONSTRAINTS.maxDelayMs,
  );
  if (typeof maxDelayMs === "string") return reject(maxDelayMs);

  if (minDelayMs > maxDelayMs) {
    return reject("min_delay_ms ne peut pas dépasser max_delay_ms.");
  }

  return {
    ok: true,
    source: "snapshot",
    difficulty: configuration.difficulty,
    params: {
      attempts,
      minDelayMs,
      maxDelayMs,
    },
  };
}

/** Explicit snake_case → camelCase mapping for coach-configurable params. */
export function mapReactionTimeParameters(parameters: {
  attempts: number;
  min_delay_ms: number;
  max_delay_ms: number;
}): ReactionTimeRuntimeParams {
  return {
    attempts: parameters.attempts,
    minDelayMs: parameters.min_delay_ms,
    maxDelayMs: parameters.max_delay_ms,
  };
}
