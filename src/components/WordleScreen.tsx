import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { getMusicTrackMeta, type ISoundEngine, type MusicTrackId } from '../audio/soundTypes';
import type { WordleSaveState } from '../state/storageTypes';
import {
  KEYBOARD_ROWS,
  MAX_GUESSES,
  WIN_PRAISE,
  WORD_LENGTH,
  evaluateGuess,
  formatShareGrid,
  getCarriedLetters,
  getDailyWord,
  getKeyboardStates,
  isValidWordleGuess,
  pickUnlimitedWord,
  type TileState,
} from '../wordle/wordleEngine';
import { CandyIcon } from './CandyIcon';

export interface WordleScreenProps {
  wordleSave: WordleSaveState;
  sound: ISoundEngine;
  musicEnabled: boolean;
  activeMusicTrack: MusicTrackId;
  onCycleMusicTrack: () => void;
  onExitToMap: () => void;
  onOpenSettings: () => void;
  onSaveWordle: (next: WordleSaveState) => void;
}

type WordleMode = 'daily' | 'unlimited';

const EMPTY_GUESSES: readonly string[] = [];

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
  const dailyStatus = isSameDay ? wordleSave.dailyStatus : 'playing';

  // Unlimited state lives in session memory with instant fresh words.
  const [unlimAnswer, setUnlimAnswer] = useState<string>(() => pickUnlimitedWord(daily.answer));
  const [unlimGuesses, setUnlimGuesses] = useState<string[]>([]);
  const [unlimStatus, setUnlimStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [unlimStreak, setUnlimStreak] = useState<number>(0);

  const [rowLetters, setRowLetters] = useState<string[]>(() => new Array(WORD_LENGTH).fill(''));
  const [carriedMask, setCarriedMask] = useState<boolean[]>(() => new Array(WORD_LENGTH).fill(false));
  const [shakeRow, setShakeRow] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const answer = mode === 'daily' ? daily.answer : unlimAnswer;
  const guesses = mode === 'daily' ? dailyGuesses : unlimGuesses;
  const status = mode === 'daily' ? dailyStatus : unlimStatus;

  const carriedKey = useMemo(
    () => getCarriedLetters(guesses, answer).map((ch) => ch ?? '_').join(''),
    [guesses, answer],
  );
  const guessesSignature = guesses.join('|');

  // Whenever the active row advances (after Enter, reload, mode switch, or next word),
  // automatically carry every proven green letter down into its matching position.
  useEffect(() => {
    if (status !== 'playing') {
      setRowLetters(new Array(WORD_LENGTH).fill(''));
      setCarriedMask(new Array(WORD_LENGTH).fill(false));
      return;
    }
    const chars = carriedKey.split('');
    setRowLetters(chars.map((ch) => (ch === '_' ? '' : ch)));
    setCarriedMask(chars.map((ch) => ch !== '_'));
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

  const switchMode = useCallback((next: WordleMode) => {
    setMode(next);
    setShakeRow(null);
    setToast(null);
    sound.playSelect();
  }, [sound]);

  const startNextUnlimited = useCallback(() => {
    setUnlimAnswer((prev) => pickUnlimitedWord(prev));
    setUnlimGuesses([]);
    setUnlimStatus('playing');
    setShakeRow(null);
    setToast(null);
    sound.playSelect();
  }, [sound]);

  const triggerShake = useCallback((rowIdx: number) => {
    setShakeRow(rowIdx);
    window.setTimeout(() => setShakeRow((cur) => (cur === rowIdx ? null : cur)), 460);
  }, []);

  const submitGuess = useCallback(() => {
    if (status !== 'playing') return;
    if (rowLetters.some((ch) => ch === '')) {
      sound.playInvalidSwap();
      triggerShake(guesses.length);
      showToast('Not enough letters');
      return;
    }
    const guess = rowLetters.join('').toLowerCase();
    if (!isValidWordleGuess(guess)) {
      sound.playInvalidSwap();
      triggerShake(guesses.length);
      showToast('Not in word list');
      return;
    }

    const nextGuesses = [...guesses, guess];
    const won = guess === answer;
    const lost = !won && nextGuesses.length >= MAX_GUESSES;
    const nextStatus: 'playing' | 'won' | 'lost' = won ? 'won' : lost ? 'lost' : 'playing';

    if (won) {
      sound.playVictory();
      showToast(WIN_PRAISE[Math.min(WIN_PRAISE.length - 1, nextGuesses.length - 1)], 2400);
    } else if (lost) {
      sound.playDefeat();
      showToast(answer.toUpperCase(), 3200);
    } else {
      sound.playMatch(1, 3);
    }

    if (mode === 'daily') {
      let played = wordleSave.played;
      let wonCount = wordleSave.won;
      let currentStreak = wordleSave.currentStreak;
      let maxStreak = wordleSave.maxStreak;
      let lastCompletedDateKey = wordleSave.lastCompletedDateKey;

      if ((won || lost) && lastCompletedDateKey !== daily.dateKey) {
        played += 1;
        if (won) {
          wonCount += 1;
          currentStreak = lastCompletedDateKey === yesterdayDateKey() ? currentStreak + 1 : 1;
          maxStreak = Math.max(maxStreak, currentStreak);
        } else {
          currentStreak = 0;
        }
        lastCompletedDateKey = daily.dateKey;
      }

      onSaveWordle({
        dailyDateKey: daily.dateKey,
        dailyGuesses: nextGuesses,
        dailyStatus: nextStatus,
        played,
        won: wonCount,
        currentStreak,
        maxStreak,
        lastCompletedDateKey,
      });
    } else {
      setUnlimGuesses(nextGuesses);
      setUnlimStatus(nextStatus);
      if (won) setUnlimStreak((s) => s + 1);
      else if (lost) setUnlimStreak(0);
    }
  }, [answer, daily.dateKey, guesses, mode, onSaveWordle, rowLetters, showToast, sound, status, triggerShake, wordleSave]);

  const handleKey = useCallback(
    (key: string) => {
      if (status !== 'playing') return;
      const lower = key.toLowerCase();
      if (lower === 'enter') {
        submitGuess();
      } else if (lower === 'backspace') {
        // Erase the rightmost user-typed letter while preserving carried green slots.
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
      // Tapping a carried green slot lets the player clear it if they ever want to try a probe word.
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

  const keyStates = useMemo(() => getKeyboardStates(guesses, answer), [guesses, answer]);

  const handleShare = useCallback(() => {
    const text = formatShareGrid(mode === 'daily' ? daily.dayNumber : null, guesses, answer, status === 'won');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(
        () => showToast('Result copied! Paste to text Mom'),
        () => showToast('Could not copy to clipboard'),
      );
    } else {
      showToast('Share ready');
    }
  }, [answer, daily.dayNumber, guesses, mode, showToast, status]);

  const winPct = wordleSave.played > 0 ? Math.round((wordleSave.won / wordleSave.played) * 100) : 0;

  return (
    <div className="wordle-screen">
      <header className="wordle-topbar">
        <button type="button" className="icon-btn" onClick={onExitToMap} aria-label="Back to map">
          <CandyIcon kind="map" size={24} />
          <span className="icon-btn__label">Map</span>
        </button>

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

        <div className="wordle-topbar__right">
          <button
            type="button"
            className={`icon-btn music-switch-btn${musicEnabled ? '' : ' is-muted'}`}
            onClick={onCycleMusicTrack}
            aria-label={musicEnabled ? `Music: ${trackMeta.label}. Tap to switch` : 'Turn music on'}
          >
            <CandyIcon kind="music" size={22} />
            <span className="music-switch-btn__name">{musicEnabled ? trackMeta.label : 'Music Off'}</span>
          </button>
          <button type="button" className="icon-btn" onClick={onOpenSettings} aria-label="Settings">
            <CandyIcon kind="settings" size={24} />
          </button>
        </div>
      </header>

      <main className="wordle-main">
        <div className="wordle-stats-bar" aria-label="Wordle statistics">
          {mode === 'daily' ? (
            <>
              <span><strong>{wordleSave.played}</strong> Played</span>
              <span><strong>{winPct}%</strong> Win</span>
              <span><strong>{wordleSave.currentStreak}</strong> Streak</span>
              <span><strong>{wordleSave.maxStreak}</strong> Best</span>
            </>
          ) : (
            <>
              <span>Unlimited Practice</span>
              <span><strong>{unlimStreak}</strong> Run Streak</span>
            </>
          )}
        </div>

        {toast ? (
          <div className="wordle-toast" role="status" aria-live="polite">
            {toast}
          </div>
        ) : null}

        <div className="wordle-grid" role="grid" aria-label="Wordle board">
          {Array.from({ length: MAX_GUESSES }, (_, rowIdx) => {
            const submitted = rowIdx < guesses.length;
            const isCurrent = rowIdx === guesses.length && status === 'playing';
            const evals: TileState[] | null = submitted ? evaluateGuess(guesses[rowIdx], answer) : null;
            const activeCursor = isCurrent ? rowLetters.findIndex((ch) => ch === '') : -1;
            return (
              <div
                key={rowIdx}
                role="row"
                className={`wordle-row${shakeRow === rowIdx ? ' is-shake' : ''}`}
              >
                {Array.from({ length: WORD_LENGTH }, (_, colIdx) => {
                  const ch = submitted ? (guesses[rowIdx][colIdx] ?? '') : isCurrent ? (rowLetters[colIdx] ?? '') : '';
                  const isCarried = isCurrent && carriedMask[colIdx] && ch !== '';
                  const isCursor = isCurrent && colIdx === activeCursor;
                  const tileState: TileState = evals ? evals[colIdx] : ch ? 'tbd' : 'empty';
                  return (
                    <div
                      key={colIdx}
                      role="gridcell"
                      className={`wordle-tile wordle-tile--${tileState}${isCarried ? ' wordle-tile--carried' : ''}${isCursor ? ' wordle-tile--cursor' : ''}`}
                      style={submitted ? { animationDelay: `${colIdx * 75}ms` } : undefined}
                      onClick={isCarried ? () => handleTapActiveTile(colIdx) : undefined}
                      title={isCarried ? 'Locked from previous match — tap to clear' : undefined}
                      aria-label={
                        isCarried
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

        {status !== 'playing' ? (
          <div className="wordle-end-bar">
            <p className="wordle-end-bar__answer">
              {status === 'won'
                ? `Solved in ${guesses.length} ${guesses.length === 1 ? 'try' : 'tries'}!`
                : `The word was ${answer.toUpperCase()}`}
            </p>
            <div className="wordle-end-bar__actions">
              <button type="button" className="btn btn--secondary" onClick={handleShare}>
                <CandyIcon kind="share" size={20} />
                Share Grid
              </button>
              {mode === 'daily' ? (
                <button type="button" className="btn btn--primary" onClick={() => switchMode('unlimited')}>
                  Play Unlimited
                </button>
              ) : (
                <button type="button" className="btn btn--primary" onClick={startNextUnlimited}>
                  Next Word
                </button>
              )}
            </div>
          </div>
        ) : null}

        <div className="wordle-keyboard" role="group" aria-label="Keyboard">
          {KEYBOARD_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="wordle-kb-row">
              {row.map((key) => {
                const isAction = key === 'enter' || key === 'backspace';
                const state = isAction ? 'empty' : keyStates[key] ?? 'empty';
                return (
                  <button
                    key={key}
                    type="button"
                    className={`wordle-key${isAction ? ' wordle-key--wide' : ''} wordle-key--${state}`}
                    onClick={() => handleKey(key)}
                    aria-label={key === 'backspace' ? 'Backspace' : key === 'enter' ? 'Enter' : key.toUpperCase()}
                    disabled={status !== 'playing'}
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
