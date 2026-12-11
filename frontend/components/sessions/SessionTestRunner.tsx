"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FootballVisualScanningTest } from "@/components/tests/FootballVisualScanningTest";
import { SequentialVisualSearchTest } from "@/components/tests/SequentialVisualSearchTest";
import { DigitMemoryTest } from "@/components/tests/DigitMemoryTest";
import { DualTargetTrackingTest } from "@/components/tests/DualTargetTrackingTest";
import { PeripheralVisionTest } from "@/components/tests/PeripheralVisionTest";
import { ReactionTimeTest } from "@/components/tests/ReactionTimeTest";
import { VisualMemoryTest } from "@/components/tests/VisualMemoryTest";
import { VisualTrackingTest } from "@/components/tests/VisualTrackingTest";
import type {
  ExerciseConfigurationStatus,
  SessionExerciseConfigurationResponse,
} from "@/lib/api/types";
import type { TestSlug } from "@/lib/db/types";
import { canLaunchDigitMemory } from "@/lib/tests/digit-memory/runtime-config";
import { canLaunchDualTarget } from "@/lib/tests/dual-target-tracking/runtime-config";
import {
  getServerPlayerSession,
  loadPlayerSession,
  subscribePlayerSession,
} from "@/lib/sessions/player-session";
import {
  fetchPlayerProgressV2,
  findProgressExercise,
  invalidConfigurationBlockMessage,
  playerApiErrorMessage,
  resolveRunnerConfiguration,
  resolveRunnerConfigurationStatus,
  sessionExerciseTransportAttrs,
  startExerciseBySlugV2,
} from "@/lib/sessions/player-v2";

type SessionTestRunnerProps = {
  code: string;
  testSlug: TestSlug;
};

export function SessionTestRunner({ code, testSlug }: SessionTestRunnerProps) {
  const router = useRouter();
  const session = useSyncExternalStore(
    subscribePlayerSession,
    loadPlayerSession,
    getServerPlayerSession,
  );
  const stored =
    session &&
    session.code.toUpperCase() === code.toUpperCase() &&
    session.exercises.includes(testSlug)
      ? session
      : null;
  const [step, setStep] = useState<{ index: number; total: number } | null>(
    null,
  );
  const [blocked, setBlocked] = useState<string | null>(null);
  const [ready, setReady] = useState(!stored);
  const [loadError, setLoadError] = useState("");
  // Phase 3.0 transport + Phase 3.1 Visual Tracking injection.
  const [exerciseConfiguration, setExerciseConfiguration] = useState<
    SessionExerciseConfigurationResponse | null
  >(null);
  const [configurationStatus, setConfigurationStatus] =
    useState<ExerciseConfigurationStatus>("absent");
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!stored) return;

    startTransition(async () => {
      try {
        const data = await fetchPlayerProgressV2(stored.code);
        const exercise = findProgressExercise(data, testSlug);
        const configuration = resolveRunnerConfiguration(data, testSlug);
        const status = resolveRunnerConfigurationStatus(data, testSlug);
        setExerciseConfiguration(configuration);
        setConfigurationStatus(status);

        if (
          data.session.status === "completed" ||
          data.session.status === "cancelled"
        ) {
          if (!exercise?.completed) {
            setBlocked(
              "La session est fermée. Tu ne peux plus commencer un nouvel exercice.",
            );
            return;
          }
        }

        if (exercise?.completed) {
          if (data.nextExercise) {
            router.replace(`/play/${code}/${data.nextExercise}`);
          } else {
            router.replace(`/play/${code}?done=1`);
          }
          return;
        }

        if (data.nextExercise && data.nextExercise !== testSlug) {
          router.replace(`/play/${code}/${data.nextExercise}`);
          return;
        }

        // Invalid snapshots render a blocking state; no attempt is created.
        const invalidMessage = invalidConfigurationBlockMessage(testSlug, status);
        if (invalidMessage) {
          setBlocked(invalidMessage);
          return;
        }
        if (
          (testSlug === "digit-memory" &&
            !canLaunchDigitMemory(configuration, status)) ||
          (testSlug === "dual-target-tracking" &&
            !canLaunchDualTarget(configuration, status))
        ) {
          return;
        }

        await startExerciseBySlugV2(stored.code, testSlug);
        setStep({
          index: data.completedCount + 1,
          total: data.totalCount || stored.exercises.length,
        });
        setLoadError("");
      } catch (err) {
        setLoadError(
          playerApiErrorMessage(
            err,
            "Pas de connexion. Vérifie ton réseau puis réessaie.",
          ),
        );
      } finally {
        setReady(true);
      }
    });
  }, [code, router, stored, testSlug]);

  if (!stored) {
    return (
      <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
        <p className="font-semibold">Accès réservé</p>
        <p className="text-sm text-muted">
          Tu dois entrer le code de session donné par ton entraîneur avant de
          faire un exercice.
        </p>
        <Link
          href="/join"
          className="inline-flex min-h-12 items-center justify-center rounded-full bg-brand px-6 font-semibold text-white"
        >
          Entrer le code
        </Link>
      </section>
    );
  }

  if (!ready) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-muted">
        <Loader2 className="size-8 animate-spin text-brand" aria-hidden />
        <p>Chargement de l&apos;exercice…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <section className="flex flex-col gap-3 rounded-xl border border-danger/40 bg-surface p-5">
        <p className="text-danger">{loadError}</p>
        <Button onClick={() => window.location.reload()}>Réessayer</Button>
      </section>
    );
  }

  if (blocked) {
    return (
      <section className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
        <p className="text-danger">{blocked}</p>
        <Link
          href={`/play/${code}`}
          className="inline-flex min-h-12 items-center justify-center rounded-full bg-brand px-6 font-semibold text-white"
        >
          Retour
        </Link>
      </section>
    );
  }

  const common = {
    sessionPlayerId: stored.sessionPlayerId,
    stepIndex: step?.index,
    stepTotal: step?.total,
  };

  const transportAttrs = sessionExerciseTransportAttrs(exerciseConfiguration);

  let exerciseNode: ReactNode;
  switch (testSlug) {
    case "visual-tracking":
      exerciseNode = (
        <VisualTrackingTest
          {...common}
          configuration={exerciseConfiguration}
        />
      );
      break;
    case "visual-memory":
      exerciseNode = (
        <VisualMemoryTest
          {...common}
          configuration={exerciseConfiguration}
        />
      );
      break;
    case "reaction-time":
      exerciseNode = (
        <ReactionTimeTest
          {...common}
          configuration={exerciseConfiguration}
        />
      );
      break;
    case "peripheral-vision":
      exerciseNode = (
        <PeripheralVisionTest
          {...common}
          configuration={exerciseConfiguration}
        />
      );
      break;
    case "football-visual-scanning":
      exerciseNode = (
        <FootballVisualScanningTest
          {...common}
          configuration={exerciseConfiguration}
        />
      );
      break;
    case "sequential-visual-search":
      exerciseNode = (
        <SequentialVisualSearchTest
          {...common}
          sessionId={stored.sessionId}
          configuration={exerciseConfiguration}
        />
      );
      break;
    case "digit-memory":
      exerciseNode = (
        <DigitMemoryTest
          {...common}
          configuration={exerciseConfiguration}
          configurationStatus={configurationStatus}
        />
      );
      break;
    case "dual-target-tracking":
      exerciseNode = (
        <DualTargetTrackingTest
          {...common}
          sessionId={stored.sessionId}
          configuration={exerciseConfiguration}
          configurationStatus={configurationStatus}
        />
      );
      break;
  }

  return <div {...transportAttrs}>{exerciseNode}</div>;
}
