import {
  Card,
  HandState,
  PASS_COUNT,
  Rules,
  SEAT_COUNT,
  cardId,
  containsCard,
  passTarget,
  passableCards,
} from '../engine';
import { QUIRKS, QuirkId } from './quirks';
import {
  SeatView,
  buildView,
  currentWinningCard,
  currentWinningSeat,
  highest,
  holds,
  isPoint,
  lowest,
  queenOut,
  suitCounts,
  trickPointsFor,
  unseenInSuit,
} from './view';

export type ArchetypeId = 'counter' | 'shark' | 'hoarder' | 'coward' | 'bully';

export interface ArchetypeDef {
  id: ArchetypeId;
  name: string;
  description: string;
  /** Moon potential needed before this archetype goes for the moon. */
  moonThreshold: number;
}

export const ARCHETYPES: Record<ArchetypeId, ArchetypeDef> = {
  counter: {
    id: 'counter',
    name: 'Counter',
    description: 'Tracks every card. Competent, careful, and will feed the leader to end a table it is winning.',
    moonThreshold: 8,
  },
  shark: {
    id: 'shark',
    name: 'Shark',
    description: 'Goes for the moon whenever the hand allows it.',
    moonThreshold: 4.5,
  },
  hoarder: {
    id: 'hoarder',
    name: 'Hoarder',
    description: 'Clings to its hearts: never passes them and avoids breaking hearts. Holds high cards too long.',
    moonThreshold: 99,
  },
  coward: {
    id: 'coward',
    name: 'Coward',
    description: 'Wants the Queen of Spades gone: passes it, and throws it in whenever someone else might still take it.',
    moonThreshold: 99,
  },
  bully: {
    id: 'bully',
    name: 'Bully',
    description: 'Picks on whoever has the lowest score.',
    moonThreshold: 10,
  },
};

export const ALL_ARCHETYPES: readonly ArchetypeId[] = Object.keys(ARCHETYPES) as ArchetypeId[];

export interface Personality {
  archetype: ArchetypeId;
  quirks: QuirkId[];
}

export type IntentKind = 'safe' | 'moon' | 'hunt';

export interface Intent {
  kind: IntentKind;
  /** Seat being hunted, for 'hunt'. */
  target: number | null;
}

export interface PassDecision {
  cards: Card[];
  quirk: QuirkId | null;
}

export interface PlayDecision {
  card: Card;
  quirk: QuirkId | null;
}

export const COUNTER_PERSONALITY: Personality = { archetype: 'counter', quirks: [] };

// ---------------------------------------------------------------------------
// Hand evaluation
// ---------------------------------------------------------------------------

export function moonPotential(cards: readonly Card[]): number {
  let score = 0;
  for (const c of cards) {
    if (c.rank === 14) {
      score += 1.5;
    } else if (c.rank === 13) {
      score += 1;
    } else if (c.rank === 12) {
      score += 0.5;
    }
    if (c.suit !== 'H' && c.rank <= 6) {
      score -= 0.35;
    }
  }
  const hearts = cards.filter((c) => c.suit === 'H');
  if (hearts.length >= 5) {
    score += (hearts.length - 4) * 0.75;
  }
  if (cards.some((c) => cardId(c) === 'QS')) {
    score += 0.5;
  }
  return score;
}

function passDanger(card: Card, hand: readonly Card[]): number {
  const counts = suitCounts(hand);
  const hasQueen = hand.some((c) => cardId(c) === 'QS');
  if (cardId(card) === 'QS') {
    if (counts.S <= 4) {
      return 100;
    }
    return 5;
  }
  if (card.suit === 'S') {
    if (card.rank >= 13) {
      if (hasQueen) {
        return 60 + card.rank;
      }
      if (counts.S <= 3) {
        return 70 + card.rank;
      }
      return 15 + card.rank;
    }
    return card.rank * 0.5;
  }
  if (card.suit === 'H') {
    return 20 + card.rank * 2.5;
  }
  let score = card.rank * 3;
  if (counts[card.suit] <= 2) {
    // Passing this empties or nearly empties the suit: a void to discard into.
    score += 25;
  } else if (counts[card.suit] <= 3) {
    score += 12;
  }
  if (cardId(card) === '2C') {
    score -= 10;
  }
  return score;
}

function rankForPass(passable: readonly Card[], hand: readonly Card[], personality: Personality): Card[] {
  const shooting = moonPotential(hand) >= ARCHETYPES[personality.archetype].moonThreshold;
  const score = (card: Card, remaining: readonly Card[]): number => {
    let value = passDanger(card, remaining);
    if (shooting) {
      // Keep the high cards, get rid of the low ones.
      value = (15 - card.rank) * 3 + (card.suit === 'H' ? -20 : 0);
    } else if (personality.archetype === 'hoarder') {
      if (card.suit === 'H') {
        value -= 200;
      }
    } else if (personality.archetype === 'coward') {
      if (card.suit === 'S' && card.rank >= 12) {
        value += 200;
      }
    }
    return value;
  };
  // Picked one at a time, so emptying a short suit counts once the first cards of it are gone.
  const ranked: Card[] = [];
  let pool = [...passable];
  let remaining = [...hand];
  while (pool.length > 0) {
    let best = pool[0];
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const card of pool) {
      const value = score(card, remaining);
      if (value > bestScore) {
        bestScore = value;
        best = card;
      }
    }
    ranked.push(best);
    pool = pool.filter((c) => c !== best);
    remaining = remaining.filter((c) => cardId(c) !== cardId(best));
  }
  return ranked;
}

export function decidePass(
  hand: HandState,
  seat: number,
  rules: Rules,
  personality: Personality,
): PassDecision {
  const passable = passableCards(hand, seat, rules);
  const ranked = rankForPass(passable, hand.hands[seat], personality);
  for (const quirkId of personality.quirks) {
    const quirk = QUIRKS[quirkId];
    if (quirk.pass === undefined) {
      continue;
    }
    const cards = quirk.pass({ ranked, passable });
    if (cards !== null && cards.length === PASS_COUNT && cards.every((c) => containsCard(passable, c))) {
      return { cards, quirk: quirkId };
    }
  }
  return { cards: ranked.slice(0, PASS_COUNT), quirk: null };
}

/** True when a pass quirk would be visible to `observer` (it receives the cards). */
export function passIsVisibleTo(hand: HandState, seat: number, observer: number): boolean {
  if (hand.passDirection === 'hold') {
    return false;
  }
  return passTarget(seat, hand.passDirection) === observer;
}

// ---------------------------------------------------------------------------
// Intent
// ---------------------------------------------------------------------------

export function decideIntent(
  hand: HandState,
  seat: number,
  personality: Personality,
  target: number,
): Intent {
  const cards = hand.hands[seat];
  const archetype = ARCHETYPES[personality.archetype];
  if (moonPotential(cards) >= archetype.moonThreshold) {
    return { kind: 'moon', target: null };
  }
  const scores = hand.scoresBefore;
  if (personality.archetype === 'bully') {
    let victim = -1;
    for (let s = 0; s < SEAT_COUNT; s++) {
      if (s === seat) {
        continue;
      }
      if (victim < 0 || scores[s] < scores[victim]) {
        victim = s;
      }
    }
    return { kind: 'hunt', target: victim };
  }
  if (personality.archetype === 'counter') {
    const myScore = scores[seat];
    const lowestOther = Math.min(...scores.filter((_, i) => i !== seat));
    let leader = -1;
    for (let s = 0; s < SEAT_COUNT; s++) {
      if (s === seat) {
        continue;
      }
      if (leader < 0 || scores[s] > scores[leader]) {
        leader = s;
      }
    }
    if (myScore < lowestOther && scores[leader] >= target * 0.6) {
      return { kind: 'hunt', target: leader };
    }
  }
  return { kind: 'safe', target: null };
}

/** A moon intent is abandoned once someone else has taken a point card. */
export function intentActive(intent: Intent, view: SeatView): boolean {
  if (intent.kind !== 'moon') {
    return true;
  }
  for (const taker of view.pointTakers) {
    if (taker !== view.seat) {
      return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------

export function decidePlay(
  hand: HandState,
  seat: number,
  rules: Rules,
  personality: Personality,
  intent: Intent,
  target: number,
): PlayDecision {
  const view = buildView(hand, seat, rules, target);
  if (view.legal.length === 0) {
    throw new Error(`Seat ${seat} has no legal play`);
  }
  if (view.legal.length === 1) {
    return { card: view.legal[0], quirk: null };
  }
  const moonActive = intent.kind === 'moon' && intentActive(intent, view);
  if (!moonActive) {
    for (const quirkId of personality.quirks) {
      const quirk = QUIRKS[quirkId];
      if (quirk.play === undefined) {
        continue;
      }
      const card = quirk.play(view);
      if (card !== null && containsCard(view.legal, card)) {
        return { card, quirk: quirkId };
      }
    }
  }
  if (moonActive) {
    return { card: playMoon(view), quirk: null };
  }
  return { card: playNormal(view, personality, intent), quirk: null };
}

function playNormal(view: SeatView, personality: Personality, intent: Intent): Card {
  if (view.trick.plays.length === 0) {
    return lead(view, personality);
  }
  const led = view.trick.plays[0].card.suit;
  if (view.legal[0].suit === led) {
    return follow(view, personality);
  }
  return discard(view, personality, intent);
}

function lead(view: SeatView, personality: Personality): Card {
  const legal = view.legal;
  if (personality.archetype === 'coward') {
    const queen = legal.find((c) => cardId(c) === 'QS');
    const someoneCanCover = unseenInSuit(view, 'S').some((c) => c.rank > 12);
    if (queen !== undefined && someoneCanCover) {
      return queen;
    }
  }
  const hasQueen = holds(view, 'QS');
  const others = [1, 2, 3].map((o) => (view.seat + o) % SEAT_COUNT);
  let best = legal[0];
  let bestRisk = Number.POSITIVE_INFINITY;
  for (const card of legal) {
    const unseen = unseenInSuit(view, card.suit);
    const higher = unseen.filter((c) => c.rank > card.rank).length;
    let risk: number;
    if (unseen.length === 0) {
      risk = 60;
    } else if (higher === 0) {
      risk = 50;
    } else {
      risk = card.rank - higher * 0.5;
    }
    if (card.suit === 'S') {
      if (cardId(card) === 'QS') {
        risk += 40;
      } else if (queenOut(view) && !hasQueen && card.rank < 12) {
        // Fishing for the Queen: safe while we hold nothing that could catch her.
        const exposed = holds(view, 'KS') || holds(view, 'AS');
        risk -= exposed ? 2 : 8;
      } else if (queenOut(view) && !hasQueen && card.rank > 12) {
        risk += 40;
      } else if (hasQueen) {
        risk += 8;
      }
    }
    if (card.suit === 'H') {
      risk += 6;
    }
    const voidOpponents = others.filter((o) => view.voids[o][card.suit]).length;
    if (voidOpponents > 0) {
      risk += higher === 0 ? 15 : 4 * voidOpponents;
    }
    if (personality.archetype === 'hoarder' && card.suit === 'H') {
      risk += 20;
    }
    if (risk < bestRisk) {
      bestRisk = risk;
      best = card;
    }
  }
  return best;
}

function follow(view: SeatView, personality: Personality): Card {
  const winning = currentWinningCard(view.trick);
  if (winning === null) {
    throw new Error('Follow called on an empty trick');
  }
  const led = view.trick.plays[0].card.suit;
  const last = view.trick.plays.length === 3;
  let pool = view.legal;
  const queen = pool.find((c) => cardId(c) === 'QS');
  if (queen !== undefined) {
    const laterCanCover = !last && unseenInSuit(view, 'S').some((c) => c.rank > 12);
    if (personality.archetype === 'coward' && laterCanCover) {
      return queen;
    }
    if (winning.rank > 12) {
      return queen;
    }
    const withoutQueen = pool.filter((c) => cardId(c) !== 'QS');
    if (withoutQueen.length > 0) {
      pool = withoutQueen;
    }
  }
  const under = pool.filter((c) => c.rank < winning.rank);
  if (under.length > 0) {
    return highest(under);
  }
  if (last) {
    if (personality.archetype === 'hoarder') {
      return lowest(pool);
    }
    return highest(pool);
  }
  const pointsNow = trickPointsFor(view, view.seat);
  if (led === 'S' && queenOut(view) && !holds(view, 'QS')) {
    return lowest(pool);
  }
  if (pointsNow > 0) {
    return lowest(pool);
  }
  const laterSeats: number[] = [];
  for (let o = 1; o < 4 - view.trick.plays.length; o++) {
    laterSeats.push((view.seat + o) % SEAT_COUNT);
  }
  if (laterSeats.some((s) => view.voids[s][led])) {
    return lowest(pool);
  }
  if (unseenInSuit(view, led).length >= 6 && personality.archetype !== 'hoarder') {
    return highest(pool);
  }
  return lowest(pool);
}

function discard(view: SeatView, personality: Personality, intent: Intent): Card {
  const legal = view.legal;
  const winnerSeat = currentWinningSeat(view.trick);
  const counts = suitCounts(view.myHand);
  let dumpPoints = true;
  if (intent.kind === 'hunt' && intent.target !== null && winnerSeat !== intent.target) {
    dumpPoints = false;
  }
  // Do not help a lone point-taker towards the moon.
  if (
    winnerSeat !== null &&
    view.pointTakers.size === 1 &&
    view.pointTakers.has(winnerSeat) &&
    unseenInSuit(view, 'H').length + legal.filter((c) => c.suit === 'H').length <= 6
  ) {
    dumpPoints = false;
  }
  const queen = legal.find((c) => cardId(c) === 'QS');
  const highSpades = legal.filter((c) => c.suit === 'S' && c.rank > 12);
  const hearts = legal.filter((c) => c.suit === 'H');
  const nonPoints = legal.filter((c) => !isPoint(c));

  if (dumpPoints) {
    if (queen !== undefined) {
      return queen;
    }
    if (queenOut(view) && highSpades.length > 0) {
      return highest(highSpades);
    }
    if (personality.archetype === 'hoarder') {
      const nonHearts = legal.filter((c) => c.suit !== 'H');
      if (nonHearts.length > 0) {
        return highestWeighted(nonHearts, counts);
      }
    }
    if (hearts.length > 0) {
      return highest(hearts);
    }
  } else {
    if (nonPoints.length > 0) {
      if (queenOut(view) && highSpades.length > 0) {
        return highest(highSpades);
      }
      return highestWeighted(nonPoints, counts);
    }
    return lowest(legal);
  }
  return highestWeighted(legal, counts);
}

function highestWeighted(cards: readonly Card[], counts: Record<string, number>): Card {
  let best = cards[0];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const c of cards) {
    const score = c.rank + (counts[c.suit] <= 2 ? 4 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function playMoon(view: SeatView): Card {
  const legal = view.legal;
  if (view.trick.plays.length === 0) {
    const sure = legal.filter((c) => unseenInSuit(view, c.suit).every((u) => u.rank < c.rank));
    if (sure.length > 0) {
      const nonHearts = sure.filter((c) => c.suit !== 'H');
      if (nonHearts.length > 0 && !view.heartsBroken) {
        return highest(nonHearts);
      }
      return highest(sure);
    }
    const counts = suitCounts(view.myHand);
    let longest = legal[0];
    for (const c of legal) {
      if (counts[c.suit] > counts[longest.suit] || (counts[c.suit] === counts[longest.suit] && c.rank > longest.rank)) {
        longest = c;
      }
    }
    return longest;
  }
  const winning = currentWinningCard(view.trick);
  const led = view.trick.plays[0].card.suit;
  if (winning !== null && legal[0].suit === led) {
    let pool = legal;
    if (led === 'S' && winning.rank > 12) {
      const withoutQueen = pool.filter((c) => cardId(c) !== 'QS');
      if (withoutQueen.length > 0) {
        pool = withoutQueen;
      }
    }
    const beaters = pool.filter((c) => c.rank > winning.rank);
    if (beaters.length > 0) {
      return highest(beaters);
    }
    return lowest(pool);
  }
  const nonPoints = legal.filter((c) => !isPoint(c));
  if (nonPoints.length > 0) {
    return lowest(nonPoints);
  }
  return lowest(legal);
}

