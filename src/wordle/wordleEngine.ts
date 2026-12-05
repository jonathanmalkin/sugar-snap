import { createSeededRng } from '../engine/board';
import { WORDLE_CATEGORIES, WORDLE_CLUES } from './clues';
import {
  LEGACY_DAILY,
  WORDLE_ANSWERS,
  WORDLE_REJECTED,
  WORDLE_TIERS,
  WORDLE_VALID_SET,
  type WordleDifficulty,
} from './words';

export type { WordleDifficulty } from './words';

export type TileState = 'empty' | 'tbd' | 'absent' | 'present' | 'correct';

export const WORD_LENGTH = 5;
export const MAX_GUESSES = 6;

export const KEYBOARD_ROWS: readonly (readonly string[])[] = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['backspace', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'enter'],
] as const;

export const WIN_PRAISE: readonly string[] = [
  'Genius!',
  'Magnificent!',
  'Impressive!',
  'Splendid!',
  'Great!',
  'Phew!',
] as const;

/**
 * Shuffled copy of WORDLE_ANSWERS with a fixed seed so daily words appear in natural, non-alphabetical order.
 * Days 1-8 (Nov 28 to Dec 5, 2026) were served before the word-list cleanup and stay frozen in LEGACY_DAILY;
 * the cleaned deck starts on day 9 and skips those words so none repeat.
 */
const DAILY_DECK: readonly string[] = (() => {
  const legacy = new Set(LEGACY_DAILY);
  const arr = WORDLE_ANSWERS.filter((w) => !legacy.has(w));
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
  if (dayOffset >= 0 && dayOffset < LEGACY_DAILY.length) {
    return { dateKey, dayNumber, answer: LEGACY_DAILY[dayOffset] };
  }
  const deckOffset = dayOffset - LEGACY_DAILY.length;
  const idx = ((deckOffset % DAILY_DECK.length) + DAILY_DECK.length) % DAILY_DECK.length;
  return { dateKey, dayNumber, answer: DAILY_DECK[idx] };
}

export const WORDLE_DIFFICULTIES: readonly WordleDifficulty[] = ['easy', 'medium', 'hard'] as const;

/** Unlimited mode: random word from the chosen difficulty tier (all answers when no tier is given). */
export function pickUnlimitedWord(
  exclude?: string,
  rng: () => number = Math.random,
  difficulty?: WordleDifficulty,
): string {
  const pool = difficulty ? WORDLE_TIERS[difficulty] : WORDLE_ANSWERS;
  for (let i = 0; i < 8; i++) {
    const pick = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
    if (pick !== exclude) return pick;
  }
  return pool[0];
}

export function getWordDifficulty(answer: string): WordleDifficulty | null {
  const w = answer.toLowerCase();
  for (const tier of WORDLE_DIFFICULTIES) if (WORDLE_TIERS[tier].includes(w)) return tier;
  return null;
}

export type GuessCheck = { ok: true } | { ok: false; rule: 'length' | 'unknown' | 'plural' | 'past' | 'comparative' | 'blocked'; message: string };

/** Messages for real words that can never be answers. A rejected guess never uses up a row. */
export const RULE_MESSAGES: Readonly<Record<'plural' | 'past' | 'comparative' | 'blocked', string>> = {
  plural: 'No plurals or -s forms in this game. Guess not counted.',
  past: 'No past-tense words in this game. Guess not counted.',
  comparative: 'No -er or -est comparisons (like wiser) in this game. Guess not counted.',
  blocked: 'That word is not allowed in this game. Guess not counted.',
};

export function checkWordleGuess(word: string): GuessCheck {
  const clean = word.trim().toLowerCase();
  if (clean.length !== WORD_LENGTH) return { ok: false, rule: 'length', message: 'Not enough letters' };
  const rule = WORDLE_REJECTED[clean];
  if (rule) return { ok: false, rule, message: RULE_MESSAGES[rule] };
  if (!WORDLE_VALID_SET.has(clean)) return { ok: false, rule: 'unknown', message: 'Not in word list' };
  return { ok: true };
}

export function isValidWordleGuess(word: string): boolean {
  return checkWordleGuess(word).ok;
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

/** Returns a 5-slot array of letters already proven exact-position green in earlier guesses or revealed via Hint. */
export function getCarriedLetters(
  guesses: readonly string[],
  answer: string,
  revealedIndices: readonly number[] = [],
): (string | null)[] {
  const carried: (string | null)[] = new Array(WORD_LENGTH).fill(null);
  const target = answer.toLowerCase();
  for (const idx of revealedIndices) {
    if (idx >= 0 && idx < WORD_LENGTH && target[idx]) carried[idx] = target[idx];
  }
  for (const guess of guesses) {
    const states = evaluateGuess(guess, target);
    for (let i = 0; i < WORD_LENGTH; i++) {
      if (states[i] === 'correct' && guess[i]) {
        carried[i] = guess[i].toLowerCase();
      }
    }
  }
  return carried;
}

/** Hint 1: broad category, like "Food & drink" or "Action word". */
export function getWordCategory(answer: string): string {
  const entry = WORDLE_CLUES[answer.toLowerCase()];
  return entry ? (WORDLE_CATEGORIES[entry[0]] ?? 'Everyday word') : 'Everyday word';
}

/** Hint 2: short crossword-style clue that never contains the answer. */
export function getWordClue(answer: string): string {
  return WORDLE_CLUES[answer.toLowerCase()]?.[1] ?? 'A common 5-letter word';
}

/** Shown after the round: plain-English everyday meaning. */
export function getWordDefinition(answer: string): string {
  return WORDLE_CLUES[answer.toLowerCase()]?.[2] ?? 'A common 5-letter English word.';
}

/** Short rules shown on screen so players know what never counts. */
export const WORDLE_RULES: readonly string[] = [
  '5-letter words · 6 tries',
  'No plurals (cakes)',
  'No past tense (baked, began)',
  'No comparisons (wiser, paler)',
  'Broken rules don\'t use a try',
] as const;

/** Crossword hint sequence: Category -> Clue -> First letter -> Reveal answer. */
export const HINT_STEPS = ['Category', 'Clue', 'First letter', 'Reveal'] as const;

export function formatShareGrid(
  dayNumber: number | null,
  guesses: readonly string[],
  answer: string,
  won: boolean,
  hintsUsed = 0,
  colorblind = false,
): string {
  const score = won ? `${guesses.length}/${MAX_GUESSES}` : `X/${MAX_GUESSES}`;
  const hintTag = hintsUsed > 0 ? ` · 💡${hintsUsed}` : '';
  const header =
    dayNumber !== null
      ? `Sugar Snap Wordle #${dayNumber} ${score}${hintTag}`
      : `Sugar Snap Wordle ${score}${hintTag}`;
  const exactEmoji = colorblind ? '🟧' : '🟩';
  const presentEmoji = colorblind ? '🟦' : '🟨';
  const rows = guesses.map((g) =>
    evaluateGuess(g, answer)
      .map((s) => (s === 'correct' ? exactEmoji : s === 'present' ? presentEmoji : '⬜'))
      .join(''),
  );
  return `${header}\n\n${rows.join('\n')}`;
}
