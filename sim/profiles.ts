/**
 * Player profiles for the simulator: a way of playing a whole run. Card play
 * is one of the opponent archetypes (the same AI you meet at the table), and
 * boon and relic tastes come from PLAY_STYLES, which opponents can share.
 * Path, rest, shop and boon-skipping habits are run choices only the player makes.
 */
import { ArchetypeId, Personality } from '../src/ai';
import { ALL_BOONS, BOONS, BoonId } from '../src/content/boons';
import { MAX_CONSUMABLES } from '../src/content/consumables';
import { EVENTS, EventId } from '../src/content/events';
import { RelicId } from '../src/content/relics';
import { PLAY_STYLES } from '../src/content/styles';
import { PLAYER_SEAT, Rng } from '../src/engine';
import {
  ALL_FEATS,
  FeatId,
  MapNode,
  NodeType,
  RewardOption,
  RunState,
  TableSession,
  availableNodes,
  buildTableSetup,
  buyConsumable,
  buyRelic,
  canClaim,
  claimReward,
  createRun,
  eventOptionAvailable,
  findNode,
  finishTable,
  moveTo,
  needsTable,
  resolveEvent,
  rest,
  upgradeRelic,
} from '../src/run';

/** How the player handles boon offers. */
export type BoonPolicy =
  /** The rarest rule boon; skip once full. The original simulator player. */
  | 'rarest'
  /** The style's favourites first; once full, swap out the weakest if the offer is better, else skip. */
  | 'style'
  /** Never takes a boon: every offer becomes the skip heal or gold. */
  | 'skip'
  /** Always takes the best boon, and once full always replaces the weakest held. */
  | 'replace';

export interface PlayerProfile {
  name: string;
  description: string;
  archetype: ArchetypeId;
  boonPolicy: BoonPolicy;
  /** Overrides the archetype's boon favourites. */
  boons?: readonly BoonId[];
  /** Map node preference, best first. Types not listed come last; ties are random. */
  path: readonly NodeType[];
  /** Rest to heal below this fraction of max HP, otherwise upgrade a relic. */
  restBelow: number;
  /** Buy consumables in shops as well as relics. */
  buysConsumables: boolean;
}

export const PROFILES: readonly PlayerProfile[] = [
  {
    name: 'Careful',
    description: 'Counter card play, rarest boon, random path. The original simulator player.',
    archetype: 'counter',
    boonPolicy: 'rarest',
    path: [],
    restBelow: 0.8,
    buysConsumables: false,
  },
  {
    name: 'Dodger',
    description: 'Coward card play, defensive boons, avoids elites, rests often.',
    archetype: 'coward',
    boonPolicy: 'style',
    path: ['rest', 'shop', 'event', 'table', 'boss', 'elite'],
    restBelow: 0.95,
    buysConsumables: false,
  },
  {
    name: 'Moon shooter',
    description: 'Shark card play, moon boons, seeks elites for relics.',
    archetype: 'shark',
    boonPolicy: 'style',
    path: ['elite', 'rest', 'table', 'shop', 'event', 'boss'],
    restBelow: 0.8,
    buysConsumables: false,
  },
  {
    name: 'Aggressor',
    description: 'Bully card play, boons that hurt others, seeks elites.',
    archetype: 'bully',
    boonPolicy: 'style',
    path: ['elite', 'table', 'rest', 'shop', 'event', 'boss'],
    restBelow: 0.7,
    buysConsumables: false,
  },
  {
    name: 'Hoarder',
    description: 'Hoarder card play, quiet-table boons, random path.',
    archetype: 'hoarder',
    boonPolicy: 'style',
    path: [],
    restBelow: 0.8,
    buysConsumables: false,
  },
  {
    name: 'Greedy',
    description: 'Counter card play, gold boons, seeks shops and buys everything.',
    archetype: 'counter',
    boonPolicy: 'style',
    boons: ['cutpurse', 'glassJaw', 'crownJewel', 'diamondCutter', 'feather'],
    path: ['shop', 'table', 'event', 'rest', 'elite', 'boss'],
    restBelow: 0.7,
    buysConsumables: true,
  },
  {
    name: 'Skipper',
    description: 'Counter card play, never takes a boon (always the skip heal or gold).',
    archetype: 'counter',
    boonPolicy: 'skip',
    path: [],
    restBelow: 0.8,
    buysConsumables: false,
  },
  {
    name: 'Replacer',
    description: 'Counter card play, always takes a boon and replaces when full, never skips.',
    archetype: 'counter',
    boonPolicy: 'replace',
    path: [],
    restBelow: 0.8,
    buysConsumables: false,
  },
];

export interface RunStats {
  won: boolean;
  /** Act the run ended in (or 3 if won). */
  act: number;
  damage: Record<'table' | 'elite' | 'boss', number[]>;
  hands: number;
  feats: Record<FeatId, number>;
  boonsTaken: Partial<Record<BoonId, number>>;
  offers: number;
  skips: number;
  replaces: number;
  moons: number;
  relics: number;
  goldEarned: number;
}

function emptyStats(): RunStats {
  const feats = {} as Record<FeatId, number>;
  for (const feat of ALL_FEATS) {
    feats[feat] = 0;
  }
  return {
    won: false,
    act: 1,
    damage: { table: [], elite: [], boss: [] },
    hands: 0,
    feats,
    boonsTaken: {},
    offers: 0,
    skips: 0,
    replaces: 0,
    moons: 0,
    relics: 0,
    goldEarned: 0,
  };
}

function personality(profile: PlayerProfile): Personality {
  return { archetype: profile.archetype, quirks: [] };
}

function boonFavourites(profile: PlayerProfile): readonly BoonId[] {
  return profile.boons ?? PLAY_STYLES[profile.archetype].boons;
}

/** How much a profile wants a boon. 0 means not at all (the simulator cannot use information boons). */
function boonValue(profile: PlayerProfile, id: BoonId): number {
  const def = BOONS[id];
  if (def.kind === 'info') {
    return 0;
  }
  const rarity = def.rarity === 'legendary' ? 3 : def.rarity === 'rare' ? 2 : 1;
  if (profile.boonPolicy === 'rarest') {
    return rarity;
  }
  const index = boonFavourites(profile).indexOf(id);
  if (index >= 0) {
    return 100 - index;
  }
  return rarity;
}

function chooseBoon(profile: PlayerProfile, session: TableSession, run: RunState, stats: RunStats): void {
  const offer = session.offer;
  if (offer === null) {
    return;
  }
  stats.offers++;
  const skip = (): void => {
    session.skipOffer(run.hp, run.maxHp);
    stats.skips++;
  };
  if (profile.boonPolicy === 'skip') {
    skip();
    return;
  }
  let best = -1;
  for (let i = 0; i < offer.options.length; i++) {
    if (best < 0 || boonValue(profile, offer.options[i].id) > boonValue(profile, offer.options[best].id)) {
      best = i;
    }
  }
  if (best < 0 || boonValue(profile, offer.options[best].id) === 0) {
    skip();
    return;
  }
  const incoming = offer.options[best].id;
  let replace: number | null = null;
  if (session.boonsFull) {
    if (profile.boonPolicy === 'rarest') {
      skip();
      return;
    }
    let worst = 0;
    for (let i = 1; i < session.boons.length; i++) {
      if (boonValue(profile, session.boons[i].id) < boonValue(profile, session.boons[worst].id)) {
        worst = i;
      }
    }
    if (profile.boonPolicy === 'style' && boonValue(profile, incoming) <= boonValue(profile, session.boons[worst].id)) {
      skip();
      return;
    }
    replace = worst;
    stats.replaces++;
  }
  session.chooseBoon(best, replace);
  stats.boonsTaken[incoming] = (stats.boonsTaken[incoming] ?? 0) + 1;
}

function playTable(profile: PlayerProfile, session: TableSession, run: RunState, stats: RunStats): void {
  for (let guard = 0; guard < 500; guard++) {
    if (session.hand.phase === 'passing') {
      session.passCards(session.suggestedPass());
    }
    while (session.hand.phase === 'playing') {
      session.step();
    }
    session.finishHand();
    stats.hands++;
    for (const feat of session.lastFeats) {
      stats.feats[feat]++;
    }
    if (session.finished) {
      return;
    }
    chooseBoon(profile, session, run, stats);
    session.nextHand();
  }
  throw new Error('Table did not finish');
}

function pickReward(profile: PlayerProfile, run: RunState, choices: readonly RewardOption[]): RewardOption | null {
  const allowed = choices.filter((c) => canClaim(run, c));
  const favourites: readonly RelicId[] = PLAY_STYLES[profile.archetype].relics;
  for (const relic of favourites) {
    const match = allowed.find((c) => c.kind === 'relic' && c.relic === relic);
    if (match !== undefined) {
      return match;
    }
  }
  return allowed[0] ?? null;
}

function pickNode(profile: PlayerProfile, options: readonly MapNode[], rng: Rng): MapNode {
  if (profile.path.length === 0) {
    return rng.pick(options);
  }
  const rank = (node: MapNode): number => {
    const index = profile.path.indexOf(node.type);
    return index < 0 ? profile.path.length : index;
  };
  const bestRank = Math.min(...options.map(rank));
  return rng.pick(options.filter((n) => rank(n) === bestRank));
}

/** Plays a whole run the profile's way. */
export function simulateRun(profile: PlayerProfile, seed: number): RunStats {
  let run = createRun(seed);
  const rng = new Rng(seed ^ 0xabcdef);
  const stats = emptyStats();
  for (let guard = 0; guard < 300 && run.status === 'active'; guard++) {
    if (run.pendingReward !== null) {
      run = claimReward(run, pickReward(profile, run, run.pendingReward.choices));
      continue;
    }
    if (run.pendingEvent !== null) {
      const event = EVENTS[run.pendingEvent as EventId];
      const option = event.options.find((o) => eventOptionAvailable(run, o.id));
      run = resolveEvent(run, option?.id ?? 'leave').run;
      continue;
    }
    if (needsTable(run) && run.currentNode !== null) {
      const built = buildTableSetup(run, run.currentNode);
      run = built.run;
      built.setup.personalities[PLAYER_SEAT] = personality(profile);
      const session = new TableSession(built.setup, run.relics);
      playTable(profile, session, run, stats);
      stats.damage[built.setup.kind].push(Math.max(0, session.table.scores[PLAYER_SEAT]));
      run = finishTable(run, built.setup, { table: session.table, revealed: session.revealed });
      continue;
    }
    if (run.currentNode !== null) {
      const node = findNode(run.map, run.currentNode);
      if (node.type === 'rest' && !run.cleared.includes(node.id)) {
        const upgradable = run.relics.filter((r) => !r.upgraded);
        if (run.hp < run.maxHp * profile.restBelow || upgradable.length === 0) {
          run = rest(run);
        } else {
          run = upgradeRelic(run, upgradable[0].id);
        }
      } else if (node.type === 'shop' && run.shop !== null) {
        const favourites = PLAY_STYLES[profile.archetype].relics;
        const shop = run.shop;
        const affordable = shop.relics
          .map((r, index) => ({ r, index }))
          .filter(({ r }) => !r.sold && r.price <= run.gold)
          .sort((a, b) => {
            const fa = favourites.indexOf(a.r.id);
            const fb = favourites.indexOf(b.r.id);
            return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb);
          });
        if (affordable.length > 0) {
          run = buyRelic(run, affordable[0].index);
        }
        if (profile.buysConsumables) {
          const count = run.shop?.consumables.length ?? 0;
          for (let i = 0; i < count; i++) {
            const item = run.shop?.consumables[i];
            if (item !== undefined && !item.sold && item.price <= run.gold && run.consumables.length < MAX_CONSUMABLES) {
              run = buyConsumable(run, i);
            }
          }
        }
      }
    }
    const options = availableNodes(run.map, run.currentNode);
    if (options.length === 0) {
      break;
    }
    run = moveTo(run, pickNode(profile, options, rng).id);
  }
  stats.won = run.status === 'won';
  stats.act = run.act;
  stats.moons = run.stats.moons;
  stats.relics = run.relics.length;
  stats.goldEarned = run.stats.goldEarned;
  return stats;
}

/** Every boon, so reports can list the ones nobody picked. */
export const BOON_IDS = ALL_BOONS;
