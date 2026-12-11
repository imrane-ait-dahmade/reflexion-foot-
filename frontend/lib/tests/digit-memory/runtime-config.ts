/**
 * Phase 3.7-B — Digit Memory runtime configuration resolution.
 * Maps the public session snapshot into validated camelCase presentation params.
 *
 * Authority for ladder / rate-limit remains the backend challenge engine.
 * Frontend only synchronizes display waits (visibleMs, gapMs).
 */

import type {
  ExerciseConfigurationStatus,
  ExerciseDifficulty,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import {
  DIGIT_GAP_MS,
  DIGIT_LEVELS,
  DIGIT_VISIBLE_MS,
} from "@/lib/tests/digit-memory/config";

export const DIGIT_MEMORY_SLUG = "digit-memory" as const;
export const DIGIT_MEMORY_SUPPORTED_SCHEMA_VERSION = 1 as const;

export type DigitMemoryRuntimeParams = {
  levels: number[];
  visibleMs: number;
  gapMs: number;
};

export type DigitMemoryRuntimeResolution =
  | {
      ok: true;
      source: "legacy" | "snapshot";
      params: DigitMemoryRuntimeParams;
      difficulty: ExerciseDifficulty | null;
    }
  | {
      ok: false;
      error: string;
    };

/** Historical hardcoded Medium baseline — used only when snapshot is absent. */
export const DIGIT_MEMORY_LEGACY_RUNTIME_PARAMS: DigitMemoryRuntimeParams = {
  levels: [...DIGIT_LEVELS],
  visibleMs: DIGIT_VISIBLE_MS,
  gapMs: DIGIT_GAP_MS,
};

const DIFFICULTIES = new Set<ExerciseDifficulty>(["easy", "medium", "hard"]);

const CONSTRAINTS = {
  visibleMs: { min: 300, max: 2_000 },
  gapMs: { min: 100, max: 1_000 },
  levelLength: { min: 2, max: 15 },
  levelsCount: { min: 1, max: 12 },
} as const;

function isStrictInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function reject(error: string): DigitMemoryRuntimeResolution {
  return { ok: false, error };
}

function validateLevels(value: unknown): number[] | string {
  if (!Array.isArray(value) || value.length === 0) {
    return "levels doit être un tableau non vide.";
  }
  if (
    value.length < CONSTRAINTS.levelsCount.min ||
    value.length > CONSTRAINTS.levelsCount.max
  ) {
    return `levels hors limites (${CONSTRAINTS.levelsCount.min}–${CONSTRAINTS.levelsCount.max}).`;
  }
  const levels: number[] = [];
  for (const item of value) {
    if (!isStrictInteger(item)) {
      return "chaque niveau doit être un entier strict.";
    }
    if (
      item < CONSTRAINTS.levelLength.min ||
      item > CONSTRAINTS.levelLength.max
    ) {
      return `longueur de niveau hors limites (${CONSTRAINTS.levelLength.min}–${CONSTRAINTS.levelLength.max}).`;
    }
    levels.push(item);
  }
  if (new Set(levels).size !== levels.length) {
    return "les longueurs de levels doivent être uniques.";
  }
  for (let index = 1; index < levels.length; index += 1) {
    if (levels[index] <= levels[index - 1]) {
      return "levels doit être strictement croissant.";
    }
  }
  return levels;
}

export const DIGIT_MEMORY_INVALID_STATUS_ERROR =
  "La configuration enregistrée pour cet exercice est invalide.";

/**
 * Resolve presentation params from a public snapshot projection.
 *
 * - status `invalid` → rejected, even when the projection is `null`
 * - `null` / `undefined` → legacy historical constants
 * - present snapshot → strict validation; never silent fallback
 */
export function resolveDigitMemoryRuntime(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
  status?: ExerciseConfigurationStatus,
): DigitMemoryRuntimeResolution {
  if (status === "invalid") {
    return reject(DIGIT_MEMORY_INVALID_STATUS_ERROR);
  }

  if (configuration == null) {
    return {
      ok: true,
      source: "legacy",
      params: {
        levels: [...DIGIT_MEMORY_LEGACY_RUNTIME_PARAMS.levels],
        visibleMs: DIGIT_MEMORY_LEGACY_RUNTIME_PARAMS.visibleMs,
        gapMs: DIGIT_MEMORY_LEGACY_RUNTIME_PARAMS.gapMs,
      },
      difficulty: null,
    };
  }

  if (configuration.slug !== DIGIT_MEMORY_SLUG) {
    return reject(
      `Configuration invalide : slug attendu « ${DIGIT_MEMORY_SLUG} », reçu « ${configuration.slug} ».`,
    );
  }

  if (configuration.schema_version !== DIGIT_MEMORY_SUPPORTED_SCHEMA_VERSION) {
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
  for (const key of ["levels", "visible_ms", "gap_ms"] as const) {
    if (!(key in parameters)) {
      return reject(`Paramètre manquant : ${key}.`);
    }
  }

  const levels = validateLevels(parameters.levels);
  if (typeof levels === "string") return reject(levels);

  const visibleMs = parameters.visible_ms;
  if (!isStrictInteger(visibleMs)) {
    return reject("visible_ms doit être un entier strict.");
  }
  if (
    visibleMs < CONSTRAINTS.visibleMs.min ||
    visibleMs > CONSTRAINTS.visibleMs.max
  ) {
    return reject(
      `visible_ms hors limites (${CONSTRAINTS.visibleMs.min}–${CONSTRAINTS.visibleMs.max}).`,
    );
  }

  const gapMs = parameters.gap_ms;
  if (!isStrictInteger(gapMs)) {
    return reject("gap_ms doit être un entier strict.");
  }
  if (gapMs < CONSTRAINTS.gapMs.min || gapMs > CONSTRAINTS.gapMs.max) {
    return reject(
      `gap_ms hors limites (${CONSTRAINTS.gapMs.min}–${CONSTRAINTS.gapMs.max}).`,
    );
  }

  return {
    ok: true,
    source: "snapshot",
    difficulty: configuration.difficulty,
    params: { levels, visibleMs, gapMs },
  };
}

/**
 * Whether the runner may create the server attempt for Digit Memory.
 * A known-invalid configuration must be shown as blocked before any start call.
 */
export function canLaunchDigitMemory(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
  status?: ExerciseConfigurationStatus,
): boolean {
  return resolveDigitMemoryRuntime(configuration, status).ok;
}

/** Explicit snake_case → camelCase mapping for coach-configurable params. */
export function mapDigitMemoryParameters(parameters: {
  levels: number[];
  visible_ms: number;
  gap_ms: number;
}): DigitMemoryRuntimeParams {
  return {
    levels: [...parameters.levels],
    visibleMs: parameters.visible_ms,
    gapMs: parameters.gap_ms,
  };
}
