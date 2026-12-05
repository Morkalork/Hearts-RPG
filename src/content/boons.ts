import { Card, CardId, Modifier, PLAYER_SEAT, TakenCard, basePoints, cardId, cardLabel, isQueenOfSpades, parseCard } from '../engine';
import { RELICS, RelicId } from './relics';

/**
 * Table boons: small bonuses picked between hands that last until the table
 * ends. Several are one-table versions of relics and reuse their modifiers.
 */

export type BoonId =
  | 'softHearts'
  | 'luckyDraw'
  | 'cleanSweep'
  | 'cutpurse'
  | 'firstBlood'
  | 'tell'
  | 'sleight'
  | 'glassJaw'
  | 'diamondCutter'
  | 'queensFavour'
  | 'thorns'
  | 'lastWord'
  | 'deadWeight'
  | 'secondSight'
  | 'freeLead'
  | 'quietTable'
  | 'allIn'
  | 'crownJewel'
  | 'overreach'
  | 'feather';

export type BoonRarity = 'common' | 'rare' | 'legendary';

export type BoonKind = 'card' | 'action' | 'info' | 'rule' | 'gamble';

/** A boon as offered or taken. Some boons carry a card picked when they are offered. */
export interface BoonInstance {
  id: BoonId;
  card?: CardId;
}

export interface BoonDef {
  id: BoonId;
  name: string;
  icon: string;
  rarity: BoonRarity;
  kind: BoonKind;
  /** The relic this boon is a one-table version of. Not offered if you own that relic. */
  relic?: RelicId;
  /** True if the boon carries a card chosen when it is offered. */
  needsCard?: boolean;
  /** Gold paid out when the boon is taken. */
  goldOnTake?: number;
  description(boon: BoonInstance): string;
  /** The rule change, or null for boons that only change what you see. */
  modifier(boon: BoonInstance): Modifier | null;
}

const PRIORITY = 25;

function base(def: { id: BoonId; name: string }, description: string): Pick<Modifier, 'id' | 'name' | 'description' | 'owner' | 'priority'> {
  return { id: `boon:${def.id}`, name: def.name, description, owner: PLAYER_SEAT, priority: PRIORITY };
}

/** A relic's modifier, renamed to the boon so score breakdowns name the boon. */
function fromRelic(id: BoonId, name: string, relic: RelicId): Modifier | null {
  const modifier = RELICS[relic].modifier(PLAYER_SEAT, false);
  if (modifier === null) {
    return null;
  }
  return { ...modifier, id: `boon:${id}`, name, priority: PRIORITY };
}

/** Tricks the player won, grouped by trick index. */
function tricksWon(taken: readonly TakenCard[]): Map<number, Card[]> {
  const tricks = new Map<number, Card[]>();
  for (const t of taken) {
    const list = tricks.get(t.trickIndex) ?? [];
    list.push(t.card);
    tricks.set(t.trickIndex, list);
  }
  return tricks;
}

function tookPointCards(taken: readonly TakenCard[]): boolean {
  return taken.some((t) => basePoints(t.card) > 0);
}

function boonCard(boon: BoonInstance): Card {
  if (boon.card === undefined) {
    throw new Error(`Boon ${boon.id} needs a card`);
  }
  return parseCard(boon.card);
}

export const BOONS: Record<BoonId, BoonDef> = {
  // ---------------------------------------------------------------- Common
  softHearts: {
    id: 'softHearts',
    name: 'Soft Hearts',
    icon: '🩹',
    rarity: 'common',
    kind: 'card',
    relic: 'thickSkin',
    description: () => 'The first heart you take each hand scores 0.',
    modifier: () => fromRelic('softHearts', 'Soft Hearts', 'thickSkin'),
  },
  luckyDraw: {
    id: 'luckyDraw',
    name: 'Lucky Draw',
    icon: '🍀',
    rarity: 'common',
    kind: 'card',
    needsCard: true,
    description: (boon) => `The ${cardLabel(boonCard(boon))} is worth −3 to you.`,
    modifier(boon) {
      const id = cardId(boonCard(boon));
      return {
        ...base(this, this.description(boon)),
        cardPoints(value, ctx) {
          if (ctx.taker === PLAYER_SEAT && cardId(ctx.card) === id) {
            return value - 3;
          }
          return value;
        },
      };
    },
  },
  cleanSweep: {
    id: 'cleanSweep',
    name: 'Clean Sweep',
    icon: '🧹',
    rarity: 'common',
    kind: 'action',
    description: () => 'Each trick you win with no points takes 1 off your hand score (not below 0).',
    modifier() {
      return {
        ...base(this, this.description({ id: 'cleanSweep' })),
        adjustHandScore(score, seat, taken) {
          if (seat !== PLAYER_SEAT || score <= 0) {
            return score;
          }
          let clean = 0;
          for (const cards of tricksWon(taken).values()) {
            if (cards.every((c) => basePoints(c) === 0)) {
              clean++;
            }
          }
          return Math.max(0, score - clean);
        },
      };
    },
  },
  cutpurse: {
    id: 'cutpurse',
    name: 'Cutpurse',
    icon: '👛',
    rarity: 'common',
    kind: 'action',
    relic: 'pickpocket',
    description: () => '3 gold for each trick you win without points.',
    modifier() {
      return {
        ...base(this, this.description({ id: 'cutpurse' })),
        onTrickWon(trick) {
          if (trick.winner === PLAYER_SEAT && trick.points <= 0) {
            return [{ type: 'gold', seat: PLAYER_SEAT, amount: 3, source: 'Cutpurse' }];
          }
          return [];
        },
      };
    },
  },
  firstBlood: {
    id: 'firstBlood',
    name: 'First Blood',
    icon: '🗡️',
    rarity: 'common',
    kind: 'action',
    description: () => 'If you win the first trick of a hand, take 2 off your hand score.',
    modifier() {
      return {
        ...base(this, this.description({ id: 'firstBlood' })),
        adjustHandScore(score, seat, taken) {
          if (seat === PLAYER_SEAT && taken.some((t) => t.trickIndex === 0)) {
            return score - 2;
          }
          return score;
        },
      };
    },
  },
  tell: {
    id: 'tell',
    name: 'Tell',
    icon: '👀',
    rarity: 'common',
    kind: 'info',
    description: () => "One opponent's hidden habit is revealed right away.",
    modifier: () => null,
  },
  sleight: {
    id: 'sleight',
    name: 'Sleight',
    icon: '🎴',
    rarity: 'common',
    kind: 'info',
    relic: 'markedDeck',
    description: () => 'At the start of each hand you see one random card from each opponent.',
    modifier: () => null,
  },
  glassJaw: {
    id: 'glassJaw',
    name: 'Glass Jaw',
    icon: '🥃',
    rarity: 'common',
    kind: 'gamble',
    goldOnTake: 15,
    description: () => '15 gold now. The Queen of Spades is worth 3 more to you.',
    modifier() {
      return {
        ...base(this, this.description({ id: 'glassJaw' })),
        cardPoints(value, ctx) {
          if (ctx.taker === PLAYER_SEAT && isQueenOfSpades(ctx.card)) {
            return value + 3;
          }
          return value;
        },
      };
    },
  },
  diamondCutter: {
    id: 'diamondCutter',
    name: 'Diamond Cutter',
    icon: '💎',
    rarity: 'common',
    kind: 'card',
    description: () => 'The Jack of Diamonds is worth −5 to you.',
    modifier() {
      return {
        ...base(this, this.description({ id: 'diamondCutter' })),
        cardPoints(value, ctx) {
          if (ctx.taker === PLAYER_SEAT && cardId(ctx.card) === 'JD') {
            return value - 5;
          }
          return value;
        },
      };
    },
  },

  // ---------------------------------------------------------------- Rare
  queensFavour: {
    id: 'queensFavour',
    name: "Queen's Favour",
    icon: '👸',
    rarity: 'rare',
    kind: 'card',
    relic: 'ironStomach',
    description: () => 'The Queen of Spades is worth at most 7 to you.',
    modifier: () => fromRelic('queensFavour', "Queen's Favour", 'ironStomach'),
  },
  thorns: {
    id: 'thorns',
    name: 'Thorns',
    icon: '🌹',
    rarity: 'rare',
    kind: 'card',
    relic: 'thorns',
    description: () => 'Hearts you play onto tricks an opponent wins are worth double to them.',
    modifier: () => fromRelic('thorns', 'Thorns', 'thorns'),
  },
  lastWord: {
    id: 'lastWord',
    name: 'Last Word',
    icon: '🤐',
    rarity: 'rare',
    kind: 'action',
    description: () => 'Points in the last trick of a hand do not count for you.',
    modifier() {
      return {
        ...base(this, this.description({ id: 'lastWord' })),
        adjustHandScore(score, seat, taken, ctx, rules) {
          if (seat !== PLAYER_SEAT) {
            return score;
          }
          let last = 0;
          for (const t of taken) {
            if (t.trickIndex === 12) {
              last += rules.cardPoints({ ...ctx, card: t.card, taker: seat, playedBy: t.playedBy });
            }
          }
          if (last > 0) {
            return score - last;
          }
          return score;
        },
      };
    },
  },
  deadWeight: {
    id: 'deadWeight',
    name: 'Dead Weight',
    icon: '⚓',
    rarity: 'rare',
    kind: 'action',
    description: () => 'When you play the Queen of Spades onto an opponent\'s trick, it is worth 5 more to them.',
    modifier() {
      return {
        ...base(this, this.description({ id: 'deadWeight' })),
        cardPoints(value, ctx) {
          if (isQueenOfSpades(ctx.card) && ctx.playedBy === PLAYER_SEAT && ctx.taker !== PLAYER_SEAT) {
            return value + 5;
          }
          return value;
        },
      };
    },
  },
  secondSight: {
    id: 'secondSight',
    name: 'Second Sight',
    icon: '🔮',
    rarity: 'rare',
    kind: 'info',
    relic: 'spadeSense',
    description: () => 'You always see who holds the Queen of Spades.',
    modifier: () => null,
  },
  freeLead: {
    id: 'freeLead',
    name: 'Free Lead',
    icon: '📣',
    rarity: 'rare',
    kind: 'rule',
    relic: 'ringleader',
    description: () => 'You may lead hearts before they are broken.',
    modifier: () => fromRelic('freeLead', 'Free Lead', 'ringleader'),
  },
  quietTable: {
    id: 'quietTable',
    name: 'Quiet Table',
    icon: '🤫',
    rarity: 'rare',
    kind: 'rule',
    description: () => 'Nobody passes cards for the rest of the table.',
    modifier() {
      return {
        ...base(this, this.description({ id: 'quietTable' })),
        owner: null,
        passingEnabled: () => false,
      };
    },
  },
  allIn: {
    id: 'allIn',
    name: 'All In',
    icon: '🎲',
    rarity: 'rare',
    kind: 'gamble',
    description: () => 'Hearts are worth 2 to you, but a hand where you take no hearts or Queen gives −10.',
    modifier() {
      return {
        ...base(this, this.description({ id: 'allIn' })),
        cardPoints(value, ctx) {
          if (ctx.taker === PLAYER_SEAT && ctx.card.suit === 'H') {
            return value + 1;
          }
          return value;
        },
        adjustHandScore(score, seat, taken) {
          if (seat === PLAYER_SEAT && !tookPointCards(taken)) {
            return score - 10;
          }
          return score;
        },
      };
    },
  },

  // ---------------------------------------------------------------- Legendary
  crownJewel: {
    id: 'crownJewel',
    name: 'Crown Jewel',
    icon: '🃏',
    rarity: 'legendary',
    kind: 'card',
    relic: 'luckyJack',
    description: () => 'The Jack of Diamonds is worth −10 to you.',
    modifier: () => fromRelic('crownJewel', 'Crown Jewel', 'luckyJack'),
  },
  overreach: {
    id: 'overreach',
    name: 'Overreach',
    icon: '🌕',
    rarity: 'legendary',
    kind: 'rule',
    relic: 'lunatic',
    description: () => 'When you shoot the moon, everyone else takes 39 instead of 26.',
    modifier: () => fromRelic('overreach', 'Overreach', 'lunatic'),
  },
  feather: {
    id: 'feather',
    name: 'Feather',
    icon: '🪶',
    rarity: 'legendary',
    kind: 'card',
    description: () => 'The Queen of Spades is worth 0 to you.',
    modifier() {
      return {
        ...base(this, this.description({ id: 'feather' })),
        cardPoints(value, ctx) {
          if (ctx.taker === PLAYER_SEAT && isQueenOfSpades(ctx.card)) {
            return 0;
          }
          return value;
        },
      };
    },
  },
};

export const ALL_BOONS: readonly BoonId[] = Object.keys(BOONS) as BoonId[];

export function boonName(boon: BoonInstance): string {
  return BOONS[boon.id].name;
}

export function boonDescription(boon: BoonInstance): string {
  return BOONS[boon.id].description(boon);
}

/** The rule modifiers of the active boons. */
export function boonModifiers(boons: readonly BoonInstance[]): Modifier[] {
  const modifiers: Modifier[] = [];
  for (const boon of boons) {
    const modifier = BOONS[boon.id].modifier(boon);
    if (modifier !== null) {
      modifiers.push(modifier);
    }
  }
  return modifiers;
}
