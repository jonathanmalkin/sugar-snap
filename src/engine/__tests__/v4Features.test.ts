import { describe, expect, it } from 'vitest';
import { createGameState, createSeededRng, createStateFromGrid } from '../board';
import { executeSwap } from '../resolver';
import type { Cell, LevelDef } from '../types';
import { LEVELS } from '../../levels/levels';
import { getZenStageLevel, ZEN_TIERS } from '../../levels/zen';
import {
  evaluateGuess,
  formatShareGrid,
  getCarriedLetters,
  getDailyWord,
  getKeyboardStates,
  checkWordleGuess,
  getWordCategory,
  getWordClue,
  getWordDefinition,
  getWordDifficulty,
  isValidWordleGuess,
  pickUnlimitedWord,
} from '../../wordle/wordleEngine';
import { LEGACY_DAILY, WORDLE_ANSWERS, WORDLE_REJECTED, WORDLE_TIERS } from '../../wordle/words';

function makeGrid(rows: string[]): Cell[][] {
  let id = 1;
  const colorMap: Record<string, 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple'> = {
    r: 'red',
    o: 'orange',
    y: 'yellow',
    g: 'green',
    b: 'blue',
    p: 'purple',
  };
  return rows.map((line, r) =>
    line.split('').map((ch, c) => ({
      row: r,
      col: c,
      playable: ch !== '#',
      jelly: 0,
      frosting: 0,
      locked: false,
      chocolate: false,
      isExit: false,
      candy: ch === '#' ? null : { id: id++, color: colorMap[ch] ?? 'red', special: 'none' as const },
    })),
  );
}

describe('Immediate Sugar Snap on Win', () => {
  it('stops trailing cascades and transitions directly to sugar-crush as soon as the final objective is met', () => {
    const level: LevelDef = {
      id: 901,
      chapterId: 1,
      name: 'Instant Win Test',
      subtitle: 'test',
      rows: 4,
      cols: 4,
      colors: ['red', 'blue', 'green', 'yellow'],
      moves: 10,
      starThresholds: [100, 500, 1000],
      objectives: [{ id: 'jelly', kind: 'jelly', label: 'Jelly', target: 1 }],
      layout: ['....', '....', '....', '....'],
    };
    // Swapping (3,2) and (3,3) completes a 3-red match at (3,0..2) that clears the sole jelly at (3,0),
    // while row 2 above has 3 greens waiting to drop/cascade if we didn't stop on win.
    const grid = makeGrid([
      'bygb',
      'ygby',
      'gggb',
      'rrbr',
    ]);
    grid[3][0].jelly = 1;
    const state = createStateFromGrid(level, grid);
    const res = executeSwap(state, { row: 3, col: 2 }, { row: 3, col: 3 }, { rng: createSeededRng(7) });
    expect(res.valid).toBe(true);
    expect(res.state.status).toBe('sugar-crush');
    // Only the swap and the single winning clear phase should have emitted — zero trailing gravity/cascades!
    expect(res.phases.map((p) => p.kind)).toEqual(['swap', 'clear']);
  });
});

describe('Conveyor Belts', () => {
  it('advances candies 1 step along the belt loop after a non-winning turn and preserves all candy IDs', () => {
    const level: LevelDef = {
      id: 902,
      chapterId: 11,
      name: 'Belt Test',
      subtitle: 'test',
      rows: 4,
      cols: 5,
      colors: ['red', 'orange', 'yellow', 'green', 'blue'],
      moves: 15,
      starThresholds: [1000, 3000, 6000],
      objectives: [{ id: 'score', kind: 'score', label: 'Score', target: 50000 }],
      layout: ['.....', '.....', '.....', '.....'],
      conveyors: [
        {
          path: [
            { row: 3, col: 0 },
            { row: 3, col: 1 },
            { row: 3, col: 2 },
            { row: 3, col: 3 },
            { row: 3, col: 4 },
          ],
        },
      ],
    };
    // Row 0 swap makes a red match; row 3 is a right-moving conveyor belt whose candies should all shift +1 col (wrapping col 4 -> col 0).
    const grid = makeGrid([
      'rrbrg',
      'ygoby',
      'obgyo',
      'gybpo',
    ]);
    const state = createStateFromGrid(level, grid);
    const beforeBeltIds = [0, 1, 2, 3, 4].map((c) => state.grid[3][c].candy!.id);

    const res = executeSwap(state, { row: 0, col: 2 }, { row: 0, col: 3 }, { rng: createSeededRng(42) });
    expect(res.valid).toBe(true);
    const conveyorPhase = res.phases.find((p) => p.kind === 'conveyor');
    expect(conveyorPhase).toBeDefined();

    // Check positions right after the conveyor phase!
    const afterBeltIds = [0, 1, 2, 3, 4].map((c) => conveyorPhase!.gridAfter[3][c].candy!.id);
    expect(afterBeltIds).toEqual([beforeBeltIds[4], beforeBeltIds[0], beforeBeltIds[1], beforeBeltIds[2], beforeBeltIds[3]]);
  });

  it('Chapter 11 levels 51-55 are all 10x10 Mega Boards with valid conveyor paths', () => {
    const megaLevels = LEVELS.filter((l) => l.id >= 51 && l.id <= 55);
    expect(megaLevels).toHaveLength(5);
    for (const lvl of megaLevels) {
      expect(lvl.rows).toBe(10);
      expect(lvl.cols).toBe(10);
      expect(lvl.conveyors?.length).toBeGreaterThan(0);
      const state = createGameState(lvl, createSeededRng(100 + lvl.id));
      let stamped = 0;
      for (const row of state.grid) {
        for (const cell of row) {
          if (cell.conveyorDir) stamped++;
        }
      }
      expect(stamped).toBeGreaterThan(0);
    }
  });

  it('uses zero special+special combo win conditions across all 55 Saga levels and Endless Zen tiers', () => {
    for (const lvl of LEVELS) {
      expect(lvl.objectives.some((o) => o.kind === 'combo')).toBe(false);
    }
    for (const tier of ZEN_TIERS) {
      for (let offset = 0; offset < 25; offset++) {
        const z = getZenStageLevel(tier.startStage + offset);
        expect(z.objectives.some((o) => o.kind === 'combo')).toBe(false);
      }
    }
  });
});

describe('Wordle Engine', () => {
  it('handles duplicate letters with exact official Wordle priority', () => {
    // Answer has one 'e' at index 3; guess 'eerie' has three 'e's (0,1,4) -> only one present, not two!
    expect(evaluateGuess('eerie', 'maker')).toEqual(['present', 'absent', 'present', 'absent', 'absent']);
    // Exact match consumes the letter so a second occurrence in guess is absent, not present.
    expect(evaluateGuess('sassy', 'basil')).toEqual(['absent', 'correct', 'correct', 'absent', 'absent']);
    expect(evaluateGuess('sugar', 'sugar')).toEqual(['correct', 'correct', 'correct', 'correct', 'correct']);
  });

  it('produces identical daily words for the same calendar date and accepts everyday guesses', () => {
    const a = getDailyWord(new Date(2026, 10, 28, 8, 0));
    const b = getDailyWord(new Date(2026, 10, 28, 22, 30));
    expect(a).toEqual(b);
    expect(a.answer).toHaveLength(5);
    expect(isValidWordleGuess(a.answer)).toBe(true);
    expect(isValidWordleGuess('crane')).toBe(true);
    expect(isValidWordleGuess('cakes')).toBe(false); // plural: rejected by rule
    expect(isValidWordleGuess('zzzzz')).toBe(false);
  });

  it('formats shareable emoji grid and keyboard state priority accurately', () => {
    const grid = formatShareGrid(1, ['crane', 'sugar'], 'sugar', true);
    expect(grid).toContain('Sugar Snap Wordle #1 2/6');
    expect(grid).toContain('🟩🟩🟩🟩🟩');
    const kb = getKeyboardStates(['slate', 'sugar'], 'sugar');
    expect(kb.s).toBe('correct');
    expect(kb.l).toBe('absent');
  });

  it('carries proven green letters down to the next row across multiple guesses and hint reveals', () => {
    expect(getCarriedLetters([], 'sugar')).toEqual([null, null, null, null, null]);
    expect(getCarriedLetters(['stare'], 'sugar')).toEqual(['s', null, null, null, null]);
    expect(getCarriedLetters(['stare', 'lunar'], 'sugar')).toEqual(['s', 'u', null, 'a', 'r']);
    expect(getCarriedLetters(['stare'], 'sugar', [2])).toEqual(['s', null, 'g', null, null]);
  });

  it('gives every answer a category, a non-spoiling clue and a real definition', () => {
    expect(WORDLE_ANSWERS.length).toBeGreaterThanOrEqual(1800);
    for (const w of WORDLE_ANSWERS) {
      expect(getWordCategory(w)).not.toBe('Everyday word');
      const clue = getWordClue(w);
      expect(clue.length).toBeGreaterThan(2);
      expect(clue.toLowerCase()).not.toContain(w);
      expect(getWordDefinition(w).split(' ').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('rejects plurals, past tense and blocked words with the rule, and never lists them as answers', () => {
    expect(checkWordleGuess('cakes')).toMatchObject({ ok: false, rule: 'plural' });
    expect(checkWordleGuess('women')).toMatchObject({ ok: false, rule: 'plural' });
    expect(checkWordleGuess('baked')).toMatchObject({ ok: false, rule: 'past' });
    expect(checkWordleGuess('began')).toMatchObject({ ok: false, rule: 'past' });
    expect(checkWordleGuess('qwxyz')).toMatchObject({ ok: false, rule: 'unknown', message: 'Not in word list' });
    expect(checkWordleGuess('wiser')).toMatchObject({ ok: false, rule: 'comparative' });
    expect(checkWordleGuess('paler')).toMatchObject({ ok: false, rule: 'comparative' });
    expect(checkWordleGuess('prick')).toEqual({ ok: true });
    expect(WORDLE_ANSWERS).toContain('prick');
    expect(checkWordleGuess('baker')).toEqual({ ok: true });
    expect(checkWordleGuess('chaos')).toEqual({ ok: true });
    expect(checkWordleGuess('breed')).toEqual({ ok: true });
    for (const w of WORDLE_ANSWERS) expect(WORDLE_REJECTED[w]).toBeUndefined();
    for (const w of ['paddy', 'mammy', 'slave', 'fibre', 'wiser']) expect(WORDLE_ANSWERS).not.toContain(w);
  });

  it('splits answers into Easy, Medium and Hard tiers and deals Unlimited words from the chosen tier', () => {
    const all = [...WORDLE_TIERS.easy, ...WORDLE_TIERS.medium, ...WORDLE_TIERS.hard];
    expect(new Set(all).size).toBe(WORDLE_ANSWERS.length);
    for (let i = 0; i < 50; i++) expect(getWordDifficulty(pickUnlimitedWord(undefined, Math.random, 'hard'))).toBe('hard');
  });

  it('keeps already-served Daily words and starts the cleaned deck on Dec 6 without repeats', () => {
    expect(getDailyWord(new Date(2026, 10, 28, 12)).answer).toBe(LEGACY_DAILY[0]);
    expect(getDailyWord(new Date(2026, 11, 5, 12)).answer).toBe(LEGACY_DAILY[7]);
    const seen = new Set<string>();
    for (let d = 6; d < 6 + 400; d++) {
      const w = getDailyWord(new Date(2026, 11, d, 12)).answer;
      expect(WORDLE_ANSWERS).toContain(w);
      expect(LEGACY_DAILY).not.toContain(w);
      expect(seen.has(w)).toBe(false);
      seen.add(w);
    }
  });

  it('marks hint use and colorblind palette in the share grid', () => {
    const cbShare = formatShareGrid(1, ['stare', 'sugar'], 'sugar', true, 2, true);
    expect(cbShare).toContain('· 💡2');
    expect(cbShare).toContain('🟧🟧🟧🟧🟧');
  });
});
