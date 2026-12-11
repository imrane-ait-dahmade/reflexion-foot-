/**
 * Phase 3.6 — Sequential Visual Search runtime configuration resolution.
 * Maps the public session snapshot into validated camelCase runtime params.
 *
 * Canonical backend key: `total_numbers` (layout-constrained; only 50 supported).
 * Ring layout geometry remains system-controlled.
 */

import type {
  ExerciseDifficulty,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import { SEQUENTIAL_TOTAL } from "@/lib/tests/sequential-visual-search/layout";

export const SEQUENTIAL_VISUAL_SEARCH_SLUG = "sequential-visual-search" as const;
export const SEQUENTIAL_VISUAL_SEARCH_SUPPORTED_SCHEMA_VERSION = 1 as const;

/** Only total supported by the current ring layout (1+6+12+15+16). */
export const SEQUENTIAL_VISUAL_SEARCH_SUPPORTED_TOTALS = new Set([50]);

export type SequentialVisualSearchRuntimeParams = {
  totalNumbers: number;
};

export type SequentialVisualSearchRuntimeResolution =
  | {
      ok: true;
      source: "legacy" | "snapshot";
      params: SequentialVisualSearchRuntimeParams;
      difficulty: ExerciseDifficulty | null;
    }
  | {
      ok: false;
      error: string;
    };

/** Historical hardcoded Medium baseline — used only when snapshot is absent. */
export const SEQUENTIAL_VISUAL_SEARCH_LEGACY_RUNTIME_PARAMS: SequentialVisualSearchRuntimeParams =
  {
    totalNumbers: SEQUENTIAL_TOTAL,
  };

const DIFFICULTIES = new Set<ExerciseDifficulty>(["easy", "medium", "hard"]);

const CONSTRAINTS = {
  totalNumbers: { min: 50, max: 50 },
} as const;

function isStrictInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function reject(error: string): SequentialVisualSearchRuntimeResolution {
  return { ok: false, error };
}

/**
 * Resolve runtime params from a public snapshot projection.
 *
 * - `null` / `undefined` → legacy historical constants (50)
 * - present snapshot → strict validation; never silent fallback
 */
export function resolveSequentialVisualSearchRuntime(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
): SequentialVisualSearchRuntimeResolution {
  if (configuration == null) {
    return {
      ok: true,
      source: "legacy",
      params: { ...SEQUENTIAL_VISUAL_SEARCH_LEGACY_RUNTIME_PARAMS },
      difficulty: null,
    };
  }

  if (configuration.slug !== SEQUENTIAL_VISUAL_SEARCH_SLUG) {
    return reject(
      `Configuration invalide : slug attendu « ${SEQUENTIAL_VISUAL_SEARCH_SLUG} », reçu « ${configuration.slug} ».`,
    );
  }

  if (
    configuration.schema_version !==
    SEQUENTIAL_VISUAL_SEARCH_SUPPORTED_SCHEMA_VERSION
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

  if (!("total_numbers" in configuration.parameters)) {
    return reject("Paramètre manquant : total_numbers.");
  }

  const totalNumbers = configuration.parameters.total_numbers;
  if (!isStrictInteger(totalNumbers)) {
    return reject("total_numbers doit être un entier strict.");
  }
  if (
    totalNumbers < CONSTRAINTS.totalNumbers.min ||
    totalNumbers > CONSTRAINTS.totalNumbers.max
  ) {
    return reject(
      `total_numbers hors limites (${CONSTRAINTS.totalNumbers.min}–${CONSTRAINTS.totalNumbers.max}).`,
    );
  }
  if (!SEQUENTIAL_VISUAL_SEARCH_SUPPORTED_TOTALS.has(totalNumbers)) {
    return reject(
      `total_numbers=${totalNumbers} non supporté par le moteur de disposition actuel.`,
    );
  }

  return {
    ok: true,
    source: "snapshot",
    difficulty: configuration.difficulty,
    params: { totalNumbers },
  };
}

/** Explicit snake_case → camelCase mapping for coach-configurable params. */
export function mapSequentialVisualSearchParameters(parameters: {
  total_numbers: number;
}): SequentialVisualSearchRuntimeParams {
  return {
    totalNumbers: parameters.total_numbers,
  };
}
