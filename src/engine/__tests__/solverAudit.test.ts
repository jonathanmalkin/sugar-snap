import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../levels/levels';
import { getZenStageLevel, ZEN_TIERS } from '../../levels/zen';
import { solveLevel } from '../solver';

describe('Automated playthrough solver sign-off', () => {
  it('solves all 50 Saga levels with zero blocker or lock regressions', () => {
    const failures: string[] = [];
    for (const lvl of LEVELS) {
      let solved = false;
      for (let t = 0; t < 3 && !solved; t++) {
        const report = solveLevel(lvl, {
          seed: 5000 + lvl.id * 71 + t * 19,
          unlimitedMoves: true,
          maxMoves: 220,
        });
        expect(report.blockerRegressions).toEqual([]);
        if (report.won) solved = true;
      }
      if (!solved) failures.push(`Level ${lvl.id} (${lvl.name})`);
    }
    expect(failures).toEqual([]);
  }, 45_000);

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
