import type { ChapterDef } from '../engine/types'

export const CHAPTERS: ChapterDef[] = [
  {
    id: 1, name: 'Sugar Meadow', tagline: 'A picnic of strawberry sweets',
    accentColor: '#a92f56', bgFrom: '#fff6dc', bgTo: '#f7bdca', trayTint: '#652f4d',
    levelIds: [1, 2, 3, 4, 5],
  },
  {
    id: 2, name: 'Jelly Gardens', tagline: 'Berry glaze under the mint leaves',
    accentColor: '#843e78', bgFrom: '#e5f7df', bgTo: '#eab3d9', trayTint: '#553457',
    levelIds: [6, 7, 8, 9, 10],
  },
  {
    id: 3, name: 'Frosting Peaks', tagline: 'A dusting of vanilla snow',
    accentColor: '#51499d', bgFrom: '#fff9ed', bgTo: '#bfc3f5', trayTint: '#3e396b',
    levelIds: [11, 12, 13, 14, 15],
  },
  {
    id: 4, name: 'Donut Orchard', tagline: 'Frosted donuts gliding to the exits',
    accentColor: '#813a68', bgFrom: '#ffdcbd', bgTo: '#cc9bc5', trayTint: '#59334f',
    levelIds: [16, 17, 18, 19, 20],
  },
  {
    id: 5, name: 'Truffle Palace', tagline: 'The chocolatier’s final course',
    accentColor: '#88431f', bgFrom: '#ffdea0', bgTo: '#cb8e71', trayTint: '#492b32',
    levelIds: [21, 22, 23, 24, 25],
  },
  {
    id: 6, name: 'Licorice Spire', tagline: 'Coiled swirls that stop striped beams',
    accentColor: '#6d2d73', bgFrom: '#f3d8f7', bgTo: '#c49ed8', trayTint: '#522959',
    levelIds: [26, 27, 28, 29, 30],
  },
  {
    id: 7, name: 'Portal Terrace', tagline: 'Split islands linked by glowing warps',
    accentColor: '#1f6c8a', bgFrom: '#d8f4ff', bgTo: '#a8cbe8', trayTint: '#2b4f66',
    levelIds: [31, 32, 33, 34, 35],
  },
  {
    id: 8, name: 'Velvet Vault', tagline: 'Six-flavor craft & sparkling specials',
    accentColor: '#983558', bgFrom: '#ffe1eb', bgTo: '#d9a4c4', trayTint: '#62273f',
    levelIds: [36, 37, 38, 39, 40],
  },
  {
    id: 9, name: 'Obsidian Citadel', tagline: 'Master fortresses of gold & ganache',
    accentColor: '#5c3c8a', bgFrom: '#e5dcff', bgTo: '#b7a9e6', trayTint: '#3b2e61',
    levelIds: [41, 42, 43, 44, 45],
  },
  {
    id: 10, name: 'Royal Patisserie', tagline: 'Grandmaster boards for true veterans',
    accentColor: '#a62644', bgFrom: '#ffe9d6', bgTo: '#e2a3bc', trayTint: '#612536',
    levelIds: [46, 47, 48, 49, 50],
  },
  {
    id: 11, name: 'Mega Patisserie', tagline: '10×10 mega boards & caramel conveyor belts',
    accentColor: '#b35b12', bgFrom: '#fff0d2', bgTo: '#f0b878', trayTint: '#593318',
    levelIds: [51, 52, 53, 54, 55],
  },
]

export function getChapterById(id: number): ChapterDef {
  const chapter = CHAPTERS[id - 1]
  if (!chapter || chapter.id !== id) throw new RangeError(`Unknown chapter: ${id}`)
  return chapter
}
