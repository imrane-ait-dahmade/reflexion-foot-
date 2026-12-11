import { describe, expect, it } from "vitest";
import type { SessionExerciseConfigurationResponse } from "@/lib/api/types";
import {
  DUAL_HIGHLIGHT_MS,
  DUAL_LEVELS,
} from "@/lib/tests/dual-target-tracking/config";
import {
  canLaunchDualTarget,
  DUAL_TARGET_MAX_OBJECTS,
  resolveDualTargetRuntime,
} from "@/lib/tests/dual-target-tracking/runtime-config";

function sampleSnapshot(
  overrides: Partial<SessionExerciseConfigurationResponse> = {},
): SessionExerciseConfigurationResponse {
  return {
    slug: "dual-target-tracking",
    schema_version: 1,
    exercise_version: "1.0.0",
    scoring_version: "dual-target-1",
    difficulty: "medium",
    parameters: {
      levels: DUAL_LEVELS.map((level) => ({
        objects: level.objects,
        duration_ms: level.durationMs,
        speed: level.speed,
      })),
      highlight_ms: DUAL_HIGHLIGHT_MS,
    },
    configuration_hash: "hash-medium",
    resolved_at: "2026-12-11T00:00:00+00:00",
    ...overrides,
  };
}

describe("resolveDualTargetRuntime", () => {
  it("keeps a missing snapshot on the historical Medium ladder", () => {
    for (const configuration of [null, undefined]) {
      const resolved = resolveDualTargetRuntime(configuration, "absent");
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;
      expect(resolved.source).toBe("legacy");
      expect(resolved.params.highlightMs).toBe(DUAL_HIGHLIGHT_MS);
      expect(resolved.params.levels).toEqual(
        DUAL_LEVELS.map((level) => ({
          objects: level.objects,
          durationMs: level.durationMs,
          speed: level.speed,
        })),
      );
    }
  });

  it("accepts Easy and Hard snapshots inside the 14-object ceiling", () => {
    const easy = resolveDualTargetRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: {
          levels: [
            { objects: 6, duration_ms: 6_000, speed: 0.1 },
            { objects: 8, duration_ms: 8_000, speed: 0.12 },
            { objects: 10, duration_ms: 9_000, speed: 0.15 },
          ],
          highlight_ms: 2_500,
        },
      }),
    );
    expect(easy.ok).toBe(true);
    if (easy.ok) {
      expect(easy.params.levels).toHaveLength(3);
      expect(easy.params.highlightMs).toBe(2_500);
    }

    const hard = resolveDualTargetRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: {
          levels: [
            { objects: 8, duration_ms: 5_000, speed: 0.15 },
            { objects: 10, duration_ms: 7_000, speed: 0.18 },
            { objects: 12, duration_ms: 8_000, speed: 0.22 },
            { objects: 14, duration_ms: 10_000, speed: 0.25 },
            { objects: 14, duration_ms: 12_000, speed: 0.28 },
          ],
          highlight_ms: 1_400,
        },
      }),
    );
    expect(hard.ok).toBe(true);
    if (hard.ok) {
      expect(Math.max(...hard.params.levels.map((level) => level.objects))).toBe(
        DUAL_TARGET_MAX_OBJECTS,
      );
    }
  });

  it("rejects 16 objects instead of clamping them to 14", () => {
    const resolved = resolveDualTargetRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: {
          levels: [{ objects: 16, duration_ms: 12_000, speed: 0.28 }],
          highlight_ms: 1_400,
        },
      }),
    );
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) {
      expect(resolved.error).toContain("14");
      expect(resolved.error).not.toContain("ramené");
    }
    expect(canLaunchDualTarget(sampleSnapshot(), "invalid")).toBe(false);
  });

  it("does not turn a corrupt snapshot into Medium", () => {
    const resolved = resolveDualTargetRuntime(
      sampleSnapshot({ slug: "digit-memory" }),
    );
    expect(resolved.ok).toBe(false);
    expect(canLaunchDualTarget(null, "invalid")).toBe(false);
  });
});
