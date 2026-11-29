import { describe, expect, it } from 'vitest';
import { CHAPTERS, LEVELS } from '../../levels';
import { getZenStageLevel, ZEN_TIERS } from '../../levels/zen';
import { calibrateLevel, solveLevel } from '../solver';

/** Minimum real-move-budget solver win rate by Saga tier (human veterans beat the 1-ply bot by ~15-25%). */
function minBudgetWinRateFor(levelId: number): number {
  if (levelId <= 25) return 0.68; // Chapters 1-5: ~70%+
  if (levelId <= 40) return 0.40; // Chapters 6-8 (Veteran): 40%+
  return 0.25; // Chapters 9-10 (Master / Grandmaster): 25%+
}

/** Yield to the Node macrotask queue so Vitest worker RPC heartbeats stay responsive on slower CI runners. */
const yieldTick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('Automated playthrough solver sign-off — Saga (real move budgets)', () => {
  for (const chapter of CHAPTERS) {
    it(`Chapter ${chapter.id} (${chapter.name}, L${chapter.levelIds[0]}–${chapter.levelIds.at(-1)}) hits budget win-rate bands with zero regressions`, async () => {
      const failures: string[] = [];
      for (const id of chapter.levelIds) {
        await yieldTick();
        const lvl = LEVELS[id - 1];
        const cal = calibrateLevel(lvl, 16);
        expect(cal.regressions).toBe(0);
        const minRate = minBudgetWinRateFor(lvl.id);
        if (cal.winRate < minRate) {
          failures.push(
            `Level ${lvl.id} (${lvl.name}, ${lvl.moves} moves): ${Math.round(cal.winRate * 100)}% (${cal.wins}/${cal.trials}) < required ${Math.round(minRate * 100)}%`,
          );
        }
      }
      expect(failures).toEqual([]);
    }, 60_000);
  }
});

describe('Automated playthrough solver sign-off — Endless Zen (5 tiers)', () => {
  for (const tier of ZEN_TIERS) {
    it(`Tier ${tier.index} (${tier.name}, stages ${tier.startStage}–${tier.startStage + 20}) solves 21/21 stages with zero regressions`, async () => {
      const failures: string[] = [];
      for (let offset = 0; offset < 21; offset++) {
        await yieldTick();
        const stage = tier.startStage + offset;
        const lvl = getZenStageLevel(stage);
        let solved = false;
        let lastUnmet = '';
        for (let attempt = 0; attempt < 3 && !solved; attempt++) {
          const report = solveLevel(lvl, {
            seed: 9000 + stage * 17 + attempt * 503,
            maxMoves: 280,
          });
          expect(report.blockerRegressions).toEqual([]);
          if (report.won) solved = true;
          else lastUnmet = report.remainingObjectives.join(', ');
        }
        if (!solved) failures.push(`Zen Stage ${stage} (${tier.name} / ${lvl.name}): unmet=[${lastUnmet}]`);
      }
      expect(failures).toEqual([]);
    }, 60_000);
  }
});
