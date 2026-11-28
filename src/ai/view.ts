import {
  Card,
  CardId,
  HandState,
  Rules,
  RuleContext,
  SEAT_COUNT,
  Suit,
  SUITS,
  Trick,
  cardId,
  createDeck,
  isQueenOfSpades,
  legalPlays,
  passTarget,
  ruleContext,
} from '../engine';

/**
 * Everything one seat is allowed to know. Built from the hand state so the AI
 * never reads other seats' cards.
 */
export interface SeatView {
  seat: number;
  myHand: Card[];
  legal: Card[];
  trick: Trick;
  completedTricks: Trick[];
  heartsBroken: boolean;
  handNumber: number;
  rules: Rules;
  ctx: RuleContext;
  /** Table scores before this hand. */
  scores: number[];
  /** Points each seat has visibly taken this hand. */
  handPoints: number[];
  target: number;
  played: Set<CardId>;
  /** voids[seat][suit] is true when the seat has shown it cannot follow that suit. */
  voids: Record<Suit, boolean>[];
  /** Cards this seat passed and where they went (known locations). */
  knownLocations: Map<CardId, number>;
  pointTakers: Set<number>;
}

export function buildView(hand: HandState, seat: number, rules: Rules, target: number): SeatView {
  const played = new Set<CardId>();
  const voids: Record<Suit, boolean>[] = [];
  for (let s = 0; s < SEAT_COUNT; s++) {
    voids.push({ C: false, D: false, S: false, H: false });
  }
  const allTricks = [...hand.completedTricks, hand.currentTrick];
  for (const trick of allTricks) {
    if (trick.plays.length === 0) {
      continue;
    }
    const led = trick.plays[0].card.suit;
    for (const play of trick.plays) {
      played.add(cardId(play.card));
      if (play.card.suit !== led) {
        voids[play.seat][led] = true;
      }
    }
  }
  const knownLocations = new Map<CardId, number>();
  const myPass = hand.passed[seat];
  if (myPass !== null && hand.passDirection !== 'hold') {
    const target = passTarget(seat, hand.passDirection);
    for (const card of myPass) {
      if (!played.has(cardId(card))) {
        knownLocations.set(cardId(card), target);
      }
    }
  }
  const ctx = ruleContext(hand);
  const handPoints: number[] = [];
  const pointTakers = new Set<number>();
  for (let s = 0; s < SEAT_COUNT; s++) {
    handPoints.push(rules.takenPoints(s, hand.taken[s], ctx));
    if (hand.taken[s].some((t) => t.card.suit === 'H' || isQueenOfSpades(t.card))) {
      pointTakers.add(s);
    }
  }
  return {
    seat,
    myHand: hand.hands[seat],
    legal: legalPlays(hand, seat, rules),
    trick: hand.currentTrick,
    completedTricks: hand.completedTricks,
    heartsBroken: hand.heartsBroken,
    handNumber: hand.handNumber,
    rules,
    ctx,
    scores: hand.scoresBefore,
    handPoints,
    target,
    played,
    voids,
    knownLocations,
    pointTakers,
  };
}

export function hasPlayed(view: SeatView, card: Card): boolean {
  return view.played.has(cardId(card));
}

/** Cards that are neither in my hand nor played yet. */
export function unseenCards(view: SeatView): Card[] {
  const mine = new Set(view.myHand.map(cardId));
  return createDeck().filter((c) => {
    const id = cardId(c);
    return !mine.has(id) && !view.played.has(id);
  });
}

export function unseenInSuit(view: SeatView, suit: Suit): Card[] {
  return unseenCards(view).filter((c) => c.suit === suit);
}

export function queenOut(view: SeatView): boolean {
  return !view.played.has('QS');
}

export function holds(view: SeatView, id: CardId): boolean {
  return view.myHand.some((c) => cardId(c) === id);
}

export function suitCounts(cards: readonly Card[]): Record<Suit, number> {
  const counts: Record<Suit, number> = { C: 0, D: 0, S: 0, H: 0 };
  for (const c of cards) {
    counts[c.suit]++;
  }
  return counts;
}

/** The card currently winning the trick, if any. */
export function currentWinningCard(trick: Trick): Card | null {
  if (trick.plays.length === 0) {
    return null;
  }
  const led = trick.plays[0].card.suit;
  let best = trick.plays[0].card;
  for (const play of trick.plays) {
    if (play.card.suit === led && play.card.rank > best.rank) {
      best = play.card;
    }
  }
  return best;
}

export function currentWinningSeat(trick: Trick): number | null {
  if (trick.plays.length === 0) {
    return null;
  }
  const led = trick.plays[0].card.suit;
  let best = trick.plays[0];
  for (const play of trick.plays) {
    if (play.card.suit === led && play.card.rank > best.card.rank) {
      best = play;
    }
  }
  return best.seat;
}

/** Points this seat would take if it won the trick with the cards played so far. */
export function trickPointsFor(view: SeatView, seat: number): number {
  let total = 0;
  for (const play of view.trick.plays) {
    total += view.rules.cardPoints({ ...view.ctx, card: play.card, taker: seat, playedBy: play.seat });
  }
  return total;
}

export function cardValueFor(view: SeatView, card: Card, taker: number): number {
  return view.rules.cardPoints({ ...view.ctx, card, taker, playedBy: view.seat });
}

export function highest(cards: readonly Card[]): Card {
  let best = cards[0];
  for (const c of cards) {
    if (c.rank > best.rank) {
      best = c;
    }
  }
  return best;
}

export function lowest(cards: readonly Card[]): Card {
  let best = cards[0];
  for (const c of cards) {
    if (c.rank < best.rank) {
      best = c;
    }
  }
  return best;
}

export function isPoint(card: Card): boolean {
  return card.suit === 'H' || isQueenOfSpades(card);
}

export { SUITS };
