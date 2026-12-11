import { describe, expect, it } from "vitest";
import { createVisualTrackingReducer } from "@/hooks/useVisualTrackingTest";
import type { SessionExerciseConfigurationResponse } from "@/lib/api/types";
import { VISUAL_TRACKING_CONFIG, VISUAL_TRACKING_SCORING } from "@/lib/tests/visual-tracking/config";
import { createMovingItems } from "@/lib/tests/visual-tracking/motion";
import {
  mapVisualTrackingParameters,
  resolveVisualTrackingRuntime,
  VISUAL_TRACKING_LEGACY_RUNTIME_PARAMS,
  VISUAL_TRACKING_SUPPORTED_SCHEMA_VERSION,
} from "@/lib/tests/visual-tracking/runtime-config";
import { createTrackingNumbers } from "@/lib/tests/visual-tracking/targets";
import { buildVisualTrackingResult } from "@/lib/tests/scoring";
import { VISUAL_MEMORY_CONFIG } from "@/lib/tests/visual-memory/config";
import { REACTION_TIME_CONFIG } from "@/lib/tests/reaction-time/config";

function sampleSnapshot(
  overrides: Partial<SessionExerciseConfigurationResponse> = {},
): SessionExerciseConfigurationResponse {
  return {
    slug: "visual-tracking",
    schema_version: VISUAL_TRACKING_SUPPORTED_SCHEMA_VERSION,
    exercise_version: "1.0.0",
    scoring_version: "1.0.0",
    difficulty: "medium",
    parameters: {
      item_count: 30,
      duration_ms: 30_000,
      min_speed: 0.12,
      max_speed: 0.25,
    },
    configuration_hash: "hash-medium",
    resolved_at: "2026-12-04T12:00:00+00:00",
    ...overrides,
  };
}

describe("resolveVisualTrackingRuntime", () => {
  it("injects Easy snapshot parameters", () => {
    const resolved = resolveVisualTrackingRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: {
          item_count: 20,
          duration_ms: 40_000,
          min_speed: 0.08,
          max_speed: 0.16,
        },
        configuration_hash: "hash-easy",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.difficulty).toBe("easy");
    expect(resolved.params).toEqual({
      itemCount: 20,
      durationMs: 40_000,
      minSpeed: 0.08,
      maxSpeed: 0.16,
    });
  });

  it("injects Medium snapshot parameters", () => {
    const resolved = resolveVisualTrackingRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({
      itemCount: 30,
      durationMs: 30_000,
      minSpeed: 0.12,
      maxSpeed: 0.25,
    });
  });

  it("injects Hard snapshot parameters", () => {
    const resolved = resolveVisualTrackingRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: {
          item_count: 40,
          duration_ms: 25_000,
          min_speed: 0.18,
          max_speed: 0.35,
        },
        configuration_hash: "hash-hard",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({
      itemCount: 40,
      durationMs: 25_000,
      minSpeed: 0.18,
      maxSpeed: 0.35,
    });
  });

  it("Medium snapshot reproduces exact historical values", () => {
    const resolved = resolveVisualTrackingRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params.itemCount).toBe(VISUAL_TRACKING_CONFIG.itemCount);
    expect(resolved.params.durationMs).toBe(VISUAL_TRACKING_CONFIG.durationMs);
    expect(resolved.params.minSpeed).toBe(VISUAL_TRACKING_CONFIG.minSpeed);
    expect(resolved.params.maxSpeed).toBe(VISUAL_TRACKING_CONFIG.maxSpeed);
    expect(resolved.params).toEqual(VISUAL_TRACKING_LEGACY_RUNTIME_PARAMS);
  });

  it("null snapshot keeps legacy historical constants without synthesizing Medium", () => {
    const resolved = resolveVisualTrackingRuntime(null);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
    expect(resolved.difficulty).toBeNull();
    expect(resolved.params).toEqual(VISUAL_TRACKING_LEGACY_RUNTIME_PARAMS);
  });

  it("undefined snapshot keeps legacy behavior", () => {
    const resolved = resolveVisualTrackingRuntime(undefined);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
  });

  it("rejects present but invalid snapshots without silent fallback", () => {
    const resolved = resolveVisualTrackingRuntime(
      sampleSnapshot({
        parameters: {
          item_count: 30,
          duration_ms: 30_000,
          min_speed: 0.4,
          max_speed: 0.2,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error.toLowerCase()).toContain("min_speed");
  });

  it("rejects wrong slug", () => {
    const resolved = resolveVisualTrackingRuntime(
      sampleSnapshot({ slug: "visual-memory" }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("visual-tracking");
  });

  it("rejects unsupported schema version", () => {
    const resolved = resolveVisualTrackingRuntime(
      sampleSnapshot({ schema_version: 99 }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error.toLowerCase()).toContain("schéma");
  });

  it("rejects missing parameters", () => {
    const resolved = resolveVisualTrackingRuntime(
      sampleSnapshot({
        parameters: {
          item_count: 30,
          duration_ms: 30_000,
          min_speed: 0.12,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("max_speed");
  });

  it("rejects incorrect types without coercion", () => {
    expect(
      resolveVisualTrackingRuntime(
        sampleSnapshot({
          parameters: {
            item_count: "30",
            duration_ms: 30_000,
            min_speed: 0.12,
            max_speed: 0.25,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveVisualTrackingRuntime(
        sampleSnapshot({
          parameters: {
            item_count: 30.5,
            duration_ms: 30_000,
            min_speed: 0.12,
            max_speed: 0.25,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveVisualTrackingRuntime(
        sampleSnapshot({
          parameters: {
            item_count: true,
            duration_ms: 30_000,
            min_speed: 0.12,
            max_speed: 0.25,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveVisualTrackingRuntime(
        sampleSnapshot({
          parameters: {
            item_count: 30,
            duration_ms: 30_000,
            min_speed: "0.12",
            max_speed: 0.25,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it("rejects min_speed greater than max_speed", () => {
    const resolved = resolveVisualTrackingRuntime(
      sampleSnapshot({
        parameters: {
          item_count: 30,
          duration_ms: 30_000,
          min_speed: 0.3,
          max_speed: 0.2,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
  });

  it("maps snake_case parameters to camelCase explicitly", () => {
    expect(
      mapVisualTrackingParameters({
        item_count: 40,
        duration_ms: 25_000,
        min_speed: 0.18,
        max_speed: 0.35,
      }),
    ).toEqual({
      itemCount: 40,
      durationMs: 25_000,
      minSpeed: 0.18,
      maxSpeed: 0.35,
    });
  });
});

describe("system parameters remain controlled", () => {
  it("does not override system-controlled visual tracking constants", () => {
    expect(VISUAL_TRACKING_CONFIG.minNumber).toBe(10);
    expect(VISUAL_TRACKING_CONFIG.maxNumber).toBe(99);
    expect(VISUAL_TRACKING_CONFIG.itemSize).toBe(44);
    expect(VISUAL_TRACKING_CONFIG.maxFrameDeltaMs).toBe(50);
    expect(VISUAL_TRACKING_CONFIG.spawnAttempts).toBe(40);
    expect(VISUAL_TRACKING_SCORING.targetGoal).toBe(20);
    expect(VISUAL_TRACKING_SCORING.targetsWeight).toBe(60);
    expect(VISUAL_TRACKING_SCORING.accuracyWeight).toBe(20);
    expect(VISUAL_TRACKING_SCORING.speedWeight).toBe(20);

    const snapshot = sampleSnapshot({
      parameters: {
        item_count: 40,
        duration_ms: 25_000,
        min_speed: 0.18,
        max_speed: 0.35,
        // Attempted internal overrides must be ignored by runtime resolution.
        item_size: 99,
        min_number: 1,
        targetsWeight: 1,
      },
    });
    const resolved = resolveVisualTrackingRuntime(snapshot);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params).toEqual({
      itemCount: 40,
      durationMs: 25_000,
      minSpeed: 0.18,
      maxSpeed: 0.35,
    });
    expect(VISUAL_TRACKING_CONFIG.itemSize).toBe(44);
    expect(VISUAL_TRACKING_SCORING.targetsWeight).toBe(60);
  });
});

describe("runtime uses injected parameters", () => {
  it("createTrackingNumbers uses injected itemCount", () => {
    const easy = createTrackingNumbers(20);
    expect(easy.numbers).toHaveLength(20);
    expect(new Set(easy.numbers).size).toBe(20);
    expect(
      easy.numbers.every(
        (n) =>
          n >= VISUAL_TRACKING_CONFIG.minNumber &&
          n <= VISUAL_TRACKING_CONFIG.maxNumber,
      ),
    ).toBe(true);

    const hard = createTrackingNumbers(40);
    expect(hard.numbers).toHaveLength(40);

    const medium = createTrackingNumbers(30);
    expect(medium.numbers).toHaveLength(VISUAL_TRACKING_CONFIG.itemCount);
  });

  it("createMovingItems uses injected speeds", () => {
    const area = { width: 400, height: 300 };
    const base = Math.min(area.width, area.height);
    const items = createMovingItems([11, 22, 33], area, {
      minSpeed: 0.2,
      maxSpeed: 0.2,
    });
    expect(items).toHaveLength(3);
    for (const item of items) {
      const speed = Math.hypot(item.vx, item.vy);
      expect(speed).toBeCloseTo(0.2 * base, 5);
    }
  });

  it("reducer finishes using injected durationMs", () => {
    const durationMs = 25_000;
    const reducer = createVisualTrackingReducer(durationMs);
    const idle = {
      phase: "idle" as const,
      runId: 0,
      numbers: [] as number[],
      targetNumber: null as number | null,
      startedAt: 0,
      targetShownAt: 0,
      elapsedMs: 0,
      reactionTimes: [] as number[],
      wrongClicks: 0,
      result: null,
    };
    let state = reducer(idle, {
      type: "start",
      at: 1000,
      numbers: [10, 11, 12],
      targetNumber: 10,
    });
    state = reducer(state, {
      type: "press",
      value: 10,
      at: 1400,
      rand: 0,
    });
    const finished = reducer(state, { type: "tick", at: 1000 + durationMs });
    expect(finished.phase).toBe("finished");
    expect(finished.elapsedMs).toBe(durationMs);
    expect(finished.result?.duration).toBe(durationMs);
    expect(finished.result?.targetsFound).toBe(1);
  });

  it("keeps Medium result format and scoring compatible", () => {
    const result = buildVisualTrackingResult({
      reactionTimes: Array.from({ length: 20 }, () => 500),
      wrongClicks: 0,
      duration: VISUAL_TRACKING_LEGACY_RUNTIME_PARAMS.durationMs,
    });
    expect(result.score).toBe(100);
    expect(result.duration).toBe(30_000);
    expect(result).toMatchObject({
      score: expect.any(Number),
      accuracy: expect.any(Number),
      correctAnswers: expect.any(Number),
      errors: expect.any(Number),
      targetsFound: expect.any(Number),
      averageReactionTime: expect.any(Number),
      bestReactionTime: expect.any(Number),
      duration: expect.any(Number),
      reactionTimes: expect.any(Array),
    });
  });
});

describe("other exercises remain unaffected", () => {
  it("does not alter visual-memory or reaction-time historical configs", () => {
    expect(VISUAL_MEMORY_CONFIG.targetsPerRound).toBe(5);
    expect(VISUAL_MEMORY_CONFIG.durationMs).toBe(30_000);
    expect(REACTION_TIME_CONFIG.attempts).toBe(10);
    expect(REACTION_TIME_CONFIG.minDelayMs).toBe(1500);
    expect(REACTION_TIME_CONFIG.maxDelayMs).toBe(4000);
  });
});
