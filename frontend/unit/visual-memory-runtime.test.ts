import { describe, expect, it } from "vitest";
import { createVisualMemoryReducer } from "@/hooks/useVisualMemoryTest";
import type { SessionExerciseConfigurationResponse } from "@/lib/api/types";
import {
  TIMER_TICK_MS,
  VISUAL_MEMORY_CELL_COUNT,
  VISUAL_MEMORY_CONFIG,
  VISUAL_MEMORY_SCORING,
} from "@/lib/tests/visual-memory/config";
import {
  mapVisualMemoryParameters,
  resolveVisualMemoryRuntime,
  visualMemoryCellCount,
  VISUAL_MEMORY_LEGACY_RUNTIME_PARAMS,
  VISUAL_MEMORY_SUPPORTED_SCHEMA_VERSION,
} from "@/lib/tests/visual-memory/runtime-config";
import { createRoundTargets } from "@/lib/tests/visual-memory/rounds";
import { buildVisualMemoryResult } from "@/lib/tests/scoring";
import { VISUAL_TRACKING_CONFIG } from "@/lib/tests/visual-tracking/config";
import { REACTION_TIME_CONFIG } from "@/lib/tests/reaction-time/config";
import { PERIPHERAL_VISION_CONFIG } from "@/lib/tests/peripheral-vision/config";

function sampleSnapshot(
  overrides: Partial<SessionExerciseConfigurationResponse> = {},
): SessionExerciseConfigurationResponse {
  return {
    slug: "visual-memory",
    schema_version: VISUAL_MEMORY_SUPPORTED_SCHEMA_VERSION,
    exercise_version: "1.0.0",
    scoring_version: "1.0.0",
    difficulty: "medium",
    parameters: {
      grid_columns: 5,
      grid_rows: 5,
      targets_per_round: 5,
      memorize_ms: 1_500,
      duration_ms: 30_000,
    },
    configuration_hash: "hash-medium",
    resolved_at: "2026-12-04T12:00:00+00:00",
    ...overrides,
  };
}

const idleState = {
  phase: "idle" as const,
  runId: 0,
  roundId: 0,
  roundPhase: "memorize" as const,
  targets: [] as number[],
  selected: [] as number[],
  startedAt: 0,
  answerStartedAt: 0,
  elapsedMs: 0,
  roundsCompleted: 0,
  correctCells: 0,
  wrongClicks: 0,
  responseTimes: [] as number[],
  wrongFlash: null,
  result: null,
};

describe("resolveVisualMemoryRuntime", () => {
  it("injects Easy snapshot parameters", () => {
    const resolved = resolveVisualMemoryRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: {
          grid_columns: 5,
          grid_rows: 5,
          targets_per_round: 3,
          memorize_ms: 2_200,
          duration_ms: 40_000,
        },
        configuration_hash: "hash-easy",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.difficulty).toBe("easy");
    expect(resolved.params).toEqual({
      gridColumns: 5,
      gridRows: 5,
      targetsPerRound: 3,
      memorizeMs: 2_200,
      durationMs: 40_000,
    });
  });

  it("injects Medium snapshot parameters", () => {
    const resolved = resolveVisualMemoryRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({
      gridColumns: 5,
      gridRows: 5,
      targetsPerRound: 5,
      memorizeMs: 1_500,
      durationMs: 30_000,
    });
  });

  it("injects Hard snapshot parameters", () => {
    const resolved = resolveVisualMemoryRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: {
          grid_columns: 5,
          grid_rows: 5,
          targets_per_round: 7,
          memorize_ms: 1_000,
          duration_ms: 25_000,
        },
        configuration_hash: "hash-hard",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({
      gridColumns: 5,
      gridRows: 5,
      targetsPerRound: 7,
      memorizeMs: 1_000,
      durationMs: 25_000,
    });
  });

  it("Medium snapshot reproduces exact historical values", () => {
    const resolved = resolveVisualMemoryRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params.gridColumns).toBe(VISUAL_MEMORY_CONFIG.gridColumns);
    expect(resolved.params.gridRows).toBe(VISUAL_MEMORY_CONFIG.gridRows);
    expect(resolved.params.targetsPerRound).toBe(
      VISUAL_MEMORY_CONFIG.targetsPerRound,
    );
    expect(resolved.params.memorizeMs).toBe(VISUAL_MEMORY_CONFIG.memorizeMs);
    expect(resolved.params.durationMs).toBe(VISUAL_MEMORY_CONFIG.durationMs);
    expect(resolved.params).toEqual(VISUAL_MEMORY_LEGACY_RUNTIME_PARAMS);
    expect(visualMemoryCellCount(resolved.params)).toBe(VISUAL_MEMORY_CELL_COUNT);
  });

  it("null snapshot keeps legacy historical constants", () => {
    const resolved = resolveVisualMemoryRuntime(null);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
    expect(resolved.difficulty).toBeNull();
    expect(resolved.params).toEqual(VISUAL_MEMORY_LEGACY_RUNTIME_PARAMS);
  });

  it("undefined snapshot keeps legacy behavior", () => {
    const resolved = resolveVisualMemoryRuntime(undefined);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
  });

  it("rejects present but invalid snapshots without silent fallback", () => {
    const resolved = resolveVisualMemoryRuntime(
      sampleSnapshot({
        parameters: {
          grid_columns: 5,
          grid_rows: 5,
          targets_per_round: 30,
          memorize_ms: 1_500,
          duration_ms: 30_000,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
  });

  it("rejects wrong slug", () => {
    const resolved = resolveVisualMemoryRuntime(
      sampleSnapshot({ slug: "visual-tracking" }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("visual-memory");
  });

  it("rejects unsupported schema version", () => {
    const resolved = resolveVisualMemoryRuntime(
      sampleSnapshot({ schema_version: 99 }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error.toLowerCase()).toContain("schéma");
  });

  it("rejects missing parameters", () => {
    const resolved = resolveVisualMemoryRuntime(
      sampleSnapshot({
        parameters: {
          grid_columns: 5,
          grid_rows: 5,
          targets_per_round: 5,
          memorize_ms: 1_500,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("duration_ms");
  });

  it("rejects incorrect types without coercion", () => {
    expect(
      resolveVisualMemoryRuntime(
        sampleSnapshot({
          parameters: {
            grid_columns: "5",
            grid_rows: 5,
            targets_per_round: 5,
            memorize_ms: 1_500,
            duration_ms: 30_000,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveVisualMemoryRuntime(
        sampleSnapshot({
          parameters: {
            grid_columns: 5,
            grid_rows: 5,
            targets_per_round: 5.5,
            memorize_ms: 1_500,
            duration_ms: 30_000,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveVisualMemoryRuntime(
        sampleSnapshot({
          parameters: {
            grid_columns: true,
            grid_rows: 5,
            targets_per_round: 5,
            memorize_ms: 1_500,
            duration_ms: 30_000,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it("rejects invalid grid dimensions", () => {
    expect(
      resolveVisualMemoryRuntime(
        sampleSnapshot({
          parameters: {
            grid_columns: 2,
            grid_rows: 5,
            targets_per_round: 5,
            memorize_ms: 1_500,
            duration_ms: 30_000,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveVisualMemoryRuntime(
        sampleSnapshot({
          parameters: {
            grid_columns: 5,
            grid_rows: 9,
            targets_per_round: 5,
            memorize_ms: 1_500,
            duration_ms: 30_000,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it("rejects targets incompatible with the grid", () => {
    const resolved = resolveVisualMemoryRuntime(
      sampleSnapshot({
        parameters: {
          grid_columns: 3,
          grid_rows: 3,
          targets_per_round: 10,
          memorize_ms: 1_500,
          duration_ms: 30_000,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("targets_per_round");
  });

  it("rejects invalid durations", () => {
    expect(
      resolveVisualMemoryRuntime(
        sampleSnapshot({
          parameters: {
            grid_columns: 5,
            grid_rows: 5,
            targets_per_round: 5,
            memorize_ms: 100,
            duration_ms: 30_000,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveVisualMemoryRuntime(
        sampleSnapshot({
          parameters: {
            grid_columns: 5,
            grid_rows: 5,
            targets_per_round: 5,
            memorize_ms: 1_500,
            duration_ms: 5_000,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it("maps snake_case parameters to camelCase explicitly", () => {
    expect(
      mapVisualMemoryParameters({
        grid_columns: 5,
        grid_rows: 5,
        targets_per_round: 7,
        memorize_ms: 1_000,
        duration_ms: 25_000,
      }),
    ).toEqual({
      gridColumns: 5,
      gridRows: 5,
      targetsPerRound: 7,
      memorizeMs: 1_000,
      durationMs: 25_000,
    });
  });
});

describe("system parameters remain controlled", () => {
  it("does not override system-controlled visual memory constants", () => {
    expect(TIMER_TICK_MS).toBe(100);
    expect(VISUAL_MEMORY_SCORING.correctCellsGoal).toBe(50);
    expect(VISUAL_MEMORY_SCORING.progressWeight).toBe(50);
    expect(VISUAL_MEMORY_SCORING.accuracyWeight).toBe(30);
    expect(VISUAL_MEMORY_SCORING.speedWeight).toBe(20);

    const resolved = resolveVisualMemoryRuntime(
      sampleSnapshot({
        parameters: {
          grid_columns: 5,
          grid_rows: 5,
          targets_per_round: 7,
          memorize_ms: 1_000,
          duration_ms: 25_000,
          timer_tick_ms: 1,
          correctCellsGoal: 1,
          progressWeight: 1,
        },
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params).toEqual({
      gridColumns: 5,
      gridRows: 5,
      targetsPerRound: 7,
      memorizeMs: 1_000,
      durationMs: 25_000,
    });
    expect(TIMER_TICK_MS).toBe(100);
    expect(VISUAL_MEMORY_SCORING.progressWeight).toBe(50);
  });
});

describe("runtime uses injected parameters", () => {
  it("createRoundTargets uses injected targets_per_round and grid size", () => {
    const easy = createRoundTargets(3, 25);
    expect(easy).toHaveLength(3);
    expect(new Set(easy).size).toBe(3);
    expect(easy.every((index) => index >= 0 && index < 25)).toBe(true);

    const hard = createRoundTargets(7, 25);
    expect(hard).toHaveLength(7);

    const medium = createRoundTargets(5, 25);
    expect(medium).toHaveLength(VISUAL_MEMORY_CONFIG.targetsPerRound);
    expect(medium.every((index) => index < VISUAL_MEMORY_CELL_COUNT)).toBe(true);

    const customGrid = createRoundTargets(4, 16);
    expect(customGrid).toHaveLength(4);
    expect(customGrid.every((index) => index >= 0 && index < 16)).toBe(true);
  });

  it("reducer completes a round using injected targetsPerRound", () => {
    const reducer = createVisualMemoryReducer({
      durationMs: 40_000,
      targetsPerRound: 3,
    });
    let state = reducer(idleState, {
      type: "start",
      at: 1000,
      targets: [1, 2, 3],
    });
    state = reducer(state, { type: "memorizeEnd", at: 3200 });
    expect(state.roundPhase).toBe("answer");

    state = reducer(state, {
      type: "press",
      index: 1,
      at: 3500,
      nextTargets: [4, 5, 6],
    });
    state = reducer(state, {
      type: "press",
      index: 2,
      at: 3600,
      nextTargets: [4, 5, 6],
    });
    expect(state.roundsCompleted).toBe(0);
    state = reducer(state, {
      type: "press",
      index: 3,
      at: 3700,
      nextTargets: [4, 5, 6],
    });
    expect(state.roundsCompleted).toBe(1);
    expect(state.roundPhase).toBe("memorize");
    expect(state.targets).toEqual([4, 5, 6]);
    expect(state.correctCells).toBe(3);
  });

  it("reducer finishes using injected durationMs", () => {
    const durationMs = 25_000;
    const reducer = createVisualMemoryReducer({
      durationMs,
      targetsPerRound: 5,
    });
    let state = reducer(idleState, {
      type: "start",
      at: 1000,
      targets: [0, 1, 2, 3, 4],
    });
    state = reducer(state, { type: "memorizeEnd", at: 2500 });
    state = reducer(state, {
      type: "press",
      index: 0,
      at: 3000,
      nextTargets: [5, 6, 7, 8, 9],
    });
    const finished = reducer(state, { type: "tick", at: 1000 + durationMs });
    expect(finished.phase).toBe("finished");
    expect(finished.elapsedMs).toBe(durationMs);
    expect(finished.result?.duration).toBe(durationMs);
    expect(finished.result?.correctCells).toBe(1);
  });

  it("preserves round flow: memorize then answer, wrong clicks do not advance", () => {
    const reducer = createVisualMemoryReducer({
      durationMs: 30_000,
      targetsPerRound: 5,
    });
    let state = reducer(idleState, {
      type: "start",
      at: 0,
      targets: [1, 2, 3, 4, 5],
    });
    expect(state.roundPhase).toBe("memorize");
    state = reducer(state, {
      type: "press",
      index: 1,
      at: 100,
      nextTargets: [6, 7, 8, 9, 10],
    });
    expect(state.selected).toEqual([]);
    state = reducer(state, { type: "memorizeEnd", at: 1500 });
    state = reducer(state, {
      type: "press",
      index: 99,
      at: 1600,
      nextTargets: [6, 7, 8, 9, 10],
    });
    expect(state.wrongClicks).toBe(1);
    expect(state.roundsCompleted).toBe(0);
    expect(state.selected).toEqual([]);
  });

  it("keeps Medium result format and scoring compatible", () => {
    const result = buildVisualMemoryResult({
      roundsCompleted: 1,
      correctCells: 50,
      wrongClicks: 0,
      responseTimes: [1000],
      duration: VISUAL_MEMORY_LEGACY_RUNTIME_PARAMS.durationMs,
    });
    expect(result.score).toBe(100);
    expect(result.duration).toBe(30_000);
    expect(result).toMatchObject({
      score: expect.any(Number),
      accuracy: expect.any(Number),
      correctAnswers: expect.any(Number),
      correctCells: expect.any(Number),
      errors: expect.any(Number),
      roundsCompleted: expect.any(Number),
      averageReactionTime: expect.any(Number),
      bestReactionTime: expect.any(Number),
      duration: expect.any(Number),
      responseTimes: expect.any(Array),
    });
  });
});

describe("other exercises remain unaffected", () => {
  it("does not alter tracking, reaction-time or peripheral configs", () => {
    expect(VISUAL_TRACKING_CONFIG.itemCount).toBe(30);
    expect(VISUAL_TRACKING_CONFIG.durationMs).toBe(30_000);
    expect(REACTION_TIME_CONFIG.attempts).toBe(10);
    expect(REACTION_TIME_CONFIG.minDelayMs).toBe(1500);
    expect(PERIPHERAL_VISION_CONFIG.durationMs).toBe(30_000);
    expect(VISUAL_MEMORY_CONFIG.targetsPerRound).toBe(5);
  });
});
