/**
 * Phase 3.4 — Peripheral Vision runtime configuration resolution.
 * Maps the public session snapshot into validated camelCase runtime params.
 *
 * Canonical backend key is `stimulus_visible_ms` (not stimulus_duration_ms).
 */

import type {
  ExerciseDifficulty,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import { PERIPHERAL_VISION_CONFIG } from "@/lib/tests/peripheral-vision/config";

export const PERIPHERAL_VISION_SLUG = "peripheral-vision" as const;
export const PERIPHERAL_VISION_SUPPORTED_SCHEMA_VERSION = 1 as const;

export type PeripheralVisionRuntimeParams = {
  durationMs: number;
  minIntervalMs: number;
  maxIntervalMs: number;
  stimulusVisibleMs: number;
};

export type PeripheralVisionRuntimeResolution =
  | {
      ok: true;
      source: "legacy" | "snapshot";
      params: PeripheralVisionRuntimeParams;
      difficulty: ExerciseDifficulty | null;
    }
  | {
      ok: false;
      error: string;
    };

/** Historical hardcoded Medium baseline — used only when snapshot is absent. */
export const PERIPHERAL_VISION_LEGACY_RUNTIME_PARAMS: PeripheralVisionRuntimeParams =
  {
    durationMs: PERIPHERAL_VISION_CONFIG.durationMs,
    minIntervalMs: PERIPHERAL_VISION_CONFIG.minIntervalMs,
    maxIntervalMs: PERIPHERAL_VISION_CONFIG.maxIntervalMs,
    stimulusVisibleMs: PERIPHERAL_VISION_CONFIG.stimulusVisibleMs,
  };

const DIFFICULTIES = new Set<ExerciseDifficulty>(["easy", "medium", "hard"]);

const CONSTRAINTS = {
  durationMs: { min: 10_000, max: 120_000 },
  minIntervalMs: { min: 300, max: 5_000 },
  maxIntervalMs: { min: 300, max: 6_000 },
  stimulusVisibleMs: { min: 150, max: 2_000 },
} as const;

function isStrictInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function reject(error: string): PeripheralVisionRuntimeResolution {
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
 *
 * Temporal coherence from the canonical schema:
 * only `min_interval_ms <= max_interval_ms` is required.
 */
export function resolvePeripheralVisionRuntime(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
): PeripheralVisionRuntimeResolution {
  if (configuration == null) {
    return {
      ok: true,
      source: "legacy",
      params: { ...PERIPHERAL_VISION_LEGACY_RUNTIME_PARAMS },
      difficulty: null,
    };
  }

  if (configuration.slug !== PERIPHERAL_VISION_SLUG) {
    return reject(
      `Configuration invalide : slug attendu « ${PERIPHERAL_VISION_SLUG} », reçu « ${configuration.slug} ».`,
    );
  }

  if (
    configuration.schema_version !== PERIPHERAL_VISION_SUPPORTED_SCHEMA_VERSION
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

  const { parameters } = configuration;
  const required = [
    "duration_ms",
    "min_interval_ms",
    "max_interval_ms",
    "stimulus_visible_ms",
  ] as const;
  for (const key of required) {
    if (!(key in parameters)) {
      return reject(`Paramètre manquant : ${key}.`);
    }
  }

  const durationMs = requireStrictInt(
    parameters.duration_ms,
    "duration_ms",
    CONSTRAINTS.durationMs,
  );
  if (typeof durationMs === "string") return reject(durationMs);

  const minIntervalMs = requireStrictInt(
    parameters.min_interval_ms,
    "min_interval_ms",
    CONSTRAINTS.minIntervalMs,
  );
  if (typeof minIntervalMs === "string") return reject(minIntervalMs);

  const maxIntervalMs = requireStrictInt(
    parameters.max_interval_ms,
    "max_interval_ms",
    CONSTRAINTS.maxIntervalMs,
  );
  if (typeof maxIntervalMs === "string") return reject(maxIntervalMs);

  const stimulusVisibleMs = requireStrictInt(
    parameters.stimulus_visible_ms,
    "stimulus_visible_ms",
    CONSTRAINTS.stimulusVisibleMs,
  );
  if (typeof stimulusVisibleMs === "string") return reject(stimulusVisibleMs);

  if (minIntervalMs > maxIntervalMs) {
    return reject("min_interval_ms ne peut pas dépasser max_interval_ms.");
  }

  return {
    ok: true,
    source: "snapshot",
    difficulty: configuration.difficulty,
    params: {
      durationMs,
      minIntervalMs,
      maxIntervalMs,
      stimulusVisibleMs,
    },
  };
}

/** Explicit snake_case → camelCase mapping for coach-configurable params. */
export function mapPeripheralVisionParameters(parameters: {
  duration_ms: number;
  min_interval_ms: number;
  max_interval_ms: number;
  stimulus_visible_ms: number;
}): PeripheralVisionRuntimeParams {
  return {
    durationMs: parameters.duration_ms,
    minIntervalMs: parameters.min_interval_ms,
    maxIntervalMs: parameters.max_interval_ms,
    stimulusVisibleMs: parameters.stimulus_visible_ms,
  };
}
