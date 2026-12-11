import { sampleUniqueInts } from "../random";
import { VISUAL_MEMORY_CELL_COUNT, VISUAL_MEMORY_CONFIG } from "./config";

/** Returns the indexes of the cells to memorize for a new round. */
export function createRoundTargets(
  targetsPerRound: number = VISUAL_MEMORY_CONFIG.targetsPerRound,
  cellCount: number = VISUAL_MEMORY_CELL_COUNT,
) {
  return sampleUniqueInts(targetsPerRound, 0, cellCount - 1);
}
