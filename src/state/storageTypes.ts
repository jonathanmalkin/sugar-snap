import type { MusicSelection } from '../audio/soundTypes';
import type { BoosterType, Cell, IngredientType } from '../engine/types';

export interface LevelProgress {
  completed: boolean;
  stars: 0 | 1 | 2 | 3;
  bestScore: number;
}

export interface UserSettings {
  sfxEnabled: boolean;
  musicEnabled: boolean;
  sfxVolume: number;
  musicVolume: number;
  musicTrack: MusicSelection;
  colorblindMode: boolean;
  reducedMotion: boolean;
  analyticsEnabled: boolean;
}

export interface ZenSaveState {
  /** Stage number in Endless Zen (undefined for legacy 8×8 sandbox saves). */
  stage?: number;
  grid: Cell[][];
  score: number;
  maxCascade: number;
  totalMovesMade: number;
  nextCandyId: number;
  collectedOrders?: Record<string, number>;
  collectedIngredients?: Record<string, number>;
  collectedCombos?: Record<string, number>;
  ingredientsRemainingToSpawn?: IngredientType[];
}

export type WordleStatus = 'playing' | 'won' | 'lost' | 'revealed';

export interface WordleSaveState {
  dailyDateKey: string;
  dailyGuesses: string[];
  dailyStatus: WordleStatus;
  dailyHintLevel?: 0 | 1 | 2 | 3 | 4;
  dailyDartLetters?: string[];
  dailyRevealedIndices?: number[];
  played: number;
  won: number;
  currentStreak: number;
  maxStreak: number;
  lastCompletedDateKey: string;
  /** Wins by attempt count (index 0 = solved in 1 try ... index 5 = solved in 6 tries). */
  guessDistribution?: [number, number, number, number, number, number];
  /** Unlimited mode difficulty picker (Daily is always the full mixed list). */
  unlimitedDifficulty?: 'easy' | 'medium' | 'hard';
}

export interface PlayerSave {
  highestUnlockedLevel: number;
  levels: Record<number, LevelProgress>;
  boosters: Record<BoosterType, number>;
  totalStarsClaimedForBoosters: number;
  winStreak: number;
  /** Current stage number in Endless Zen (starts at 1; jumps via Sugar Skip). */
  zenStage: number;
  zenStagesCleared: number;
  zenBestScore: number;
  zenBestCascade: number;
  zenState: ZenSaveState | null;
  wordle?: WordleSaveState;
  settings: UserSettings;
}
