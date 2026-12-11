import { describe, expect, it } from "vitest";
import type { SessionExerciseConfigurationResponse } from "@/lib/api/types";
import {
  applySelection,
  initialSearchState,
} from "@/lib/tests/sequential-visual-search/engine";
import {
  circleSlots,
  layoutForSession,
  SEQUENTIAL_TOTAL,
  shuffleNumbers,
} from "@/lib/tests/sequential-visual-search/layout";
import {
  buildSequentialResult,
  sequentialSubmissionError,
} from "@/lib/tests/sequential-visual-search/result";
import {
  mapSequentialVisualSearchParameters,
  resolveSequentialVisualSearchRuntime,
  SEQUENTIAL_VISUAL_SEARCH_LEGACY_RUNTIME_PARAMS,
  SEQUENTIAL_VISUAL_SEARCH_SUPPORTED_SCHEMA_VERSION,
  SEQUENTIAL_VISUAL_SEARCH_SUPPORTED_TOTALS,
} from "@/lib/tests/sequential-visual-search/runtime-config";
import { VISUAL_TRACKING_CONFIG } from "@/lib/tests/visual-tracking/config";
import { VISUAL_MEMORY_CONFIG } from "@/lib/tests/visual-memory/config";
import { REACTION_TIME_CONFIG } from "@/lib/tests/reaction-time/config";
import { PERIPHERAL_VISION_CONFIG } from "@/lib/tests/peripheral-vision/config";
import { SCANNING_LIMIT_MS } from "@/lib/tests/football-visual-scanning/answers";

const SESSION_ID = "33333333-3333-4333-8333-333333333333";

function sampleSnapshot(
  overrides: Partial<SessionExerciseConfigurationResponse> = {},
): SessionExerciseConfigurationResponse {
  return {
    slug: "sequential-visual-search",
    schema_version: SEQUENTIAL_VISUAL_SEARCH_SUPPORTED_SCHEMA_VERSION,
    exercise_version: "1.0.0",
    scoring_version: "1.0.0",
    difficulty: "medium",
    parameters: {
      total_numbers: 50,
    },
    configuration_hash: "hash-medium",
    resolved_at: "2026-12-05T12:00:00+00:00",
    ...overrides,
  };
}

describe("resolveSequentialVisualSearchRuntime", () => {
  it("injects Easy snapshot parameters", () => {
    const resolved = resolveSequentialVisualSearchRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: { total_numbers: 50 },
        configuration_hash: "hash-easy",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.difficulty).toBe("easy");
    expect(resolved.params).toEqual({ totalNumbers: 50 });
  });

  it("injects Medium snapshot parameters", () => {
    const resolved = resolveSequentialVisualSearchRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({ totalNumbers: 50 });
  });

  it("injects Hard snapshot parameters", () => {
    const resolved = resolveSequentialVisualSearchRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: { total_numbers: 50 },
        configuration_hash: "hash-hard",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({ totalNumbers: 50 });
  });

  it("Easy Medium Hard share the same canonical total of 50", () => {
    const easy = resolveSequentialVisualSearchRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: { total_numbers: 50 },
      }),
    );
    const medium = resolveSequentialVisualSearchRuntime(sampleSnapshot());
    const hard = resolveSequentialVisualSearchRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: { total_numbers: 50 },
      }),
    );
    expect(easy.ok && easy.params.totalNumbers).toBe(50);
    expect(medium.ok && medium.params.totalNumbers).toBe(50);
    expect(hard.ok && hard.params.totalNumbers).toBe(50);
  });

  it("Medium snapshot reproduces exact historical total", () => {
    const resolved = resolveSequentialVisualSearchRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params.totalNumbers).toBe(SEQUENTIAL_TOTAL);
    expect(resolved.params).toEqual(
      SEQUENTIAL_VISUAL_SEARCH_LEGACY_RUNTIME_PARAMS,
    );
  });

  it("null snapshot keeps legacy historical constants", () => {
    const resolved = resolveSequentialVisualSearchRuntime(null);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
    expect(resolved.difficulty).toBeNull();
    expect(resolved.params).toEqual(
      SEQUENTIAL_VISUAL_SEARCH_LEGACY_RUNTIME_PARAMS,
    );
  });

  it("undefined snapshot keeps legacy behavior", () => {
    const resolved = resolveSequentialVisualSearchRuntime(undefined);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
  });

  it("rejects wrong slug", () => {
    const resolved = resolveSequentialVisualSearchRuntime(
      sampleSnapshot({ slug: "football-visual-scanning" }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("sequential-visual-search");
  });

  it("rejects unsupported schema version", () => {
    const resolved = resolveSequentialVisualSearchRuntime(
      sampleSnapshot({ schema_version: 99 }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error.toLowerCase()).toContain("schéma");
  });

  it("rejects invalid difficulty", () => {
    const resolved = resolveSequentialVisualSearchRuntime(
      sampleSnapshot({
        difficulty:
          "extreme" as SessionExerciseConfigurationResponse["difficulty"],
      }),
    );
    expect(resolved.ok).toBe(false);
  });

  it("rejects missing parameters", () => {
    const resolved = resolveSequentialVisualSearchRuntime(
      sampleSnapshot({ parameters: {} }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("total_numbers");
  });

  it("rejects incorrect types without coercion", () => {
    expect(
      resolveSequentialVisualSearchRuntime(
        sampleSnapshot({ parameters: { total_numbers: "50" } }),
      ).ok,
    ).toBe(false);

    expect(
      resolveSequentialVisualSearchRuntime(
        sampleSnapshot({ parameters: { total_numbers: 50.5 } }),
      ).ok,
    ).toBe(false);

    expect(
      resolveSequentialVisualSearchRuntime(
        sampleSnapshot({ parameters: { total_numbers: true } }),
      ).ok,
    ).toBe(false);
  });

  it("rejects out-of-range values", () => {
    expect(
      resolveSequentialVisualSearchRuntime(
        sampleSnapshot({ parameters: { total_numbers: 49 } }),
      ).ok,
    ).toBe(false);

    expect(
      resolveSequentialVisualSearchRuntime(
        sampleSnapshot({ parameters: { total_numbers: 51 } }),
      ).ok,
    ).toBe(false);

    expect(
      resolveSequentialVisualSearchRuntime(
        sampleSnapshot({ parameters: { total_numbers: 40 } }),
      ).ok,
    ).toBe(false);
  });

  it("maps snake_case parameters to camelCase explicitly", () => {
    expect(
      mapSequentialVisualSearchParameters({ total_numbers: 50 }),
    ).toEqual({ totalNumbers: 50 });
  });
});

describe("layout engine compatibility", () => {
  it("supports only total 50 and generates exactly that many slots", () => {
    expect([...SEQUENTIAL_VISUAL_SEARCH_SUPPORTED_TOTALS]).toEqual([50]);
    expect(SEQUENTIAL_TOTAL).toBe(50);
    expect(circleSlots()).toHaveLength(50);
    expect(shuffleNumbers(SESSION_ID)).toHaveLength(50);
    expect(layoutForSession(SESSION_ID)).toHaveLength(50);

    const resolved = resolveSequentialVisualSearchRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(layoutForSession(SESSION_ID)).toHaveLength(
      resolved.params.totalNumbers,
    );
  });

  it("does not invent alternate totals for Easy or Hard", () => {
    for (const difficulty of ["easy", "medium", "hard"] as const) {
      const resolved = resolveSequentialVisualSearchRuntime(
        sampleSnapshot({
          difficulty,
          parameters: { total_numbers: 50 },
        }),
      );
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;
      expect(resolved.params.totalNumbers).toBe(50);
      expect(layoutForSession(SESSION_ID)).toHaveLength(
        resolved.params.totalNumbers,
      );
    }
  });
});

describe("sequential progression scoring and submission remain unchanged", () => {
  it("keeps ascending progression completion and result structure", () => {
    let state = initialSearchState();
    for (let number = 1; number <= SEQUENTIAL_TOTAL; number += 1) {
      const outcome = applySelection(state, number, number * 100);
      expect(outcome.kind).toBe("correct");
      state = outcome.state;
    }
    expect(state.completed).toBe(true);
    expect(state.found).toBe(50);

    const result = buildSequentialResult(state);
    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.metrics.totalNumbers).toBe(50);
    expect(result.metrics.numbersFound).toBe(50);
    expect(result.metrics.scoringVersion).toBe("sequential-time-1");
    expect(result.correctAnswers).toBe(50);

    expect(
      sequentialSubmissionError({
        score: result.score,
        accuracy: result.accuracy,
        correctAnswers: result.correctAnswers,
        errors: result.errors,
        durationMs: result.duration,
        metrics: result.metrics,
      }),
    ).toBeNull();
  });

  it("ignores extra system-like keys and still only injects totalNumbers", () => {
    const resolved = resolveSequentialVisualSearchRuntime(
      sampleSnapshot({
        parameters: {
          total_numbers: 50,
          rings: [1, 6, 12, 15, 16],
          layout_algorithm: "other",
        },
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params).toEqual({ totalNumbers: 50 });
  });
});

describe("other exercises remain unaffected", () => {
  it("does not alter previously injected exercise configs", () => {
    expect(VISUAL_TRACKING_CONFIG.itemCount).toBe(30);
    expect(VISUAL_MEMORY_CONFIG.targetsPerRound).toBe(5);
    expect(REACTION_TIME_CONFIG.attempts).toBe(10);
    expect(PERIPHERAL_VISION_CONFIG.durationMs).toBe(30_000);
    expect(SCANNING_LIMIT_MS).toBe(12_000);
    expect(SEQUENTIAL_TOTAL).toBe(50);
  });
});
