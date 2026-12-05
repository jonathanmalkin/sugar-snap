import type { MusicSelection } from '../audio/soundTypes'
import { ALL_CANDY_COLORS } from '../engine/types'
import type { BoosterType, Cell, IngredientType, SpecialType } from '../engine/types'
import { LEVELS } from '../levels/levels'
import { ZEN_LEVEL, getZenStageLevel } from '../levels/zen'
import type { LevelProgress, PlayerSave, UserSettings, WordleSaveState, ZenSaveState } from './storageTypes'

export const DEFAULT_WORDLE_STATE: WordleSaveState = {
  dailyDateKey: '',
  dailyGuesses: [],
  dailyStatus: 'playing',
  dailyHintLevel: 0,
  dailyDartLetters: [],
  dailyRevealedIndices: [],
  played: 0,
  won: 0,
  currentStreak: 0,
  maxStreak: 0,
  lastCompletedDateKey: '',
  guessDistribution: [0, 0, 0, 0, 0, 0],
}

export const STORAGE_KEY = 'sugarsnap_save_v1'

export const DEFAULT_SETTINGS: UserSettings = {
  sfxEnabled: true,
  musicEnabled: true,
  sfxVolume: 0.75,
  musicVolume: 0.45,
  musicTrack: 'auto',
  colorblindMode: false,
  reducedMotion: false,
  analyticsEnabled: true,
}

const BOOSTER_ROTATION: readonly BoosterType[] = ['hammer', 'free-switch', 'shuffle']
const STARS_PER_BOOSTER = 6

export function createDefaultSave(): PlayerSave {
  return {
    highestUnlockedLevel: 1,
    levels: {},
    boosters: { hammer: 2, 'free-switch': 2, shuffle: 2 },
    totalStarsClaimedForBoosters: 0,
    winStreak: 0,
    zenStage: 1,
    zenStagesCleared: 0,
    zenBestScore: 0,
    zenBestCascade: 0,
    zenState: null,
    wordle: { ...DEFAULT_WORDLE_STATE },
    settings: { ...DEFAULT_SETTINGS },
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function nonnegativeInteger(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(value)))
    : fallback
}

function starCount(value: unknown): LevelProgress['stars'] {
  return value === 1 || value === 2 || value === 3 ? value : 0
}

function booleanSetting(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function volumeSetting(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : fallback
}

const VALID_MUSIC_SELECTIONS: readonly MusicSelection[] = [
  'auto',
  'bossa',
  'samba',
  'modern-samba',
  'bossabossa',
  'lounge',
  'spring-jazz',
  'lofi',
  'bass-vibes',
  'chill',
  'synthwave',
]

function musicTrackSetting(value: unknown, fallback: MusicSelection): MusicSelection {
  return typeof value === 'string' && VALID_MUSIC_SELECTIONS.some((t) => t === value)
    ? (value as MusicSelection)
    : fallback
}

function mergeSettings(value: unknown, base: UserSettings): UserSettings {
  const settings = asRecord(value)
  return {
    sfxEnabled: booleanSetting(settings.sfxEnabled, base.sfxEnabled),
    musicEnabled: booleanSetting(settings.musicEnabled, base.musicEnabled),
    sfxVolume: volumeSetting(settings.sfxVolume, base.sfxVolume),
    musicVolume: volumeSetting(settings.musicVolume, base.musicVolume),
    musicTrack: musicTrackSetting(settings.musicTrack, base.musicTrack),
    colorblindMode: booleanSetting(settings.colorblindMode, base.colorblindMode),
    reducedMotion: booleanSetting(settings.reducedMotion, base.reducedMotion),
    analyticsEnabled: booleanSetting(settings.analyticsEnabled, base.analyticsEnabled),
  }
}

const SPECIALS: readonly SpecialType[] = ['none', 'striped-h', 'striped-v', 'wrapped', 'color-bomb', 'seeker']

function parseCounterRecord(value: unknown): Record<string, number> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const n = nonnegativeInteger(v, -1)
    if (n >= 0) out[k] = n
  }
  return out
}

function parseIngredientsList(value: unknown): IngredientType[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: IngredientType[] = []
  for (const item of value) {
    if (item === 'cherry' || item === 'hazelnut') out.push(item)
  }
  return out
}

function isZenCell(value: unknown, row: number, col: number): value is Cell {
  const cell = asRecord(value)
  if (cell.row !== row || cell.col !== col
    || typeof cell.playable !== 'boolean' || typeof cell.locked !== 'boolean'
    || typeof cell.chocolate !== 'boolean' || typeof cell.isExit !== 'boolean'
    || ![0, 1, 2].some((n) => n === cell.jelly) || ![0, 1, 2, 3].some((n) => n === cell.frosting)) return false
  if (cell.candy === null) return true
  const candy = asRecord(cell.candy)
  return nonnegativeInteger(candy.id) === candy.id && candy.id > 0
    && (candy.color === 'none' || ALL_CANDY_COLORS.some((color) => color === candy.color))
    && SPECIALS.some((special) => special === candy.special)
    && (candy.ingredient === undefined || candy.ingredient === 'cherry' || candy.ingredient === 'hazelnut')
    && (candy.licorice === undefined || typeof candy.licorice === 'boolean')
}

function parseZenState(value: unknown): ZenSaveState | null {
  const zen = asRecord(value)
  const grid: unknown = zen.grid
  const stageNum = typeof zen.stage === 'number' && Number.isFinite(zen.stage) && zen.stage >= 1
    ? Math.floor(zen.stage)
    : undefined
  const expected = stageNum !== undefined ? getZenStageLevel(stageNum) : ZEN_LEVEL
  if (!Array.isArray(grid) || grid.length !== expected.rows) return null

  const cells: Cell[][] = []
  const ids = new Set<number>()
  let maxId = 0
  for (const [rowIndex, row] of grid.entries()) {
    if (!Array.isArray(row) || row.length !== expected.cols) return null
    const validated: Cell[] = []
    for (const [colIndex, cell] of row.entries()) {
      if (!isZenCell(cell, rowIndex, colIndex)) return null
      if (cell.candy) {
        if (ids.has(cell.candy.id)) return null
        ids.add(cell.candy.id)
        maxId = Math.max(maxId, cell.candy.id)
      }
      validated.push(cell)
    }
    cells.push(validated)
  }

  const nextCandyId = nonnegativeInteger(zen.nextCandyId)
  if (nextCandyId <= maxId) return null
  const collectedOrders = parseCounterRecord(zen.collectedOrders)
  const collectedIngredients = parseCounterRecord(zen.collectedIngredients)
  const collectedCombos = parseCounterRecord(zen.collectedCombos)
  const ingredientsRemainingToSpawn = parseIngredientsList(zen.ingredientsRemainingToSpawn)
  return {
    ...(stageNum !== undefined ? { stage: stageNum } : {}),
    grid: cells,
    score: nonnegativeInteger(zen.score),
    maxCascade: nonnegativeInteger(zen.maxCascade),
    totalMovesMade: nonnegativeInteger(zen.totalMovesMade),
    nextCandyId,
    ...(collectedOrders ? { collectedOrders } : {}),
    ...(collectedIngredients ? { collectedIngredients } : {}),
    ...(collectedCombos ? { collectedCombos } : {}),
    ...(ingredientsRemainingToSpawn ? { ingredientsRemainingToSpawn } : {}),
  }
}

export function loadSave(): PlayerSave {
  const save = createDefaultSave()
  try {
    const raw = globalThis.localStorage.getItem(STORAGE_KEY)
    if (raw === null) return save

    const data = asRecord(JSON.parse(raw))
    const storedLevels = asRecord(data.levels)
    const storedBoosters = asRecord(data.boosters)
    save.highestUnlockedLevel = Math.max(1, Math.min(LEVELS.length, nonnegativeInteger(data.highestUnlockedLevel)))
    for (const { id } of LEVELS) {
      const stored = storedLevels[id]
      if (stored === undefined) continue
      const progress = asRecord(stored)
      const stars = starCount(progress.stars)
      const completed = progress.completed === true || stars > 0
      save.levels[id] = { completed, stars, bestScore: nonnegativeInteger(progress.bestScore) }
      if (completed) {
        save.highestUnlockedLevel = Math.max(save.highestUnlockedLevel, Math.min(LEVELS.length, id + 1))
      }
    }
    for (const booster of BOOSTER_ROTATION) {
      save.boosters[booster] = nonnegativeInteger(storedBoosters[booster], save.boosters[booster])
    }
    const maximumClaims = Math.floor(LEVELS.length * 3 / STARS_PER_BOOSTER)
    const claims = Math.floor(nonnegativeInteger(data.totalStarsClaimedForBoosters) / STARS_PER_BOOSTER)
    save.totalStarsClaimedForBoosters = Math.min(maximumClaims, claims) * STARS_PER_BOOSTER
    save.winStreak = nonnegativeInteger(data.winStreak)
    save.zenStage = Math.max(1, nonnegativeInteger(data.zenStage, 1))
    save.zenStagesCleared = nonnegativeInteger(data.zenStagesCleared)
    save.zenBestScore = nonnegativeInteger(data.zenBestScore)
    save.zenBestCascade = nonnegativeInteger(data.zenBestCascade)
    save.zenState = parseZenState(data.zenState)
    save.wordle = parseWordleState(data.wordle)
    save.settings = mergeSettings(data.settings, DEFAULT_SETTINGS)
    return save
  } catch {
    return createDefaultSave()
  }
}

export function savePlayerData(save: PlayerSave): void {
  try {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(save))
  } catch {
    // Play can continue when storage is disabled or full.
  }
}

/**
 * Re-read the latest persisted save before applying a mutation so a stale tab
 * cannot overwrite level unlocks, stars, or booster counts earned in another tab.
 */
export function mutateSave<T>(
  mutator: (latest: PlayerSave) => { save: PlayerSave; result: T },
): { save: PlayerSave; result: T } {
  const latest = loadSave()
  const out = mutator(latest)
  savePlayerData(out.save)
  return out
}

export function getTotalStars(save: PlayerSave): number {
  return Object.values(save.levels).reduce((total, level) => total + level.stars, 0)
}

export function recordLevelCompletion(
  save: PlayerSave, levelId: number, score: number, stars: LevelProgress['stars'],
): { save: PlayerSave; awardedBoosters: BoosterType[] } {
  if (!Number.isInteger(levelId) || levelId < 1 || levelId > LEVELS.length) {
    return { save, awardedBoosters: [] }
  }

  const previous = save.levels[levelId]
  const next: PlayerSave = {
    ...save,
    highestUnlockedLevel: Math.max(save.highestUnlockedLevel, Math.min(levelId + 1, LEVELS.length)),
    levels: {
      ...save.levels,
      [levelId]: {
        completed: true,
        stars: previous && previous.stars > stars ? previous.stars : stars,
        bestScore: Math.max(previous?.bestScore ?? 0, nonnegativeInteger(score)),
      },
    },
    boosters: { ...save.boosters },
    winStreak: save.winStreak + 1,
  }

  const totalStars = getTotalStars(next)
  const awardedBoosters: BoosterType[] = []
  while (next.totalStarsClaimedForBoosters + STARS_PER_BOOSTER <= totalStars) {
    const rewardIndex = Math.floor(next.totalStarsClaimedForBoosters / STARS_PER_BOOSTER)
    const booster = BOOSTER_ROTATION[rewardIndex % BOOSTER_ROTATION.length]
    next.boosters[booster] += 1
    next.totalStarsClaimedForBoosters += STARS_PER_BOOSTER
    awardedBoosters.push(booster)
  }
  return { save: next, awardedBoosters }
}

export function resetWinStreak(save: PlayerSave): PlayerSave {
  return { ...save, winStreak: 0 }
}

export function saveZenSession(save: PlayerSave, zen: ZenSaveState): PlayerSave {
  return {
    ...save,
    zenState: zen,
    zenBestScore: Math.max(save.zenBestScore, zen.score),
    zenBestCascade: Math.max(save.zenBestCascade, zen.maxCascade),
  }
}

export function clearZenSession(save: PlayerSave): PlayerSave {
  return { ...save, zenState: null }
}

export function setZenStage(save: PlayerSave, stage: number): PlayerSave {
  const nextStage = Math.max(1, Math.floor(stage))
  return { ...save, zenStage: nextStage, zenState: null }
}

export function recordZenStageClear(save: PlayerSave, score: number, maxCascade: number): PlayerSave {
  return {
    ...save,
    zenStage: save.zenStage + 1,
    zenStagesCleared: save.zenStagesCleared + 1,
    zenBestScore: Math.max(save.zenBestScore, nonnegativeInteger(score)),
    zenBestCascade: Math.max(save.zenBestCascade, nonnegativeInteger(maxCascade)),
    zenState: null,
  }
}

export function consumeBooster(save: PlayerSave, booster: BoosterType): PlayerSave {
  if (save.boosters[booster] <= 0) return save
  return { ...save, boosters: { ...save.boosters, [booster]: save.boosters[booster] - 1 } }
}

export function updateUserSettings(save: PlayerSave, partial: Partial<UserSettings>): PlayerSave {
  return { ...save, settings: mergeSettings(partial, save.settings) }
}

function parseWordleState(value: unknown): WordleSaveState {
  const w = asRecord(value)
  const rawGuesses = Array.isArray(w.dailyGuesses) ? w.dailyGuesses : []
  const dailyGuesses = rawGuesses
    .filter((g): g is string => typeof g === 'string' && /^[a-zA-Z]{5}$/.test(g))
    .slice(0, 6)
    .map((g) => g.toLowerCase())
  const dailyStatus =
    w.dailyStatus === 'won' ||
    w.dailyStatus === 'lost' ||
    w.dailyStatus === 'revealed' ||
    w.dailyStatus === 'playing'
      ? w.dailyStatus
      : 'playing'
  const rawHint = nonnegativeInteger(w.dailyHintLevel, 0)
  const dailyHintLevel = Math.min(4, rawHint) as 0 | 1 | 2 | 3 | 4
  const rawDarts = Array.isArray(w.dailyDartLetters) ? w.dailyDartLetters : []
  const dailyDartLetters = rawDarts
    .filter((c): c is string => typeof c === 'string' && /^[a-zA-Z]$/.test(c))
    .map((c) => c.toLowerCase())
    .slice(0, 12)
  const rawRevealed = Array.isArray(w.dailyRevealedIndices) ? w.dailyRevealedIndices : []
  const dailyRevealedIndices = rawRevealed
    .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 5)
    .slice(0, 5)
  const rawDist = Array.isArray(w.guessDistribution) ? w.guessDistribution : []
  const guessDistribution: [number, number, number, number, number, number] = [
    nonnegativeInteger(rawDist[0]),
    nonnegativeInteger(rawDist[1]),
    nonnegativeInteger(rawDist[2]),
    nonnegativeInteger(rawDist[3]),
    nonnegativeInteger(rawDist[4]),
    nonnegativeInteger(rawDist[5]),
  ]
  return {
    dailyDateKey: typeof w.dailyDateKey === 'string' ? w.dailyDateKey : '',
    dailyGuesses,
    dailyStatus,
    dailyHintLevel,
    dailyDartLetters,
    dailyRevealedIndices,
    played: nonnegativeInteger(w.played),
    won: nonnegativeInteger(w.won),
    currentStreak: nonnegativeInteger(w.currentStreak),
    maxStreak: nonnegativeInteger(w.maxStreak),
    lastCompletedDateKey: typeof w.lastCompletedDateKey === 'string' ? w.lastCompletedDateKey : '',
    guessDistribution,
    unlimitedDifficulty:
      w.unlimitedDifficulty === 'easy' || w.unlimitedDifficulty === 'hard' ? w.unlimitedDifficulty : 'medium',
  }
}

export function saveWordleProgress(save: PlayerSave, wordle: WordleSaveState): PlayerSave {
  return { ...save, wordle: parseWordleState(wordle) }
}

export function resetPlayerSave(): PlayerSave {
  const save = createDefaultSave()
  savePlayerData(save)
  return save
}
