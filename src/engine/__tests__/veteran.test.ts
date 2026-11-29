import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  ZEN_TIERS,
  getZenChapterForStage,
  getZenStageLevel,
  getZenTierForStage,
} from '../../levels';
import {
  createGameState,
  createSeededRng,
  createStateFromGrid,
  findValidMoves,
  parseBoardSpec,
  restoreZenState,
} from '../board';
import { findMatches } from '../matcher';
import { classifyCombo, createResolveContext, executeSwap, finishTurn } from '../resolver';
import type { LevelDef } from '../types';
import {
  createDefaultSave,
  loadSave,
  recordZenStageClear,
  savePlayerData,
  saveZenSession,
  setZenStage,
} from '../../state/storage';

function testLevel(gridSpec: string[], extra: Partial<LevelDef> = {}): LevelDef {
  const grid = parseBoardSpec(gridSpec);
  return {
    id: 99,
    chapterId: 6,
    name: 'Test',
    subtitle: 'Test',
    rows: grid.length,
    cols: grid[0].length,
    colors: ['red', 'orange', 'yellow', 'green', 'blue'],
    moves: 20,
    starThresholds: [100, 200, 300],
    objectives: [{ id: 'score', kind: 'score', label: 'Score', target: 999999 }],
    layout: grid.map((r) => r.map((c) => (c.playable ? '.' : '#')).join('')),
    ...extra,
  };
}

describe('Striped-blocking Licorice Swirls', () => {
  it('stops a horizontal Striped beam dead in its tracks while destroying the swirl itself', () => {
    // Row 0: r  g  rh  y  S  b  p
    // Swapping (0,2) rh with (0,1) g isn't a match; instead trigger via match of red at col 2!
    const spec = [
      'g  y  rh o  S  b  p',
      'o  b  r  g  y  o  g',
      'y  g  r  b  p  y  o',
    ];
    const grid = parseBoardSpec(spec);
    const level = testLevel(spec, {
      objectives: [{ id: 'lic', kind: 'order', licorice: true, label: 'Licorice Swirls', target: 1 }],
    });
    // Swap (0,2) with (0,3)? No, let's put a red at (0,3) and swap (0,3) with (0,2)? Easier: put rh at (1,2) and match r at (0,2),(1,2),(2,2) via swap!
    const spec2 = [
      'g  y  r  o  p  b  y',
      'o  r  rh o  S  b:j p:j',
      'y  g  r  b  p  y  o',
    ];
    // Swap (1,1) r with (1,2) rh -> wait that moves rh to (1,1). Better: match vertically in col 1!
    const spec3 = [
      'g  r  o  y  p  b  y',
      'o  y  rh o  S  b:j p:j',
      'y  r  g  b  p  y  o',
    ];
    // Swap (1,1) y with (1,2) rh -> rh lands at (1,1) creating r-rh-r in col 1 and fires horizontally across row 1!
    const g3 = parseBoardSpec(spec3);
    const l3 = testLevel(spec3, {
      objectives: [{ id: 'lic', kind: 'order', licorice: true, label: 'Licorice Swirls', target: 1 }],
    });
    void grid;
    void level;
    void spec2;
    const state = createStateFromGrid(l3, g3);
    const res = executeSwap(state, { row: 1, col: 2 }, { row: 1, col: 1 }, { rng: createSeededRng(42) });
    expect(res.valid).toBe(true);
    const clearPhase = res.phases.find((p) => p.kind === 'clear')!;
    const laser = clearPhase.events.find((e) => e.type === 'laser');
    expect(laser).toBeDefined();
    if (laser && laser.type === 'laser') {
      // Beam fired right from col 1 -> hit col 2, col 3, col 4 (Licorice Swirl), and STOPPED before cols 5 & 6!
      expect(laser.affected.some((p) => p.row === 1 && p.col === 4)).toBe(true);
      expect(laser.affected.some((p) => p.row === 1 && p.col === 5)).toBe(false);
      expect(laser.affected.some((p) => p.row === 1 && p.col === 6)).toBe(false);
    }
    // The Licorice Swirl at (1,4) was destroyed and counted toward the Licorice order!
    expect(clearPhase.gridAfter[1][4].candy).toBeNull();
    // Jelly behind the licorice at (1,5) and (1,6) was PROTECTED!
    expect(clearPhase.gridAfter[1][5].jelly).toBe(1);
    expect(clearPhase.gridAfter[1][6].jelly).toBe(1);
    expect(res.state.collectedOrders['lic']).toBe(1);
  });

  it('destroys a Licorice Swirl on an adjacent match and allows swapping licorice to form a match', () => {
    const spec = [
      'r  g  o',
      'r  S  y',
      'g  r  b',
    ];
    // Swapping (2,0) g with (2,1) r forms vertical r-r-r in col 0, adjacent to S at (1,1)!
    const grid = parseBoardSpec(spec);
    const level = testLevel(spec, {
      objectives: [{ id: 'lic', kind: 'order', licorice: true, label: 'Licorice Swirls', target: 1 }],
    });
    const state = createStateFromGrid(level, grid);
    const res = executeSwap(state, { row: 2, col: 0 }, { row: 2, col: 1 }, { rng: createSeededRng(7) });
    expect(res.valid).toBe(true);
    expect(res.state.collectedOrders['lic']).toBe(1);

    // Also test swapping a Licorice Swirl directly with a candy to complete a match:
    const specSwap = [
      'g  r  o',
      'r  S  y',
      'b  r  g',
    ];
    // Swapping S at (1,1) with r at (1,0) puts r at (1,1) completing vertical r-r-r in col 1!
    const gSwap = parseBoardSpec(specSwap);
    const sSwap = createStateFromGrid(testLevel(specSwap), gSwap);
    const rSwap = executeSwap(sSwap, { row: 1, col: 1 }, { row: 1, col: 0 }, { rng: createSeededRng(11) });
    expect(rSwap.valid).toBe(true);
  });
});

describe('Teleporter Portals', () => {
  it('warps candies and Donuts across a cutout void from portalOut to portalIn', () => {
    const spec = [
      'I  g  o',
      'r  b  y',
      '#  #  #',
      'g  o  r',
      'b  y  r',
      'o  g  r',
    ];
    const grid = parseBoardSpec(spec);
    // Mark portal: bottom of col 0 (1,0) warps into top of col 2 (3,2)!
    grid[1][0].portalOut = 0;
    grid[3][2].portalIn = 0;
    const level = testLevel(spec, {
      portals: [{ channel: 0, from: { row: 1, col: 0 }, to: { row: 3, col: 2 } }],
    });
    // Swap (3,2) r? No, col 2 already has r,r,r so let's make (3,2) b and swap (3,1) r -> easier: freeSwitch to clear col 2!
    grid[3][2].candy = { id: 100, color: 'yellow', special: 'none' };
    grid[4][2].candy = { id: 101, color: 'red', special: 'none' };
    grid[5][2].candy = { id: 102, color: 'red', special: 'none' };
    grid[3][1].candy = { id: 103, color: 'red', special: 'none' };
    const state = createStateFromGrid(level, grid);
    const originalRedId = grid[1][0].candy!.id;
    const donutId = grid[0][0].candy!.id;
    // Swap (3,1) red with (3,2) yellow -> matches 3 reds in col 2 (rows 3,4,5) -> pulls from portal (1,0) -> donut drops too!
    const res = executeSwap(state, { row: 3, col: 1 }, { row: 3, col: 2 }, { rng: createSeededRng(99) });
    expect(res.valid).toBe(true);
    const gravPhase = res.phases.find((p) => p.kind === 'gravity')!;
    const gravEvent = gravPhase.events.find((e) => e.type === 'gravity');
    expect(gravEvent && gravEvent.type === 'gravity' && gravEvent.moves.some((m) => m.warped)).toBe(true);
    // Both the red candy from (1,0) and the Donut from (0,0) warped across into col 2!
    const col2Ids = [3, 4, 5].map((r) => gravPhase.gridAfter[r][2].candy?.id);
    expect(col2Ids).toContain(originalRedId);
    expect(col2Ids).toContain(donutId);
  });
});

describe('Combo Objectives', () => {
  it('classifies special swaps and completes Combo objectives', () => {
    expect(
      classifyCombo(
        { id: 1, color: 'red', special: 'striped-h' },
        { id: 2, color: 'blue', special: 'wrapped' },
      ),
    ).toBe('striped-wrapped');
    expect(
      classifyCombo(
        { id: 1, color: 'none', special: 'color-bomb' },
        { id: 2, color: 'green', special: 'striped-v' },
      ),
    ).toBe('bomb-striped');

    const spec = [
      'g  y  o  b',
      'o  rh rw y',
      'b  g  p  o',
    ];
    const grid = parseBoardSpec(spec);
    const level = testLevel(spec, {
      objectives: [{ id: 'c1', kind: 'combo', combo: 'striped-wrapped', label: 'Striped + Wrapped', target: 1 }],
    });
    const state = createStateFromGrid(level, grid);
    const res = executeSwap(state, { row: 1, col: 1 }, { row: 1, col: 2 }, { rng: createSeededRng(5) });
    expect(res.valid).toBe(true);
    expect(res.state.collectedCombos['c1']).toBe(1);
    expect(res.state.objectives[0].completed).toBe(true);
  });
});

describe('Endless Zen Tiers & Deterministic Generator', () => {
  it('maps stages cleanly across all 5 tiers and generates valid solvable boards from Stage 1 to 3050', () => {
    expect(ZEN_TIERS).toHaveLength(5);
    expect(getZenTierForStage(1).id).toBe('meadow');
    expect(getZenTierForStage(100).id).toBe('caramel');
    expect(getZenTierForStage(500).id).toBe('licorice');
    expect(getZenTierForStage(1500).id).toBe('chocolatier');
    expect(getZenTierForStage(3000).id).toBe('patisserie');
    expect(getZenChapterForStage(3000).name).toBe('Royal Patisserie');

    const sampleStages = [
      1, 2, 3, 4, 5, 12, 50,
      100, 101, 102, 103, 104, 250,
      500, 501, 502, 503, 504, 999,
      1500, 1501, 1502, 1503, 1504, 2222,
      3000, 3001, 3002, 3003, 3004, 3050, 5000,
    ];

    for (const stage of sampleStages) {
      const level = getZenStageLevel(stage);
      const rng = createSeededRng(7000 + stage);
      const state = createGameState(level, rng);

      expect(level.mode).toBe('zen');
      expect(level.zenStage).toBe(stage);
      expect(level.moves).toBe(999);
      expect(level.objectives.length).toBeGreaterThanOrEqual(2);
      expect(findMatches(state.grid)).toHaveLength(0);
      expect(findValidMoves(state.grid).length).toBeGreaterThan(0);

      const jellyObj = state.objectives.find((o) => o.kind === 'jelly');
      if (jellyObj) {
        let totalJelly = 0;
        for (const row of state.grid) for (const cell of row) totalJelly += cell.jelly;
        expect(jellyObj.target).toBe(totalJelly);
      }

      if (level.ingredientSpawns?.length) {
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

      for (const portal of level.portals ?? []) {
        expect(state.grid[portal.from.row][portal.from.col].playable).toBe(true);
        expect(state.grid[portal.to.row][portal.to.col].playable).toBe(true);
        expect(state.grid[portal.from.row][portal.from.col].isExit).toBe(false);
      }

      // First move keeps moves unlimited!
      const move = findValidMoves(state.grid)[0];
      const res = executeSwap(state, move.from, move.to, { rng });
      expect(res.valid).toBe(true);
      expect(res.state.movesLeft).toBe(999);
    }
  });

  it('marks a Zen stage won (with unlimited moves) once all stage objectives are met', () => {
    const spec = [
      'g  y  o',
      'o  rh rw',
      'b  g  p',
    ];
    const grid = parseBoardSpec(spec);
    const level = testLevel(spec, {
      mode: 'zen',
      zenStage: 500,
      moves: 999,
      objectives: [{ id: 'c1', kind: 'combo', combo: 'striped-wrapped', label: 'Striped + Wrapped', target: 1 }],
    });
    const state = createStateFromGrid(level, grid);
    const res = executeSwap(state, { row: 1, col: 1 }, { row: 1, col: 2 }, { rng: createSeededRng(3) });
    expect(res.valid).toBe(true);
    expect(res.state.status).toBe('won');
    expect(res.state.movesLeft).toBe(999);
  });

  it('never restores cleared locks, frosting, chocolate, licorice, or jelly when a Zen stage auto-shuffles on deadlock', () => {
    const level = getZenStageLevel(3000);
    const rng = createSeededRng(3000);
    const state = createGameState(level, rng);

    // Simulate mid-game progress: clear half the blockers/jelly and weaken locks, then force a deadlock.
    for (const row of state.grid) {
      for (const cell of row) {
        if (!cell.playable) continue;
        if (cell.row < 4) {
          cell.jelly = 0;
          cell.frosting = 0;
          cell.chocolate = false;
          cell.locked = false;
          cell.lockLayers = 0;
          if (cell.candy?.licorice) cell.candy = { id: state.nextCandyId++, color: 'red', special: 'none' };
        } else if (cell.locked && (cell.lockLayers ?? 1) > 1) {
          cell.lockLayers = 1;
        }
      }
    }

    // Force a strict zero-move deadlock using a checkerboard coloring across all swappable regular candies.
    const palette = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const;
    for (const row of state.grid) {
      for (const cell of row) {
        if (cell.playable && cell.frosting === 0 && !cell.chocolate && cell.candy && !cell.candy.ingredient && !cell.candy.licorice) {
          cell.candy.color = palette[(cell.row * 2 + cell.col) % palette.length];
          cell.candy.special = 'none';
        }
      }
    }
    expect(findValidMoves(state.grid)).toHaveLength(0);

    const snapshotBefore = state.grid.map((r) =>
      r.map((c) => ({
        jelly: c.jelly,
        frosting: c.frosting,
        locked: c.locked,
        lockLayers: c.lockLayers ?? 0,
        chocolate: c.chocolate,
        licorice: !!c.candy?.licorice,
      })),
    );

    const result = finishTurn(createResolveContext(state, createSeededRng(42)));
    expect(result.didShuffle).toBe(true);
    expect(findValidMoves(result.state.grid).length).toBeGreaterThan(0);

    // Every single cell must keep its exact blocker/lock/jelly/licorice progress — ZERO resets!
    for (let r = 0; r < result.state.grid.length; r++) {
      for (let c = 0; c < result.state.grid[r].length; c++) {
        const after = result.state.grid[r][c];
        expect({
          jelly: after.jelly,
          frosting: after.frosting,
          locked: after.locked,
          lockLayers: after.lockLayers ?? 0,
          chocolate: after.chocolate,
          licorice: !!after.candy?.licorice,
        }).toEqual(snapshotBefore[r][c]);
      }
    }
  });

  describe('Zen stage & Sugar Skip persistence', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('persists Sugar Skip jumps, stage clears, and 9x9 staged Zen snapshots', () => {
      const data = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => { data.set(k, v); },
      });

      const skipped = setZenStage(createDefaultSave(), 1500);
      expect(skipped.zenStage).toBe(1500);
      expect(skipped.zenState).toBeNull();

      const level = getZenStageLevel(1500);
      const state = createGameState(level, createSeededRng(1500));
      const withSnap = saveZenSession(skipped, {
        stage: 1500,
        grid: state.grid,
        score: 8800,
        maxCascade: 4,
        totalMovesMade: 12,
        nextCandyId: state.nextCandyId,
        collectedOrders: { a: 3 },
        collectedCombos: { c1: 1 },
      });
      savePlayerData(withSnap);

      const reloaded = loadSave();
      expect(reloaded.zenStage).toBe(1500);
      expect(reloaded.zenState?.stage).toBe(1500);
      expect(reloaded.zenState?.collectedCombos).toEqual({ c1: 1 });
      const restored = restoreZenState(level, reloaded.zenState!);
      expect(restored.collectedCombos).toEqual({ c1: 1 });

      const cleared = recordZenStageClear(reloaded, 12400, 6);
      expect(cleared.zenStage).toBe(1501);
      expect(cleared.zenStagesCleared).toBe(1);
      expect(cleared.zenState).toBeNull();
    });
  });
});
