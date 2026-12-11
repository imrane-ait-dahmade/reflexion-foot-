/**
 * Phase 3.5 — Football Visual Scanning runtime configuration resolution.
 * Maps the public session snapshot into validated camelCase runtime params.
 *
 * Canonical backend key: `time_limit_ms` (per-question observation window).
 * Sequence content remains system-controlled (nine fixed sequences).
 */

import type {
  ExerciseDifficulty,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import { SCANNING_LIMIT_MS } from "@/lib/tests/football-visual-scanning/answers";

export const FOOTBALL_VISUAL_SCANNING_SLUG = "football-visual-scanning" as const;
export const FOOTBALL_VISUAL_SCANNING_SUPPORTED_SCHEMA_VERSION = 1 as const;

export type FootballVisualScanningRuntimeParams = {
  timeLimitMs: number;
};

export type FootballVisualScanningRuntimeResolution =
  | {
      ok: true;
      source: "legacy" | "snapshot";
      params: FootballVisualScanningRuntimeParams;
      difficulty: ExerciseDifficulty | null;
    }
  | {
      ok: false;
      error: string;
    };

/** Historical hardcoded Medium baseline — used only when snapshot is absent. */
export const FOOTBALL_VISUAL_SCANNING_LEGACY_RUNTIME_PARAMS: FootballVisualScanningRuntimeParams =
  {
    timeLimitMs: SCANNING_LIMIT_MS,
  };

const DIFFICULTIES = new Set<ExerciseDifficulty>(["easy", "medium", "hard"]);

const CONSTRAINTS = {
  timeLimitMs: { min: 5_000, max: 30_000 },
} as const;

function isStrictInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function reject(error: string): FootballVisualScanningRuntimeResolution {
  return { ok: false, error };
}

/**
 * Resolve runtime params from a public snapshot projection.
 *
 * - `null` / `undefined` → legacy historical constants (12_000 ms)
 * - present snapshot → strict validation; never silent fallback
 */
export function resolveFootballVisualScanningRuntime(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
): FootballVisualScanningRuntimeResolution {
  if (configuration == null) {
    return {
      ok: true,
      source: "legacy",
      params: { ...FOOTBALL_VISUAL_SCANNING_LEGACY_RUNTIME_PARAMS },
      difficulty: null,
    };
  }

  if (configuration.slug !== FOOTBALL_VISUAL_SCANNING_SLUG) {
    return reject(
      `Configuration invalide : slug attendu « ${FOOTBALL_VISUAL_SCANNING_SLUG} », reçu « ${configuration.slug} ».`,
    );
  }

  if (
    configuration.schema_version !==
    FOOTBALL_VISUAL_SCANNING_SUPPORTED_SCHEMA_VERSION
  ) {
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

  if (!("time_limit_ms" in configuration.parameters)) {
    return reject("Paramètre manquant : time_limit_ms.");
  }

  const timeLimitMs = configuration.parameters.time_limit_ms;
  if (!isStrictInteger(timeLimitMs)) {
    return reject("time_limit_ms doit être un entier strict.");
  }
  if (
    timeLimitMs < CONSTRAINTS.timeLimitMs.min ||
    timeLimitMs > CONSTRAINTS.timeLimitMs.max
  ) {
    return reject(
      `time_limit_ms hors limites (${CONSTRAINTS.timeLimitMs.min}–${CONSTRAINTS.timeLimitMs.max}).`,
    );
  }

  return {
    ok: true,
    source: "snapshot",
    difficulty: configuration.difficulty,
    params: { timeLimitMs },
  };
}

/** Explicit snake_case → camelCase mapping for coach-configurable params. */
export function mapFootballVisualScanningParameters(parameters: {
  time_limit_ms: number;
}): FootballVisualScanningRuntimeParams {
  return {
    timeLimitMs: parameters.time_limit_ms,
  };
}
