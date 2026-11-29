import { storageGet, storageSet } from './dom';

export type Speed = 'normal' | 'fast' | 'instant';

export interface Settings {
  speed: Speed;
  autoPlayForced: boolean;
}

const KEY = 'hearts-rpg-settings';

export interface Timings {
  /** Delay before each AI card. */
  play: number;
  /** How long a finished trick stays in the middle before it is collected. */
  trick: number;
  /** How long the cards take to slide over to the trick's winner. */
  collect: number;
  /** How long the cards you received stay lifted after passing. */
  passReview: number;
}

export const SPEED_TIMINGS: Record<Speed, Timings> = {
  normal: { play: 420, trick: 650, collect: 420, passReview: 2200 },
  fast: { play: 140, trick: 260, collect: 260, passReview: 1300 },
  // Even at instant speed you get a moment to see what you were passed.
  instant: { play: 0, trick: 0, collect: 0, passReview: 900 },
};

export function loadSettings(): Settings {
  const fallback: Settings = { speed: 'normal', autoPlayForced: true };
  const raw = storageGet(KEY);
  if (raw === null) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: Settings): void {
  storageSet(KEY, JSON.stringify(settings));
}
