import { Personality, COUNTER_PERSONALITY } from '../ai';
import { Modifier, PLAYER_SEAT, Rng, TableConfig, deriveSeed } from '../engine';
import { BOSSES } from '../content/bosses';
import { ALL_ELITE_TRAITS, EliteTraitId, eliteModifier } from '../content/elites';
import { enchantmentModifiers } from '../content/enchantments';
import { relicModifiers } from '../content/relics';
import { BALANCE } from './balance';
import { findNode } from './map';
import { bossProfile, evolveRival, generateOpponent } from './opponents';
import { OpponentProfile, RunState, TableSeatInfo } from './types';

export interface TableSetup {
  nodeId: string;
  kind: 'table' | 'elite' | 'boss';
  config: TableConfig;
  /** Seats 1, 2 and 3. */
  seats: TableSeatInfo[];
  personalities: Personality[];
  bossRule: string | null;
}

const economy: Modifier = {
  id: 'economy',
  name: 'Clean tricks',
  description: 'Gain gold for each trick you win without points.',
  owner: PLAYER_SEAT,
  priority: 30,
  onTrickWon(trick) {
    if (trick.winner === PLAYER_SEAT && trick.points <= 0) {
      return [{ type: 'gold', seat: PLAYER_SEAT, amount: BALANCE.cleanTrickGold, source: 'Clean trick' }];
    }
    return [];
  },
};

/** Builds the table for a node. Returns the run with any new opponents registered. */
export function buildTableSetup(run: RunState, nodeId: string): { setup: TableSetup; run: RunState } {
  const node = findNode(run.map, nodeId);
  if (node.type !== 'table' && node.type !== 'elite' && node.type !== 'boss') {
    throw new Error(`Node ${nodeId} is not a table`);
  }
  const seed = deriveSeed(run.seed, `table-${nodeId}`);
  const rng = new Rng(seed);
  const opponents = [...run.opponents];
  const usedNames = new Set(opponents.map((o) => o.name));
  const seated: TableSeatInfo[] = [];
  const seatedIds = new Set<string>();

  const pickRival = (): OpponentProfile | null => {
    const candidates = opponents.filter((o) => !o.isBoss && o.timesMet > 0 && !seatedIds.has(o.id));
    if (candidates.length === 0) {
      return null;
    }
    return rng.pick(candidates);
  };

  const rivalLimit = node.type === 'boss' ? 2 : 1;
  let rivals = 0;
  for (let seat = 1; seat <= 3; seat++) {
    if (node.type === 'boss' && seat === 2) {
      const boss = bossProfile(run.map.boss, rng);
      seated.push({ profile: boss, isRival: false, eliteTrait: null });
      seatedIds.add(boss.id);
      continue;
    }
    let profile: OpponentProfile | null = null;
    let isRival = false;
    if (rivals < rivalLimit && rng.chance(BALANCE.rivalChance)) {
      const rival = pickRival();
      if (rival !== null) {
        profile = evolveRival(rival, rng);
        isRival = true;
        rivals++;
        const index = opponents.findIndex((o) => o.id === rival.id);
        opponents[index] = profile;
      }
    }
    if (profile === null) {
      profile = generateOpponent(rng, usedNames, `opp-${nodeId}-${seat}`, run.act);
      usedNames.add(profile.name);
      opponents.push(profile);
    }
    seatedIds.add(profile.id);
    seated.push({ profile, isRival, eliteTrait: null });
  }

  let eliteSeat: number | null = null;
  let eliteTrait: EliteTraitId | null = null;
  if (node.type === 'elite') {
    eliteSeat = rng.int(1, 3);
    eliteTrait = rng.pick(ALL_ELITE_TRAITS);
    seated[eliteSeat - 1] = { ...seated[eliteSeat - 1], eliteTrait };
  }

  const modifiers: Modifier[] = [
    ...enchantmentModifiers(run.enchantments),
    ...relicModifiers(run.relics, PLAYER_SEAT),
    economy,
  ];
  if (eliteSeat !== null && eliteTrait !== null) {
    modifiers.push(eliteModifier(eliteTrait, eliteSeat));
  }
  let bossRule: string | null = null;
  if (node.type === 'boss') {
    modifiers.push(BOSSES[run.map.boss].modifier);
    bossRule = BOSSES[run.map.boss].rule;
  }

  let target = BALANCE.tableTarget;
  if (node.type === 'elite') {
    target = BALANCE.eliteTarget;
  } else if (node.type === 'boss') {
    target = BALANCE.bossTarget;
  }

  const personalities: Personality[] = [COUNTER_PERSONALITY, ...seated.map((s) => s.profile.personality)];
  return {
    run: { ...run, opponents },
    setup: {
      nodeId,
      kind: node.type,
      config: { seed, target, modifiers },
      seats: seated,
      personalities,
      bossRule,
    },
  };
}
