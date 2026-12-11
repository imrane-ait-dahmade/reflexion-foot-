import { describe, expect, it } from "vitest";
import type {
  PlayerSessionProgressResponse,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import {
  findProgressExercise,
  INVALID_CONFIGURATION_BLOCK_MESSAGE,
  invalidConfigurationBlockMessage,
  mapPlayerProgress,
  preserveExerciseConfiguration,
  resolveRunnerConfiguration,
  sessionExerciseTransportAttrs,
} from "@/lib/sessions/player-v2";
import { resolveReactionTimeRuntime } from "@/lib/tests/reaction-time/runtime-config";

const CLIENT_SIDE_SLUGS = [
  "reaction-time",
  "peripheral-vision",
  "visual-memory",
  "visual-tracking",
  "football-visual-scanning",
  "sequential-visual-search",
] as const;

describe("invalidConfigurationBlockMessage", () => {
  it("blocks every client-side exercise when the server reports invalid", () => {
    for (const slug of CLIENT_SIDE_SLUGS) {
      expect(invalidConfigurationBlockMessage(slug, "invalid")).toBe(
        INVALID_CONFIGURATION_BLOCK_MESSAGE,
      );
    }
  });

  it("does not block absent (legacy) or valid snapshots", () => {
    for (const slug of CLIENT_SIDE_SLUGS) {
      expect(invalidConfigurationBlockMessage(slug, "absent")).toBeNull();
      expect(invalidConfigurationBlockMessage(slug, "valid")).toBeNull();
    }
  });

  it("leaves server-authoritative runners to render their own invalid state", () => {
    expect(invalidConfigurationBlockMessage("digit-memory", "invalid")).toBeNull();
    expect(invalidConfigurationBlockMessage("dual-target-tracking", "invalid")).toBeNull();
  });

  it("covers projections the client resolver would otherwise accept", () => {
    // Partial snapshot → projection null → resolver alone would run legacy Medium.
    expect(resolveReactionTimeRuntime(null).ok).toBe(true);
    // In-range params edited without rehash still parse client-side.
    const edited = resolveReactionTimeRuntime({
      slug: "reaction-time",
      schema_version: 1,
      exercise_version: "1.0.0",
      scoring_version: "reaction-time-1",
      difficulty: "medium",
      parameters: { attempts: 6, min_delay_ms: 900, max_delay_ms: 2_000 },
      configuration_hash: "0".repeat(64),
      resolved_at: "2026-12-11T00:00:00+00:00",
    } as SessionExerciseConfigurationResponse);
    expect(edited.ok).toBe(true);
    // Hence the runner-level block on server status.
    expect(invalidConfigurationBlockMessage("reaction-time", "invalid")).not.toBeNull();
  });
});

const PUBLIC_CONFIGURATION_KEYS = [
  "slug",
  "schema_version",
  "exercise_version",
  "scoring_version",
  "difficulty",
  "parameters",
  "configuration_hash",
  "resolved_at",
] as const;

const FORBIDDEN_CONFIGURATION_KEYS = [
  "system_parameters",
  "hmac_secret",
  "scoring_coefficients",
  "scoring_bands",
  "penalties",
] as const;

function sampleConfiguration(
  overrides: Partial<SessionExerciseConfigurationResponse> = {},
): SessionExerciseConfigurationResponse {
  return {
    slug: "visual-tracking",
    schema_version: 1,
    exercise_version: "1.0.0",
    scoring_version: "1.0.0",
    difficulty: "medium",
    parameters: {
      item_count: 30,
      duration_ms: 30000,
      min_speed: 0.12,
      max_speed: 0.25,
    },
    configuration_hash: "abc123hash",
    resolved_at: "2026-12-04T12:00:00+00:00",
    ...overrides,
  };
}

function sampleProgress(
  exercises: PlayerSessionProgressResponse["exercises"],
): PlayerSessionProgressResponse {
  return {
    session_id: "s1",
    session_title: "Session #2026-001",
    session_status: "in_progress",
    participation_status: "in_progress",
    current_display_order: 1,
    completed_count: exercises.filter((ex) => ex.completed).length,
    remaining_count: exercises.filter((ex) => !ex.completed).length,
    exercises,
  };
}

describe("SessionExerciseConfigurationResponse public projection", () => {
  it("matches the backend public projection fields and omits internals", () => {
    const configuration = sampleConfiguration();
    expect(Object.keys(configuration).sort()).toEqual(
      [...PUBLIC_CONFIGURATION_KEYS].sort(),
    );
    for (const key of FORBIDDEN_CONFIGURATION_KEYS) {
      expect(configuration).not.toHaveProperty(key);
    }
  });
});

describe("preserveExerciseConfiguration", () => {
  it("keeps a valid configuration unchanged", () => {
    const configuration = sampleConfiguration();
    expect(preserveExerciseConfiguration(configuration)).toBe(configuration);
  });

  it("keeps null as null", () => {
    expect(preserveExerciseConfiguration(null)).toBeNull();
  });

  it("maps undefined to null without inventing Medium", () => {
    expect(preserveExerciseConfiguration(undefined)).toBeNull();
  });
});

describe("mapPlayerProgress", () => {
  it("maps FastAPI progress to play hub view", () => {
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 0,
        slug: "visual-tracking",
        name: "Suivi",
        attempt_status: "completed",
        completed: true,
        configuration: null,
      },
      {
        session_exercise_id: "e2",
        cognitive_test_id: "t2",
        display_order: 1,
        slug: "reaction-time",
        name: "Réaction",
        attempt_status: null,
        completed: false,
        configuration: null,
      },
    ]);

    const view = mapPlayerProgress(progress, "ABC123");
    expect(view.session.code).toBe("ABC123");
    expect(view.nextExercise).toBe("reaction-time");
    expect(view.completedCount).toBe(1);
    expect(view.allDone).toBe(false);
  });

  it("preserves a valid configuration without altering its content", () => {
    const configuration = sampleConfiguration({
      difficulty: "hard",
      parameters: { item_count: 40, duration_ms: 25000 },
    });
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 0,
        slug: "visual-tracking",
        name: "Suivi",
        attempt_status: null,
        completed: false,
        configuration,
      },
    ]);

    const view = mapPlayerProgress(progress, "ABC123");
    expect(view.exercises[0]?.configuration).toEqual(configuration);
    expect(view.exercises[0]?.configuration).toBe(configuration);
    expect(view.exercises[0]?.configuration?.difficulty).toBe("hard");
    expect(view.exercises[0]?.configuration?.parameters).toEqual({
      item_count: 40,
      duration_ms: 25000,
    });
  });

  it("keeps a null historical configuration as null", () => {
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 0,
        slug: "visual-tracking",
        name: "Suivi",
        attempt_status: null,
        completed: false,
        configuration: null,
      },
    ]);

    const view = mapPlayerProgress(progress, "ABC123");
    expect(view.exercises[0]?.configuration).toBeNull();
  });

  it("keeps missing configuration as null without synthesizing Medium", () => {
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 0,
        slug: "visual-memory",
        name: "Mémoire",
        attempt_status: null,
        completed: false,
      },
    ]);

    const view = mapPlayerProgress(progress, "ABC123");
    expect(view.exercises[0]?.configuration).toBeNull();
    expect(view.exercises[0]?.configuration).not.toEqual(
      expect.objectContaining({ difficulty: "medium" }),
    );
  });

  it("does not artificially transform an empty parameters object", () => {
    const configuration = sampleConfiguration({ parameters: {} });
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 0,
        slug: "visual-tracking",
        name: "Suivi",
        attempt_status: null,
        completed: false,
        configuration,
      },
    ]);

    const view = mapPlayerProgress(progress, "XYZ999");
    expect(view.exercises[0]?.configuration?.parameters).toEqual({});
    expect(view.exercises[0]?.configuration?.difficulty).toBe("medium");
  });

  it("preserves existing mapped properties while adding configuration", () => {
    const configuration = sampleConfiguration();
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 2,
        slug: "peripheral-vision",
        name: "Vision périphérique",
        attempt_status: "in_progress",
        completed: false,
        configuration,
      },
      {
        session_exercise_id: "e0",
        cognitive_test_id: "t0",
        display_order: 0,
        slug: "visual-tracking",
        name: "Suivi",
        attempt_status: "completed",
        completed: true,
        configuration: null,
      },
    ]);

    const view = mapPlayerProgress(progress, "CODE01");
    expect(view.exercises.map((ex) => ex.displayOrder)).toEqual([0, 2]);
    expect(view.exercises[0]).toMatchObject({
      sessionExerciseId: "e0",
      testSlug: "visual-tracking",
      name: "Suivi",
      completed: true,
      displayOrder: 0,
      configuration: null,
    });
    expect(view.exercises[1]).toMatchObject({
      sessionExerciseId: "e1",
      testSlug: "peripheral-vision",
      name: "Vision périphérique",
      completed: false,
      displayOrder: 2,
      configuration,
    });
    expect(view.nextExercise).toBe("peripheral-vision");
    expect(view.completedCount).toBe(1);
    expect(view.totalCount).toBe(2);
    expect(view.allDone).toBe(false);
  });

  it("does not add confidential or internal fields to the mapped configuration", () => {
    const configuration = sampleConfiguration();
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 0,
        slug: "visual-tracking",
        name: "Suivi",
        attempt_status: null,
        completed: false,
        configuration,
      },
    ]);

    const mapped = mapPlayerProgress(progress, "ABC123").exercises[0]
      ?.configuration;
    expect(mapped).toBeDefined();
    for (const key of FORBIDDEN_CONFIGURATION_KEYS) {
      expect(mapped).not.toHaveProperty(key);
    }
    expect(Object.keys(mapped ?? {}).sort()).toEqual(
      [...PUBLIC_CONFIGURATION_KEYS].sort(),
    );
  });
});

describe("PlayerPlayHub → SessionTestRunner transport helpers", () => {
  it("lets PlayerPlayHub progress carry configuration for the next exercise", () => {
    const configuration = sampleConfiguration({
      slug: "reaction-time",
      difficulty: "easy",
    });
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 0,
        slug: "visual-tracking",
        name: "Suivi",
        attempt_status: "completed",
        completed: true,
        configuration: null,
      },
      {
        session_exercise_id: "e2",
        cognitive_test_id: "t2",
        display_order: 1,
        slug: "reaction-time",
        name: "Réaction",
        attempt_status: null,
        completed: false,
        configuration,
      },
    ]);

    // PlayerPlayHub stores this mapped view, then routes to nextExercise.
    const hubView = mapPlayerProgress(progress, "HUB001");
    expect(hubView.nextExercise).toBe("reaction-time");
    const nextFromHub = findProgressExercise(hubView, hubView.nextExercise!);
    expect(nextFromHub?.configuration).toEqual(configuration);
  });

  it("lets SessionTestRunner receive the same snapshot for the current slug", () => {
    const configuration = sampleConfiguration({
      slug: "visual-tracking",
      difficulty: "hard",
      configuration_hash: "runner-hash-1",
    });
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 0,
        slug: "visual-tracking",
        name: "Suivi",
        attempt_status: null,
        completed: false,
        configuration,
      },
    ]);

    const runnerView = mapPlayerProgress(progress, "RUN001");
    const received = resolveRunnerConfiguration(runnerView, "visual-tracking");
    expect(received).toEqual(configuration);
    expect(sessionExerciseTransportAttrs(received)).toEqual({
      "data-exercise-configuration": "present",
      "data-configuration-hash": "runner-hash-1",
    });
  });

  it("marks historical null snapshots explicitly for SessionTestRunner", () => {
    const progress = sampleProgress([
      {
        session_exercise_id: "e1",
        cognitive_test_id: "t1",
        display_order: 0,
        slug: "digit-memory",
        name: "Digit",
        attempt_status: null,
        completed: false,
        configuration: null,
      },
    ]);
    const runnerView = mapPlayerProgress(progress, "LEGACY1");
    const received = resolveRunnerConfiguration(runnerView, "digit-memory");
    expect(received).toBeNull();
    expect(sessionExerciseTransportAttrs(received)).toEqual({
      "data-exercise-configuration": "null",
    });
  });
});
