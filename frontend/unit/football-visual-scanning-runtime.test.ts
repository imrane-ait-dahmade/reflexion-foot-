import { describe, expect, it } from "vitest";
import type { SessionExerciseConfigurationResponse } from "@/lib/api/types";
import {
  SCANNING_LIMIT_MS,
  SCANNING_SEQUENCES,
  correctPlayer,
} from "@/lib/tests/football-visual-scanning/answers";
import {
  mapFootballVisualScanningParameters,
  resolveFootballVisualScanningRuntime,
  FOOTBALL_VISUAL_SCANNING_LEGACY_RUNTIME_PARAMS,
  FOOTBALL_VISUAL_SCANNING_SUPPORTED_SCHEMA_VERSION,
} from "@/lib/tests/football-visual-scanning/runtime-config";
import { VISUAL_TRACKING_CONFIG } from "@/lib/tests/visual-tracking/config";
import { VISUAL_MEMORY_CONFIG } from "@/lib/tests/visual-memory/config";
import { REACTION_TIME_CONFIG } from "@/lib/tests/reaction-time/config";
import { PERIPHERAL_VISION_CONFIG } from "@/lib/tests/peripheral-vision/config";

function sampleSnapshot(
  overrides: Partial<SessionExerciseConfigurationResponse> = {},
): SessionExerciseConfigurationResponse {
  return {
    slug: "football-visual-scanning",
    schema_version: FOOTBALL_VISUAL_SCANNING_SUPPORTED_SCHEMA_VERSION,
    exercise_version: "1.0.0",
    scoring_version: "1.0.0",
    difficulty: "medium",
    parameters: {
      time_limit_ms: 12_000,
    },
    configuration_hash: "hash-medium",
    resolved_at: "2026-12-05T12:00:00+00:00",
    ...overrides,
  };
}

describe("resolveFootballVisualScanningRuntime", () => {
  it("injects Easy snapshot parameters", () => {
    const resolved = resolveFootballVisualScanningRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: { time_limit_ms: 16_000 },
        configuration_hash: "hash-easy",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.difficulty).toBe("easy");
    expect(resolved.params).toEqual({ timeLimitMs: 16_000 });
  });

  it("injects Medium snapshot parameters", () => {
    const resolved = resolveFootballVisualScanningRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({ timeLimitMs: 12_000 });
  });

  it("injects Hard snapshot parameters", () => {
    const resolved = resolveFootballVisualScanningRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: { time_limit_ms: 8_000 },
        configuration_hash: "hash-hard",
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("snapshot");
    expect(resolved.params).toEqual({ timeLimitMs: 8_000 });
  });

  it("Medium snapshot reproduces exact historical 12 second limit", () => {
    const resolved = resolveFootballVisualScanningRuntime(sampleSnapshot());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params.timeLimitMs).toBe(SCANNING_LIMIT_MS);
    expect(resolved.params.timeLimitMs).toBe(12_000);
    expect(resolved.params).toEqual(
      FOOTBALL_VISUAL_SCANNING_LEGACY_RUNTIME_PARAMS,
    );
  });

  it("null snapshot keeps legacy historical constants", () => {
    const resolved = resolveFootballVisualScanningRuntime(null);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
    expect(resolved.difficulty).toBeNull();
    expect(resolved.params).toEqual(
      FOOTBALL_VISUAL_SCANNING_LEGACY_RUNTIME_PARAMS,
    );
  });

  it("undefined snapshot keeps legacy behavior", () => {
    const resolved = resolveFootballVisualScanningRuntime(undefined);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.source).toBe("legacy");
  });

  it("rejects wrong slug", () => {
    const resolved = resolveFootballVisualScanningRuntime(
      sampleSnapshot({ slug: "peripheral-vision" }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("football-visual-scanning");
  });

  it("rejects unsupported schema version", () => {
    const resolved = resolveFootballVisualScanningRuntime(
      sampleSnapshot({ schema_version: 99 }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error.toLowerCase()).toContain("schéma");
  });

  it("rejects invalid difficulty", () => {
    const resolved = resolveFootballVisualScanningRuntime(
      sampleSnapshot({
        difficulty: "extreme" as SessionExerciseConfigurationResponse["difficulty"],
      }),
    );
    expect(resolved.ok).toBe(false);
  });

  it("rejects missing parameters", () => {
    const resolved = resolveFootballVisualScanningRuntime(
      sampleSnapshot({ parameters: {} }),
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.error).toContain("time_limit_ms");
  });

  it("rejects incorrect types without coercion", () => {
    expect(
      resolveFootballVisualScanningRuntime(
        sampleSnapshot({ parameters: { time_limit_ms: "12000" } }),
      ).ok,
    ).toBe(false);

    expect(
      resolveFootballVisualScanningRuntime(
        sampleSnapshot({ parameters: { time_limit_ms: 12_000.5 } }),
      ).ok,
    ).toBe(false);

    expect(
      resolveFootballVisualScanningRuntime(
        sampleSnapshot({ parameters: { time_limit_ms: true } }),
      ).ok,
    ).toBe(false);
  });

  it("rejects out-of-range values", () => {
    expect(
      resolveFootballVisualScanningRuntime(
        sampleSnapshot({ parameters: { time_limit_ms: 4_000 } }),
      ).ok,
    ).toBe(false);

    expect(
      resolveFootballVisualScanningRuntime(
        sampleSnapshot({ parameters: { time_limit_ms: 40_000 } }),
      ).ok,
    ).toBe(false);
  });

  it("maps snake_case parameters to camelCase explicitly", () => {
    expect(
      mapFootballVisualScanningParameters({ time_limit_ms: 8_000 }),
    ).toEqual({ timeLimitMs: 8_000 });
  });
});

describe("system content remains controlled", () => {
  it("keeps the nine sequences and answer derivation unchanged", () => {
    expect(SCANNING_SEQUENCES).toHaveLength(9);
    expect(SCANNING_LIMIT_MS).toBe(12_000);

    const challenges = SCANNING_SEQUENCES.map((sequence) => sequence.challenge);
    expect(challenges.filter((type) => type === "closest")).toHaveLength(3);
    expect(challenges.filter((type) => type === "defender")).toHaveLength(3);
    expect(challenges.filter((type) => type === "free")).toHaveLength(3);

    for (const sequence of SCANNING_SEQUENCES) {
      expect(correctPlayer(sequence).playerId).toBeTruthy();
    }

    const resolved = resolveFootballVisualScanningRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: {
          time_limit_ms: 8_000,
          sequence_count: 3,
          content_pack: "other.json",
        },
      }),
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.params).toEqual({ timeLimitMs: 8_000 });
    expect(SCANNING_SEQUENCES).toHaveLength(9);
  });

  it("records missed answers at the injected time limit conceptually", () => {
    const easy = resolveFootballVisualScanningRuntime(
      sampleSnapshot({
        difficulty: "easy",
        parameters: { time_limit_ms: 16_000 },
      }),
    );
    const hard = resolveFootballVisualScanningRuntime(
      sampleSnapshot({
        difficulty: "hard",
        parameters: { time_limit_ms: 8_000 },
      }),
    );
    expect(easy.ok && easy.params.timeLimitMs).toBe(16_000);
    expect(hard.ok && hard.params.timeLimitMs).toBe(8_000);
  });
});

describe("other exercises remain unaffected", () => {
  it("does not alter previously injected exercise configs", () => {
    expect(VISUAL_TRACKING_CONFIG.itemCount).toBe(30);
    expect(VISUAL_MEMORY_CONFIG.targetsPerRound).toBe(5);
    expect(REACTION_TIME_CONFIG.attempts).toBe(10);
    expect(PERIPHERAL_VISION_CONFIG.durationMs).toBe(30_000);
    expect(SCANNING_LIMIT_MS).toBe(12_000);
  });
});
