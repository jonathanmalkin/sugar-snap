import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../levels/levels';
import { getZenStageLevel, ZEN_TIERS } from '../../levels/zen';
import { calibrateLevel, solveLevel } from '../solver';

/** Minimum real-move-budget solver win rate by Saga tier (human veterans beat the 1-ply bot by ~15-25%). */
function minBudgetWinRateFor(levelId: number): number {
  if (levelId <= 25) return 0.68; // Chapters 1-5: ~70%+
  if (levelId <= 40) return 0.40; // Chapters 6-8 (Veteran): 40%+
  return 0.25; // Chapters 9-10 (Master / Grandmaster): 25%+
}

describe('Automated playthrough solver sign-off', () => {
  it('verifies all 50 Saga levels hit real move-budget win-rate bands with zero blocker regressions', () => {
    const failures: string[] = [];
    for (const lvl of LEVELS) {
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
  }, 90_000);

  it('solves 105 Zen stages (21 per tier across all 5 tiers) with zero blocker or lock regressions', () => {
    const failures: string[] = [];
    for (const tier of ZEN_TIERS) {
      for (let offset = 0; offset < 21; offset++) {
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
    }
    expect(failures).toEqual([]);
  }, 60_000);
});
