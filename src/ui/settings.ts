import { storageGet, storageSet } from './dom';

export type Speed = 'normal' | 'fast' | 'instant';

export interface Settings {
  speed: Speed;
  autoPlayForced: boolean;
}

const KEY = 'hearts-rpg-settings';

export const SPEED_TIMINGS: Record<Speed, { play: number; trick: number }> = {
  normal: { play: 420, trick: 950 },
  fast: { play: 140, trick: 380 },
  instant: { play: 0, trick: 0 },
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
