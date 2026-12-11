/**
 * Phase 3.1 — Visual Tracking runtime configuration resolution.
 * Maps the public session snapshot into validated camelCase runtime params.
 */

import type {
  ExerciseDifficulty,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import { VISUAL_TRACKING_CONFIG } from "@/lib/tests/visual-tracking/config";

export const VISUAL_TRACKING_SLUG = "visual-tracking" as const;
export const VISUAL_TRACKING_SUPPORTED_SCHEMA_VERSION = 1 as const;

export type VisualTrackingRuntimeParams = {
  itemCount: number;
  durationMs: number;
  minSpeed: number;
  maxSpeed: number;
};

export type VisualTrackingRuntimeResolution =
  | {
      ok: true;
      source: "legacy" | "snapshot";
      params: VisualTrackingRuntimeParams;
      difficulty: ExerciseDifficulty | null;
    }
  | {
      ok: false;
      error: string;
    };

/** Historical hardcoded Medium baseline — used only when snapshot is absent. */
export const VISUAL_TRACKING_LEGACY_RUNTIME_PARAMS: VisualTrackingRuntimeParams =
  {
    itemCount: VISUAL_TRACKING_CONFIG.itemCount,
    durationMs: VISUAL_TRACKING_CONFIG.durationMs,
    minSpeed: VISUAL_TRACKING_CONFIG.minSpeed,
    maxSpeed: VISUAL_TRACKING_CONFIG.maxSpeed,
  };

const DIFFICULTIES = new Set<ExerciseDifficulty>(["easy", "medium", "hard"]);

const CONSTRAINTS = {
  itemCount: { min: 5, max: 60 },
  durationMs: { min: 10_000, max: 120_000 },
  minSpeed: { min: 0.05, max: 0.5 },
  maxSpeed: { min: 0.05, max: 0.8 },
} as const;

function isStrictInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isStrictFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function reject(error: string): VisualTrackingRuntimeResolution {
  return { ok: false, error };
}

/**
 * Resolve runtime params from a public snapshot projection.
 *
 * - `null` / `undefined` → legacy historical constants (no Medium synthesis claim)
 * - present snapshot → strict validation; never silent fallback
 */
export function resolveVisualTrackingRuntime(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
): VisualTrackingRuntimeResolution {
  if (configuration == null) {
    return {
      ok: true,
      source: "legacy",
      params: { ...VISUAL_TRACKING_LEGACY_RUNTIME_PARAMS },
      difficulty: null,
    };
  }

  if (configuration.slug !== VISUAL_TRACKING_SLUG) {
    return reject(
      `Configuration invalide : slug attendu « ${VISUAL_TRACKING_SLUG} », reçu « ${configuration.slug} ».`,
    );
  }

  if (configuration.schema_version !== VISUAL_TRACKING_SUPPORTED_SCHEMA_VERSION) {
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
  const required = ["item_count", "duration_ms", "min_speed", "max_speed"] as const;
  for (const key of required) {
    if (!(key in parameters)) {
      return reject(`Paramètre manquant : ${key}.`);
    }
  }

  const itemCount = parameters.item_count;
  const durationMs = parameters.duration_ms;
  const minSpeed = parameters.min_speed;
  const maxSpeed = parameters.max_speed;

  if (!isStrictInteger(itemCount)) {
    return reject("item_count doit être un entier strict.");
  }
  if (
    itemCount < CONSTRAINTS.itemCount.min ||
    itemCount > CONSTRAINTS.itemCount.max
  ) {
    return reject(
      `item_count hors limites (${CONSTRAINTS.itemCount.min}–${CONSTRAINTS.itemCount.max}).`,
    );
  }

  if (!isStrictInteger(durationMs)) {
    return reject("duration_ms doit être un entier strict.");
  }
  if (
    durationMs < CONSTRAINTS.durationMs.min ||
    durationMs > CONSTRAINTS.durationMs.max
  ) {
    return reject(
      `duration_ms hors limites (${CONSTRAINTS.durationMs.min}–${CONSTRAINTS.durationMs.max}).`,
    );
  }

  if (typeof parameters.min_speed !== "number" || !isStrictFiniteNumber(minSpeed)) {
    return reject("min_speed doit être un nombre strict.");
  }
  if (
    minSpeed < CONSTRAINTS.minSpeed.min ||
    minSpeed > CONSTRAINTS.minSpeed.max
  ) {
    return reject(
      `min_speed hors limites (${CONSTRAINTS.minSpeed.min}–${CONSTRAINTS.minSpeed.max}).`,
    );
  }

  if (typeof parameters.max_speed !== "number" || !isStrictFiniteNumber(maxSpeed)) {
    return reject("max_speed doit être un nombre strict.");
  }
  if (
    maxSpeed < CONSTRAINTS.maxSpeed.min ||
    maxSpeed > CONSTRAINTS.maxSpeed.max
  ) {
    return reject(
      `max_speed hors limites (${CONSTRAINTS.maxSpeed.min}–${CONSTRAINTS.maxSpeed.max}).`,
    );
  }

  if (minSpeed > maxSpeed) {
    return reject("min_speed ne peut pas dépasser max_speed.");
  }

  return {
    ok: true,
    source: "snapshot",
    difficulty: configuration.difficulty,
    params: {
      itemCount,
      durationMs,
      minSpeed,
      maxSpeed,
    },
  };
}

/** Explicit snake_case → camelCase mapping for coach-configurable params. */
export function mapVisualTrackingParameters(parameters: {
  item_count: number;
  duration_ms: number;
  min_speed: number;
  max_speed: number;
}): VisualTrackingRuntimeParams {
  return {
    itemCount: parameters.item_count,
    durationMs: parameters.duration_ms,
    minSpeed: parameters.min_speed,
    maxSpeed: parameters.max_speed,
  };
}
