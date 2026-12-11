/**
 * Player session bridge to FastAPI V2.
 * Replaces Next `/api/sessions/join`, `/api/players/.../progress`, `/api/results`.
 * Digit Memory + Dual Target challenges use FastAPI `/player/exercises/*`.
 */

import { isApiError } from "@/lib/api/errors";
import { sessionsService } from "@/lib/api/sessions.service";
import { tokenStore } from "@/lib/api/token-store";
import type {
  CompleteExerciseRequest,
  ExerciseConfigurationStatus,
  PlayerSessionProgressResponse,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import type { TestSlug } from "@/lib/db/types";
import {
  clearPlayerSession,
  savePlayerSession,
  type PlayerSessionState,
} from "@/lib/sessions/player-session";

export type PlayerProgressExerciseView = {
  sessionExerciseId: string;
  testSlug: string;
  name: string;
  completed: boolean;
  displayOrder: number;
  /**
   * Public snapshot projection from the API.
   * `null` means a historical session without a persisted snapshot.
   * Never synthesized as Medium or any other default.
   */
  configuration: SessionExerciseConfigurationResponse | null;
  /** Server classification of the raw snapshot (`absent` = historical session). */
  configurationStatus: ExerciseConfigurationStatus;
};

export type PlayerProgressView = {
  session: {
    id: string;
    code: string;
    title: string;
    status: string;
    endsAt: string | null;
  };
  exercises: PlayerProgressExerciseView[];
  completedCount: number;
  totalCount: number;
  nextExercise: string | null;
  allDone: boolean;
};

/**
 * Preserve the API public projection as-is.
 * Missing / null / undefined stay null; never invent a Medium snapshot.
 */
export function preserveExerciseConfiguration(
  configuration: SessionExerciseConfigurationResponse | null | undefined,
): SessionExerciseConfigurationResponse | null {
  return configuration ?? null;
}

export function findProgressExercise(
  progress: PlayerProgressView,
  testSlug: string,
): PlayerProgressExerciseView | null {
  return progress.exercises.find((ex) => ex.testSlug === testSlug) ?? null;
}

/**
 * Snapshot received by SessionTestRunner for the current slug.
 * Returns null for historical sessions without a persisted snapshot.
 */
export function resolveRunnerConfiguration(
  progress: PlayerProgressView,
  testSlug: string,
): SessionExerciseConfigurationResponse | null {
  return findProgressExercise(progress, testSlug)?.configuration ?? null;
}

/**
 * Keep the server status; older backends omit it, in which case presence of a
 * projection is reported as `valid` and still goes through strict client validation.
 */
export function preserveConfigurationStatus(
  status: ExerciseConfigurationStatus | null | undefined,
  configuration: SessionExerciseConfigurationResponse | null | undefined,
): ExerciseConfigurationStatus {
  if (status === "absent" || status === "valid" || status === "invalid") {
    return status;
  }
  return configuration ? "valid" : "absent";
}

export function resolveRunnerConfigurationStatus(
  progress: PlayerProgressView,
  testSlug: string,
): ExerciseConfigurationStatus {
  return findProgressExercise(progress, testSlug)?.configurationStatus ?? "absent";
}

/** Exercises whose runner renders its own invalid-configuration state. */
const SELF_REPORTING_INVALID_CONFIGURATION = new Set([
  "digit-memory",
  "dual-target-tracking",
]);

export const INVALID_CONFIGURATION_BLOCK_MESSAGE =
  "La configuration de cet exercice est invalide. Il ne peut pas démarrer — contacte ton entraîneur.";

/**
 * Runner-level block for a snapshot the server classifies as invalid.
 * Runners must not fall back to legacy defaults when the projection is
 * `null` or still parses client-side.
 */
export function invalidConfigurationBlockMessage(
  testSlug: string,
  status: ExerciseConfigurationStatus,
): string | null {
  if (status !== "invalid" || SELF_REPORTING_INVALID_CONFIGURATION.has(testSlug)) {
    return null;
  }
  return INVALID_CONFIGURATION_BLOCK_MESSAGE;
}

/** Phase 3.0 DOM transport markers — no exercise injection. */
export function sessionExerciseTransportAttrs(
  configuration: SessionExerciseConfigurationResponse | null,
): {
  "data-exercise-configuration": "null" | "present";
  "data-configuration-hash"?: string;
} {
  return {
    "data-exercise-configuration":
      configuration === null ? "null" : "present",
    ...(configuration?.configuration_hash
      ? { "data-configuration-hash": configuration.configuration_hash }
      : {}),
  };
}

export function mapPlayerProgress(
  progress: PlayerSessionProgressResponse,
  sessionCode: string,
): PlayerProgressView {
  const exercises = [...progress.exercises].sort(
    (a, b) => a.display_order - b.display_order,
  );
  const next = exercises.find((ex) => !ex.completed);
  return {
    session: {
      id: progress.session_id,
      code: sessionCode,
      title: progress.session_title,
      status: progress.session_status,
      endsAt: null,
    },
    exercises: exercises.map((ex) => ({
      sessionExerciseId: ex.session_exercise_id,
      testSlug: ex.slug,
      name: ex.name,
      completed: ex.completed,
      displayOrder: ex.display_order,
      configuration: preserveExerciseConfiguration(ex.configuration),
      configurationStatus: preserveConfigurationStatus(
        ex.configuration_status,
        ex.configuration,
      ),
    })),
    completedCount: progress.completed_count,
    totalCount: exercises.length,
    nextExercise: next?.slug ?? null,
    allDone: progress.remaining_count === 0 || !next,
  };
}

export async function joinPlayerSessionV2(input: {
  sessionCode: string;
  personalCode: string;
}): Promise<PlayerSessionState> {
  const join = await sessionsService.playerJoin({
    session_code: input.sessionCode.trim().toUpperCase(),
    personal_code: input.personalCode.trim(),
  });

  const progress = await sessionsService.playerProgress();
  const view = mapPlayerProgress(progress, input.sessionCode.trim().toUpperCase());
  const state: PlayerSessionState = {
    code: view.session.code,
    sessionId: join.session_id,
    sessionPlayerId: join.session_player_id,
    displayName: view.session.title,
    exercises: view.exercises.map((ex) => ex.testSlug as TestSlug),
  };
  savePlayerSession(state);
  return state;
}

export async function fetchPlayerProgressV2(
  sessionCode: string,
): Promise<PlayerProgressView> {
  if (!tokenStore.getPlayerAccessToken()) {
    throw new Error("Session joueur expirée. Rejoins à nouveau avec ton code.");
  }
  try {
    const progress = await sessionsService.playerProgress();
    return mapPlayerProgress(progress, sessionCode.toUpperCase());
  } catch (err) {
    if (isApiError(err) && err.code === "authentication_error") {
      tokenStore.clearPlayerAccessToken();
      clearPlayerSession();
    }
    throw err;
  }
}

export async function startExerciseBySlugV2(
  sessionCode: string,
  testSlug: string,
): Promise<PlayerProgressView> {
  const progress = await fetchPlayerProgressV2(sessionCode);
  const exercise = progress.exercises.find((ex) => ex.testSlug === testSlug);
  if (!exercise) {
    throw new Error("Exercice non assigné à cette session.");
  }
  if (exercise.completed) {
    return progress;
  }
  const updated = await sessionsService.startExercise(exercise.sessionExerciseId);
  return mapPlayerProgress(updated, sessionCode.toUpperCase());
}

export async function submitExerciseResultV2(input: {
  sessionCode: string;
  testSlug: string;
  score: number;
  accuracy: number;
  responseTimeMs: number;
  resultData?: Record<string, unknown>;
}): Promise<PlayerProgressView> {
  const progress = await fetchPlayerProgressV2(input.sessionCode);
  const exercise = progress.exercises.find((ex) => ex.testSlug === input.testSlug);
  if (!exercise) {
    throw new Error("Exercice non assigné à cette session.");
  }
  if (exercise.completed) {
    return progress;
  }

  // Ensure attempt exists server-side.
  try {
    await sessionsService.startExercise(exercise.sessionExerciseId);
  } catch {
    /* already started is fine */
  }

  const payload: CompleteExerciseRequest = {
    score: input.score,
    accuracy: input.accuracy,
    response_time_ms: Math.max(0, Math.round(input.responseTimeMs)),
    result_data: input.resultData ?? {},
  };
  const updated = await sessionsService.completeExercise(
    exercise.sessionExerciseId,
    payload,
  );
  return mapPlayerProgress(updated, input.sessionCode.toUpperCase());
}

export function playerApiErrorMessage(err: unknown, fallback: string): string {
  if (isApiError(err)) {
    const msg = err.message.toLowerCase();
    if (err.code === "authentication_error" || msg.includes("invalid credentials")) {
      return "Code incorrect ou session inaccessible. Vérifie auprès de ton entraîneur.";
    }
    if (msg.includes("not available") || msg.includes("in_progress")) {
      return "Cette session n'est pas ouverte. Demande à ton entraîneur de l'ouvrir.";
    }
    return err.message || fallback;
  }
  if (err instanceof Error) {
    const lower = err.message.toLowerCase();
    if (lower.includes("failed to fetch") || lower.includes("network")) {
      return "Pas de connexion. Vérifie ton réseau puis réessaie.";
    }
    return err.message || fallback;
  }
  return fallback;
}
