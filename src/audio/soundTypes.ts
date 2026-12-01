import type { PraiseWord, SpecialType } from '../engine/types';

export type MusicTrackId =
  | 'bossa'
  | 'samba'
  | 'modern-samba'
  | 'bossabossa'
  | 'lounge'
  | 'spring-jazz'
  | 'lofi'
  | 'bass-vibes'
  | 'chill'
  | 'synthwave';
export type MusicSelection = 'auto' | MusicTrackId;

export interface MusicTrackMeta {
  id: MusicTrackId;
  label: string;
  subtitle: string;
  title: string;
  file: string;
}

export const MUSIC_TRACKS: readonly MusicTrackMeta[] = [
  { id: 'bossa', label: 'Bossa Nova', subtitle: 'Sunny acoustic piano & bass', title: 'Bossa Antigua', file: 'bossa.mp3' },
  { id: 'samba', label: 'Jazz Samba', subtitle: 'Bright live Rio piano quartet', title: 'Samba Isobel', file: 'samba.mp3' },
  { id: 'modern-samba', label: 'Modern Samba', subtitle: 'Upbeat Latin-jazz flute & guitar', title: 'Modern Jazz Samba', file: 'modern-samba.mp3' },
  { id: 'bossabossa', label: 'Café Bossa', subtitle: 'Breezy piano & nylon guitar', title: 'BossaBossa', file: 'bossabossa.mp3' },
  { id: 'lounge', label: 'Jazz Lounge', subtitle: 'Warm studio vibraphone', title: 'Vibing Over Venus', file: 'lounge.mp3' },
  { id: 'spring-jazz', label: 'Spring Jazz', subtitle: 'Playful dual-piano jazz combo', title: 'Shades of Spring', file: 'spring-jazz.mp3' },
  { id: 'lofi', label: 'Lo-Fi Chill', subtitle: 'Cozy late-night chillhop', title: 'Late Night Radio', file: 'lofi.mp3' },
  { id: 'bass-vibes', label: 'Bass Vibes', subtitle: 'Plush electric piano & round bass', title: 'Bass Vibes', file: 'bass-vibes.mp3' },
  { id: 'chill', label: 'Deep Chill', subtitle: 'Minimal warm downtempo Zen', title: 'Chill', file: 'chill.mp3' },
  { id: 'synthwave', label: 'Chill Synthwave', subtitle: 'Warm sunset analog synths', title: 'Equatorial Complex', file: 'synthwave.mp3' },
] as const;

export function getMusicTrackMeta(id: MusicTrackId): MusicTrackMeta {
  return MUSIC_TRACKS.find((t) => t.id === id) ?? MUSIC_TRACKS[0];
}

export function nextMusicTrack(current: MusicTrackId): MusicTrackId {
  const idx = MUSIC_TRACKS.findIndex((t) => t.id === current);
  return MUSIC_TRACKS[(idx + 1) % MUSIC_TRACKS.length].id;
}

export function resolveAutoTrack(
  screen: { name: 'map' } | { name: 'zen'; stage?: number } | { name: 'play'; levelId: number } | { name: 'wordle' },
): MusicTrackId {
  if (screen.name === 'wordle') return 'synthwave';
  if (screen.name === 'zen') {
    const zenOrder: readonly MusicTrackId[] = [
      'lofi',
      'chill',
      'bass-vibes',
      'synthwave',
      'bossa',
      'bossabossa',
      'lounge',
      'spring-jazz',
      'samba',
      'modern-samba',
    ];
    return zenOrder[(Math.max(1, screen.stage ?? 1) - 1) % zenOrder.length];
  }
  if (screen.name === 'map') return 'bossa';
  return MUSIC_TRACKS[(Math.max(1, screen.levelId) - 1) % MUSIC_TRACKS.length].id;
}

export interface SoundSettings {
  sfxEnabled: boolean;
  musicEnabled: boolean;
  sfxVolume: number; // 0..1
  musicVolume: number; // 0..1
}

export interface ISoundEngine {
  unlock(): void;
  updateSettings(settings: SoundSettings): void;
  setMusicTrack(track: MusicTrackId): void;
  playSelect(): void;
  playSwap(): void;
  playInvalidSwap(): void;
  playMatch(cascade: number, count: number): void;
  playLand(intensity?: number): void;
  playSpecialSpawn(special: SpecialType): void;
  playStripedBlast(mega?: boolean): void;
  playWrappedBlast(stage: 1 | 2, mega?: boolean): void;
  playColorBombZap(stepIndex?: number): void;
  playSeekerLaunch(): void;
  playBoardWipe(): void;
  playFrostingCrunch(): void;
  playJellyClear(): void;
  playLockBreak(): void;
  playChocolateSpread(): void;
  playIngredientCollect(): void;
  playCallout(word: PraiseWord): void;
  playShuffle(): void;
  playBooster(): void;
  playStar(starNumber: 1 | 2 | 3): void;
  playVictory(): void;
  playDefeat(): void;
  startMusic(): void;
  stopMusic(): void;
  dispose(): void;
}
