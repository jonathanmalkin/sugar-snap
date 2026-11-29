import { createSeededRng } from '../engine/board';
import { WORDLE_ANSWERS, WORDLE_VALID_SET } from './words';

export type TileState = 'empty' | 'tbd' | 'absent' | 'present' | 'correct';

export const WORD_LENGTH = 5;
export const MAX_GUESSES = 6;

export const KEYBOARD_ROWS: readonly (readonly string[])[] = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['enter', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'backspace'],
] as const;

export const WIN_PRAISE: readonly string[] = [
  'Genius!',
  'Magnificent!',
  'Impressive!',
  'Splendid!',
  'Great!',
  'Phew!',
] as const;

/** Shuffled copy of WORDLE_ANSWERS with a fixed seed so daily words appear in natural, non-alphabetical order. */
const DAILY_DECK: readonly string[] = (() => {
  const arr = [...WORDLE_ANSWERS];
  const rng = createSeededRng(0x53554741);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
})();

/** Epoch for Sugar Snap Daily Wordle (#1 = Nov 28, 2026 local date). */
const EPOCH_YEAR = 2026;
const EPOCH_MONTH = 10; // 0-indexed -> November
const EPOCH_DAY = 28;

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailyWord(date: Date = new Date()): { dateKey: string; dayNumber: number; answer: string } {
  const dateKey = getLocalDateKey(date);
  const utcToday = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const utcEpoch = Date.UTC(EPOCH_YEAR, EPOCH_MONTH, EPOCH_DAY);
  const dayOffset = Math.floor((utcToday - utcEpoch) / 86_400_000);
  const dayNumber = Math.max(1, dayOffset + 1);
  const idx = ((dayOffset % DAILY_DECK.length) + DAILY_DECK.length) % DAILY_DECK.length;
  return { dateKey, dayNumber, answer: DAILY_DECK[idx] };
}

export function pickUnlimitedWord(exclude?: string, rng: () => number = Math.random): string {
  for (let i = 0; i < 8; i++) {
    const pick = WORDLE_ANSWERS[Math.min(WORDLE_ANSWERS.length - 1, Math.floor(rng() * WORDLE_ANSWERS.length))];
    if (pick !== exclude) return pick;
  }
  return WORDLE_ANSWERS[0];
}

export function isValidWordleGuess(word: string): boolean {
  const clean = word.trim().toLowerCase();
  return clean.length === WORD_LENGTH && WORDLE_VALID_SET.has(clean);
}

/** Official Wordle duplicate-safe evaluation: green exact pass first, then yellow remaining-count pass. */
export function evaluateGuess(guess: string, answer: string): TileState[] {
  const g = guess.toLowerCase();
  const a = answer.toLowerCase();
  const result: TileState[] = new Array(WORD_LENGTH).fill('absent');
  const remaining: Record<string, number> = {};

  for (let i = 0; i < WORD_LENGTH; i++) {
    if (g[i] === a[i]) {
      result[i] = 'correct';
    } else {
      remaining[a[i]] = (remaining[a[i]] ?? 0) + 1;
    }
  }
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (result[i] === 'correct') continue;
    const ch = g[i];
    if ((remaining[ch] ?? 0) > 0) {
      result[i] = 'present';
      remaining[ch] -= 1;
    }
  }
  return result;
}

const KEY_PRIORITY: Record<TileState, number> = {
  empty: 0,
  tbd: 0,
  absent: 1,
  present: 2,
  correct: 3,
};

export function getKeyboardStates(guesses: readonly string[], answer: string): Record<string, TileState> {
  const map: Record<string, TileState> = {};
  for (const guess of guesses) {
    const states = evaluateGuess(guess, answer);
    for (let i = 0; i < WORD_LENGTH; i++) {
      const ch = guess[i]?.toLowerCase();
      if (!ch) continue;
      const prev = map[ch] ?? 'empty';
      if (KEY_PRIORITY[states[i]] > KEY_PRIORITY[prev]) {
        map[ch] = states[i];
      }
    }
  }
  return map;
}

/** Returns a 5-slot array of letters already proven exact-position green in earlier guesses. */
export function getCarriedLetters(guesses: readonly string[], answer: string): (string | null)[] {
  const carried: (string | null)[] = new Array(WORD_LENGTH).fill(null);
  for (const guess of guesses) {
    const states = evaluateGuess(guess, answer);
    for (let i = 0; i < WORD_LENGTH; i++) {
      if (states[i] === 'correct' && guess[i]) {
        carried[i] = guess[i].toLowerCase();
      }
    }
  }
  return carried;
}

export function formatShareGrid(
  dayNumber: number | null,
  guesses: readonly string[],
  answer: string,
  won: boolean,
): string {
  const score = won ? `${guesses.length}/${MAX_GUESSES}` : `X/${MAX_GUESSES}`;
  const header = dayNumber !== null ? `Sugar Snap Wordle #${dayNumber} ${score}` : `Sugar Snap Wordle ${score}`;
  const rows = guesses.map((g) =>
    evaluateGuess(g, answer)
      .map((s) => (s === 'correct' ? '🟩' : s === 'present' ? '🟨' : '⬜'))
      .join(''),
  );
  return `${header}\n\n${rows.join('\n')}`;
}
