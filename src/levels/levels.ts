import { ALL_CANDY_COLORS } from '../engine/types'
import type {
  CandyColor, ComboKind, ConveyorBelt, GridPos, IngredientSpawnRule, IngredientType, LevelDef, ObjectiveTarget, PortalPair, SpecialType,
} from '../engine/types'

type LevelOptions = Pick<LevelDef, 'ingredientSpawns' | 'portals' | 'conveyors' | 'tutorialHint'>

function countLayoutJelly(layout: string[]): number {
  let n = 0
  for (const row of layout) {
    for (const ch of row) {
      if (ch === 'j' || ch === 'e' || ch === 's') n += 1
      else if (ch === 'J') n += 2
    }
  }
  return n
}

function level(
  id: number, name: string, subtitle: string, colorCount: number, moves: number,
  starThresholds: LevelDef['starThresholds'], objectives: ObjectiveTarget[], layout: string[],
  options: LevelOptions = {},
): LevelDef {
  const resolvedObjectives = objectives.map((o) =>
    o.kind === 'jelly' && o.target === 0 ? { ...o, target: countLayoutJelly(layout) } : o,
  )
  return {
    id, chapterId: Math.ceil(id / 5), name, subtitle, rows: layout.length, cols: layout[0].length,
    colors: ALL_CANDY_COLORS.slice(0, colorCount), moves, starThresholds, objectives: resolvedObjectives, layout, ...options,
  }
}

const score = (target: number): ObjectiveTarget => ({ id: 'score', kind: 'score', label: 'Score', target })
const jelly = (target = 0): ObjectiveTarget => ({ id: 'jelly', kind: 'jelly', label: 'Jelly', target })
const colorOrder = (color: CandyColor, target: number): ObjectiveTarget => ({
  id: color, kind: 'order', color, target, label: color[0].toUpperCase() + color.slice(1),
})
const specialOrder = (special: SpecialType, label: string, target: number): ObjectiveTarget => ({
  id: special, kind: 'order', special, label, target,
})
const licoriceOrder = (target: number): ObjectiveTarget => ({
  id: 'licorice', kind: 'order', licorice: true, label: 'Licorice Swirls', target,
})
const comboOrder = (combo: ComboKind, label: string, target: number): ObjectiveTarget => ({
  id: `combo-${combo}`, kind: 'combo', combo, label, target,
})
const ingredients = (ingredient: IngredientType, target: number): ObjectiveTarget => ({
  id: ingredient, kind: 'ingredients', ingredient, target,
  label: target === 1 ? 'Donut' : 'Donuts',
})
const spawn = (type: IngredientType, count: number, spawnCols: number[], maxOnBoard = 1): IngredientSpawnRule => ({
  type, count, spawnCols, maxOnBoard,
})
const portal = (channel: 0 | 1 | 2, fromRow: number, fromCol: number, toRow: number, toCol: number): PortalPair => ({
  channel, from: { row: fromRow, col: fromCol }, to: { row: toRow, col: toCol },
})
const rowBelt = (row: number, startCol: number, endCol: number, dir: 'right' | 'left'): ConveyorBelt => {
  const path: GridPos[] = []
  if (dir === 'right') {
    for (let c = startCol; c <= endCol; c++) path.push({ row, col: c })
  } else {
    for (let c = endCol; c >= startCol; c--) path.push({ row, col: c })
  }
  return { path }
}
const rectBelt = (r1: number, c1: number, r2: number, c2: number, dir: 'cw' | 'ccw' = 'cw'): ConveyorBelt => {
  const path: GridPos[] = []
  for (let c = c1; c <= c2; c++) path.push({ row: r1, col: c })
  for (let r = r1 + 1; r <= r2; r++) path.push({ row: r, col: c2 })
  for (let c = c2 - 1; c >= c1; c--) path.push({ row: r2, col: c })
  for (let r = r2 - 1; r > r1; r--) path.push({ row: r, col: c1 })
  return { path: dir === 'cw' ? path : [path[0], ...path.slice(1).reverse()] }
}

export const LEVELS: LevelDef[] = [
  // Sugar Meadow
  level(1, 'First Pick', 'A strawberry picnic', 4, 20, [800, 2000, 4000],
    [score(800)], [
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
    ], { tutorialHint: 'Swap neighboring candies to make a line of three. Match four in a line to make a striped candy.' }),
  level(2, 'Ribbon Candy', 'Stripes across the meadow', 4, 22, [1000, 2500, 5000],
    [colorOrder('red', 22)], [
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
    ], { tutorialHint: 'Match a striped candy to clear its whole row or column. Look at the stripe direction before you swap.' }),
  level(3, 'Picnic Parcel', 'A sweet with a surprise inside', 4, 23, [1200, 2900, 5700],
    [score(1200), colorOrder('yellow', 18)], [
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
    ], { tutorialHint: 'Join two matches in an L or T shape to make a wrapped candy. Match it to blast nearby tiles twice.' }),
  level(4, 'Sugar Comet', 'A trail of rainbow sugar', 5, 24, [1300, 3200, 6100],
    [score(1300), colorOrder('blue', 18)], [
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
      '.........',
    ], { tutorialHint: 'Match five in a straight line to make a color bomb. Swap it with any ordinary candy to clear that color.' }),
  level(5, 'Picnic Finale', 'Two sweets in one swap', 5, 25, [1600, 3600, 6800],
    [score(1600), colorOrder('red', 24), colorOrder('orange', 22)], [
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
    ], { tutorialHint: 'Swap two neighboring special candies to combine their powers. Try a striped candy with a wrapped candy to clear three rows and three columns.' }),

  // Jelly Gardens
  level(6, 'Jelly Bed', 'Glaze beneath the flowers', 4, 20, [1200, 3000, 5800],
    [jelly(16)], [
      '.......',
      '..jj...',
      '.jjjj..',
      '.jjjj..',
      '..jjjj.',
      '...jj..',
      '.......',
    ], { tutorialHint: 'Match a candy sitting on a pink jelly tile to clear the glaze underneath.' }),
  level(7, 'Glazed Diamond', 'A berry at each point', 4, 24, [1500, 3600, 6900],
    [jelly(16)], [
      '##...##',
      '#..j..#',
      '..jjj..',
      '.jjjjj.',
      '..jjj..',
      '#.jjj.#',
      '##.j.##',
    ]),
  level(8, 'Mint Bridge', 'Across the berry brook', 4, 25, [1800, 4100, 7600],
    [jelly(21)], [
      '...###...',
      '.j.###.j.',
      '.j.###.j.',
      '.jjjjjjj.',
      '.j.###.j.',
      '.j.###.j.',
      'jj.###.jj',
      '.j.###.j.',
    ]),
  level(9, 'Twin Islands', 'Two banks of berry glaze', 4, 26, [2000, 4500, 8200],
    [jelly(20)], [
      '....#....',
      '.jj.#.jj.',
      '.jj.#.jj.',
      '.jj.#.jj.',
      '..j.#.j..',
      '.jj.#.jj.',
      '....#....',
      '.j..#..j.',
    ]),
  level(10, 'Glasshouse', 'A glazed frame around the courtyard', 4, 28, [2400, 5000, 9000],
    [jelly(22)], [
      '..jjjj..',
      '.j....j.',
      'j..##..j',
      'j..##..j',
      'j..##..j',
      'j..##..j',
      '.j....j.',
      '.jjjjjj.',
    ]),

  // Frosting Peaks
  level(11, 'Vanilla Flurry', 'The first snow on the trail', 4, 21, [1300, 3200, 6200],
    [colorOrder('orange', 28)], [
      '.......',
      '.......',
      '.......',
      '..1.1..',
      '.1...1.',
      '..111..',
      '.......',
    ], { tutorialHint: 'Match beside frosting or hit it with a special candy to chip off a layer.' }),
  level(12, 'Icing Ledges', 'Two layers deep', 5, 25, [1800, 4200, 7800],
    [colorOrder('red', 24), colorOrder('green', 24)], [
      '........',
      '........',
      '.11..11.',
      '..2..2..',
      '........',
      '.2.11.2.',
      '..2..2..',
      '........',
    ]),
  level(13, 'Ribbon Run', 'Horizontal stripes across the ridge', 4, 28, [2100, 4800, 8600],
    [specialOrder('striped-h', 'Horizontal striped candies', 1), colorOrder('red', 26)], [
      '.........',
      '.........',
      '...111...',
      '.2.....2.',
      '.2..3..2.',
      '...121...',
      '.1.....1.',
      '.........',
    ], { tutorialHint: 'Make a horizontal striped candy and use it to sweep across an icing ledge.' }),
  level(14, 'Wrapped Summit', 'A parcel for the climb', 4, 29, [2200, 5100, 9200],
    [specialOrder('wrapped', 'Wrapped candies', 1), colorOrder('yellow', 30)], [
      '.........',
      '.........',
      '..1...1..',
      '.2..3..2.',
      '...323...',
      '.1.....1.',
      '..2...2..',
      '.........',
      '.........',
    ]),
  level(15, 'The Sugar Ridge', 'A triple-layer icing crest', 4, 30, [2500, 5600, 9900],
    [specialOrder('wrapped', 'Wrapped candies', 1), colorOrder('red', 32), colorOrder('green', 32)], [
      '.........',
      '.........',
      '.11...11.',
      '..2...2..',
      '...333...',
      '..2...2..',
      '.11...11.',
      '.........',
      '.........',
    ]),

  // Donut Orchard
  level(16, 'Donut Chute', 'The first frosted donut', 4, 22, [1300, 3400, 6500],
    [ingredients('cherry', 1)], [
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
      'EEEEEEE',
    ], { ingredientSpawns: [spawn('cherry', 1, [3])],
      tutorialHint: 'Clear candies below a frosted donut to drop it off the bottom edge.' }),
  level(17, 'Frosted Hollow', 'Two paths to the baskets', 4, 24, [1600, 4000, 7500],
    [ingredients('cherry', 2)], [
      '........',
      '........',
      '...LL...',
      '.L....L.',
      '....L...',
      '...L....',
      '........',
      'EEEEEEEE',
    ], { ingredientSpawns: [spawn('cherry', 2, [2, 5])],
      tutorialHint: 'Match a locked candy in place to free it, and drop both donuts off the bottom.' }),
  level(18, 'Paired Baskets', 'Two donuts side by side', 4, 26, [1800, 4300, 8000],
    [ingredients('cherry', 2)], [
      '.........',
      '.........',
      '..L...L..',
      '...L.L...',
      '.L.....L.',
      '..L...L..',
      '....L....',
      '.........',
      'EEEEEEEEE',
    ], { ingredientSpawns: [spawn('cherry', 2, [2, 6])] }),
  level(19, 'Orchard Glaze', 'Two-tier locks & berry glaze', 4, 28, [2000, 4700, 8600],
    [ingredients('cherry', 2), jelly(14)], [
      '.........',
      '.........',
      '...LML...',
      '..j...j..',
      '.jj.M.jj.',
      '..j.L.j..',
      '...jjj...',
      '....j....',
      'EEeEEEeEE',
    ], { ingredientSpawns: [spawn('cherry', 2, [2, 6])],
      tutorialHint: 'Cocoa cage shells crack from any neighboring match down to Ice; match the candy inside Ice to free it.' }),
  level(20, 'Harvest Gate', 'Gold padlocks guard the gate', 4, 30, [2400, 5300, 9600],
    [ingredients('cherry', 3), colorOrder('orange', 24)], [
      '.........',
      '.........',
      '..L.M.L..',
      '.L.....L.',
      '..M.K.M..',
      '...L.L...',
      '.L..M..L.',
      '.........',
      'EEEEEEEEE',
    ], { ingredientSpawns: [spawn('cherry', 3, [2, 4, 6])],
      tutorialHint: 'Gold & Cocoa outer shells crack from any adjacent match (Gold → Cocoa → Ice); then match the color inside Ice!' }),

  // Truffle Palace
  level(21, 'Cocoa Foyer', 'A quiet corner of dark chocolate', 4, 22, [1500, 3700, 7000],
    [colorOrder('red', 24), score(1500)], [
      '........',
      '........',
      '........',
      '........',
      '........',
      '.C......',
      '.C......',
      '........',
    ], { tutorialHint: 'Match beside a dark chocolate block or hit it with a special candy to break through.' }),
  level(22, 'Ganache Gallery', 'Berry glaze between cocoa walls', 4, 27, [2000, 4800, 8600],
    [jelly(20)], [
      '.........',
      '.........',
      '...jjj...',
      '.C.jjj.C.',
      '.C.jjj.C.',
      '...jjj...',
      '..jjjjj..',
      '...jjj...',
    ]),
  level(23, 'Caramel Court', 'A wrapped sweet for the royal order', 4, 29, [2300, 5400, 9500],
    [specialOrder('wrapped', 'Wrapped candies', 1), colorOrder('orange', 32)], [
      '.........',
      '.........',
      '.1.....1.',
      '...2.2...',
      '.C..3..C.',
      '..C...C..',
      '.1.....1.',
      '....M....',
      '.........',
    ]),
  level(24, 'Crowned Donut', 'Donuts through the truffle hall', 4, 30, [2600, 5900, 10400],
    [ingredients('cherry', 2), jelly(17)], [
      '.........',
      '.........',
      '...1.1...',
      '.C.jjj.C.',
      '.C.jjj.C.',
      '..j.M.j..',
      '..jjjjj..',
      '...j.j...',
      'EEeEEEeEE',
    ], { ingredientSpawns: [spawn('cherry', 2, [2, 6])] }),
  level(25, 'The Gilded Truffle', 'The chocolatier’s final course', 4, 32, [3000, 6800, 12000],
    [jelly(23), ingredients('cherry', 2), colorOrder('red', 34)], [
      '.........',
      '.........',
      '..j111j..',
      '.C.jjj.C.',
      '..jjKjj..',
      '.C.jjj.C.',
      '..jjjjj..',
      '.jj...jj.',
      'EEeEEEeEE',
    ], { ingredientSpawns: [spawn('cherry', 2, [2, 6])] }),

  // Chapter 6: Licorice Spire (Levels 26–30) — Licorice Swirls & Combo Orders
  level(26, 'Swirl Gate', 'Licorice swirls stop striped beams', 5, 24, [3200, 7200, 13000],
    [jelly(), licoriceOrder(8)], [
      '.........',
      '.........',
      '.S.S.S.S.',
      '..jjjjj..',
      '.SjjjjjS.',
      '..jjjjj..',
      '.S.S.S.S.',
      '..jjjjj..',
      '.........',
    ], { tutorialHint: 'Licorice Swirls stop Striped lasers in their tracks! Clear them with neighboring matches, Wrapped blasts, or Fish.' }),
  level(27, 'Obsidian Weave', 'Through the hourglass waist', 5, 24, [3500, 7800, 14000],
    [jelly(), licoriceOrder(10)], [
      '.........',
      '.S.....S.',
      '#..jjj..#',
      '##jSMsj##',
      '###sMs###',
      '##jSMsj##',
      '#..jjj..#',
      '.S.1.1.S.',
      '.........',
    ]),
  level(28, 'Twin Spiral', 'Donuts threaded between licorice pillars', 5, 25, [3800, 8400, 15000],
    [ingredients('cherry', 2), jelly()], [
      '.........',
      '.........',
      '..#S.S#..',
      '.j#jjj#j.',
      '.S#jMj#S.',
      '.j#jjj#j.',
      '..#S.S#..',
      '.jj...jj.',
      'EEeEEEeEE',
    ], { ingredientSpawns: [spawn('cherry', 2, [1, 4, 7], 2)] }),
  level(29, 'Striped Snare', 'Swap two striped candies together', 5, 30, [4000, 8800, 15800],
    [comboOrder('striped-striped', 'Striped + Striped', 2), jelly()], [
      '#.......#',
      '.........',
      '..2S.S2..',
      '..jjjjj..',
      '.Sj1K1jS.',
      '..jjjjj..',
      '..2S.S2..',
      '.........',
      '#.......#',
    ], { tutorialHint: 'Combo Order! Swap two Striped candies directly with each other to clear a cross and score the combo.' }),
  level(30, 'Spire Keep', 'Padlocks & swirls guard the vault', 5, 26, [4400, 9600, 17000],
    [comboOrder('striped-wrapped', 'Striped + Wrapped', 1), jelly()], [
      '##.....##',
      '##.....##',
      '..S.M.S..',
      '.j2jjj2j.',
      '.jSKjKSj.',
      '.j2jjj2j.',
      '..S.M.S..',
      '##.jjj.##',
      '##.....##',
    ]),

  // Chapter 7: Portal Terrace (Levels 31–35) — Split Islands & Teleporter Portals
  level(31, 'Split Stream', 'Candies & donuts warp across the gap', 5, 25, [4200, 9200, 16400],
    [ingredients('cherry', 2), jelly()], [
      '.........',
      '.........',
      '..1...1..',
      '.........',
      '#########',
      '..jjjjj..',
      '.jj.M.jj.',
      '..jjjjj..',
      'EEeEEEeEE',
    ], {
      ingredientSpawns: [spawn('cherry', 2, [1, 4, 7], 2)],
      portals: [portal(0, 3, 1, 5, 7), portal(1, 3, 4, 5, 4), portal(2, 3, 7, 5, 1)],
      tutorialHint: 'Glowing Teleporter Portals warp falling candies and Donuts across the gap between islands!',
    }),
  level(32, 'Crisscross Falls', 'Two upper wings feeding one vault', 5, 25, [4500, 9800, 17500],
    [ingredients('cherry', 3), jelly()], [
      '...###...',
      '...###...',
      '.S.###.S.',
      '...###...',
      '#########',
      '#..jjj..#',
      '#jS2K2Sj#',
      '#.jjjjj.#',
      '#EEeEeEE#',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [0, 2, 8], 2)],
      portals: [portal(0, 3, 0, 5, 3), portal(1, 3, 2, 5, 4), portal(2, 3, 8, 5, 5)],
    }),
  level(33, 'Twin Towers', 'Two spires bridged by a single lane', 5, 30, [4700, 10200, 18200],
    [comboOrder('striped-wrapped', 'Striped + Wrapped', 1), jelly()], [
      '....#....',
      '.S..#..S.',
      '.jj.#.jj.',
      '....#....',
      '..2.K.2..',
      '.jj.#.jj.',
      '.jM.#.Mj.',
      '.jj.#.jj.',
      '....#....',
    ], {
      portals: [portal(0, 3, 1, 5, 7), portal(1, 3, 7, 5, 1)],
    }),
  level(34, 'Mirror Chutes', 'Crisscross portals over the chasm', 5, 26, [5000, 11000, 19500],
    [ingredients('cherry', 3), jelly()], [
      '#.......#',
      '..S...S..',
      '.C..1..C.',
      '.........',
      '#########',
      '..jjjjj..',
      '.j2jMj2j.',
      'E.jjjjj.E',
      '#EEeEeEE#',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 4, 7], 2)],
      portals: [portal(0, 3, 1, 5, 7), portal(1, 3, 4, 5, 4), portal(2, 3, 7, 5, 1)],
    }),
  level(35, 'Grand Concourse', 'Swedish Fish & stripes across the moat', 5, 30, [5400, 11800, 21000],
    [comboOrder('seeker-striped', 'Fish + Striped', 1), jelly()], [
      '.........',
      '....#....',
      '..#S.S#..',
      '.........',
      '###jKj###',
      '.jj...jj.',
      '..#2j2#..',
      '.jj.#.jj.',
      '...jjj...',
    ], {
      portals: [portal(0, 3, 0, 5, 8), portal(1, 3, 8, 5, 0)],
    }),

  // Chapter 8: Velvet Vault (Levels 36–40) — Six-Flavor Craft & Tactical Combos
  level(36, 'Six-Flavor Parlor', 'All six candies enter the parlor', 6, 32, [5500, 12000, 21500],
    [comboOrder('striped-striped', 'Striped + Striped', 1), jelly()], [
      '#.......#',
      '.........',
      '..S.M.S..',
      '.j2jjj2j.',
      '.jjjKjjj.',
      '.j2jjj2j.',
      '..S.M.S..',
      '.........',
      '#.......#',
    ]),
  level(37, 'Ganache Fortress', 'Chocolate & biscuits choke the waist', 5, 24, [5800, 12600, 22400],
    [jelly(), licoriceOrder(10)], [
      '.........',
      '.S..3..S.',
      '#C.jjj.C#',
      '##sMKMs##',
      '###sjs###',
      '##sMKMs##',
      '#C.jjj.C#',
      '.S.2.2.S.',
      '.........',
    ]),
  level(38, 'Wrapped Symphony', 'Wrapped blasts echo through the hall', 5, 32, [6000, 13000, 23000],
    [comboOrder('striped-wrapped', 'Striped + Wrapped', 1), specialOrder('wrapped', 'Wrapped candies', 2), jelly()], [
      '.........',
      '..S...S..',
      '.#j...j#.',
      '.jj2.2jj.',
      '...jKj...',
      '.jj2.2jj.',
      '.#j...j#.',
      '..S.M.S..',
      '.........',
    ]),
  level(39, 'Caramel Conduit', 'Six colors warping donuts across the rift', 6, 35, [6400, 13800, 24500],
    [ingredients('cherry', 3), jelly()], [
      '.........',
      '..S...S..',
      '.C.2.2.C.',
      '.........',
      '#########',
      '.jSjjjSj.',
      '.jjM.Mjj.',
      '..jjKjj..',
      'EEeEEEeEE',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 4, 7], 2)],
      portals: [portal(0, 3, 1, 5, 7), portal(1, 3, 4, 5, 4), portal(2, 3, 7, 5, 1)],
    }),
  level(40, 'The Velvet Lock', 'Unleash a Color Bomb with a Stripe', 5, 38, [6800, 14600, 26000],
    [comboOrder('bomb-striped', 'Bomb + Striped', 1), jelly()], [
      '##.....##',
      '#.......#',
      '.C.SKS.C.',
      '.jj3j3jj.',
      '.jSKjKSj.',
      '.jj3j3jj.',
      '.C.SKS.C.',
      '#..jjj..#',
      '##.....##',
    ]),

  // Chapter 9: Obsidian Citadel (Levels 41–45) — Master 1,500+ Fortresses
  level(41, 'Midnight Moat', 'Six colors behind licorice curtains', 6, 32, [7000, 15200, 27000],
    [jelly(), licoriceOrder(10)], [
      '.........',
      '.S.....S.',
      '..#3K3#..',
      '.j#sjs#j.',
      '.S#jMj#S.',
      '.j#sjs#j.',
      '..#3C3#..',
      '.jS...Sj.',
      '.........',
    ]),
  level(42, 'Portal Cascade', 'Three donuts across the twin terraces', 5, 28, [7400, 16000, 28500],
    [ingredients('cherry', 3), jelly()], [
      '#.......#',
      '..S.2.S..',
      '.C..K..C.',
      '.........',
      '#########',
      '.j.sMs.j.',
      '.3.jjj.3.',
      'E.jSKSj.E',
      '#EEeEeEE#',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 4, 7], 2)],
      portals: [portal(0, 3, 1, 5, 7), portal(1, 3, 4, 5, 4), portal(2, 3, 7, 5, 1)],
    }),
  level(43, 'Double Helix', 'Six colors woven between twin towers', 6, 35, [7800, 16800, 29800],
    [comboOrder('seeker-striped', 'Fish + Striped', 1), jelly()], [
      '....#....',
      '.S..#..S.',
      '.j2.#.2j.',
      '....#....',
      '.C2.K.2C.',
      '.jM.#.Mj.',
      '.sj.#.js.',
      '.jj.#.jj.',
      '....#....',
    ], {
      portals: [portal(0, 3, 1, 5, 7), portal(1, 3, 7, 5, 1)],
    }),
  level(44, 'Truffle Labyrinth', 'Swedish Fish & Wrapped deep in the maze', 5, 30, [8200, 17600, 31200],
    [comboOrder('seeker-wrapped', 'Fish + Wrapped', 1), jelly()], [
      '.........',
      '.C..S..C.',
      '.#3.#.3#.',
      '.jsjKjSj.',
      '..#C.C#..',
      '.jsjKjSj.',
      '.#3.#.3#.',
      '.jj.M.jj.',
      '.........',
    ]),
  level(45, 'Citadel Crown', 'Portal wings & gold padlocks in six hues', 6, 42, [8600, 18500, 33000],
    [ingredients('cherry', 3), jelly()], [
      '.........',
      '....#....',
      '..#SKS#..',
      '.........',
      '###2j2###',
      '.jC...Cj.',
      '..#sKs#..',
      '.jj.#.jj.',
      'EEeEEEeEE',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 3, 5, 7], 2)],
      portals: [portal(0, 3, 0, 5, 8), portal(1, 3, 8, 5, 0)],
    }),

  // Chapter 10: Royal Patisserie (Levels 46–50) — Grandmaster 3,000+ Finale
  level(46, 'Crown Jewel', 'Gold padlock diamond in six colors', 6, 34, [9000, 19400, 34500],
    [comboOrder('striped-wrapped', 'Striped + Wrapped', 1), jelly()], [
      '##.....##',
      '##.S.S.##',
      '.C.3K3.C.',
      '.jsjMjSj.',
      '.3KjjjK3.',
      '.jsjMjSj.',
      '.C.3K3.C.',
      '##.jjj.##',
      '##.....##',
    ]),
  level(47, 'Gilded Cataract', 'Three donuts plunging through twin wings', 6, 40, [9400, 20200, 36000],
    [ingredients('cherry', 3), jelly()], [
      '....#....',
      '.S..#..S.',
      '.2..#..2.',
      '....#....',
      '#########',
      '.C.sKs.C.',
      '.j2jMj2j.',
      '..jsKsj..',
      'EEEeEeEEE',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 3, 7], 2)],
      portals: [portal(0, 3, 1, 5, 2), portal(1, 3, 3, 5, 4), portal(2, 3, 7, 5, 6)],
    }),
  level(48, 'Sovereign Spiral', 'Hourglass licorice fortress in six colors', 6, 40, [9800, 21200, 37800],
    [comboOrder('striped-striped', 'Striped + Striped', 1), jelly(), licoriceOrder(10)], [
      '.........',
      '.S.2.2.S.',
      '#CsjjjsC#',
      '##jM.Mj##',
      '###sKs###',
      '##jM.Mj##',
      '#CsjjjsC#',
      '.S.2.2.S.',
      '.........',
    ]),
  level(49, 'Triple Terrace', 'Portal citadel & fish-stripe precision', 6, 35, [10400, 22400, 40000],
    [ingredients('cherry', 3), comboOrder('seeker-striped', 'Fish + Striped', 1), jelly()], [
      '#.......#',
      '..S3.3S..',
      '.C.jKj.C.',
      '.........',
      '#########',
      '.j.sMs.j.',
      '..3jKj3..',
      'EjjS.SjjE',
      '#EEeEeEE#',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 4, 7], 2)],
      portals: [portal(0, 3, 1, 5, 7), portal(1, 3, 4, 5, 4), portal(2, 3, 7, 5, 1)],
    }),
  level(50, 'Grandmaster Finale', 'The ultimate six-flavor portal cathedral', 6, 40, [12000, 25000, 45000],
    [ingredients('cherry', 3), comboOrder('seeker-striped', 'Fish + Striped', 1), jelly()], [
      '.........',
      '.C.S.S.C.',
      '..2.K.2..',
      '.........',
      '#########',
      '.jS2K2Sj.',
      '.jCsjsCj.',
      '.jjM.Mjj.',
      'EEeEEEeEE',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 4, 7], 2)],
      portals: [portal(0, 3, 1, 5, 7), portal(1, 3, 4, 5, 4), portal(2, 3, 7, 5, 1)],
    }),

  // Chapter 11: Mega Patisserie (Levels 51–55) — 10×10 Mega Boards & Conveyor Belts
  level(51, 'Caramel Ribbon', '10×10 mega tray with twin conveyor ribbons', 5, 32, [8500, 18500, 33000],
    [jelly(), licoriceOrder(8)], [
      '..........',
      '..2....2..',
      '.jj.SS.jj.',
      '.jj....jj.',
      '..S2..2S..',
      '..S2..2S..',
      '.jj....jj.',
      '.jj.SS.jj.',
      '..2....2..',
      '..........',
    ], {
      conveyors: [rowBelt(3, 0, 9, 'right'), rowBelt(6, 0, 9, 'left')],
      tutorialHint: 'Conveyor belts glide every candy on the track one space after each turn — use them to line up giant combos!',
    }),
  level(52, 'Grand Carousel', 'A rotating 10×10 caramel carousel & donuts', 5, 34, [9200, 20000, 35500],
    [ingredients('cherry', 3), jelly()], [
      '..........',
      '.S......S.',
      '..jjjjjj..',
      '..j2MM2j..',
      '..jSjjSj..',
      '..jSjjSj..',
      '..j2MM2j..',
      '..jjjjjj..',
      '.S......S.',
      'EEEEEEEEEE',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 4, 8], 2)],
      conveyors: [rectBelt(2, 2, 7, 7, 'cw')],
    }),
  level(53, 'Twin Express', 'Split-deck 10×10 conveyors & glowing warps', 5, 36, [9800, 21400, 38000],
    [ingredients('cherry', 3), jelly()], [
      '..........',
      '.S.2..2.S.',
      '..jj..jj..',
      '..........',
      '##########',
      '.C.sMMs.C.',
      '..j2jj2j..',
      '.jj....jj.',
      '..s.22.s..',
      'EEEEEEEEEE',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 4, 8], 2)],
      portals: [portal(0, 3, 1, 5, 2), portal(1, 3, 4, 5, 4), portal(2, 3, 8, 5, 7)],
      conveyors: [rowBelt(2, 0, 9, 'right'), rowBelt(7, 0, 9, 'left')],
    }),
  level(54, 'Velvet Factory', 'Dual counter-spinning 10×10 conveyor loops', 6, 38, [10600, 23200, 41500],
    [comboOrder('striped-wrapped', 'Striped + Wrapped', 1), jelly(), licoriceOrder(8)], [
      '..........',
      '.C..SS..C.',
      '.jjjjjjjj.',
      '.j2MjjM2j.',
      '.jS.jj.Sj.',
      '.jS.jj.Sj.',
      '.j2MjjM2j.',
      '.jjjjjjjj.',
      '.C..SS..C.',
      '..........',
    ], {
      conveyors: [rectBelt(2, 1, 7, 4, 'cw'), rectBelt(2, 5, 7, 8, 'ccw')],
    }),
  level(55, 'Mega Grandmaster', 'The 10×10 patisserie crown & carousel ring', 6, 42, [12000, 26000, 46500],
    [ingredients('cherry', 3), comboOrder('seeker-striped', 'Fish + Striped', 1), jelly()], [
      '..........',
      '.jjjjjjjj.',
      '.jC.22.Cj.',
      '.j.sKKs.j.',
      '.j2jMMj2j.',
      '.j2jMMj2j.',
      '.j.sKKs.j.',
      '.jC.22.Cj.',
      '.jjjjjjjj.',
      'EEEEEEEEEE',
    ], {
      ingredientSpawns: [spawn('cherry', 3, [1, 4, 8], 2)],
      conveyors: [rectBelt(1, 1, 8, 8, 'cw')],
    }),
]

export function getLevelById(id: number): LevelDef {
  const definition = LEVELS[id - 1]
  if (!definition || definition.id !== id) throw new RangeError(`Unknown level: ${id}`)
  return definition
}
