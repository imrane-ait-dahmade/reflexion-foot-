import { describe, expect, it } from "vitest";
import { createPeripheralVisionReducer } from "@/hooks/usePeripheralVisionTest";
import type { SessionExerciseConfigurationResponse } from "@/lib/api/types";
import {
  PERIPHERAL_VISION_CONFIG,
  PERIPHERAL_VISION_SCORING,
  TIMER_TICK_MS,
} from "@/lib/tests/peripheral-vision/config";
import {
  PERIPHERAL_POSITIONS,
  randomTrialInterval,
} from "@/lib/tests/peripheral-vision/positions";
import {
  mapPeripheralVisionParameters,
  resolvePeripheralVisionRuntime,
  PERIPHERAL_VISION_LEGACY_RUNTIME_PARAMS,
  PERIPHERAL_VISION_SUPPORTED_SCHEMA_VERSION,
} from "@/lib/tests/peripheral-vision/runtime-config";
import { buildPeripheralVisionResult } from "@/lib/tests/scoring";
import { VISUAL_TRACKING_CONFIG } from "@/lib/tests/visual-tracking/config";
import { VISUAL_MEMORY_CONFIG } from "@/lib/tests/visual-memory/config";
import { REACTION_TIME_CONFIG } from "@/lib/tests/reaction-time/config";

function sampleSnapshot(
  overrides: Partial<SessionExerciseConfigurationResponse> = {},
): SessionExerciseConfigurationResponse {
  return {
    slug: "peripheral-vision",
    schema_version: PERIPHERAL_VISION_SUPPORTED_SCHEMA_VERSION,
    exercise_version: "1.0.0",
    scoring_version: "1.0.0",
    difficulty: "medium",
    parameters: {
      duration_ms: 30_000,
      min_interval_ms: 800,
      max_interval_ms: 1_800,
      stimulus_visible_ms: 500,
    },
    configuration_hash: "hash-medium",
    resolved_at: "2026-12-04T12:00:00+00:00",
    ...overrides,
  };
}

const idleState = {
  phase: "idle" as const,
  runId: 0,
  trialPhase: "interval" as const,
  trialId: 0,
  intervalMs: 0,
  position: null,
  startedAt: 0,
  elapsedMs: 0,
  reactionTimes: [] as number[],
  wrongAnswers: 0,
  missed: 0,
  sideStats: {
    left: { trials: 0, correct: 0 },
    right: { trials: 0, correct: 0 },
  },
  result: null,
};

describe("resolvePeripheralVisionRuntime", () => {
  it("injects Easy snapshot parameters", () => {
    const resolved = resolvePeripheralVisionRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: {
          duration_ms: 40_000,
          min_interval_ms: 1_000,
          max_interval_ms: 2_200,
          stimulus_visible_ms: 700,
        },
        configuration_hash: "hash-easy",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.difficulty).toBe("easy");
    expect(resolved.params).toEqual({
      durationMs: 40_000,
      minIntervalMs: 1_000,
      maxIntervalMs: 2_200,
      stimulusVisibleMs: 700,
    });
  });

  it("injects Medium snapshot parameters", () => {
    const resolved = resolvePeripheralVisionRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({
      durationMs: 30_000,
      minIntervalMs: 800,
      maxIntervalMs: 1_800,
      stimulusVisibleMs: 500,
    });
  });

  it("injects Hard snapshot parameters", () => {
    const resolved = resolvePeripheralVisionRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: {
          duration_ms: 25_000,
          min_interval_ms: 500,
          max_interval_ms: 1_200,
          stimulus_visible_ms: 300,
        },
        configuration_hash: "hash-hard",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({
      durationMs: 25_000,
      minIntervalMs: 500,
      maxIntervalMs: 1_200,
      stimulusVisibleMs: 300,
    });
  });

  it("Medium snapshot reproduces exact historical values", () => {
    const resolved = resolvePeripheralVisionRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params.durationMs).toBe(PERIPHERAL_VISION_CONFIG.durationMs);
    expect(resolved.params.minIntervalMs).toBe(
      PERIPHERAL_VISION_CONFIG.minIntervalMs,
    );
    expect(resolved.params.maxIntervalMs).toBe(
      PERIPHERAL_VISION_CONFIG.maxIntervalMs,
    );
    expect(resolved.params.stimulusVisibleMs).toBe(
      PERIPHERAL_VISION_CONFIG.stimulusVisibleMs,
    );
    expect(resolved.params).toEqual(PERIPHERAL_VISION_LEGACY_RUNTIME_PARAMS);
  });

  it("null snapshot keeps legacy historical constants", () => {
    const resolved = resolvePeripheralVisionRuntime(null);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
    expect(resolved.difficulty).toBeNull();
    expect(resolved.params).toEqual(PERIPHERAL_VISION_LEGACY_RUNTIME_PARAMS);
  });

  it("undefined snapshot keeps legacy behavior", () => {
    const resolved = resolvePeripheralVisionRuntime(undefined);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
  });

  it("rejects wrong slug", () => {
    const resolved = resolvePeripheralVisionRuntime(
      sampleSnapshot({ slug: "reaction-time" }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("peripheral-vision");
  });

  it("rejects unsupported schema version", () => {
    const resolved = resolvePeripheralVisionRuntime(
      sampleSnapshot({ schema_version: 99 }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error.toLowerCase()).toContain("schéma");
  });

  it("rejects invalid difficulty", () => {
    const resolved = resolvePeripheralVisionRuntime(
      sampleSnapshot({
        difficulty: "extreme" as SessionExerciseConfigurationResponse["difficulty"],
      }),
    );
    expect(resolved.ok).toBe(false);
  });

  it("rejects missing parameters", () => {
    const resolved = resolvePeripheralVisionRuntime(
      sampleSnapshot({
        parameters: {
          duration_ms: 30_000,
          min_interval_ms: 800,
          max_interval_ms: 1_800,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("stimulus_visible_ms");
  });

  it("rejects incorrect types without coercion", () => {
    expect(
      resolvePeripheralVisionRuntime(
        sampleSnapshot({
          parameters: {
            duration_ms: "30000",
            min_interval_ms: 800,
            max_interval_ms: 1_800,
            stimulus_visible_ms: 500,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolvePeripheralVisionRuntime(
        sampleSnapshot({
          parameters: {
            duration_ms: 30_000,
            min_interval_ms: 800.5,
            max_interval_ms: 1_800,
            stimulus_visible_ms: 500,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolvePeripheralVisionRuntime(
        sampleSnapshot({
          parameters: {
            duration_ms: true,
            min_interval_ms: 800,
            max_interval_ms: 1_800,
            stimulus_visible_ms: 500,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it("rejects out-of-range values", () => {
    expect(
      resolvePeripheralVisionRuntime(
        sampleSnapshot({
          parameters: {
            duration_ms: 5_000,
            min_interval_ms: 800,
            max_interval_ms: 1_800,
            stimulus_visible_ms: 500,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolvePeripheralVisionRuntime(
        sampleSnapshot({
          parameters: {
            duration_ms: 30_000,
            min_interval_ms: 100,
            max_interval_ms: 1_800,
            stimulus_visible_ms: 500,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolvePeripheralVisionRuntime(
        sampleSnapshot({
          parameters: {
            duration_ms: 30_000,
            min_interval_ms: 800,
            max_interval_ms: 1_800,
            stimulus_visible_ms: 50,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it("rejects min_interval_ms greater than max_interval_ms", () => {
    const resolved = resolvePeripheralVisionRuntime(
      sampleSnapshot({
        parameters: {
          duration_ms: 30_000,
          min_interval_ms: 2_000,
          max_interval_ms: 800,
          stimulus_visible_ms: 500,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("min_interval_ms");
  });

  it("rejects unknown stimulus_duration_ms alias as missing canonical key", () => {
    // Canonical schema uses stimulus_visible_ms only.
    const resolved = resolvePeripheralVisionRuntime(
      sampleSnapshot({
        parameters: {
          duration_ms: 30_000,
          min_interval_ms: 800,
          max_interval_ms: 1_800,
          stimulus_duration_ms: 500,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("stimulus_visible_ms");
  });

  it("maps snake_case parameters to camelCase explicitly", () => {
    expect(
      mapPeripheralVisionParameters({
        duration_ms: 25_000,
        min_interval_ms: 500,
        max_interval_ms: 1_200,
        stimulus_visible_ms: 300,
      }),
    ).toEqual({
      durationMs: 25_000,
      minIntervalMs: 500,
      maxIntervalMs: 1_200,
      stimulusVisibleMs: 300,
    });
  });
});

describe("system parameters remain controlled", () => {
  it("does not override slot count, timer tick or scoring", () => {
    expect(PERIPHERAL_POSITIONS).toHaveLength(6);
    expect(TIMER_TICK_MS).toBe(100);
    expect(PERIPHERAL_VISION_SCORING.accuracyWeight).toBe(60);
    expect(PERIPHERAL_VISION_SCORING.speedWeight).toBe(40);
    expect(PERIPHERAL_VISION_SCORING.fastReactionMs).toBe(250);
    expect(PERIPHERAL_VISION_SCORING.slowReactionMs).toBe(500);

    const resolved = resolvePeripheralVisionRuntime(
      sampleSnapshot({
        parameters: {
          duration_ms: 25_000,
          min_interval_ms: 500,
          max_interval_ms: 1_200,
          stimulus_visible_ms: 300,
          slot_count: 99,
          timer_tick_ms: 1,
          accuracyWeight: 1,
        },
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params).toEqual({
      durationMs: 25_000,
      minIntervalMs: 500,
      maxIntervalMs: 1_200,
      stimulusVisibleMs: 300,
    });
    expect(PERIPHERAL_POSITIONS).toHaveLength(6);
    expect(TIMER_TICK_MS).toBe(100);
    expect(PERIPHERAL_VISION_SCORING.accuracyWeight).toBe(60);
  });
});

describe("runtime uses injected parameters", () => {
  it("randomTrialInterval uses injected interval bounds", () => {
    for (let i = 0; i < 40; i += 1) {
      expect(randomTrialInterval(1_000, 1_000)).toBe(1_000);
    }
    for (let i = 0; i < 40; i += 1) {
      const delay = randomTrialInterval(500, 1_200);
      expect(delay).toBeGreaterThanOrEqual(500);
      expect(delay).toBeLessThanOrEqual(1_200);
    }
  });

  it("legacy interval defaults remain Medium historical bounds", () => {
    for (let i = 0; i < 40; i += 1) {
      const delay = randomTrialInterval();
      expect(delay).toBeGreaterThanOrEqual(
        PERIPHERAL_VISION_CONFIG.minIntervalMs,
      );
      expect(delay).toBeLessThanOrEqual(PERIPHERAL_VISION_CONFIG.maxIntervalMs);
    }
  });

  it("reducer finishes using injected durationMs", () => {
    const durationMs = 25_000;
    const reducer = createPeripheralVisionReducer(durationMs);
    let state = reducer(idleState, {
      type: "start",
      at: 1000,
      intervalMs: 800,
    });
    state = reducer(state, {
      type: "showStimulus",
      at: 1800,
      trialId: state.trialId,
      position: PERIPHERAL_POSITIONS[0],
    });
    state = reducer(state, {
      type: "respond",
      at: 2000,
      trialId: state.trialId,
      side: "left",
      reactionTime: 200,
      nextIntervalMs: 900,
    });
    const finished = reducer(state, { type: "tick", at: 1000 + durationMs });
    expect(finished.phase).toBe("finished");
    expect(finished.elapsedMs).toBe(durationMs);
    expect(finished.result?.duration).toBe(durationMs);
    expect(finished.result?.correctAnswers).toBe(1);
  });

  it("preserves response flow: miss, wrong side, correct side", () => {
    const reducer = createPeripheralVisionReducer(30_000);
    let state = reducer(idleState, {
      type: "start",
      at: 0,
      intervalMs: 800,
    });

    state = reducer(state, {
      type: "showStimulus",
      at: 800,
      trialId: state.trialId,
      position: PERIPHERAL_POSITIONS[0],
    });
    state = reducer(state, {
      type: "miss",
      at: 1300,
      trialId: state.trialId,
      nextIntervalMs: 900,
    });
    expect(state.missed).toBe(1);
    expect(state.trialPhase).toBe("interval");

    state = reducer(state, {
      type: "showStimulus",
      at: 2200,
      trialId: state.trialId,
      position: PERIPHERAL_POSITIONS[0],
    });
    state = reducer(state, {
      type: "respond",
      at: 2400,
      trialId: state.trialId,
      side: "right",
      reactionTime: 200,
      nextIntervalMs: 850,
    });
    expect(state.wrongAnswers).toBe(1);

    state = reducer(state, {
      type: "showStimulus",
      at: 3250,
      trialId: state.trialId,
      position: PERIPHERAL_POSITIONS[0],
    });
    state = reducer(state, {
      type: "respond",
      at: 3450,
      trialId: state.trialId,
      side: "left",
      reactionTime: 200,
      nextIntervalMs: 800,
    });
    expect(state.reactionTimes).toEqual([200]);
    expect(state.sideStats.left).toEqual({ trials: 3, correct: 1 });
  });

  it("keeps Medium result format and scoring compatible", () => {
    const result = buildPeripheralVisionResult({
      reactionTimes: [250, 250],
      wrongAnswers: 0,
      missed: 0,
      sideStats: {
        left: { trials: 1, correct: 1 },
        right: { trials: 1, correct: 0 },
      },
      duration: PERIPHERAL_VISION_LEGACY_RUNTIME_PARAMS.durationMs,
    });
    expect(result.score).toBe(100);
    expect(result.duration).toBe(30_000);
    expect(result).toMatchObject({
      score: expect.any(Number),
      trials: expect.any(Number),
      correctAnswers: expect.any(Number),
      wrongAnswers: expect.any(Number),
      missed: expect.any(Number),
      accuracy: expect.any(Number),
      averageReactionTime: expect.any(Number),
      bestReactionTime: expect.any(Number),
      leftAccuracy: expect.any(Number),
      rightAccuracy: expect.any(Number),
      duration: expect.any(Number),
      reactionTimes: expect.any(Array),
      sideStats: expect.any(Object),
    });
  });
});

describe("other exercises remain unaffected", () => {
  it("does not alter tracking, memory or reaction-time configs", () => {
    expect(VISUAL_TRACKING_CONFIG.itemCount).toBe(30);
    expect(VISUAL_MEMORY_CONFIG.targetsPerRound).toBe(5);
    expect(REACTION_TIME_CONFIG.attempts).toBe(10);
    expect(PERIPHERAL_VISION_CONFIG.durationMs).toBe(30_000);
    expect(PERIPHERAL_VISION_CONFIG.minIntervalMs).toBe(800);
    expect(PERIPHERAL_VISION_CONFIG.maxIntervalMs).toBe(1800);
    expect(PERIPHERAL_VISION_CONFIG.stimulusVisibleMs).toBe(500);
  });
});
