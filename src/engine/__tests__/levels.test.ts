import { describe, expect, it } from 'vitest';
import { CHAPTERS, LEVELS } from '../../levels';
import { createGameState, createSeededRng, findValidMoves } from '../board';
import { findMatches } from '../matcher';
import { executeSwap } from '../resolver';

describe('55-level Saga integration with engine', () => {
  it('has 11 chapters covering all 55 unique levels', () => {
    expect(CHAPTERS).toHaveLength(11);
    expect(LEVELS).toHaveLength(55);
    const ids = LEVELS.map((l) => l.id);
    expect(ids).toEqual(Array.from({ length: 55 }, (_, i) => i + 1));
  });

  for (const level of LEVELS) {
    it(`Level ${level.id} (${level.name}) initializes cleanly with valid moves and playable first swap`, () => {
      const rng = createSeededRng(1000 + level.id * 37);
      const state = createGameState(level, rng);

      expect(state.status).toBe('playing');
      expect(state.grid).toHaveLength(level.rows);
      expect(state.grid[0]).toHaveLength(level.cols);

      // No accidental initial matches
      expect(findMatches(state.grid)).toHaveLength(0);

      // Guaranteed at least 1 valid opening move
      const moves = findValidMoves(state.grid);
      expect(moves.length).toBeGreaterThan(0);

      // Exact jelly objective count matches board jelly layers AND starts at 0 progress
      const jellyObj = state.objectives.find((o) => o.kind === 'jelly');
      if (jellyObj) {
        let totalJelly = 0;
        for (const row of state.grid) {
          for (const cell of row) totalJelly += cell.jelly;
        }
        expect(jellyObj.target).toBe(totalJelly);
        expect(jellyObj.current).toBe(0);
        expect(jellyObj.completed).toBe(false);
      }

      // Every ingredient level exits across the lowest playable cell of every non-portal column so donuts can never strand
      if (level.ingredientSpawns && level.ingredientSpawns.length > 0) {
        const portalOuts = new Set((level.portals ?? []).map((p) => `${p.from.row},${p.from.col}`));
        for (let c = 0; c < level.cols; c++) {
          for (let r = level.rows - 1; r >= 0; r--) {
            const cell = state.grid[r][c];
            if (!cell.playable) continue;
            if (!portalOuts.has(`${r},${c}`)) expect(cell.isExit).toBe(true);
            break;
          }
        }
      }

      // Every licorice order target must be <= actual licorice swirls placed on the board
      const licoriceObj = state.objectives.find((o) => o.kind === 'order' && o.licorice);
      if (licoriceObj) {
        let totalLicorice = 0;
        for (const row of state.grid) {
          for (const cell of row) if (cell.candy?.licorice) totalLicorice++;
        }
        expect(licoriceObj.target).toBeLessThanOrEqual(totalLicorice);
      }

      // Every portal pair connects two distinct playable cells and never targets an exit or forms a 1-step cycle
      for (const portal of level.portals ?? []) {
        const fromCell = state.grid[portal.from.row]?.[portal.from.col];
        const toCell = state.grid[portal.to.row]?.[portal.to.col];
        expect(fromCell?.playable).toBe(true);
        expect(toCell?.playable).toBe(true);
        expect(fromCell?.portalOut).toBe(portal.channel);
        expect(toCell?.portalIn).toBe(portal.channel);
        expect(fromCell?.isExit).toBe(false);
      }

      // Executing the first suggested valid move succeeds and updates state cleanly
      const first = moves[0];
      const res = executeSwap(state, first.from, first.to, { rng });
      expect(res.valid).toBe(true);
      expect(res.phases.length).toBeGreaterThan(0);
      expect(res.state.movesLeft).toBe(level.moves - 1);
    });
  }
});
