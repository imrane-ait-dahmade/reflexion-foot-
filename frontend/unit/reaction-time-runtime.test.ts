import { describe, expect, it } from "vitest";
import { createReactionTimeReducer } from "@/hooks/useReactionTimeTest";
import type { SessionExerciseConfigurationResponse } from "@/lib/api/types";
import {
  REACTION_TIME_CONFIG,
  REACTION_TIME_SCORING,
} from "@/lib/tests/reaction-time/config";
import { randomStimulusDelay } from "@/lib/tests/reaction-time/delay";
import {
  mapReactionTimeParameters,
  resolveReactionTimeRuntime,
  REACTION_TIME_LEGACY_RUNTIME_PARAMS,
  REACTION_TIME_SUPPORTED_SCHEMA_VERSION,
} from "@/lib/tests/reaction-time/runtime-config";
import { buildReactionTimeResult } from "@/lib/tests/scoring";
import { VISUAL_TRACKING_CONFIG } from "@/lib/tests/visual-tracking/config";
import { VISUAL_MEMORY_CONFIG } from "@/lib/tests/visual-memory/config";
import { PERIPHERAL_VISION_CONFIG } from "@/lib/tests/peripheral-vision/config";

function sampleSnapshot(
  overrides: Partial<SessionExerciseConfigurationResponse> = {},
): SessionExerciseConfigurationResponse {
  return {
    slug: "reaction-time",
    schema_version: REACTION_TIME_SUPPORTED_SCHEMA_VERSION,
    exercise_version: "1.0.0",
    scoring_version: "1.0.0",
    difficulty: "medium",
    parameters: {
      attempts: 10,
      min_delay_ms: 1_500,
      max_delay_ms: 4_000,
    },
    configuration_hash: "hash-medium",
    resolved_at: "2026-12-04T12:00:00+00:00",
    ...overrides,
  };
}

const idleState = {
  phase: "idle" as const,
  attemptPhase: "waiting" as const,
  attemptId: 0,
  delayMs: 0,
  startedAt: 0,
  reactionTimes: [] as number[],
  falseStarts: 0,
  result: null,
};

describe("resolveReactionTimeRuntime", () => {
  it("injects Easy snapshot parameters", () => {
    const resolved = resolveReactionTimeRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: {
          attempts: 8,
          min_delay_ms: 2_000,
          max_delay_ms: 5_000,
        },
        configuration_hash: "hash-easy",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.difficulty).toBe("easy");
    expect(resolved.params).toEqual({
      attempts: 8,
      minDelayMs: 2_000,
      maxDelayMs: 5_000,
    });
  });

  it("injects Medium snapshot parameters", () => {
    const resolved = resolveReactionTimeRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({
      attempts: 10,
      minDelayMs: 1_500,
      maxDelayMs: 4_000,
    });
  });

  it("injects Hard snapshot parameters", () => {
    const resolved = resolveReactionTimeRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: {
          attempts: 12,
          min_delay_ms: 1_000,
          max_delay_ms: 2_500,
        },
        configuration_hash: "hash-hard",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({
      attempts: 12,
      minDelayMs: 1_000,
      maxDelayMs: 2_500,
    });
  });

  it("Medium snapshot reproduces exact historical values", () => {
    const resolved = resolveReactionTimeRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params.attempts).toBe(REACTION_TIME_CONFIG.attempts);
    expect(resolved.params.minDelayMs).toBe(REACTION_TIME_CONFIG.minDelayMs);
    expect(resolved.params.maxDelayMs).toBe(REACTION_TIME_CONFIG.maxDelayMs);
    expect(resolved.params).toEqual(REACTION_TIME_LEGACY_RUNTIME_PARAMS);
  });

  it("null snapshot keeps legacy historical constants", () => {
    const resolved = resolveReactionTimeRuntime(null);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
    expect(resolved.difficulty).toBeNull();
    expect(resolved.params).toEqual(REACTION_TIME_LEGACY_RUNTIME_PARAMS);
  });

  it("undefined snapshot keeps legacy behavior", () => {
    const resolved = resolveReactionTimeRuntime(undefined);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
  });

  it("rejects wrong slug", () => {
    const resolved = resolveReactionTimeRuntime(
      sampleSnapshot({ slug: "visual-tracking" }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("reaction-time");
  });

  it("rejects unsupported schema version", () => {
    const resolved = resolveReactionTimeRuntime(
      sampleSnapshot({ schema_version: 99 }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error.toLowerCase()).toContain("schéma");
  });

  it("rejects invalid difficulty", () => {
    const resolved = resolveReactionTimeRuntime(
      sampleSnapshot({
        difficulty: "extreme" as SessionExerciseConfigurationResponse["difficulty"],
      }),
    );
    expect(resolved.ok).toBe(false);
  });

  it("rejects missing parameters", () => {
    const resolved = resolveReactionTimeRuntime(
      sampleSnapshot({
        parameters: {
          attempts: 10,
          min_delay_ms: 1_500,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("max_delay_ms");
  });

  it("rejects incorrect types without coercion", () => {
    expect(
      resolveReactionTimeRuntime(
        sampleSnapshot({
          parameters: {
            attempts: "10",
            min_delay_ms: 1_500,
            max_delay_ms: 4_000,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveReactionTimeRuntime(
        sampleSnapshot({
          parameters: {
            attempts: 10.5,
            min_delay_ms: 1_500,
            max_delay_ms: 4_000,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveReactionTimeRuntime(
        sampleSnapshot({
          parameters: {
            attempts: true,
            min_delay_ms: 1_500,
            max_delay_ms: 4_000,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it("rejects out-of-range values", () => {
    expect(
      resolveReactionTimeRuntime(
        sampleSnapshot({
          parameters: {
            attempts: 4,
            min_delay_ms: 1_500,
            max_delay_ms: 4_000,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveReactionTimeRuntime(
        sampleSnapshot({
          parameters: {
            attempts: 10,
            min_delay_ms: 100,
            max_delay_ms: 4_000,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveReactionTimeRuntime(
        sampleSnapshot({
          parameters: {
            attempts: 10,
            min_delay_ms: 1_500,
            max_delay_ms: 20_000,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it("rejects min_delay_ms greater than max_delay_ms", () => {
    const resolved = resolveReactionTimeRuntime(
      sampleSnapshot({
        parameters: {
          attempts: 10,
          min_delay_ms: 4_000,
          max_delay_ms: 1_500,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("min_delay_ms");
  });

  it("maps snake_case parameters to camelCase explicitly", () => {
    expect(
      mapReactionTimeParameters({
        attempts: 12,
        min_delay_ms: 1_000,
        max_delay_ms: 2_500,
      }),
    ).toEqual({
      attempts: 12,
      minDelayMs: 1_000,
      maxDelayMs: 2_500,
    });
  });
});

describe("system parameters remain controlled", () => {
  it("does not override too_early_ms or scoring bands", () => {
    expect(REACTION_TIME_CONFIG.tooEarlyMs).toBe(1_000);
    expect(REACTION_TIME_SCORING.fastReactionMs).toBe(150);
    expect(REACTION_TIME_SCORING.slowReactionMs).toBe(650);
    expect(REACTION_TIME_SCORING.falseStartPenalty).toBe(5);

    const resolved = resolveReactionTimeRuntime(
      sampleSnapshot({
        parameters: {
          attempts: 12,
          min_delay_ms: 1_000,
          max_delay_ms: 2_500,
          too_early_ms: 50,
          falseStartPenalty: 99,
          fastReactionMs: 1,
        },
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params).toEqual({
      attempts: 12,
      minDelayMs: 1_000,
      maxDelayMs: 2_500,
    });
    expect(REACTION_TIME_CONFIG.tooEarlyMs).toBe(1_000);
    expect(REACTION_TIME_SCORING.falseStartPenalty).toBe(5);
  });
});

describe("runtime uses injected parameters", () => {
  it("randomStimulusDelay uses injected delay bounds", () => {
    for (let i = 0; i < 40; i += 1) {
      const delay = randomStimulusDelay(2_000, 2_000);
      expect(delay).toBe(2_000);
    }
    for (let i = 0; i < 40; i += 1) {
      const delay = randomStimulusDelay(1_000, 2_500);
      expect(delay).toBeGreaterThanOrEqual(1_000);
      expect(delay).toBeLessThanOrEqual(2_500);
    }
  });

  it("legacy delay defaults remain Medium historical bounds", () => {
    for (let i = 0; i < 40; i += 1) {
      const delay = randomStimulusDelay();
      expect(delay).toBeGreaterThanOrEqual(REACTION_TIME_CONFIG.minDelayMs);
      expect(delay).toBeLessThanOrEqual(REACTION_TIME_CONFIG.maxDelayMs);
    }
  });

  it("reducer finishes after the injected number of successful attempts", () => {
    const attempts = 8;
    const reducer = createReactionTimeReducer(attempts);
    let state = reducer(idleState, {
      type: "start",
      at: 1000,
      delayMs: 1500,
    });

    for (let i = 0; i < attempts; i += 1) {
      state = reducer(state, {
        type: "showStimulus",
        attemptId: state.attemptId,
      });
      state = reducer(state, {
        type: "hit",
        attemptId: state.attemptId,
        reactionTime: 200,
        at: 2000 + i * 100,
        nextDelayMs: 1600,
      });
    }

    expect(state.phase).toBe("finished");
    expect(state.reactionTimes).toHaveLength(8);
    expect(state.result?.attempts).toBe(8);
  });

  it("Hard profile requires 12 successful attempts before finishing", () => {
    const reducer = createReactionTimeReducer(12);
    let state = reducer(idleState, {
      type: "start",
      at: 0,
      delayMs: 1000,
    });

    for (let i = 0; i < 11; i += 1) {
      state = reducer(state, {
        type: "showStimulus",
        attemptId: state.attemptId,
      });
      state = reducer(state, {
        type: "hit",
        attemptId: state.attemptId,
        reactionTime: 180,
        at: 1000 + i,
        nextDelayMs: 1200,
      });
    }
    expect(state.phase).toBe("running");
    expect(state.reactionTimes).toHaveLength(11);

    state = reducer(state, {
      type: "showStimulus",
      attemptId: state.attemptId,
    });
    state = reducer(state, {
      type: "hit",
      attemptId: state.attemptId,
      reactionTime: 180,
      at: 2000,
      nextDelayMs: 1200,
    });
    expect(state.phase).toBe("finished");
    expect(state.result?.attempts).toBe(12);
  });

  it("preserves premature-response flow without finishing the exercise", () => {
    const reducer = createReactionTimeReducer(10);
    let state = reducer(idleState, {
      type: "start",
      at: 0,
      delayMs: 1500,
    });
    state = reducer(state, {
      type: "falseStart",
      attemptId: state.attemptId,
    });
    expect(state.attemptPhase).toBe("tooEarly");
    expect(state.falseStarts).toBe(1);
    expect(state.phase).toBe("running");

    state = reducer(state, {
      type: "retry",
      attemptId: state.attemptId,
      delayMs: 1800,
    });
    expect(state.attemptPhase).toBe("waiting");
    expect(state.delayMs).toBe(1800);
    expect(state.reactionTimes).toHaveLength(0);
  });

  it("keeps Medium result format and scoring compatible", () => {
    const result = buildReactionTimeResult({
      reactionTimes: [150, 150],
      falseStarts: 2,
      duration: 8000,
    });
    expect(result.score).toBe(90);
    expect(result.attempts).toBe(2);
    expect(result.falseStarts).toBe(2);
    expect(result).toMatchObject({
      score: expect.any(Number),
      attempts: expect.any(Number),
      correctAnswers: expect.any(Number),
      errors: expect.any(Number),
      falseStarts: expect.any(Number),
      accuracy: expect.any(Number),
      averageReactionTime: expect.any(Number),
      bestReactionTime: expect.any(Number),
      worstReactionTime: expect.any(Number),
      duration: expect.any(Number),
      reactionTimes: expect.any(Array),
    });
  });
});

describe("other exercises remain unaffected", () => {
  it("does not alter tracking, memory or peripheral configs", () => {
    expect(VISUAL_TRACKING_CONFIG.itemCount).toBe(30);
    expect(VISUAL_MEMORY_CONFIG.targetsPerRound).toBe(5);
    expect(PERIPHERAL_VISION_CONFIG.durationMs).toBe(30_000);
    expect(REACTION_TIME_CONFIG.attempts).toBe(10);
    expect(REACTION_TIME_CONFIG.minDelayMs).toBe(1500);
    expect(REACTION_TIME_CONFIG.maxDelayMs).toBe(4000);
  });
});
