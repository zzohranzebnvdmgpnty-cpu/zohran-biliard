import type { Difficulty } from '../ai/ComputerPlayer';
import type { GuideLevel } from '../render/AimGuide';
import type { ClothColor, Quality } from '../render/SceneManager';
import type { Discipline } from '../rules';

export type Opponent = 'practice' | 'computer' | 'two';
export interface PlayerProfile {
  name: string;
  avatar: number;
}

export interface Settings {
  sfxVolume: number;
  musicVolume: number;
  sfxOn: boolean;
  musicOn: boolean;
  guide: GuideLevel;
  /** 'release': letting go of the slider shoots. 'button': set power, then press Shoot. */
  shotControl: 'release' | 'button';
  swipe: boolean;
  sensitivity: number;
  quality: Quality;
  cloth: ClothColor;
  view: 'aim' | 'top';
  // Last used match set-up.
  opponent: Opponent;
  discipline: Discipline;
  difficulty: Difficulty;
  raceTo: number;
  players: [PlayerProfile, PlayerProfile];
}

const KEY = 'zohran-billiard-settings';
const DEFAULTS: Settings = {
  sfxVolume: 0.8,
  musicVolume: 0.35,
  sfxOn: true,
  musicOn: true,
  guide: 'full',
  shotControl: 'release',
  swipe: false,
  sensitivity: 1,
  quality: 'auto',
  cloth: 'green',
  view: 'aim',
  opponent: 'computer',
  discipline: '8ball',
  difficulty: 'medium',
  raceTo: 1,
  players: [
    { name: 'Player 1', avatar: 0 },
    { name: 'Player 2', avatar: 3 },
  ],
};

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    return { ...structuredClone(DEFAULTS), ...saved };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export const settings: Settings = load();

const listeners = new Set<() => void>();
export const onSettingsChange = (fn: () => void) => void listeners.add(fn);

export function updateSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private browsing: settings simply last for the session.
  }
  listeners.forEach((fn) => fn());
}
