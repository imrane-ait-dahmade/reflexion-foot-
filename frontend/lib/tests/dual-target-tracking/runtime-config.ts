/**
 * Dual Target Tracking runtime configuration resolution.
 *
 * The challenge engine is the authority for the ladder that is actually played.
 * This resolver only decides whether the persisted snapshot is safe to launch.
 * Object counts above the engine maximum are rejected, never clamped.
 */

import type {
  ExerciseConfigurationStatus,
  ExerciseDifficulty,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import {
  DUAL_HIGHLIGHT_MS,
  DUAL_LEVELS,
} from "@/lib/tests/dual-target-tracking/config";

export const DUAL_TARGET_SLUG = "dual-target-tracking" as const;
export const DUAL_TARGET_SUPPORTED_SCHEMA_VERSION = 1 as const;
export const DUAL_TARGET_MAX_OBJECTS = 14 as const;

export type DualTargetLevelParams = {
  objects: number;
  durationMs: number;
  speed: number;
};

export type DualTargetRuntimeParams = {
  levels: DualTargetLevelParams[];
  highlightMs: number;
};

export type DualTargetRuntimeResolution =
  | {
      ok: true;
      source: "legacy" | "snapshot";
      params: DualTargetRuntimeParams;
      difficulty: ExerciseDifficulty | null;
    }
  | {
      ok: false;
      error: string;
    };

export const DUAL_TARGET_LEGACY_RUNTIME_PARAMS: DualTargetRuntimeParams = {
  levels: DUAL_LEVELS.map((level) => ({
    objects: level.objects,
    durationMs: level.durationMs,
    speed: level.speed,
  })),
  highlightMs: DUAL_HIGHLIGHT_MS,
};

const DIFFICULTIES = new Set<ExerciseDifficulty>(["easy", "medium", "hard"]);

const CONSTRAINTS = {
  objects: { min: 4, max: DUAL_TARGET_MAX_OBJECTS },
  durationMs: { min: 2_000, max: 30_000 },
  speed: { min: 0.05, max: 0.5 },
  highlightMs: { min: 500, max: 5_000 },
  levelsCount: { min: 1, max: 8 },
} as const;

export const DUAL_TARGET_INVALID_STATUS_ERROR =
  "La configuration enregistrée pour cet exercice est invalide.";

function isStrictInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function reject(error: string): DualTargetRuntimeResolution {
  return { ok: false, error };
}

function validateLevels(value: unknown): DualTargetLevelParams[] | string {
  if (!Array.isArray(value) || value.length === 0) {
    return "levels doit être un tableau non vide.";
  }
  if (
    value.length < CONSTRAINTS.levelsCount.min ||
    value.length > CONSTRAINTS.levelsCount.max
  ) {
    return `levels hors limites (${CONSTRAINTS.levelsCount.min}–${CONSTRAINTS.levelsCount.max}).`;
  }
  const levels: DualTargetLevelParams[] = [];
  for (const item of value) {
    if (item == null || typeof item !== "object" || Array.isArray(item)) {
      return "chaque niveau doit être un objet {objects, duration_ms, speed}.";
    }
    const row = item as Record<string, unknown>;
    if (!isStrictInteger(row.objects)) {
      return "objects doit être un entier strict.";
    }
    if (
      row.objects < CONSTRAINTS.objects.min ||
      row.objects > CONSTRAINTS.objects.max
    ) {
      return `objects hors limites du moteur (${CONSTRAINTS.objects.min}–${CONSTRAINTS.objects.max}).`;
    }
    if (!isStrictInteger(row.duration_ms)) {
      return "duration_ms doit être un entier strict.";
    }
    if (
      row.duration_ms < CONSTRAINTS.durationMs.min ||
      row.duration_ms > CONSTRAINTS.durationMs.max
    ) {
      return `duration_ms hors limites (${CONSTRAINTS.durationMs.min}–${CONSTRAINTS.durationMs.max}).`;
    }
    if (typeof row.speed !== "number" || !Number.isFinite(row.speed)) {
      return "speed doit être un nombre.";
    }
    if (row.speed < CONSTRAINTS.speed.min || row.speed > CONSTRAINTS.speed.max) {
      return `speed hors limites (${CONSTRAINTS.speed.min}–${CONSTRAINTS.speed.max}).`;
    }
    levels.push({
      objects: row.objects,
      durationMs: row.duration_ms,
      speed: row.speed,
    });
  }
  for (let index = 1; index < levels.length; index += 1) {
    if (levels[index].objects < levels[index - 1].objects) {
      return "le nombre d'objets doit être non décroissant.";
    }
  }
  return levels;
}

/**
 * Resolve whether a persisted snapshot may launch Dual Target Tracking.
 *
 * - status `invalid` → rejected, even when the projection is `null`
 * - `null` / `undefined` → historical Medium constants
 * - present snapshot → strict validation; never silent fallback
 * - object counts above 14 → rejected, never clamped
 */
export function resolveDualTargetRuntime(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
  status?: ExerciseConfigurationStatus,
): DualTargetRuntimeResolution {
  if (status === "invalid") {
    return reject(DUAL_TARGET_INVALID_STATUS_ERROR);
  }

  if (configuration == null) {
    return {
      ok: true,
      source: "legacy",
      params: {
        levels: DUAL_TARGET_LEGACY_RUNTIME_PARAMS.levels.map((level) => ({
          ...level,
        })),
        highlightMs: DUAL_TARGET_LEGACY_RUNTIME_PARAMS.highlightMs,
      },
      difficulty: null,
    };
  }

  if (configuration.slug !== DUAL_TARGET_SLUG) {
    return reject(
      `Configuration invalide : slug attendu « ${DUAL_TARGET_SLUG} », reçu « ${configuration.slug} ».`,
    );
  }

  if (configuration.schema_version !== DUAL_TARGET_SUPPORTED_SCHEMA_VERSION) {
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
  for (const key of ["levels", "highlight_ms"] as const) {
    if (!(key in parameters)) {
      return reject(`Paramètre manquant : ${key}.`);
    }
  }

  const levels = validateLevels(parameters.levels);
  if (typeof levels === "string") return reject(levels);

  const highlightMs = parameters.highlight_ms;
  if (!isStrictInteger(highlightMs)) {
    return reject("highlight_ms doit être un entier strict.");
  }
  if (
    highlightMs < CONSTRAINTS.highlightMs.min ||
    highlightMs > CONSTRAINTS.highlightMs.max
  ) {
    return reject(
      `highlight_ms hors limites (${CONSTRAINTS.highlightMs.min}–${CONSTRAINTS.highlightMs.max}).`,
    );
  }

  return {
    ok: true,
    source: "snapshot",
    difficulty: configuration.difficulty,
    params: { levels, highlightMs },
  };
}

export function canLaunchDualTarget(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
  status?: ExerciseConfigurationStatus,
): boolean {
  return resolveDualTargetRuntime(configuration, status).ok;
}
