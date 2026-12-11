"use client";

import { useMemo } from "react";
import { Button } from "@/components/ui/Button";
import { CountdownOverlay } from "@/components/tests/shared/CountdownOverlay";
import { ExerciseIntro } from "@/components/tests/shared/ExerciseIntro";
import { StatCard } from "@/components/tests/shared/StatCard";
import { TestInstructions } from "@/components/tests/shared/TestInstructions";
import { TestResults } from "@/components/tests/shared/TestResults";
import { useCountdownStart } from "@/hooks/useCountdownStart";
import { useLeaveGuard } from "@/hooks/useLeaveGuard";
import { useReactionTimeTest } from "@/hooks/useReactionTimeTest";
import { formatMs } from "@/lib/format";
import { SaveResultEffect } from "@/components/sessions/SaveResultEffect";
import type { SessionExerciseConfigurationResponse } from "@/lib/api/types";
import { REACTION_TIME_SCORING } from "@/lib/tests/reaction-time/config";
import {
  resolveReactionTimeRuntime,
  type ReactionTimeRuntimeParams,
} from "@/lib/tests/reaction-time/runtime-config";

type ReactionTimeTestProps = {
  sessionPlayerId?: string;
  stepIndex?: number;
  stepTotal?: number;
  /**
   * Public session snapshot projection.
   * - `null` / omitted → historical legacy constants
   * - present → validated and injected; invalid blocks launch
   */
  configuration?: SessionExerciseConfigurationResponse | null;
};

export function ReactionTimeTest({
  sessionPlayerId,
  stepIndex,
  stepTotal,
  configuration,
}: ReactionTimeTestProps = {}) {
  const resolved = useMemo(
    () => resolveReactionTimeRuntime(configuration),
    [configuration],
  );

  if (!resolved.ok) {
    return (
      <section className="flex flex-col gap-3 rounded-xl border border-danger/40 bg-surface p-5">
        <p className="font-semibold text-danger">Configuration invalide</p>
        <p className="text-sm text-muted">{resolved.error}</p>
        <p className="text-sm text-muted">
          Cet exercice ne peut pas démarrer avec cette configuration. Contacte
          ton entraîneur.
        </p>
      </section>
    );
  }

  return (
    <ReactionTimeTestRuntime
      sessionPlayerId={sessionPlayerId}
      stepIndex={stepIndex}
      stepTotal={stepTotal}
      runtimeParams={resolved.params}
    />
  );
}

type ReactionTimeTestRuntimeProps = {
  sessionPlayerId?: string;
  stepIndex?: number;
  stepTotal?: number;
  runtimeParams: ReactionTimeRuntimeParams;
};

function ReactionTimeTestRuntime({
  sessionPlayerId,
  stepIndex,
  stepTotal,
  runtimeParams,
}: ReactionTimeTestRuntimeProps) {
  const test = useReactionTimeTest(runtimeParams);
  const countdown = useCountdownStart(test.start);
  const isRunning = test.phase === "running";
  const sessionMode = Boolean(sessionPlayerId);
  const { attempts, minDelayMs, maxDelayMs } = runtimeParams;

  useLeaveGuard(isRunning || countdown.isCounting);

  if (test.phase === "finished" && test.result) {
    if (sessionMode && sessionPlayerId) {
      return (
        <SaveResultEffect
          sessionPlayerId={sessionPlayerId}
          testSlug="reaction-time"
          result={test.result}
          metrics={{
            attempts: test.result.attempts,
            falseStarts: test.result.falseStarts,
            worstReactionTime: test.result.worstReactionTime,
            reactionTimes: test.result.reactionTimes,
          }}
        />
      );
    }

    const { result } = test;
    return (
      <TestResults
        title="Résultat — Temps de réaction"
        score={`${result.score} / ${REACTION_TIME_SCORING.maxScore}`}
        onRestart={test.start}
        items={[
          { label: "Essais", value: String(result.attempts) },
          { label: "Faux départs", value: String(result.falseStarts) },
          { label: "Moyenne", value: formatMs(result.averageReactionTime) },
          { label: "Meilleur", value: formatMs(result.bestReactionTime) },
          { label: "Pire", value: formatMs(result.worstReactionTime) },
        ]}
      />
    );
  }

  const waiting = isRunning && test.attemptPhase === "waiting";
  const tooEarly = isRunning && test.attemptPhase === "tooEarly";
  const stimulus = isRunning && test.attemptPhase === "stimulus";

  return (
    <section className="flex flex-col gap-4">
      {!isRunning && !countdown.isCounting && (
        <ExerciseIntro
          slug="reaction-time"
          title="Temps de réaction"
          tip="Ne touche QUE quand le cercle vert apparaît."
          stepIndex={stepIndex}
          stepTotal={stepTotal}
        >
          <TestInstructions
            steps={[
              `Attends « ATTENDS… » (${minDelayMs / 1000}–${maxDelayMs / 1000} s).`,
              "Tape le cercle dès qu'il apparaît.",
              `${attempts} réactions réussies pour finir.`,
            ]}
          />
        </ExerciseIntro>
      )}

      {(isRunning || countdown.isCounting) && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <StatCard
              label="Essai"
              value={`${test.currentAttempt} / ${test.totalAttempts}`}
            />
            <StatCard label="Dernier" value={formatMs(test.lastReactionTime)} />
            <StatCard label="Faux départs" value={test.falseStarts} />
          </div>

          <div className="relative">
            <CountdownOverlay
              count={countdown.count}
              onCancel={sessionMode ? undefined : countdown.cancel}
              allowCancel={!sessionMode}
            />
            <div
              onPointerDown={(event) => {
                if (event.button !== 0 || !isRunning) return;
                event.preventDefault();
                test.pressArea();
              }}
              className={`flex aspect-square w-full touch-manipulation select-none items-center justify-center rounded-xl border sm:aspect-[4/3] ${
                waiting
                  ? "border-danger/50 bg-danger/10"
                  : tooEarly
                    ? "border-danger bg-danger/20"
                    : stimulus
                      ? "border-brand/50 bg-brand-soft"
                      : "border-border bg-surface"
              }`}
            >
              {waiting && (
                <span className="text-3xl font-bold tracking-wide text-danger">
                  ATTENDS…
                </span>
              )}
              {tooEarly && (
                <div className="flex flex-col items-center gap-1 px-4 text-center">
                  <span className="text-3xl font-bold text-danger">
                    Trop tôt !
                  </span>
                  <span className="text-sm text-muted">
                    Attends le cercle avant de toucher.
                  </span>
                </div>
              )}
              {stimulus && (
                <button
                  type="button"
                  aria-label="Cible de réaction"
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.preventDefault();
                    event.stopPropagation();
                    test.pressTarget();
                  }}
                  onClick={(event) => {
                    if (event.detail === 0) test.pressTarget();
                  }}
                  className="size-40 rounded-full bg-brand shadow-[0_0_0_8px_rgb(0_128_96_/_0.25)] sm:size-48"
                />
              )}
            </div>
          </div>
        </>
      )}

      {!isRunning && !countdown.isCounting && (
        <Button onClick={countdown.begin}>
          {sessionMode ? "Démarrer l'exercice" : "Commencer"}
        </Button>
      )}
    </section>
  );
}
