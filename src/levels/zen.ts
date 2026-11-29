import { createSeededRng } from '../engine/board'
import { ALL_CANDY_COLORS } from '../engine/types'
import type {
  CandyColor,
  ChapterDef,
  ComboKind,
  ConveyorBelt,
  GridPos,
  IngredientSpawnRule,
  LevelDef,
  ObjectiveTarget,
  PortalPair,
} from '../engine/types'

export interface ZenTierDef {
  id: string
  index: number
  name: string
  badge: string
  tagline: string
  startStage: number
  accentColor: string
  bgFrom: string
  bgTo: string
  trayTint: string
  colorCount: 4 | 5 | 6
  /** Alternates between colorCount and colorCount + 1 on odd stages when true. */
  mixNextColor?: boolean
}

export const ZEN_TIERS: readonly ZenTierDef[] = [
  {
    id: 'meadow',
    index: 1,
    name: 'Sugar Meadow',
    badge: 'Warmup',
    tagline: 'Open boards, berry jelly & gentle biscuits',
    startStage: 1,
    accentColor: '#735497',
    bgFrom: '#ffead6',
    bgTo: '#d5c8f1',
    trayTint: '#8e5a49',
    colorCount: 4,
    mixNextColor: true,
  },
  {
    id: 'caramel',
    index: 2,
    name: 'Caramel Crossing',
    badge: 'Classic 100+',
    tagline: '5 colors, shaped boards, cocoa cages & portals',
    startStage: 100,
    accentColor: '#b45a1e',
    bgFrom: '#ffdfbc',
    bgTo: '#e3b290',
    trayTint: '#7a4526',
    colorCount: 5,
  },
  {
    id: 'licorice',
    index: 3,
    name: 'Licorice Labyrinth',
    badge: 'Veteran 500+',
    tagline: 'Split islands, licorice curtains & combo orders',
    startStage: 500,
    accentColor: '#6d2d73',
    bgFrom: '#f2d9f8',
    bgTo: '#c7a4dc',
    trayTint: '#552b59',
    colorCount: 5,
  },
  {
    id: 'chocolatier',
    index: 4,
    name: 'Grand Chocolatier',
    badge: 'Master 1500+',
    tagline: 'Gold padlocks, biscuit vaults & 5–6 color puzzles',
    startStage: 1500,
    accentColor: '#883a1d',
    bgFrom: '#ffdca8',
    bgTo: '#c8876d',
    trayTint: '#4f2924',
    colorCount: 5,
    mixNextColor: true,
  },
  {
    id: 'patisserie',
    index: 5,
    name: 'Royal Patisserie',
    badge: 'Grandmaster 3000+',
    tagline: '6 colors, portal cascades & maximum complexity',
    startStage: 3000,
    accentColor: '#a3214c',
    bgFrom: '#ffe1ec',
    bgTo: '#d49ec6',
    trayTint: '#63263d',
    colorCount: 6,
  },
] as const

export const ZEN_CHAPTER: ChapterDef = {
  id: 0,
  name: 'Zen Meadow',
  tagline: 'Unlimited moves — escalating puzzles at your own pace',
  accentColor: '#735497',
  bgFrom: '#ffead6',
  bgTo: '#d5c8f1',
  trayTint: '#b8764c',
  levelIds: [0],
}

/** Legacy 8×8 sandbox constant preserved for existing unit tests. */
export const ZEN_LEVEL: LevelDef = {
  id: 0,
  chapterId: 0,
  mode: 'zen',
  name: 'Endless Zen',
  subtitle: 'Match forever at your own pace',
  rows: 8,
  cols: 8,
  colors: ['red', 'orange', 'yellow', 'green', 'blue'],
  moves: 999,
  starThresholds: [5000, 15000, 35000],
  objectives: [],
  layout: Array.from({ length: 8 }, () => '........'),
}

export function getZenTierForStage(stage: number): ZenTierDef {
  const s = Math.max(1, Math.floor(stage))
  let active = ZEN_TIERS[0]
  for (const tier of ZEN_TIERS) {
    if (s >= tier.startStage) active = tier
  }
  return active
}

export function getZenChapterForStage(stage: number): ChapterDef {
  const tier = getZenTierForStage(stage)
  return {
    id: 0,
    name: tier.name,
    tagline: tier.tagline,
    accentColor: tier.accentColor,
    bgFrom: tier.bgFrom,
    bgTo: tier.bgTo,
    trayTint: tier.trayTint,
    levelIds: [0],
  }
}

/* -------------------------------------------------------------------------- */
/* Vetted 9×9 board templates (every playable cell reachable & refill-safe)   */
/* -------------------------------------------------------------------------- */

interface BoardTemplate {
  id: string
  minTier: number
  maxTier: number
  /** Grid rows of equal length (9×9 or 10×10): '.' playable, '#' cutout. */
  mask: string[]
  portals?: PortalPair[]
  conveyors?: ConveyorBelt[]
  /** Preferred columns to spawn Donut ingredients (always top-open). */
  donutCols: number[]
  /** True when the bottom row has clean playable chutes for Donut drops. */
  supportsDonuts: boolean
  /** True on templates with narrow 4-wide islands where 5-in-a-line Color Bombs are geometrically restricted. */
  narrowIslands?: boolean
}

function makeRowBelt(row: number, cols: number, dir: 'right' | 'left'): ConveyorBelt {
  const path: GridPos[] = []
  if (dir === 'right') {
    for (let c = 0; c < cols; c++) path.push({ row, col: c })
  } else {
    for (let c = cols - 1; c >= 0; c--) path.push({ row, col: c })
  }
  return { path }
}

function makeRectBelt(r1: number, c1: number, r2: number, c2: number): ConveyorBelt {
  const path: GridPos[] = []
  for (let c = c1; c <= c2; c++) path.push({ row: r1, col: c })
  for (let r = r1 + 1; r <= r2; r++) path.push({ row: r, col: c2 })
  for (let c = c2 - 1; c >= c1; c--) path.push({ row: r2, col: c })
  for (let r = r2 - 1; r > r1; r--) path.push({ row: r, col: c1 })
  return { path }
}

const TEMPLATES: readonly BoardTemplate[] = [
  {
    id: 'open',
    minTier: 1,
    maxTier: 2,
    mask: [
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
    ],
    donutCols: [1, 4, 7],
    supportsDonuts: true,
  },
  {
    id: 'corners',
    minTier: 1,
    maxTier: 3,
    mask: [
      '#.......#',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '#.......#',
    ],
    donutCols: [2, 4, 6],
    supportsDonuts: true,
  },
  {
    id: 'diamond',
    minTier: 1,
    maxTier: 3,
    mask: [
      '##.....##',
      '#.......#',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '#.......#',
      '##.....##',
    ],
    donutCols: [2, 4, 6],
    supportsDonuts: true,
  },
  {
    id: 'hourglass',
    minTier: 2,
    maxTier: 5,
    mask: [
      '.........',
      '.........',
      '#.......#',
      '##.....##',
      '###...###',
      '##.....##',
      '#.......#',
      '.........',
      '.........',
    ],
    donutCols: [3, 4, 5],
    supportsDonuts: true,
  },
  {
    id: 'twin-pillars',
    minTier: 2,
    maxTier: 5,
    mask: [
      '.........',
      '.........',
      '..#...#..',
      '..#...#..',
      '..#...#..',
      '..#...#..',
      '..#...#..',
      '.........',
      '.........',
    ],
    donutCols: [0, 4, 8],
    supportsDonuts: true,
  },
  {
    id: 'cross-vault',
    minTier: 2,
    maxTier: 5,
    mask: [
      '##.....##',
      '##.....##',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '##.....##',
      '##.....##',
    ],
    donutCols: [2, 4, 6],
    supportsDonuts: true,
  },
  {
    id: 'portal-crisscross',
    minTier: 2,
    maxTier: 5,
    mask: [
      '.........',
      '.........',
      '.........',
      '.........',
      '#########',
      '.........',
      '.........',
      '.........',
      '.........',
    ],
    portals: [
      { channel: 0, from: { row: 3, col: 1 }, to: { row: 5, col: 7 } },
      { channel: 1, from: { row: 3, col: 4 }, to: { row: 5, col: 4 } },
      { channel: 2, from: { row: 3, col: 7 }, to: { row: 5, col: 1 } },
    ],
    donutCols: [1, 4, 7],
    supportsDonuts: true,
  },
  {
    id: 'portal-wings',
    minTier: 3,
    maxTier: 5,
    mask: [
      '....#....',
      '....#....',
      '....#....',
      '....#....',
      '#########',
      '.........',
      '.........',
      '.........',
      '.........',
    ],
    portals: [
      { channel: 0, from: { row: 3, col: 1 }, to: { row: 5, col: 2 } },
      { channel: 1, from: { row: 3, col: 3 }, to: { row: 5, col: 4 } },
      { channel: 2, from: { row: 3, col: 7 }, to: { row: 5, col: 6 } },
    ],
    donutCols: [1, 3, 7],
    supportsDonuts: true,
    narrowIslands: true,
  },
  {
    id: 'twin-towers',
    minTier: 3,
    maxTier: 5,
    mask: [
      '....#....',
      '....#....',
      '....#....',
      '....#....',
      '.........',
      '....#....',
      '....#....',
      '....#....',
      '....#....',
    ],
    portals: [
      { channel: 0, from: { row: 3, col: 1 }, to: { row: 5, col: 7 } },
      { channel: 1, from: { row: 3, col: 7 }, to: { row: 5, col: 1 } },
    ],
    donutCols: [1, 2, 6, 7],
    supportsDonuts: true,
    narrowIslands: true,
  },
  {
    id: 'checker-choke',
    minTier: 3,
    maxTier: 5,
    mask: [
      '.........',
      '.........',
      '.#..#..#.',
      '.........',
      '..#...#..',
      '.........',
      '.#..#..#.',
      '.........',
      '.........',
    ],
    donutCols: [0, 3, 5, 8],
    supportsDonuts: true,
  },
  {
    id: 'portal-citadel',
    minTier: 4,
    maxTier: 5,
    mask: [
      '#.......#',
      '.........',
      '.........',
      '.........',
      '#########',
      '.........',
      '.........',
      '.........',
      '#.......#',
    ],
    portals: [
      { channel: 0, from: { row: 3, col: 1 }, to: { row: 5, col: 7 } },
      { channel: 1, from: { row: 3, col: 4 }, to: { row: 5, col: 4 } },
      { channel: 2, from: { row: 3, col: 7 }, to: { row: 5, col: 1 } },
    ],
    donutCols: [1, 4, 7],
    supportsDonuts: true,
  },
  {
    id: 'royal-vault',
    minTier: 4,
    maxTier: 5,
    mask: [
      '.........',
      '....#....',
      '..#...#..',
      '.........',
      '###...###',
      '.........',
      '..#...#..',
      '....#....',
      '.........',
    ],
    portals: [
      { channel: 0, from: { row: 3, col: 0 }, to: { row: 5, col: 8 } },
      { channel: 1, from: { row: 3, col: 8 }, to: { row: 5, col: 0 } },
    ],
    donutCols: [1, 3, 5, 7],
    supportsDonuts: true,
  },
  {
    id: 'mega-ribbons-10x10',
    minTier: 3,
    maxTier: 5,
    mask: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
    ],
    conveyors: [makeRowBelt(3, 10, 'right'), makeRowBelt(6, 10, 'left')],
    donutCols: [1, 4, 8],
    supportsDonuts: true,
  },
  {
    id: 'mega-carousel-10x10',
    minTier: 4,
    maxTier: 5,
    mask: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
    ],
    conveyors: [makeRectBelt(2, 2, 7, 7)],
    donutCols: [1, 4, 8],
    supportsDonuts: true,
  },
]

const COLOR_LABELS: Record<CandyColor, string> = {
  red: 'Red candies',
  orange: 'Orange candies',
  yellow: 'Yellow candies',
  green: 'Green candies',
  blue: 'Blue candies',
  purple: 'Purple candies',
}

const COMBO_CATALOG: readonly { kind: ComboKind; label: string; minTier: number; maxColors: number; maxTarget: number }[] = [
  { kind: 'striped-striped', label: 'Striped + Striped', minTier: 2, maxColors: 6, maxTarget: 2 },
  { kind: 'seeker-striped', label: 'Fish + Striped', minTier: 2, maxColors: 6, maxTarget: 2 },
  { kind: 'striped-wrapped', label: 'Striped + Wrapped', minTier: 2, maxColors: 5, maxTarget: 1 },
  { kind: 'seeker-wrapped', label: 'Fish + Wrapped', minTier: 3, maxColors: 5, maxTarget: 1 },
  { kind: 'bomb-color', label: 'Bomb + Color', minTier: 3, maxColors: 5, maxTarget: 1 },
  { kind: 'wrapped-wrapped', label: 'Wrapped + Wrapped', minTier: 3, maxColors: 5, maxTarget: 1 },
  { kind: 'bomb-striped', label: 'Bomb + Striped', minTier: 3, maxColors: 5, maxTarget: 1 },
]

const ADJECTIVES = [
  'Glazed', 'Frosted', 'Velvet', 'Spiced', 'Gilded', 'Caramel', 'Crystal', 'Midnight',
  'Ribbon', 'Truffle', 'Praline', 'Cinnamon', 'Berry', 'Royal', 'Honeyed', 'Obsidian',
] as const

const NOUNS = [
  'Spiral', 'Vault', 'Crossing', 'Garden', 'Tower', 'Parlor', 'Cascade', 'Citadel',
  'Labyrinth', 'Gallery', 'Courtyard', 'Atrium', 'Fountain', 'Terrace', 'Pavilion', 'Crown',
] as const

function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]
}

function posKey(r: number, c: number): string {
  return `${r},${c}`
}

/**
 * Generates a deterministic, solvable, unlimited-move Zen puzzle for any Stage (1..∞).
 * Complexity scales automatically across the 5 candy-themed tiers — zero manual toggles needed.
 */
export function getZenStageLevel(stageNumber: number): LevelDef {
  const stage = Math.max(1, Math.floor(stageNumber))
  const tier = getZenTierForStage(stage)
  const rng = createSeededRng((Math.imul(stage, 2654435761) ^ 0x9e3779b9) >>> 0)

  const eligibleTemplates = TEMPLATES.filter((t) => tier.index >= t.minTier && tier.index <= t.maxTier)
  const tpl = pick(eligibleTemplates.length ? eligibleTemplates : TEMPLATES, rng)

  const colorCount =
    tier.mixNextColor && stage % 2 === 0
      ? Math.min(6, tier.colorCount + 1)
      : tier.colorCount
  const colors = ALL_CANDY_COLORS.slice(0, colorCount)

  const rows = tpl.mask.length
  const cols = tpl.mask[0]?.length ?? 9
  const grid: string[][] = tpl.mask.map((line) => line.split(''))

  // Protect portal cells, conveyor tracks, and top refill row from solid blockers so flow never deadlocks.
  const portalCells = new Set<string>()
  for (const p of tpl.portals ?? []) {
    portalCells.add(posKey(p.from.row, p.from.col))
    portalCells.add(posKey(p.to.row, p.to.col))
  }
  const conveyorCells = new Set<string>()
  for (const belt of tpl.conveyors ?? []) {
    for (const p of belt.path) conveyorCells.add(posKey(p.row, p.col))
  }

  // Decide puzzle archetype (varied every stage while respecting tier mechanics).
  const hasDonuts = tpl.supportsDonuts && (stage % 4 === 0 || (tier.index >= 4 && stage % 3 === 0))
  const hasJelly = !hasDonuts || rng() < 0.72
  const hasCombo = tier.index >= 2 && (stage % 3 === 1 || tier.index >= 4)
  const hasLicorice = tier.index >= 2 && (stage % 2 === 1 || tier.index >= 3)
  const hasChocolate = tier.index >= 3 && rng() < 0.65

  // Collect symmetric interior pairs (rows 1..rows-2) for pleasing Candy Crush geometry.
  const innerPairs: Array<[number, number, number]> = []
  const halfCols = Math.floor((cols - 1) / 2)
  for (let r = 1; r <= rows - 2; r++) {
    for (let c = 0; c <= halfCols; c++) {
      const mirror = cols - 1 - c
      if (grid[r][c] !== '.' || grid[r][mirror] !== '.') continue
      if (portalCells.has(posKey(r, c)) || portalCells.has(posKey(r, mirror))) continue
      if (conveyorCells.has(posKey(r, c)) || conveyorCells.has(posKey(r, mirror))) continue
      innerPairs.push([r, c, mirror])
    }
  }
  // Shuffle pairs deterministically.
  for (let i = innerPairs.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[innerPairs[i], innerPairs[j]] = [innerPairs[j], innerPairs[i]]
  }

  let cursor = 0
  const takePair = (): [number, number, number] | null => {
    if (cursor >= innerPairs.length) return null
    return innerPairs[cursor++]
  }

  const placeSym = (pair: [number, number, number], ch: string) => {
    const [r, c, m] = pair
    grid[r][c] = ch
    grid[r][m] = ch
  }

  // 1. Frosted Biscuits (layers ramp by tier: 1-2 in Tier 1, 2-3 in Tiers 2-5).
  const biscuitPairs = tier.index === 1 ? 2 + Math.floor(rng() * 2) : Math.min(6, 2 + tier.index + Math.floor(rng() * 2))
  for (let i = 0; i < biscuitPairs; i++) {
    const pair = takePair()
    if (!pair) break
    const maxLayer = tier.index === 1 ? 2 : 3
    const minLayer = tier.index >= 4 ? 2 : 1
    const layer = minLayer + Math.floor(rng() * (maxLayer - minLayer + 1))
    placeSym(pair, String(layer))
  }

  // 2. Static Dark Chocolate walls (Tiers 3-5).
  if (hasChocolate) {
    const chocPairs = tier.index >= 5 ? 3 : 2
    for (let i = 0; i < chocPairs; i++) {
      const pair = takePair()
      if (!pair) break
      // Keep row 1 clear of chocolate so spawns always fan out smoothly.
      if (pair[0] <= 1) continue
      placeSym(pair, 'C')
    }
  }

  // 3. Stacked Locks (Ice L -> Cocoa M -> Gold Padlock K), capped so boards stay tactical rather than gridlocked.
  const lockPairs = tier.index === 1 ? 1 + Math.floor(rng() * 2) : Math.min(3, 1 + Math.ceil(tier.index * 0.5))
  for (let i = 0; i < lockPairs; i++) {
    const pair = takePair()
    if (!pair) break
    let ch = 'L'
    if (tier.index >= 4 && i === 0) ch = 'K'
    else if (tier.index >= 3 && i === 0) ch = 'K'
    else if (tier.index >= 2 && i <= 1) ch = 'M'
    placeSym(pair, ch)
  }

  // 4. Striped-blocking Licorice Swirls (Tiers 2-5).
  let licoricePlaced = 0
  if (hasLicorice) {
    const licPairs = Math.min(5, tier.index + Math.floor(rng() * 2))
    for (let i = 0; i < licPairs; i++) {
      const pair = takePair()
      if (!pair) break
      placeSym(pair, 'S')
      licoricePlaced += pair[1] === pair[2] ? 1 : 2
    }
  }

  // 5. Jelly tiles across remaining playable cells (including beneath Licorice Swirls on high tiers!).
  let jellyCount = 0
  if (hasJelly) {
    const jellyTargetPairs = Math.min(18, 6 + tier.index * 3)
    let placedPairs = 0
    for (let r = 2; r <= rows - 2 && placedPairs < jellyTargetPairs; r++) {
      for (let c = 0; c <= halfCols && placedPairs < jellyTargetPairs; c++) {
        const m = cols - 1 - c
        const a = grid[r][c]
        const b = grid[r][m]
        if ((a === '.' || (tier.index >= 3 && a === 'S')) && (b === '.' || (tier.index >= 3 && b === 'S'))) {
          if (rng() < 0.62) {
            grid[r][c] = a === 'S' ? 's' : 'j'
            grid[r][m] = b === 'S' ? 's' : 'j'
            placedPairs++
          }
        }
      }
    }
    // Count exact jelly cells so objective target always matches the board 100%.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] === 'j' || grid[r][c] === 's') jellyCount++
      }
    }
  }

  // 6. Donut exit chutes on the lowest playable cell of EVERY column (excluding portalOut cells that warp downward).
  let ingredientSpawns: IngredientSpawnRule[] | undefined
  let donutCount = 0
  if (hasDonuts) {
    donutCount = Math.min(4, 1 + Math.ceil(tier.index * 0.6))
    const portalOutKeys = new Set((tpl.portals ?? []).map((p) => posKey(p.from.row, p.from.col)))
    for (let c = 0; c < cols; c++) {
      let bottomR = -1
      for (let r = rows - 1; r >= 0; r--) {
        if (grid[r][c] !== '#') {
          bottomR = r
          break
        }
      }
      if (bottomR < 0 || portalOutKeys.has(posKey(bottomR, c))) continue
      if (grid[bottomR][c] === 'j' || grid[bottomR][c] === 's') {
        grid[bottomR][c] = 'e'
      } else {
        grid[bottomR][c] = 'E'
      }
    }
    // Re-count exact jelly & licorice after marking 'e' / 'E' exits.
    jellyCount = 0
    licoricePlaced = 0
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] === 'j' || grid[r][c] === 's' || grid[r][c] === 'e') jellyCount++
        if (grid[r][c] === 'S' || grid[r][c] === 's') licoricePlaced++
      }
    }
    ingredientSpawns = [
      {
        type: 'cherry',
        count: donutCount,
        maxOnBoard: Math.min(2, donutCount),
        spawnCols: tpl.donutCols,
      },
    ]
  }

  // 7. Assemble 2–3 veteran objectives cleanly.
  const objectives: ObjectiveTarget[] = []
  if (jellyCount > 0) {
    objectives.push({ id: 'jelly', kind: 'jelly', label: 'Clear Jelly', target: jellyCount })
  }
  if (donutCount > 0) {
    objectives.push({
      id: 'ing-cherry',
      kind: 'ingredients',
      ingredient: 'cherry',
      label: donutCount === 1 ? 'Frosted Donut' : 'Frosted Donuts',
      target: donutCount,
    })
  }
  if (hasCombo && objectives.length < 3) {
    const eligibleCombos = COMBO_CATALOG.filter(
      (c) => tier.index >= c.minTier && colorCount <= c.maxColors && (!tpl.narrowIslands || !c.kind.startsWith('bomb-')),
    )
    const comboDef = pick(eligibleCombos.length ? eligibleCombos : COMBO_CATALOG.slice(0, 2), rng)
    const count = colorCount < 6 && tier.index >= 4 && comboDef.maxTarget >= 2 ? 2 : 1
    objectives.push({
      id: `combo-${comboDef.kind}`,
      kind: 'combo',
      combo: comboDef.kind,
      label: comboDef.label,
      target: count,
    })
  }
  if (licoricePlaced >= 4 && objectives.length < 3 && rng() < 0.45) {
    objectives.push({
      id: 'order-licorice',
      kind: 'order',
      licorice: true,
      label: 'Licorice Swirls',
      target: Math.min(licoricePlaced, 4 + tier.index),
    })
  }
  if (objectives.length < 2) {
    const orderColor = pick(colors, rng)
    objectives.push({
      id: `order-${orderColor}`,
      kind: 'order',
      color: orderColor,
      label: COLOR_LABELS[orderColor],
      target: 28 + tier.index * 10,
    })
  }

  const name = `${pick(ADJECTIVES, rng)} ${pick(NOUNS, rng)}`
  const baseScore = 4000 + tier.index * 2500

  return {
    id: 0,
    chapterId: 0,
    mode: 'zen',
    zenStage: stage,
    zenTierId: tier.id,
    name,
    subtitle: `${tier.name} · Stage ${stage}`,
    rows,
    cols,
    colors: [...colors],
    moves: 999,
    starThresholds: [baseScore, Math.round(baseScore * 2.1), Math.round(baseScore * 3.6)],
    objectives,
    layout: grid.map((r) => r.join('')),
    ...(ingredientSpawns ? { ingredientSpawns } : {}),
    ...(tpl.portals ? { portals: tpl.portals } : {}),
    ...(tpl.conveyors ? { conveyors: tpl.conveyors } : {}),
  }
}
