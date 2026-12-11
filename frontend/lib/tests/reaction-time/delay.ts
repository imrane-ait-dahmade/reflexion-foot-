import { randomInt } from "../random";
import { REACTION_TIME_CONFIG } from "./config";

export function randomStimulusDelay(
  minDelayMs: number = REACTION_TIME_CONFIG.minDelayMs,
  maxDelayMs: number = REACTION_TIME_CONFIG.maxDelayMs,
) {
  return randomInt(minDelayMs, maxDelayMs);
}
