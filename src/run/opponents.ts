import { ALL_ARCHETYPES, ALL_QUIRKS, ArchetypeId, QuirkId } from '../ai';
import { Rng } from '../engine';
import { BOSSES, BossRuleId } from '../content/bosses';
import { OPPONENT_NAMES, PORTRAITS } from '../content/names';
import { BALANCE } from './balance';
import { OpponentProfile } from './types';

/** Later acts field more competent opponents. */
const ARCHETYPE_WEIGHTS: Record<number, Record<ArchetypeId, number>> = {
  1: { counter: 1, shark: 1, hoarder: 3, coward: 3, bully: 2 },
  2: { counter: 2, shark: 2, hoarder: 2, coward: 2, bully: 2 },
  3: { counter: 4, shark: 3, hoarder: 1, coward: 1, bully: 3 },
};

function pickArchetype(rng: Rng, act: number): ArchetypeId {
  const weights = ARCHETYPE_WEIGHTS[Math.min(3, Math.max(1, act))];
  const total = ALL_ARCHETYPES.reduce((sum, a) => sum + weights[a], 0);
  let roll = rng.next() * total;
  for (const archetype of ALL_ARCHETYPES) {
    roll -= weights[archetype];
    if (roll < 0) {
      return archetype;
    }
  }
  return 'counter';
}

export function generateOpponent(rng: Rng, usedNames: ReadonlySet<string>, id: string, act: number): OpponentProfile {
  const names = OPPONENT_NAMES.filter((n) => !usedNames.has(n));
  const name = names.length > 0 ? rng.pick(names) : `${rng.pick(OPPONENT_NAMES)} II`;
  const quirkCount = rng.int(1, 2);
  return {
    id,
    name,
    portrait: rng.pick(PORTRAITS),
    personality: {
      archetype: pickArchetype(rng, act),
      quirks: rng.sample(ALL_QUIRKS, quirkCount),
    },
    revealed: [],
    timesMet: 0,
    isBoss: false,
  };
}

export function bossProfile(boss: BossRuleId, rng: Rng): OpponentProfile {
  const def = BOSSES[boss];
  return {
    id: `boss:${boss}`,
    name: def.name,
    portrait: def.portrait,
    personality: { archetype: 'counter', quirks: rng.sample(ALL_QUIRKS, 2) },
    revealed: [],
    timesMet: 0,
    isBoss: true,
  };
}

/** A returning rival may have picked up a new habit since you last met. */
export function evolveRival(profile: OpponentProfile, rng: Rng): OpponentProfile {
  const quirks = [...profile.personality.quirks];
  if (quirks.length < 3 && rng.chance(BALANCE.rivalExtraQuirkChance)) {
    const options = ALL_QUIRKS.filter((q) => !quirks.includes(q));
    if (options.length > 0) {
      quirks.push(rng.pick(options));
    }
  }
  return { ...profile, personality: { ...profile.personality, quirks } };
}

export function hiddenQuirks(profile: OpponentProfile): QuirkId[] {
  return profile.personality.quirks.filter((q) => !profile.revealed.includes(q));
}
