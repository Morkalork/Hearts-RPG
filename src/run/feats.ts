import { HandResult, HandState, PLAYER_SEAT, SEAT_COUNT, Trick, basePoints, isQueenOfSpades } from '../engine';
import { Intent } from '../ai';
import { BALANCE } from './balance';

/**
 * Hand feats: things the player pulls off in a single hand. They are the same
 * at every table, and each one improves the next table boon offer or pays gold.
 */
export type FeatId = 'cleanHand' | 'moonShot' | 'spoiler' | 'queenDodge' | 'delivery' | 'lastLaugh' | 'huntersMark';

/** What feats add to the next boon offer. */
export interface OfferBoost {
  /** Slots guaranteed to be Rare. */
  rare: number;
  /** Slots guaranteed to be Legendary. */
  legendary: number;
  /** Extra choices on top of the usual three. */
  extra: number;
  rerolls: number;
  gold: number;
}

export interface FeatDef {
  id: FeatId;
  name: string;
  icon: string;
  /** What you did. */
  description: string;
  /** What it gives, in words. */
  reward: string;
  boost: Partial<OfferBoost>;
}

export const FEATS: Record<FeatId, FeatDef> = {
  cleanHand: {
    id: 'cleanHand',
    name: 'Clean hand',
    icon: '✨',
    description: 'You took no hearts and not the Queen.',
    reward: 'A Rare boon in the next offer.',
    boost: { rare: 1 },
  },
  moonShot: {
    id: 'moonShot',
    name: 'Moon shot',
    icon: '🌕',
    description: 'You took every heart and the Queen.',
    reward: `A Legendary boon in the next offer, and ${BALANCE.moonFeatGold} gold.`,
    boost: { legendary: 1, gold: BALANCE.moonFeatGold },
  },
  spoiler: {
    id: 'spoiler',
    name: 'Spoiler',
    icon: '🛑',
    description: 'You took points to stop a moon shot.',
    reward: 'One extra boon to choose from.',
    boost: { extra: 1 },
  },
  queenDodge: {
    id: 'queenDodge',
    name: 'Queen dodge',
    icon: '💃',
    description: 'You held the Queen of Spades, and someone else took it.',
    reward: 'A Rare boon in the next offer.',
    boost: { rare: 1 },
  },
  delivery: {
    id: 'delivery',
    name: 'Delivery',
    icon: '📦',
    description: 'You played the Queen onto a trick won by the table leader.',
    reward: `${BALANCE.deliveryFeatGold} gold.`,
    boost: { gold: BALANCE.deliveryFeatGold },
  },
  lastLaugh: {
    id: 'lastLaugh',
    name: 'Last laugh',
    icon: '😏',
    description: 'You won the last trick without points.',
    reward: 'One free reroll of the next offer.',
    boost: { rerolls: 1 },
  },
  huntersMark: {
    id: 'huntersMark',
    name: "Hunter's mark",
    icon: '🎯',
    description: 'Someone hunting you took more points than you did.',
    reward: 'A Rare boon in the next offer.',
    boost: { rare: 1 },
  },
};

export const ALL_FEATS: readonly FeatId[] = Object.keys(FEATS) as FeatId[];

function hasPointCard(trick: Trick): boolean {
  return trick.plays.some((p) => basePoints(p.card) > 0);
}

/** The feats the player earned in a scored hand. */
export function detectFeats(hand: HandState, result: HandResult, intents: readonly Intent[]): FeatId[] {
  const feats: FeatId[] = [];
  const mine = hand.taken[PLAYER_SEAT];
  const tookPoints = mine.some((t) => basePoints(t.card) > 0);

  if (result.moonShooter === PLAYER_SEAT) {
    feats.push('moonShot');
  }
  if (result.moonShooter === null && !tookPoints) {
    feats.push('cleanHand');
  }

  // Spoiler: you took points while one moon-going seat held every point card so far.
  const holders = new Set<number>();
  for (const trick of hand.completedTricks) {
    if (trick.winner === null) {
      continue;
    }
    if (trick.winner === PLAYER_SEAT && hasPointCard(trick) && holders.size === 1) {
      const [only] = [...holders];
      if (intents[only]?.kind === 'moon' && result.moonShooter === null) {
        feats.push('spoiler');
        break;
      }
    }
    if (hasPointCard(trick)) {
      holders.add(trick.winner);
    }
  }

  // Queen dodge: the Queen was in your hands at some point, and someone else took it.
  const passedQueen = (hand.passed[PLAYER_SEAT] ?? []).some(isQueenOfSpades);
  const playedQueen = hand.completedTricks.some((t) => t.plays.some((p) => p.seat === PLAYER_SEAT && isQueenOfSpades(p.card)));
  let queenTaker: number | null = null;
  for (let seat = 0; seat < SEAT_COUNT; seat++) {
    if (hand.taken[seat].some((t) => isQueenOfSpades(t.card))) {
      queenTaker = seat;
    }
  }
  if ((passedQueen || playedQueen) && queenTaker !== null && queenTaker !== PLAYER_SEAT) {
    feats.push('queenDodge');
  }

  // Delivery: you played the Queen onto a trick won by the seat with the lowest score.
  const before = hand.scoresBefore;
  const lowest = Math.min(...before);
  const allEqual = before.every((s) => s === before[0]);
  for (const trick of hand.completedTricks) {
    const winner = trick.winner;
    if (winner === null || winner === PLAYER_SEAT) {
      continue;
    }
    const mineQueen = trick.plays.some((p) => p.seat === PLAYER_SEAT && isQueenOfSpades(p.card));
    if (mineQueen && !allEqual && before[winner] === lowest) {
      feats.push('delivery');
    }
  }

  const last = hand.completedTricks[hand.completedTricks.length - 1];
  if (hand.completedTricks.length === 13 && last !== undefined && last.winner === PLAYER_SEAT && !hasPointCard(last)) {
    feats.push('lastLaugh');
  }

  for (let seat = 1; seat < SEAT_COUNT; seat++) {
    const intent = intents[seat];
    if (intent !== undefined && intent.kind === 'hunt' && intent.target === PLAYER_SEAT && result.points[seat] > result.points[PLAYER_SEAT]) {
      feats.push('huntersMark');
      break;
    }
  }
  return feats;
}

export function featBoost(feats: readonly FeatId[]): OfferBoost {
  const boost: OfferBoost = { rare: 0, legendary: 0, extra: 0, rerolls: 0, gold: 0 };
  for (const feat of feats) {
    const add = FEATS[feat].boost;
    boost.rare += add.rare ?? 0;
    boost.legendary += add.legendary ?? 0;
    boost.extra += add.extra ?? 0;
    boost.rerolls += add.rerolls ?? 0;
    boost.gold += add.gold ?? 0;
  }
  return boost;
}
