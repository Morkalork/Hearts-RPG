import { Card, HandState, Rng, SEAT_COUNT, Suit, setForcedLead, swapCards } from '../engine';

export type ConsumableId = 'switch' | 'void' | 'command' | 'peek';

export type ConsumableTarget = 'opponentAndCard' | 'suit' | 'opponent';

export interface ConsumableDef {
  id: ConsumableId;
  name: string;
  description: string;
  price: number;
  icon: string;
  target: ConsumableTarget;
}

export const CONSUMABLES: Record<ConsumableId, ConsumableDef> = {
  switch: {
    id: 'switch',
    name: 'Switch',
    description: 'Give a card of your choice to an opponent and take a random card from them.',
    price: 25,
    icon: '🔄',
    target: 'opponentAndCard',
  },
  void: {
    id: 'void',
    name: 'Void',
    description: 'Trade every card of one suit for random cards of other suits from your opponents.',
    price: 35,
    icon: '🌀',
    target: 'suit',
  },
  command: {
    id: 'command',
    name: 'Command',
    description: 'Choose the suit of the next lead. The leader must lead it if they can.',
    price: 20,
    icon: '👑',
    target: 'suit',
  },
  peek: {
    id: 'peek',
    name: 'Peek',
    description: "See one opponent's hand until the end of the current trick.",
    price: 15,
    icon: '🔍',
    target: 'opponent',
  },
};

export const ALL_CONSUMABLES: readonly ConsumableId[] = Object.keys(CONSUMABLES) as ConsumableId[];
export const MAX_CONSUMABLES = 3;

export type ConsumableUse =
  | { id: 'switch'; seat: number; opponent: number; card: Card }
  | { id: 'void'; seat: number; suit: Suit }
  | { id: 'command'; seat: number; suit: Suit }
  | { id: 'peek'; seat: number; opponent: number };

export interface ConsumableResult {
  hand: HandState;
  /** Opponent whose hand is revealed until the trick ends (Peek). */
  peek: number | null;
  message: string;
}

export function canUseConsumables(hand: HandState, seat: number): boolean {
  return hand.phase === 'playing' && hand.turn === seat;
}

export function applyConsumable(hand: HandState, use: ConsumableUse, rng: Rng): ConsumableResult {
  switch (use.id) {
    case 'switch': {
      const theirs = hand.hands[use.opponent];
      if (theirs.length === 0) {
        throw new Error('Opponent has no cards');
      }
      const taken = rng.pick(theirs);
      return {
        hand: swapCards(hand, use.seat, use.card, use.opponent, taken),
        peek: null,
        message: 'Switched a card.',
      };
    }
    case 'void': {
      let next = hand;
      const mine = next.hands[use.seat].filter((c) => c.suit === use.suit);
      let traded = 0;
      for (const card of mine) {
        const donors: number[] = [];
        for (let s = 0; s < SEAT_COUNT; s++) {
          if (s !== use.seat && next.hands[s].some((c) => c.suit !== use.suit)) {
            donors.push(s);
          }
        }
        if (donors.length === 0) {
          break;
        }
        const donor = rng.pick(donors);
        const options = next.hands[donor].filter((c) => c.suit !== use.suit);
        next = swapCards(next, use.seat, card, donor, rng.pick(options));
        traded++;
      }
      return { hand: next, peek: null, message: `Traded away ${traded} card${traded === 1 ? '' : 's'}.` };
    }
    case 'command': {
      return { hand: setForcedLead(hand, use.suit), peek: null, message: 'The next lead is commanded.' };
    }
    case 'peek': {
      return { hand, peek: use.opponent, message: 'Peeking.' };
    }
  }
}
