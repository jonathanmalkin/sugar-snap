import { createGameState, createSeededRng, findValidMoves } from './board';
import { executeSwap } from './resolver';
import type { Cell, GameState, LevelDef, SpecialType, ValidMove } from './types';

export interface BoardMetrics {
  jelly: number;
  frosting: number;
  lockLayers: number;
  chocolate: number;
  licorice: number;
  donutDepth: number;
}

export function measureBoard(grid: Cell[][]): BoardMetrics {
  let jelly = 0;
  let frosting = 0;
  let lockLayers = 0;
  let chocolate = 0;
  let licorice = 0;
  let donutDepth = 0;
  for (const row of grid) {
    for (const cell of row) {
      if (!cell.playable) continue;
      jelly += cell.jelly;
      frosting += cell.frosting;
      if (cell.locked) lockLayers += cell.lockLayers ?? 1;
      if (cell.chocolate) chocolate += 1;
      if (cell.candy?.licorice) licorice += 1;
      if (cell.candy?.ingredient) donutDepth += cell.row;
    }
  }
  return { jelly, frosting, lockLayers, chocolate, licorice, donutDepth };
}

function isStriped(s: SpecialType): boolean {
  return s === 'striped-h' || s === 'striped-v';
}

function countSpecials(grid: Cell[][]): { striped: number; wrapped: number; bomb: number; seeker: number; adjacentSpecialPairs: number; minSpecialDist: number } {
  const specials: Array<{ r: number; c: number; s: SpecialType }> = [];
  let striped = 0;
  let wrapped = 0;
  let bomb = 0;
  let seeker = 0;
  for (const row of grid) {
    for (const cell of row) {
      const c = cell.candy;
      if (!c || c.ingredient || c.licorice || c.special === 'none') continue;
      specials.push({ r: cell.row, c: cell.col, s: c.special });
      if (isStriped(c.special)) striped++;
      else if (c.special === 'wrapped') wrapped++;
      else if (c.special === 'color-bomb') bomb++;
      else if (c.special === 'seeker') seeker++;
    }
  }
  let adjacentSpecialPairs = 0;
  let minSpecialDist = 99;
  for (let i = 0; i < specials.length; i++) {
    for (let j = i + 1; j < specials.length; j++) {
      const d = Math.abs(specials[i].r - specials[j].r) + Math.abs(specials[i].c - specials[j].c);
      if (d === 1) adjacentSpecialPairs++;
      if (d < minSpecialDist) minSpecialDist = d;
    }
  }
  return { striped, wrapped, bomb, seeker, adjacentSpecialPairs, minSpecialDist };
}

function lockedColorAlignment(grid: Cell[][]): number {
  let aligned = 0;
  const rows = grid.length;
  const cols = rows ? grid[0].length : 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = grid[r][c];
      if (!cell.playable || !cell.locked || !cell.candy || cell.candy.color === 'none') continue;
      const col = cell.candy.color;
      // Count same-color neighbors orthogonally adjacent (1 step from unlocking Ice!)
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const n = grid[r + dr]?.[c + dc];
        if (n?.playable && n.candy?.color === col) aligned += (cell.lockLayers ?? 1) === 1 ? 2 : 1;
      }
    }
  }
  return aligned;
}

function scoreOutcome(before: GameState, after: GameState, move: ValidMove): number {
  if (after.status === 'won' || after.status === 'sugar-crush') return 1_000_000;
  const mb = measureBoard(before.grid);
  const ma = measureBoard(after.grid);

  let score = 0;

  // Objective progress deltas
  let comboPending = false;
  let jellyPending = false;
  let ingPending = false;
  let licPending = false;

  for (let i = 0; i < after.objectives.length; i++) {
    const ob = before.objectives[i];
    const oa = after.objectives[i];
    if (!ob || !oa) continue;
    const delta = oa.current - ob.current;
    if (oa.kind === 'combo') {
      if (!oa.completed) comboPending = true;
      score += delta * 60_000;
    } else if (oa.kind === 'ingredients') {
      if (!oa.completed) ingPending = true;
      score += delta * 45_000;
    } else if (oa.kind === 'jelly') {
      if (!oa.completed) jellyPending = true;
      score += delta * 4_000;
    } else if (oa.kind === 'order') {
      if (oa.licorice && !oa.completed) licPending = true;
      score += delta * (oa.licorice ? 3_500 : 450);
    } else if (oa.kind === 'score') {
      score += delta * 0.5;
    }
  }

  // Board clearing progress
  score += (mb.frosting - ma.frosting) * 1_600;
  score += (mb.lockLayers - ma.lockLayers) * 2_400;
  score += (mb.chocolate - ma.chocolate) * 1_800;
  score += (mb.licorice - ma.licorice) * (licPending ? 2_800 : 1_200);
  if (jellyPending) score += (mb.jelly - ma.jelly) * 1_500;
  if (ingPending) score += (ma.donutDepth - mb.donutDepth) * 2_200;

  // 2-step setup awareness: reward moving matching colors adjacent to locked cells
  if (ma.lockLayers > 0) {
    score += (lockedColorAlignment(after.grid) - lockedColorAlignment(before.grid)) * 280;
  }

  // Special creation & combo setup heuristics
  const sb = countSpecials(before.grid);
  const sa = countSpecials(after.grid);
  const comboDelta = after.objectives.reduce((sum, oa, idx) => {
    const ob = before.objectives[idx];
    return oa.kind === 'combo' && ob ? sum + (oa.current - ob.current) : sum;
  }, 0);
  const comboWeight = comboPending ? 4.5 : 1;
  score += (sa.bomb - sb.bomb) * 2_800 * comboWeight;
  score += (sa.wrapped - sb.wrapped) * 2_000 * comboWeight;
  score += (sa.striped - sb.striped) * 1_400 * comboWeight;
  score += (sa.seeker - sb.seeker) * 1_500 * comboWeight;

  if (comboPending && comboDelta === 0) {
    // Do not waste existing specials in plain matches when a combo goal still needs them!
    if (sa.bomb < sb.bomb) score -= 18_000;
    if (sa.wrapped < sb.wrapped) score -= 14_000;
    if (sa.striped < sb.striped && sb.striped <= 2) score -= 8_000;
    if (sa.seeker < sb.seeker && sb.seeker <= 2) score -= 8_000;
    // Reward bringing two specials adjacent or closer so the next turn executes the combo!
    score += (sa.adjacentSpecialPairs - sb.adjacentSpecialPairs) * 14_000;
    if (sa.minSpecialDist < sb.minSpecialDist) score += (sb.minSpecialDist - sa.minSpecialDist) * 2_200;
  }

  // Small tie-breaker favoring lower-row clears (more cascade potential) and score gained
  score += (after.score - before.score) * 0.08 + (move.from.row + move.to.row) * 12;
  return score;
}

export interface SolveReport {
  won: boolean;
  movesUsed: number;
  shuffles: number;
  blockerRegressions: string[];
  finalStatus: GameState['status'];
  remainingObjectives: string[];
}

/**
 * Plays a level using a 1-ply lookahead heuristic solver and verifies:
 *  - Whether the level is solved within `maxMoves`
 *  - Zero blocker / lock / frosting / chocolate / jelly regressions across every move & shuffle
 *  - Zero unrecoverable deadlocks
 */
export function solveLevel(
  level: LevelDef,
  opts: { seed?: number; maxMoves?: number; unlimitedMoves?: boolean } = {},
): SolveReport {
  const seed = opts.seed ?? 1337;
  const rng = createSeededRng(seed);
  const effectiveLevel: LevelDef = opts.unlimitedMoves
    ? { ...level, mode: 'zen', zenStage: level.zenStage ?? level.id, moves: 999 }
    : level;

  let state = createGameState(effectiveLevel, rng);
  const maxMoves = opts.maxMoves ?? (effectiveLevel.mode === 'zen' ? 160 : effectiveLevel.moves);
  let movesUsed = 0;
  let shuffles = 0;
  const blockerRegressions: string[] = [];

  for (let turn = 0; turn < maxMoves && state.status === 'playing'; turn++) {
    const validMoves = findValidMoves(state.grid);
    if (validMoves.length === 0) {
      blockerRegressions.push(`Turn ${turn}: 0 valid moves while playing`);
      break;
    }

    // Evaluate all valid moves (capped at 28 highest-priority moves for speed) with deterministic probe RNG.
    const candidates = validMoves.slice(0, 28);
    let bestMove = candidates[0];
    let bestScore = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const m = candidates[i];
      const probe = executeSwap(state, m.from, m.to, { rng: createSeededRng(seed + turn * 97 + i * 13) });
      if (!probe.valid) continue;
      const sc = scoreOutcome(state, probe.state, m);
      if (sc > bestScore) {
        bestScore = sc;
        bestMove = m;
      }
    }

    const beforeMetrics = measureBoard(state.grid);
    const res = executeSwap(state, bestMove.from, bestMove.to, { rng });
    if (!res.valid) {
      blockerRegressions.push(`Turn ${turn}: chosen validMove rejected`);
      break;
    }
    movesUsed++;
    if (res.didShuffle) shuffles++;

    const afterMetrics = measureBoard(res.state.grid);
    if (afterMetrics.jelly > beforeMetrics.jelly) {
      blockerRegressions.push(`Turn ${turn}: jelly increased ${beforeMetrics.jelly} -> ${afterMetrics.jelly}`);
    }
    if (afterMetrics.frosting > beforeMetrics.frosting) {
      blockerRegressions.push(`Turn ${turn}: frosting increased ${beforeMetrics.frosting} -> ${afterMetrics.frosting}`);
    }
    if (afterMetrics.lockLayers > beforeMetrics.lockLayers) {
      blockerRegressions.push(`Turn ${turn}: lockLayers increased ${beforeMetrics.lockLayers} -> ${afterMetrics.lockLayers}`);
    }
    if (afterMetrics.chocolate > beforeMetrics.chocolate) {
      blockerRegressions.push(`Turn ${turn}: chocolate increased ${beforeMetrics.chocolate} -> ${afterMetrics.chocolate}`);
    }
    if (afterMetrics.licorice > beforeMetrics.licorice) {
      blockerRegressions.push(`Turn ${turn}: licorice increased ${beforeMetrics.licorice} -> ${afterMetrics.licorice}`);
    }

    state = res.state;
  }

  const won = state.status === 'won' || state.status === 'sugar-crush';
  const remainingObjectives = state.objectives
    .filter((o) => !o.completed)
    .map((o) => `${o.label} (${o.current}/${o.target})`);

  return {
    won,
    movesUsed,
    shuffles,
    blockerRegressions,
    finalStatus: state.status,
    remainingObjectives,
  };
}

export interface CalibrationResult {
  levelId: number;
  trials: number;
  wins: number;
  winRate: number;
  medianMoves: number | null;
  regressions: number;
}

/**
 * Runs `trials` seeded games at the level's ACTUAL Saga move budget to measure
 * real difficulty and enforce target win-rate bands in CI.
 */
export function calibrateLevel(level: LevelDef, trials = 16, baseSeed = 2000): CalibrationResult {
  let wins = 0;
  let regressions = 0;
  const winMoves: number[] = [];
  for (let t = 0; t < trials; t++) {
    const r = solveLevel(level, { seed: baseSeed + level.id * 97 + t * 41 });
    regressions += r.blockerRegressions.length;
    if (r.won) {
      wins++;
      winMoves.push(r.movesUsed);
    }
  }
  winMoves.sort((a, b) => a - b);
  return {
    levelId: level.id,
    trials,
    wins,
    winRate: trials > 0 ? wins / trials : 0,
    medianMoves: winMoves.length ? winMoves[Math.floor(winMoves.length / 2)] : null,
    regressions,
  };
}
