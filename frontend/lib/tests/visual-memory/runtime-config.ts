/**
 * Phase 3.2 — Visual Memory runtime configuration resolution.
 * Maps the public session snapshot into validated camelCase runtime params.
 */

import type {
  ExerciseDifficulty,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import { VISUAL_MEMORY_CONFIG } from "@/lib/tests/visual-memory/config";

export const VISUAL_MEMORY_SLUG = "visual-memory" as const;
export const VISUAL_MEMORY_SUPPORTED_SCHEMA_VERSION = 1 as const;

export type VisualMemoryRuntimeParams = {
  gridColumns: number;
  gridRows: number;
  targetsPerRound: number;
  memorizeMs: number;
  durationMs: number;
};

export type VisualMemoryRuntimeResolution =
  | {
      ok: true;
      source: "legacy" | "snapshot";
      params: VisualMemoryRuntimeParams;
      difficulty: ExerciseDifficulty | null;
    }
  | {
      ok: false;
      error: string;
    };

/** Historical hardcoded Medium baseline — used only when snapshot is absent. */
export const VISUAL_MEMORY_LEGACY_RUNTIME_PARAMS: VisualMemoryRuntimeParams = {
  gridColumns: VISUAL_MEMORY_CONFIG.gridColumns,
  gridRows: VISUAL_MEMORY_CONFIG.gridRows,
  targetsPerRound: VISUAL_MEMORY_CONFIG.targetsPerRound,
  memorizeMs: VISUAL_MEMORY_CONFIG.memorizeMs,
  durationMs: VISUAL_MEMORY_CONFIG.durationMs,
};

const DIFFICULTIES = new Set<ExerciseDifficulty>(["easy", "medium", "hard"]);

const CONSTRAINTS = {
  gridColumns: { min: 3, max: 8 },
  gridRows: { min: 3, max: 8 },
  targetsPerRound: { min: 2, max: 32 },
  memorizeMs: { min: 500, max: 5_000 },
  durationMs: { min: 10_000, max: 120_000 },
} as const;

function isStrictInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function reject(error: string): VisualMemoryRuntimeResolution {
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
export function resolveVisualMemoryRuntime(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
): VisualMemoryRuntimeResolution {
  if (configuration == null) {
    return {
      ok: true,
      source: "legacy",
      params: { ...VISUAL_MEMORY_LEGACY_RUNTIME_PARAMS },
      difficulty: null,
    };
  }

  if (configuration.slug !== VISUAL_MEMORY_SLUG) {
    return reject(
      `Configuration invalide : slug attendu « ${VISUAL_MEMORY_SLUG} », reçu « ${configuration.slug} ».`,
    );
  }

  if (configuration.schema_version !== VISUAL_MEMORY_SUPPORTED_SCHEMA_VERSION) {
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
    "grid_columns",
    "grid_rows",
    "targets_per_round",
    "memorize_ms",
    "duration_ms",
  ] as const;
  for (const key of required) {
    if (!(key in parameters)) {
      return reject(`Paramètre manquant : ${key}.`);
    }
  }

  const gridColumns = requireStrictInt(
    parameters.grid_columns,
    "grid_columns",
    CONSTRAINTS.gridColumns,
  );
  if (typeof gridColumns === "string") return reject(gridColumns);

  const gridRows = requireStrictInt(
    parameters.grid_rows,
    "grid_rows",
    CONSTRAINTS.gridRows,
  );
  if (typeof gridRows === "string") return reject(gridRows);

  const targetsPerRound = requireStrictInt(
    parameters.targets_per_round,
    "targets_per_round",
    CONSTRAINTS.targetsPerRound,
  );
  if (typeof targetsPerRound === "string") return reject(targetsPerRound);

  const memorizeMs = requireStrictInt(
    parameters.memorize_ms,
    "memorize_ms",
    CONSTRAINTS.memorizeMs,
  );
  if (typeof memorizeMs === "string") return reject(memorizeMs);

  const durationMs = requireStrictInt(
    parameters.duration_ms,
    "duration_ms",
    CONSTRAINTS.durationMs,
  );
  if (typeof durationMs === "string") return reject(durationMs);

  const cellCount = gridColumns * gridRows;
  if (targetsPerRound > cellCount) {
    return reject(
      `targets_per_round (${targetsPerRound}) doit être ≤ grille (${cellCount}).`,
    );
  }

  return {
    ok: true,
    source: "snapshot",
    difficulty: configuration.difficulty,
    params: {
      gridColumns,
      gridRows,
      targetsPerRound,
      memorizeMs,
      durationMs,
    },
  };
}

/** Explicit snake_case → camelCase mapping for coach-configurable params. */
export function mapVisualMemoryParameters(parameters: {
  grid_columns: number;
  grid_rows: number;
  targets_per_round: number;
  memorize_ms: number;
  duration_ms: number;
}): VisualMemoryRuntimeParams {
  return {
    gridColumns: parameters.grid_columns,
    gridRows: parameters.grid_rows,
    targetsPerRound: parameters.targets_per_round,
    memorizeMs: parameters.memorize_ms,
    durationMs: parameters.duration_ms,
  };
}

export function visualMemoryCellCount(params: VisualMemoryRuntimeParams): number {
  return params.gridColumns * params.gridRows;
}
