import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { trackEvent } from '../analytics/telemetry';
import { getMusicTrackMeta, type ISoundEngine, type MusicTrackId } from '../audio/soundTypes';
import type { WordleSaveState, WordleStatus } from '../state/storageTypes';
import {
  KEYBOARD_ROWS,
  MAX_GUESSES,
  WIN_PRAISE,
  WORD_LENGTH,
  evaluateGuess,
  getCarriedLetters,
  getDailyWord,
  getKeyboardStates,
  HINT_STEPS,
  WORDLE_DIFFICULTIES,
  WORDLE_RULES,
  checkWordleGuess,
  getWordCategory,
  getWordClue,
  getWordDefinition,
  pickUnlimitedWord,
  type TileState,
  type WordleDifficulty,
} from '../wordle/wordleEngine';
import { CandyIcon } from './CandyIcon';

export interface WordleScreenProps {
  wordleSave: WordleSaveState;
  sound: ISoundEngine;
  musicEnabled: boolean;
  colorblindMode: boolean;
  activeMusicTrack: MusicTrackId;
  onCycleMusicTrack: () => void;
  onExitToMap: () => void;
  onOpenSettings: () => void;
  onSaveWordle: (next: WordleSaveState) => void;
}

type WordleMode = 'daily' | 'unlimited';
type HintLevel = 0 | 1 | 2 | 3 | 4;

const EMPTY_GUESSES: readonly string[] = [];
const EMPTY_STRINGS: readonly string[] = [];
const EMPTY_NUMS: readonly number[] = [];
const EMPTY_DIST: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];

function yesterdayDateKey(date: Date = new Date()): string {
  const prev = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  const y = prev.getFullYear();
  const m = String(prev.getMonth() + 1).padStart(2, '0');
  const d = String(prev.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function WordleScreen({
  wordleSave,
  sound,
  musicEnabled,
  colorblindMode,
  activeMusicTrack,
  onCycleMusicTrack,
  onExitToMap,
  onOpenSettings,
  onSaveWordle,
}: WordleScreenProps): ReactElement {
  const trackMeta = getMusicTrackMeta(activeMusicTrack);
  const daily = useMemo(() => getDailyWord(), []);
  const [mode, setMode] = useState<WordleMode>('daily');

  // Daily state hydrated from localStorage when date matches today.
  const isSameDay = wordleSave.dailyDateKey === daily.dateKey;
  const dailyGuesses = isSameDay ? wordleSave.dailyGuesses : EMPTY_GUESSES;
  const dailyStatus: WordleStatus = isSameDay ? wordleSave.dailyStatus : 'playing';
  const dailyHintLevel = (isSameDay ? (wordleSave.dailyHintLevel ?? 0) : 0) as HintLevel;
  const dailyDartLetters = isSameDay ? (wordleSave.dailyDartLetters ?? EMPTY_STRINGS) : EMPTY_STRINGS;
  const dailyRevealedIndices = isSameDay ? (wordleSave.dailyRevealedIndices ?? EMPTY_NUMS) : EMPTY_NUMS;

  // Unlimited state lives in session memory with instant fresh words.
  const [unlimDifficulty, setUnlimDifficulty] = useState<WordleDifficulty>(
    () => wordleSave.unlimitedDifficulty ?? 'medium',
  );
  const [unlimAnswer, setUnlimAnswer] = useState<string>(() =>
    pickUnlimitedWord(daily.answer, Math.random, wordleSave.unlimitedDifficulty ?? 'medium'),
  );
  const [unlimGuesses, setUnlimGuesses] = useState<string[]>([]);
  const [unlimStatus, setUnlimStatus] = useState<WordleStatus>('playing');
  const [unlimStreak, setUnlimStreak] = useState<number>(0);
  const [unlimHintLevel, setUnlimHintLevel] = useState<HintLevel>(0);
  const [unlimDartLetters, setUnlimDartLetters] = useState<string[]>([]);
  const [unlimRevealedIndices, setUnlimRevealedIndices] = useState<number[]>([]);

  const [rowLetters, setRowLetters] = useState<string[]>(() => new Array(WORD_LENGTH).fill(''));
  const [carriedMask, setCarriedMask] = useState<boolean[]>(() => new Array(WORD_LENGTH).fill(false));
  const [shakeRow, setShakeRow] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const answer = mode === 'daily' ? daily.answer : unlimAnswer;
  const guesses = mode === 'daily' ? dailyGuesses : unlimGuesses;
  const status = mode === 'daily' ? dailyStatus : unlimStatus;
  const hintLevel = mode === 'daily' ? dailyHintLevel : unlimHintLevel;
  const dartLetters = mode === 'daily' ? dailyDartLetters : unlimDartLetters;
  const revealedIndices = mode === 'daily' ? dailyRevealedIndices : unlimRevealedIndices;
  const isFinished = status !== 'playing';

  const carriedKey = useMemo(
    () => getCarriedLetters(guesses, answer, revealedIndices).map((ch) => ch ?? '_').join(''),
    [guesses, answer, revealedIndices],
  );
  const guessesSignature = guesses.join('|');
  const prevRowKeyRef = useRef<string>('');

  // Carry proven green letters (from guesses + Hint Step 3 reveals) onto the active row.
  // When a Step 3 reveal happens mid-row, preserve any letters the user already typed in other slots.
  useEffect(() => {
    const rowIdentity = `${mode}|${answer}|${guessesSignature}|${status}`;
    const isNewRow = prevRowKeyRef.current !== rowIdentity;
    prevRowKeyRef.current = rowIdentity;

    if (status !== 'playing') {
      setRowLetters(new Array(WORD_LENGTH).fill(''));
      setCarriedMask(new Array(WORD_LENGTH).fill(false));
      return;
    }

    const chars = carriedKey.split('');
    if (isNewRow) {
      setRowLetters(chars.map((ch) => (ch === '_' ? '' : ch)));
      setCarriedMask(chars.map((ch) => ch !== '_'));
    } else {
      setRowLetters((prev) => chars.map((ch, i) => (ch !== '_' ? ch : (prev[i] ?? ''))));
      setCarriedMask((prev) => chars.map((ch, i) => (ch !== '_' ? true : (prev[i] ?? false))));
    }
  }, [mode, answer, guessesSignature, status, carriedKey]);

  const showToast = useCallback((msg: string, ms = 1800) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, ms);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const switchMode = useCallback(
    (next: WordleMode) => {
      setMode(next);
      setShakeRow(null);
      setToast(null);
      sound.playSelect();
    },
    [sound],
  );

  const startNextUnlimited = useCallback(() => {
    setUnlimAnswer((prev) => pickUnlimitedWord(prev, Math.random, unlimDifficulty));
    setUnlimGuesses([]);
    setUnlimStatus('playing');
    setUnlimHintLevel(0);
    setUnlimDartLetters([]);
    setUnlimRevealedIndices([]);
    setShakeRow(null);
    setToast(null);
    sound.playSelect();
  }, [sound, unlimDifficulty]);

  /** Unlimited difficulty picker: switching tiers deals a fresh word from that tier. */
  const changeDifficulty = useCallback(
    (next: WordleDifficulty) => {
      if (next === unlimDifficulty) return;
      setUnlimDifficulty(next);
      setUnlimAnswer((prev) => pickUnlimitedWord(prev, Math.random, next));
      setUnlimGuesses([]);
      setUnlimStatus('playing');
      setUnlimHintLevel(0);
      setUnlimDartLetters([]);
      setUnlimRevealedIndices([]);
      setShakeRow(null);
      sound.playSelect();
      showToast(`${next[0].toUpperCase()}${next.slice(1)} word dealt`, 1500);
      trackEvent('wordle_difficulty', { difficulty: next });
      onSaveWordle({ ...wordleSave, unlimitedDifficulty: next });
    },
    [onSaveWordle, showToast, sound, unlimDifficulty, wordleSave],
  );

  const handlePlayUnlimitedFromDaily = useCallback(() => {
    if (unlimStatus !== 'playing') {
      setUnlimAnswer((prev) => pickUnlimitedWord(prev, Math.random, unlimDifficulty));
      setUnlimGuesses([]);
      setUnlimStatus('playing');
      setUnlimHintLevel(0);
      setUnlimDartLetters([]);
      setUnlimRevealedIndices([]);
    }
    switchMode('unlimited');
  }, [switchMode, unlimStatus, unlimDifficulty]);

  const handleResetBoard = useCallback(() => {
    if (mode === 'daily') {
      onSaveWordle({
        ...wordleSave,
        dailyDateKey: daily.dateKey,
        dailyGuesses: [],
        dailyStatus: 'playing',
        dailyHintLevel: 0,
        dailyDartLetters: [],
        dailyRevealedIndices: [],
      });
      setRowLetters(new Array(WORD_LENGTH).fill(''));
      setCarriedMask(new Array(WORD_LENGTH).fill(false));
      setShakeRow(null);
      sound.playSelect();
      showToast('Daily board reset', 1500);
    } else {
      startNextUnlimited();
      showToast('Fresh word dealt!', 1500);
    }
  }, [daily.dateKey, mode, onSaveWordle, showToast, sound, startNextUnlimited, wordleSave]);

  const triggerShake = useCallback((rowIdx: number) => {
    setShakeRow(rowIdx);
    window.setTimeout(() => setShakeRow((cur) => (cur === rowIdx ? null : cur)), 460);
  }, []);

  /**
   * Crossword hint sequence:
   * (1) Category -> (2) Crossword clue -> (3) First letter locked green -> (4) Reveal full answer in the grid.
   */
  const handleUseHint = useCallback(() => {
    if (status !== 'playing' || hintLevel >= 4) return;

    // Step 4: Reveal full answer inside the puzzle boxes and finish the round cleanly without awarding a win.
    if (hintLevel === 3) {
      sound.playBooster();
      showToast(`Answer: ${answer.toUpperCase()}`, 2600);
      trackEvent('wordle_hint', { mode, hint_step: 4 });
      trackEvent('wordle_finish', {
        mode,
        won: false,
        revealed: true,
        guesses: guesses.length,
        hints_used: 4,
      });

      if (mode === 'daily') {
        let played = wordleSave.played;
        let currentStreak = wordleSave.currentStreak;
        let lastCompletedDateKey = wordleSave.lastCompletedDateKey;
        const dist: [number, number, number, number, number, number] = [
          ...(wordleSave.guessDistribution ?? EMPTY_DIST),
        ] as [number, number, number, number, number, number];

        if (lastCompletedDateKey !== daily.dateKey) {
          played += 1;
          currentStreak = 0;
          lastCompletedDateKey = daily.dateKey;
        }

        onSaveWordle({
          ...wordleSave,
          dailyDateKey: daily.dateKey,
          dailyGuesses: [...dailyGuesses],
          dailyStatus: 'revealed',
          dailyHintLevel: 4,
          dailyDartLetters: [...dartLetters],
          dailyRevealedIndices: [...revealedIndices],
          played,
          won: wordleSave.won,
          currentStreak,
          maxStreak: wordleSave.maxStreak,
          lastCompletedDateKey,
          guessDistribution: dist,
        });
      } else {
        setUnlimHintLevel(4);
        setUnlimStatus('revealed');
        setUnlimStreak(0);
      }
      return;
    }

    const nextLevel = (hintLevel + 1) as 1 | 2 | 3;
    const nextDarts = [...dartLetters];
    let nextRevealed = [...revealedIndices];

    if (nextLevel === 1) {
      sound.playBooster();
      showToast(`Category: ${getWordCategory(answer)}`, 2000);
    } else if (nextLevel === 2) {
      sound.playBooster();
      showToast('Clue revealed!', 1600);
    } else if (nextLevel === 3) {
      const firstAlreadyGreen = getCarriedLetters(guesses, answer, revealedIndices)[0] !== null;
      if (!firstAlreadyGreen) nextRevealed = [...revealedIndices, 0];
      sound.playBooster();
      showToast(
        firstAlreadyGreen
          ? `First letter is already green: ${answer[0].toUpperCase()}`
          : `First letter: ${answer[0].toUpperCase()}`,
        2000,
      );
    }

    trackEvent('wordle_hint', { mode, hint_step: nextLevel });

    if (mode === 'daily') {
      onSaveWordle({
        ...wordleSave,
        dailyDateKey: daily.dateKey,
        dailyGuesses: [...dailyGuesses],
        dailyStatus,
        dailyHintLevel: nextLevel,
        dailyDartLetters: nextDarts,
        dailyRevealedIndices: nextRevealed,
      });
    } else {
      setUnlimHintLevel(nextLevel);
      setUnlimDartLetters(nextDarts);
      setUnlimRevealedIndices(nextRevealed);
    }
  }, [
    answer,
    daily.dateKey,
    dailyGuesses,
    dailyStatus,
    dartLetters,
    guesses,
    hintLevel,
    mode,
    onSaveWordle,
    revealedIndices,
    showToast,
    sound,
    status,
    wordleSave,
  ]);

  const submitGuess = useCallback(() => {
    if (status !== 'playing') return;
    if (rowLetters.some((ch) => ch === '')) {
      sound.playInvalidSwap();
      triggerShake(guesses.length);
      showToast('Not enough letters');
      return;
    }
    const guess = rowLetters.join('').toLowerCase();
    const check = checkWordleGuess(guess);
    if (!check.ok) {
      sound.playInvalidSwap();
      triggerShake(guesses.length);
      showToast(check.message, check.rule === 'unknown' ? 1800 : 3000);
      if (check.rule !== 'unknown') trackEvent('wordle_rule_reject', { mode, rule: check.rule });
      return;
    }

    const nextGuesses = [...guesses, guess];
    const won = guess === answer;
    const lost = !won && nextGuesses.length >= MAX_GUESSES;
    const nextStatus: WordleStatus = won ? 'won' : lost ? 'lost' : 'playing';

    if (won) {
      sound.playVictory();
      showToast(WIN_PRAISE[Math.min(WIN_PRAISE.length - 1, nextGuesses.length - 1)], 2400);
      trackEvent('wordle_finish', { mode, won: true, guesses: nextGuesses.length, hints_used: hintLevel });
    } else if (lost) {
      sound.playDefeat();
      showToast(answer.toUpperCase(), 3200);
      trackEvent('wordle_finish', { mode, won: false, guesses: nextGuesses.length, hints_used: hintLevel });
    } else {
      sound.playMatch(1, 3);
    }

    if (mode === 'daily') {
      let played = wordleSave.played;
      let wonCount = wordleSave.won;
      let currentStreak = wordleSave.currentStreak;
      let maxStreak = wordleSave.maxStreak;
      let lastCompletedDateKey = wordleSave.lastCompletedDateKey;
      const dist: [number, number, number, number, number, number] = [
        ...(wordleSave.guessDistribution ?? EMPTY_DIST),
      ] as [number, number, number, number, number, number];

      if ((won || lost) && lastCompletedDateKey !== daily.dateKey) {
        played += 1;
        if (won) {
          wonCount += 1;
          currentStreak = lastCompletedDateKey === yesterdayDateKey() ? currentStreak + 1 : 1;
          maxStreak = Math.max(maxStreak, currentStreak);
          const bucket = Math.max(0, Math.min(5, nextGuesses.length - 1));
          dist[bucket] += 1;
        } else {
          currentStreak = 0;
        }
        lastCompletedDateKey = daily.dateKey;
      }

      onSaveWordle({
        dailyDateKey: daily.dateKey,
        dailyGuesses: nextGuesses,
        dailyStatus: nextStatus,
        dailyHintLevel: hintLevel,
        dailyDartLetters: [...dartLetters],
        dailyRevealedIndices: [...revealedIndices],
        played,
        won: wonCount,
        currentStreak,
        maxStreak,
        lastCompletedDateKey,
        guessDistribution: dist,
      });
    } else {
      setUnlimGuesses(nextGuesses);
      setUnlimStatus(nextStatus);
      if (won) setUnlimStreak((s) => s + 1);
      else if (lost) setUnlimStreak(0);
    }
  }, [
    answer,
    daily.dateKey,
    dartLetters,
    guesses,
    hintLevel,
    mode,
    onSaveWordle,
    revealedIndices,
    rowLetters,
    showToast,
    sound,
    status,
    triggerShake,
    wordleSave,
  ]);

  const handleKey = useCallback(
    (key: string) => {
      if (status !== 'playing') return;
      const lower = key.toLowerCase();
      if (lower === 'enter') {
        submitGuess();
      } else if (lower === 'backspace') {
        let removeIdx = -1;
        for (let i = WORD_LENGTH - 1; i >= 0; i--) {
          if (rowLetters[i] !== '' && !carriedMask[i]) {
            removeIdx = i;
            break;
          }
        }
        if (removeIdx >= 0) {
          setRowLetters((prev) => prev.map((ch, idx) => (idx === removeIdx ? '' : ch)));
          sound.playSelect();
        }
      } else if (/^[a-z]$/.test(lower)) {
        const nextOpen = rowLetters.findIndex((ch) => ch === '');
        if (nextOpen >= 0) {
          setRowLetters((prev) => prev.map((ch, idx) => (idx === nextOpen ? lower : ch)));
          setCarriedMask((prev) => prev.map((flag, idx) => (idx === nextOpen ? false : flag)));
          sound.playSelect();
        }
      }
    },
    [carriedMask, rowLetters, sound, status, submitGuess],
  );

  const handleTapActiveTile = useCallback(
    (colIdx: number) => {
      if (status !== 'playing') return;
      if (carriedMask[colIdx] && rowLetters[colIdx] !== '') {
        setRowLetters((prev) => prev.map((ch, idx) => (idx === colIdx ? '' : ch)));
        setCarriedMask((prev) => prev.map((flag, idx) => (idx === colIdx ? false : flag)));
        sound.playSelect();
      }
    },
    [carriedMask, rowLetters, sound, status],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter' || e.key === 'Backspace' || /^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        handleKey(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleKey]);

  const dartSet = useMemo(() => new Set(dartLetters), [dartLetters]);
  const keyStates = useMemo(() => {
    const base = getKeyboardStates(guesses, answer);
    for (const ch of dartLetters) {
      if (!base[ch] || base[ch] === 'empty') base[ch] = 'absent';
    }
    return base;
  }, [guesses, answer, dartLetters]);

  const categoryText = useMemo(() => getWordCategory(answer), [answer]);
  const clueText = useMemo(() => getWordClue(answer), [answer]);
  const definitionText = useMemo(() => getWordDefinition(answer), [answer]);

  const winPct = wordleSave.played > 0 ? Math.round((wordleSave.won / wordleSave.played) * 100) : 0;
  const dist = wordleSave.guessDistribution ?? EMPTY_DIST;
  const maxDist = Math.max(1, ...dist);

  const isRevealStep = status === 'playing' && hintLevel === 3;
  const hintButtonLabel = hintLevel >= 3 ? 'Reveal' : `Hint · ${HINT_STEPS[Math.min(hintLevel, 2)]}`;

  const revealedRowIdx = status === 'revealed' ? Math.min(guesses.length, MAX_GUESSES - 1) : -1;

  const outcomeLabel =
    status === 'won'
      ? `Solved in ${guesses.length}/${MAX_GUESSES}${hintLevel > 0 ? ` · ${hintLevel} hint${hintLevel > 1 ? 's' : ''}` : ''}`
      : status === 'revealed'
        ? guesses.length > 0
          ? `Revealed after ${guesses.length} ${guesses.length === 1 ? 'guess' : 'guesses'}`
          : 'Answer revealed'
        : 'Out of guesses';

  const showUtilityButton = mode === 'daily' || status === 'playing';

  return (
    <div className={`wordle-screen${colorblindMode ? ' is-colorblind' : ''}${isFinished ? ' is-finished' : ''}`}>
      <aside className="wordle-sidebar" aria-label="Wordle controls">
        <nav className="wordle-nav" aria-label="Wordle navigation">
          <button type="button" className="icon-btn" onClick={onExitToMap} aria-label="Back to map">
            <CandyIcon kind="map" size={22} />
            <span className="wordle-nav__label">Map</span>
          </button>

          <button
            type="button"
            className={`icon-btn music-switch-btn${musicEnabled ? '' : ' is-muted'}`}
            onClick={onCycleMusicTrack}
            aria-label={musicEnabled ? `Music: ${trackMeta.label}. Tap to switch` : 'Turn music on'}
          >
            <CandyIcon kind="music" size={20} />
            <span className="music-switch-btn__name">{musicEnabled ? trackMeta.label : 'Music Off'}</span>
          </button>

          <button type="button" className="icon-btn" onClick={onOpenSettings} aria-label="Settings">
            <CandyIcon kind="settings" size={22} />
          </button>
        </nav>

        <div className="wordle-header-card">
          <div className="wordle-header-card__brand">
            <span className="wordle-header-card__eyebrow">Sugar Snap</span>
            <h1 className="wordle-header-card__title">Wordle</h1>
          </div>
          <div className="wordle-mode-tabs" role="tablist" aria-label="Wordle mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'daily'}
              className={`wordle-mode-tab${mode === 'daily' ? ' is-active' : ''}`}
              onClick={() => switchMode('daily')}
            >
              Daily #{daily.dayNumber}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'unlimited'}
              className={`wordle-mode-tab${mode === 'unlimited' ? ' is-active' : ''}`}
              onClick={() => switchMode('unlimited')}
            >
              Unlimited
            </button>
          </div>
        </div>

        <div className="wordle-stats-card" aria-label="Wordle statistics">
          {mode === 'daily' ? (
            <>
              <div className="wordle-stat">
                <strong className="wordle-stat__value">{wordleSave.played}</strong>
                <span className="wordle-stat__label">Played</span>
              </div>
              <div className="wordle-stat">
                <strong className="wordle-stat__value">{winPct}%</strong>
                <span className="wordle-stat__label">Win</span>
              </div>
              <div className="wordle-stat">
                <strong className="wordle-stat__value">{wordleSave.currentStreak}</strong>
                <span className="wordle-stat__label">Streak</span>
              </div>
              <div className="wordle-stat">
                <strong className="wordle-stat__value">{wordleSave.maxStreak}</strong>
                <span className="wordle-stat__label">Best</span>
              </div>
            </>
          ) : (
            <>
              <div className="wordle-difficulty" role="radiogroup" aria-label="Unlimited difficulty">
                {WORDLE_DIFFICULTIES.map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    role="radio"
                    aria-checked={unlimDifficulty === tier}
                    className={`wordle-difficulty__btn${unlimDifficulty === tier ? ' is-active' : ''}`}
                    onClick={() => changeDifficulty(tier)}
                  >
                    {tier === 'easy' ? 'Easy' : tier === 'medium' ? 'Medium' : 'Hard'}
                  </button>
                ))}
              </div>
              <div className="wordle-stat wordle-stat--wide">
                <strong className="wordle-stat__value">{unlimStreak}</strong>
                <span className="wordle-stat__label">Run Streak</span>
              </div>
            </>
          )}
        </div>

        {status === 'playing' ? (
          <section className="wordle-hint-panel" aria-label="Hints">
            <div className="wordle-hint-panel__head">
              <span className="wordle-hint-panel__heading">Hint Ladder</span>
              <div className="wordle-hint-steps" aria-label={`${Math.min(hintLevel, 3)} of 3 hints used`}>
                {[1, 2, 3].map((step) => (
                  <span
                    key={step}
                    className={`wordle-hint-dot${hintLevel >= step ? ' is-lit' : ''}`}
                    aria-hidden="true"
                  />
                ))}
              </div>
            </div>

            <button
              type="button"
              className={`wordle-hint-btn${isRevealStep ? ' wordle-hint-btn--reveal' : hintLevel > 0 ? ' is-used' : ''}`}
              onClick={handleUseHint}
              aria-label={
                isRevealStep
                  ? 'Reveal the answer word in the puzzle grid'
                  : `${hintButtonLabel} (${hintLevel} of 3 hints used)`
              }
            >
              <CandyIcon kind={isRevealStep ? 'star' : 'lightbulb'} size={20} />
              <span>{hintButtonLabel}</span>
            </button>

            <div
              className={`wordle-clue-card${hintLevel >= 1 ? ' is-active' : ' is-idle'}`}
              role="note"
              aria-label="Word clue"
            >
              {hintLevel >= 1 ? (
                <>
                  {hintLevel >= 2 ? <span className="wordle-clue-card__clue">{clueText}</span> : null}
                  <div className="wordle-clue-card__badges">
                    <span className="wordle-clue-chip">{categoryText}</span>
                    {hintLevel >= 3 ? (
                      <span className="wordle-clue-chip wordle-clue-chip--green">
                        Starts with {answer[0].toUpperCase()}
                      </span>
                    ) : null}
                  </div>
                </>
              ) : (
                <span className="wordle-clue-card__placeholder">
                  {HINT_STEPS.join(' · ')}
                </span>
              )}
            </div>

            <div className="wordle-rules" role="note" aria-label="Rules">
              <span className="wordle-rules__heading">Rules</span>
              <ul className="wordle-rules__list">
                {WORDLE_RULES.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </div>
          </section>
        ) : (
          <section className="wordle-recap" aria-label="Round summary">
            <div className="wordle-recap__top">
              <div className="wordle-recap__wordblock">
                <span className={`wordle-recap__badge wordle-recap__badge--${status}`}>
                  {status === 'won' ? 'Solved' : status === 'revealed' ? 'Revealed' : 'Finished'}
                </span>
                <span className="wordle-recap__word">{answer.toUpperCase()}</span>
              </div>
              <span className="wordle-recap__status">{outcomeLabel}</span>
            </div>

            <p className="wordle-recap__def">{definitionText}</p>

            {mode === 'daily' ? (
              <div className="wordle-dist" aria-label="Guess distribution">
                {dist.map((count, idx) => {
                  const isTodayWin = status === 'won' && guesses.length === idx + 1;
                  const pct = Math.max(12, Math.round((count / maxDist) * 100));
                  return (
                    <div key={idx} className="wordle-dist__row">
                      <span className="wordle-dist__num">{idx + 1}</span>
                      <div className="wordle-dist__track">
                        <div
                          className={`wordle-dist__bar${isTodayWin ? ' is-current' : ''}`}
                          style={{ width: `${count > 0 ? pct : 12}%` }}
                        >
                          {count}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div className="wordle-recap__actions">
              {mode === 'daily' ? (
                <button type="button" className="btn btn--primary wordle-next-btn" onClick={handlePlayUnlimitedFromDaily}>
                  <CandyIcon kind="play" size={20} />
                  Play Unlimited
                </button>
              ) : (
                <button type="button" className="btn btn--primary wordle-next-btn" onClick={startNextUnlimited}>
                  <CandyIcon kind="fast-forward" size={20} />
                  Next Word
                </button>
              )}
            </div>
          </section>
        )}

        {showUtilityButton ? (
          <div className="wordle-utility-bar">
            <button
              type="button"
              className="wordle-reset-btn"
              onClick={handleResetBoard}
              aria-label={mode === 'daily' ? 'Reset today’s Daily Wordle board' : 'Deal a new Unlimited word'}
              title={mode === 'daily' ? 'Reset today’s board' : 'Get a brand-new word'}
            >
              <CandyIcon kind="retry" size={16} />
              <span>{mode === 'daily' ? 'Reset Daily' : 'New Word'}</span>
            </button>
          </div>
        ) : null}
      </aside>

      <main className="wordle-stage" aria-label="Wordle board and keyboard">
        {toast ? (
          <div className="wordle-toast" role="status" aria-live="polite">
            {toast}
          </div>
        ) : null}

        <div className="wordle-grid" role="grid" aria-label="Wordle board">
          {Array.from({ length: MAX_GUESSES }, (_, rowIdx) => {
            const submitted = rowIdx < guesses.length;
            const isRevealedRow = rowIdx === revealedRowIdx;
            const isCurrent = rowIdx === guesses.length && status === 'playing';
            const evals: TileState[] | null = submitted ? evaluateGuess(guesses[rowIdx], answer) : null;
            const activeCursor = isCurrent ? rowLetters.findIndex((ch) => ch === '') : -1;
            return (
              <div
                key={rowIdx}
                role="row"
                className={`wordle-row${shakeRow === rowIdx ? ' is-shake' : ''}${isRevealedRow ? ' is-revealed-row' : ''}`}
              >
                {Array.from({ length: WORD_LENGTH }, (_, colIdx) => {
                  const ch = submitted
                    ? (guesses[rowIdx][colIdx] ?? '')
                    : isRevealedRow
                      ? (answer[colIdx] ?? '')
                      : isCurrent
                        ? (rowLetters[colIdx] ?? '')
                        : '';
                  const isCarried = isCurrent && carriedMask[colIdx] && ch !== '';
                  const isCursor = isCurrent && colIdx === activeCursor;
                  const tileState: TileState = evals
                    ? evals[colIdx]
                    : isRevealedRow
                      ? 'correct'
                      : ch
                        ? 'tbd'
                        : 'empty';
                  return (
                    <div
                      key={colIdx}
                      role="gridcell"
                      className={`wordle-tile wordle-tile--${tileState}${isRevealedRow ? ' wordle-tile--revealed' : ''}${isCarried ? ' wordle-tile--carried' : ''}${isCursor ? ' wordle-tile--cursor' : ''}`}
                      style={submitted || isRevealedRow ? { animationDelay: `${colIdx * 75}ms` } : undefined}
                      onClick={isCarried ? () => handleTapActiveTile(colIdx) : undefined}
                      title={isCarried ? 'Locked from previous match — tap to clear' : undefined}
                      aria-label={
                        isRevealedRow
                          ? `${ch.toUpperCase()}, revealed answer letter`
                          : isCarried
                            ? `${ch.toUpperCase()}, carried correct letter`
                            : ch
                              ? `${ch.toUpperCase()}, ${tileState}`
                              : 'blank'
                      }
                    >
                      {ch.toUpperCase()}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div
          className={`wordle-keyboard${isFinished ? ' is-finished' : ''}`}
          role="group"
          aria-label="Keyboard"
        >
          {KEYBOARD_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="wordle-kb-row">
              {row.map((key) => {
                const isAction = key === 'enter' || key === 'backspace';
                const state = isAction ? 'empty' : keyStates[key] ?? 'empty';
                const isDarted = !isAction && dartSet.has(key);
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={isFinished}
                    className={`wordle-key${isAction ? ' wordle-key--wide' : ''} wordle-key--${state}${isDarted ? ' wordle-key--darted' : ''}`}
                    onClick={() => handleKey(key)}
                    aria-label={
                      key === 'backspace'
                        ? 'Backspace'
                        : key === 'enter'
                          ? 'Enter'
                          : isDarted
                            ? `${key.toUpperCase()}, eliminated by hint`
                            : key.toUpperCase()
                    }
                  >
                    {key === 'backspace' ? '⌫' : key === 'enter' ? 'ENTER' : key.toUpperCase()}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
