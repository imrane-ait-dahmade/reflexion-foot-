import { describe, expect, it } from "vitest";
import type { SessionExerciseConfigurationResponse } from "@/lib/api/types";
import {
  DIGIT_GAP_MS,
  DIGIT_LEVELS,
  DIGIT_VISIBLE_MS,
} from "@/lib/tests/digit-memory/config";
import {
  canLaunchDigitMemory,
  mapDigitMemoryParameters,
  resolveDigitMemoryRuntime,
  DIGIT_MEMORY_INVALID_STATUS_ERROR,
  DIGIT_MEMORY_LEGACY_RUNTIME_PARAMS,
  DIGIT_MEMORY_SUPPORTED_SCHEMA_VERSION,
} from "@/lib/tests/digit-memory/runtime-config";
import { challengeEngineErrorMessage } from "@/lib/api/challenge-engines.service";
import { apiErrorFromResponse } from "@/lib/api/errors";
import {
  mapPlayerProgress,
  preserveConfigurationStatus,
  resolveRunnerConfiguration,
  resolveRunnerConfigurationStatus,
} from "@/lib/sessions/player-v2";
import { VISUAL_TRACKING_CONFIG } from "@/lib/tests/visual-tracking/config";
import { VISUAL_MEMORY_CONFIG } from "@/lib/tests/visual-memory/config";
import { REACTION_TIME_CONFIG } from "@/lib/tests/reaction-time/config";
import { PERIPHERAL_VISION_CONFIG } from "@/lib/tests/peripheral-vision/config";
import { SCANNING_LIMIT_MS } from "@/lib/tests/football-visual-scanning/answers";
import { SEQUENTIAL_TOTAL } from "@/lib/tests/sequential-visual-search/layout";

function sampleSnapshot(
  overrides: Partial<SessionExerciseConfigurationResponse> = {},
): SessionExerciseConfigurationResponse {
  return {
    slug: "digit-memory",
    schema_version: DIGIT_MEMORY_SUPPORTED_SCHEMA_VERSION,
    exercise_version: "1.0.0",
    scoring_version: "digit-memory-1",
    difficulty: "medium",
    parameters: {
      levels: [3, 4, 5, 6, 7, 8, 9, 10],
      visible_ms: 800,
      gap_ms: 300,
    },
    configuration_hash: "hash-medium",
    resolved_at: "2026-12-05T12:00:00+00:00",
    ...overrides,
  };
}

describe("resolveDigitMemoryRuntime", () => {
  it("injects Easy snapshot parameters", () => {
    const resolved = resolveDigitMemoryRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: {
          levels: [3, 4, 5, 6, 7],
          visible_ms: 1_000,
          gap_ms: 400,
        },
        configuration_hash: "hash-easy",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({
      levels: [3, 4, 5, 6, 7],
      visibleMs: 1_000,
      gapMs: 400,
    });
  });

  it("injects Medium snapshot parameters matching historical constants", () => {
    const resolved = resolveDigitMemoryRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params.visibleMs).toBe(DIGIT_VISIBLE_MS);
    expect(resolved.params.gapMs).toBe(DIGIT_GAP_MS);
    expect(resolved.params.levels).toEqual([...DIGIT_LEVELS]);
    expect(resolved.params).toEqual(DIGIT_MEMORY_LEGACY_RUNTIME_PARAMS);
  });

  it("injects Hard snapshot parameters", () => {
    const resolved = resolveDigitMemoryRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: {
          levels: [3, 4, 5, 6, 7, 8, 9, 10],
          visible_ms: 550,
          gap_ms: 200,
        },
        configuration_hash: "hash-hard",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params).toEqual({
      levels: [3, 4, 5, 6, 7, 8, 9, 10],
      visibleMs: 550,
      gapMs: 200,
    });
  });

  it("null and undefined keep legacy Medium", () => {
    for (const value of [null, undefined] as const) {
      const resolved = resolveDigitMemoryRuntime(value);
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;
      expect(resolved.source).toBe("legacy");
      expect(resolved.params).toEqual(DIGIT_MEMORY_LEGACY_RUNTIME_PARAMS);
    }
  });

  it("rejects wrong slug schema difficulty and missing params", () => {
    expect(
      resolveDigitMemoryRuntime(sampleSnapshot({ slug: "visual-memory" })).ok,
    ).toBe(false);
    expect(
      resolveDigitMemoryRuntime(sampleSnapshot({ schema_version: 2 })).ok,
    ).toBe(false);
    expect(
      resolveDigitMemoryRuntime(
        sampleSnapshot({
          difficulty: "extreme" as SessionExerciseConfigurationResponse["difficulty"],
        }),
      ).ok,
    ).toBe(false);
    expect(
      resolveDigitMemoryRuntime(sampleSnapshot({ parameters: { visible_ms: 800 } }))
        .ok,
    ).toBe(false);
  });

  it("rejects incorrect types and out-of-range values without coercion", () => {
    expect(
      resolveDigitMemoryRuntime(
        sampleSnapshot({
          parameters: {
            levels: [3, 4, 5],
            visible_ms: "800",
            gap_ms: 300,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveDigitMemoryRuntime(
        sampleSnapshot({
          parameters: {
            levels: [3, 4, 5],
            visible_ms: 250,
            gap_ms: 300,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveDigitMemoryRuntime(
        sampleSnapshot({
          parameters: {
            levels: [3, 3, 4],
            visible_ms: 800,
            gap_ms: 300,
          },
        }),
      ).ok,
    ).toBe(false);

    expect(
      resolveDigitMemoryRuntime(
        sampleSnapshot({
          parameters: {
            levels: [5, 4, 3],
            visible_ms: 800,
            gap_ms: 300,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it("maps snake_case parameters to camelCase explicitly", () => {
    expect(
      mapDigitMemoryParameters({
        levels: [3, 4, 5],
        visible_ms: 1_000,
        gap_ms: 400,
      }),
    ).toEqual({
      levels: [3, 4, 5],
      visibleMs: 1_000,
      gapMs: 400,
    });
  });
});

describe("configuration status (Phase 3.7-D)", () => {
  const profiles = {
    easy: { levels: [3, 4, 5, 6, 7], visible_ms: 1_000, gap_ms: 400 },
    medium: { levels: [3, 4, 5, 6, 7, 8, 9, 10], visible_ms: 800, gap_ms: 300 },
    hard: { levels: [3, 4, 5, 6, 7, 8, 9, 10], visible_ms: 550, gap_ms: 200 },
  } as const;

  it("accepts valid Easy, Medium and Hard with status valid", () => {
    for (const [difficulty, parameters] of Object.entries(profiles)) {
      const resolved = resolveDigitMemoryRuntime(
        sampleSnapshot({
          difficulty: difficulty as SessionExerciseConfigurationResponse["difficulty"],
          parameters: { ...parameters, levels: [...parameters.levels] },
        }),
        "valid",
      );
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;
      expect(resolved.source).toBe("snapshot");
      expect(resolved.params).toEqual({
        levels: [...parameters.levels],
        visibleMs: parameters.visible_ms,
        gapMs: parameters.gap_ms,
      });
    }
  });

  it("keeps genuine legacy null as Medium only when status is absent", () => {
    const resolved = resolveDigitMemoryRuntime(null, "absent");
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
    expect(resolved.params).toEqual(DIGIT_MEMORY_LEGACY_RUNTIME_PARAMS);
    expect(canLaunchDigitMemory(null, "absent")).toBe(true);
  });

  it("rejects explicit invalid status without falling back to Medium", () => {
    for (const configuration of [null, undefined, sampleSnapshot()]) {
      const resolved = resolveDigitMemoryRuntime(configuration, "invalid");
      expect(resolved).toEqual({
        ok: false,
        error: DIGIT_MEMORY_INVALID_STATUS_ERROR,
      });
      expect(canLaunchDigitMemory(configuration, "invalid")).toBe(false);
    }
  });

  it("maps a corrupt server snapshot (projection null + invalid) to a blocked launch", () => {
    const view = mapPlayerProgress(
      {
        session_id: "s1",
        session_title: "Séance",
        session_status: "in_progress",
        participation_status: "in_progress",
        current_display_order: 0,
        completed_count: 0,
        remaining_count: 1,
        exercises: [
          {
            session_exercise_id: "e1",
            cognitive_test_id: "t1",
            display_order: 0,
            slug: "digit-memory",
            name: "Digit Memory",
            attempt_status: null,
            configuration: null,
            configuration_status: "invalid",
            completed: false,
          },
        ],
      },
      "CODE01",
    );
    expect(resolveRunnerConfiguration(view, "digit-memory")).toBeNull();
    const status = resolveRunnerConfigurationStatus(view, "digit-memory");
    expect(status).toBe("invalid");
    expect(canLaunchDigitMemory(null, status)).toBe(false);
    const resolved = resolveDigitMemoryRuntime(null, status);
    expect(resolved.ok).toBe(false);
  });

  it("falls back to presence-based status for older payloads without the field", () => {
    expect(preserveConfigurationStatus(undefined, null)).toBe("absent");
    expect(preserveConfigurationStatus(undefined, sampleSnapshot())).toBe("valid");
    expect(preserveConfigurationStatus("invalid", sampleSnapshot())).toBe("invalid");
  });

  it("surfaces a backend rejection of a corrupt snapshot as a controlled error", () => {
    const error = apiErrorFromResponse(422, {
      detail: "Configuration modifiée depuis le début du défi.",
      code: "validation_error",
    });
    expect(error.status).toBe(422);
    expect(error.status).not.toBe(409);
    expect(challengeEngineErrorMessage(error)).toBe(
      "Configuration modifiée depuis le début du défi.",
    );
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
    expect(DIGIT_VISIBLE_MS).toBe(800);
    expect(DIGIT_GAP_MS).toBe(300);
  });
});
