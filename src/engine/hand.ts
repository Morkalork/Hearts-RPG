import {
  Card,
  SUITS,
  Suit,
  TWO_OF_CLUBS,
  cardId,
  containsCard,
  isQueenOfSpades,
  removeCard,
  sameCard,
  sortHand,
} from './cards';
import { RuleContext, Rules, SEAT_COUNT, TableEffect, TakenCard } from './modifiers';

export type PassDirection = 'left' | 'right' | 'across' | 'hold';
export type HandPhase = 'passing' | 'playing' | 'complete';

export const PASS_COUNT = 3;
export const TRICKS_PER_HAND = 13;
const PASS_ROTATION: readonly PassDirection[] = ['left', 'right', 'across', 'hold'];

export interface PlayedCard {
  seat: number;
  card: Card;
}

export interface Trick {
  leader: number;
  plays: PlayedCard[];
  winner: number | null;
}

export interface HandState {
  handNumber: number;
  phase: HandPhase;
  passDirection: PassDirection;
  scoresBefore: number[];
  hands: Card[][];
  /** Cards each seat chose to pass, or null while still choosing. */
  passed: (Card[] | null)[];
  /** Cards each seat received in the pass. */
  received: Card[][];
  currentTrick: Trick;
  completedTricks: Trick[];
  taken: TakenCard[][];
  heartsBroken: boolean;
  turn: number;
  /** Suit the next lead must be in, if the leader holds it (Command consumable). */
  forcedLeadSuit: Suit | null;
  effects: TableEffect[];
}

export interface HandResult {
  handNumber: number;
  /** Points each seat scored this hand, after modifiers and moon shots. */
  points: number[];
  moonShooter: number | null;
}

export function passDirectionFor(handNumber: number, passingEnabled: boolean): PassDirection {
  if (!passingEnabled) {
    return 'hold';
  }
  return PASS_ROTATION[handNumber % PASS_ROTATION.length];
}

export function passTarget(seat: number, direction: PassDirection): number {
  switch (direction) {
    case 'left': {
      return (seat + 1) % SEAT_COUNT;
    }
    case 'right': {
      return (seat + 3) % SEAT_COUNT;
    }
    case 'across': {
      return (seat + 2) % SEAT_COUNT;
    }
    case 'hold': {
      return seat;
    }
  }
}

/** The seat whose passed cards end up with `seat`. */
export function passSource(seat: number, direction: PassDirection): number {
  switch (direction) {
    case 'left': {
      return (seat + 3) % SEAT_COUNT;
    }
    case 'right': {
      return (seat + 1) % SEAT_COUNT;
    }
    case 'across': {
      return (seat + 2) % SEAT_COUNT;
    }
    case 'hold': {
      return seat;
    }
  }
}

export function ruleContext(hand: HandState): RuleContext {
  return { handNumber: hand.handNumber, scores: hand.scoresBefore };
}

function seatHolding(hands: readonly Card[][], card: Card): number {
  const seat = hands.findIndex((h) => containsCard(h, card));
  if (seat < 0) {
    throw new Error(`Nobody holds ${cardId(card)}`);
  }
  return seat;
}

export function createHand(
  handNumber: number,
  dealt: Card[][],
  scoresBefore: number[],
  passingEnabled: boolean,
): HandState {
  if (dealt.length !== SEAT_COUNT) {
    throw new Error('A hand needs exactly four seats');
  }
  const direction = passDirectionFor(handNumber, passingEnabled);
  const hands = dealt.map((h) => sortHand(h));
  const hand: HandState = {
    handNumber,
    phase: 'passing',
    passDirection: direction,
    scoresBefore: [...scoresBefore],
    hands,
    passed: [null, null, null, null],
    received: [[], [], [], []],
    currentTrick: { leader: 0, plays: [], winner: null },
    completedTricks: [],
    taken: [[], [], [], []],
    heartsBroken: false,
    turn: 0,
    forcedLeadSuit: null,
    effects: [],
  };
  if (direction === 'hold') {
    return startPlay(hand);
  }
  return hand;
}

function startPlay(hand: HandState): HandState {
  const leader = seatHolding(hand.hands, TWO_OF_CLUBS);
  return {
    ...hand,
    phase: 'playing',
    turn: leader,
    currentTrick: { leader, plays: [], winner: null },
  };
}

export function passableCards(hand: HandState, seat: number, rules: Rules): Card[] {
  const ctx = ruleContext(hand);
  return hand.hands[seat].filter((c) => rules.canPass(c, seat, ctx));
}

export function canSubmitPass(hand: HandState, seat: number, cards: readonly Card[], rules: Rules): boolean {
  if (hand.phase !== 'passing') {
    return false;
  }
  if (hand.passed[seat] !== null) {
    return false;
  }
  if (cards.length !== PASS_COUNT) {
    return false;
  }
  const ids = new Set(cards.map(cardId));
  if (ids.size !== cards.length) {
    return false;
  }
  const passable = passableCards(hand, seat, rules);
  return cards.every((c) => containsCard(passable, c));
}

export function submitPass(hand: HandState, seat: number, cards: readonly Card[], rules: Rules): HandState {
  if (!canSubmitPass(hand, seat, cards, rules)) {
    throw new Error(`Illegal pass for seat ${seat}: ${cards.map(cardId).join(', ')}`);
  }
  const passed = [...hand.passed];
  passed[seat] = [...cards];
  const next: HandState = { ...hand, passed };
  if (passed.every((p) => p !== null)) {
    return resolvePass(next);
  }
  return next;
}

function resolvePass(hand: HandState): HandState {
  const hands = hand.hands.map((h) => [...h]);
  const received: Card[][] = [[], [], [], []];
  for (let seat = 0; seat < SEAT_COUNT; seat++) {
    const cards = hand.passed[seat] ?? [];
    for (const card of cards) {
      hands[seat] = removeCard(hands[seat], card);
    }
  }
  for (let seat = 0; seat < SEAT_COUNT; seat++) {
    const cards = hand.passed[seat] ?? [];
    const target = passTarget(seat, hand.passDirection);
    hands[target].push(...cards);
    received[target] = [...cards];
  }
  return startPlay({ ...hand, hands: hands.map((h) => sortHand(h)), received });
}

export function isFirstTrick(hand: HandState): boolean {
  return hand.completedTricks.length === 0;
}

function isPointCard(card: Card): boolean {
  return card.suit === 'H' || isQueenOfSpades(card);
}

export function legalPlays(hand: HandState, seat: number, rules: Rules): Card[] {
  if (hand.phase !== 'playing' || hand.turn !== seat) {
    return [];
  }
  const cards = hand.hands[seat];
  const trick = hand.currentTrick;
  const ctx = ruleContext(hand);

  if (trick.plays.length === 0) {
    if (isFirstTrick(hand)) {
      return cards.filter((c) => sameCard(c, TWO_OF_CLUBS));
    }
    let options = cards;
    if (hand.forcedLeadSuit !== null) {
      const forced = cards.filter((c) => c.suit === hand.forcedLeadSuit);
      if (forced.length > 0) {
        options = forced;
      }
    }
    if (!hand.heartsBroken && !rules.canLeadUnbrokenHearts(seat, ctx)) {
      const nonHearts = options.filter((c) => c.suit !== 'H');
      if (nonHearts.length > 0) {
        options = nonHearts;
      }
    }
    return options;
  }

  const ledSuit = trick.plays[0].card.suit;
  const following = cards.filter((c) => c.suit === ledSuit);
  if (following.length > 0) {
    return following;
  }
  if (isFirstTrick(hand) && !rules.canPlayPointsOnFirstTrick(seat, ctx)) {
    const safe = cards.filter((c) => !isPointCard(c));
    if (safe.length > 0) {
      return safe;
    }
  }
  return cards;
}

export function isLegalPlay(hand: HandState, seat: number, card: Card, rules: Rules): boolean {
  return containsCard(legalPlays(hand, seat, rules), card);
}

export function trickWinner(trick: Trick): number {
  if (trick.plays.length === 0) {
    throw new Error('Empty trick has no winner');
  }
  const ledSuit = trick.plays[0].card.suit;
  let best = trick.plays[0];
  for (const play of trick.plays) {
    if (play.card.suit === ledSuit && play.card.rank > best.card.rank) {
      best = play;
    }
  }
  return best.seat;
}

export function playCard(hand: HandState, seat: number, card: Card, rules: Rules): HandState {
  if (!isLegalPlay(hand, seat, card, rules)) {
    throw new Error(`Illegal play by seat ${seat}: ${cardId(card)}`);
  }
  const hands = hand.hands.map((h, i) => {
    if (i === seat) {
      return removeCard(h, card);
    }
    return h;
  });
  const isLead = hand.currentTrick.plays.length === 0;
  const plays = [...hand.currentTrick.plays, { seat, card }];
  let next: HandState = {
    ...hand,
    hands,
    heartsBroken: hand.heartsBroken || card.suit === 'H',
    forcedLeadSuit: isLead ? null : hand.forcedLeadSuit,
    currentTrick: { ...hand.currentTrick, plays },
  };
  if (plays.length < SEAT_COUNT) {
    next.turn = (seat + 1) % SEAT_COUNT;
    return next;
  }
  next = resolveTrick(next, rules);
  return next;
}

function resolveTrick(hand: HandState, rules: Rules): HandState {
  const winner = trickWinner(hand.currentTrick);
  const trickIndex = hand.completedTricks.length;
  const takenCards: TakenCard[] = hand.currentTrick.plays.map((p) => ({
    card: p.card,
    playedBy: p.seat,
    trickIndex,
  }));
  const ctx = ruleContext(hand);
  const points = rules.takenPoints(winner, takenCards, ctx);
  const effects = rules.onTrickWon({ index: trickIndex, winner, cards: takenCards, points }, ctx);
  const taken = hand.taken.map((t, i) => {
    if (i === winner) {
      return [...t, ...takenCards];
    }
    return t;
  });
  const completed: Trick = { ...hand.currentTrick, winner };
  const completedTricks = [...hand.completedTricks, completed];
  const done = completedTricks.length === TRICKS_PER_HAND;
  return {
    ...hand,
    taken,
    completedTricks,
    effects: [...hand.effects, ...effects],
    currentTrick: { leader: winner, plays: [], winner: null },
    turn: winner,
    phase: done ? 'complete' : 'playing',
  };
}

/** Points a seat has taken so far this hand (before moon shots). */
export function currentHandPoints(hand: HandState, seat: number, rules: Rules): number {
  return rules.handScore(seat, hand.taken[seat], ruleContext(hand));
}

export function moonShooter(hand: HandState): number | null {
  for (let seat = 0; seat < SEAT_COUNT; seat++) {
    const cards = hand.taken[seat].map((t) => t.card);
    const hearts = cards.filter((c) => c.suit === 'H').length;
    const queen = cards.some(isQueenOfSpades);
    if (hearts === 13 && queen) {
      return seat;
    }
  }
  return null;
}

/** One line of a hand's score breakdown. The lines of a seat add up to its hand score. */
export type ScoreLine =
  | {
    kind: 'cards';
    /** Cards counted together: same suit (or the Queen of Spades) and changed by the same modifiers. */
    cards: Card[];
    /** Modifiers that changed these cards' value, by name. Empty for plain Hearts scoring. */
    modifiers: string[];
    points: number;
  }
  | { kind: 'adjustment'; modifier: string; points: number }
  | { kind: 'moonShot'; points: number }
  | { kind: 'moon'; shooter: number; modifiers: string[]; points: number };

/** Why a seat scored what it did this hand, card by card and modifier by modifier. */
export function explainHandScore(hand: HandState, rules: Rules, seat: number): ScoreLine[] {
  const ctx = ruleContext(hand);
  const shooter = moonShooter(hand);
  if (shooter !== null) {
    if (shooter === seat) {
      return [{ kind: 'moonShot', points: 0 }];
    }
    const trace = rules.moonPointsTrace(shooter, ctx);
    return [{ kind: 'moon', shooter, modifiers: trace.changedBy, points: trace.value }];
  }
  const groups = new Map<string, { cards: Card[]; modifiers: string[]; points: number }>();
  for (const t of hand.taken[seat]) {
    const trace = rules.cardPointsTrace({ ...ctx, card: t.card, taker: seat, playedBy: t.playedBy });
    if (trace.value === 0 && trace.changedBy.length === 0) {
      continue;
    }
    const kind = isQueenOfSpades(t.card) ? 'QS' : t.card.suit;
    const key = `${kind}|${trace.changedBy.join(',')}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { cards: [t.card], modifiers: trace.changedBy, points: trace.value });
    } else {
      group.cards.push(t.card);
      group.points += trace.value;
    }
  }
  const suitOrder = (card: Card): number => {
    if (card.suit === 'H') {
      return 0;
    }
    if (isQueenOfSpades(card)) {
      return 1;
    }
    return 2 + SUITS.indexOf(card.suit);
  };
  const lines: ScoreLine[] = [...groups.values()]
    .sort((a, b) => suitOrder(a.cards[0]) - suitOrder(b.cards[0]) || a.modifiers.length - b.modifiers.length)
    .map((g) => ({ kind: 'cards', cards: sortHand(g.cards), modifiers: g.modifiers, points: g.points }));
  for (const adjustment of rules.handScoreAdjustments(seat, hand.taken[seat], ctx)) {
    lines.push({ kind: 'adjustment', modifier: adjustment.name, points: adjustment.delta });
  }
  return lines;
}

export function scoreHand(hand: HandState, rules: Rules): HandResult {
  if (hand.phase !== 'complete') {
    throw new Error('Hand is not complete');
  }
  const ctx = ruleContext(hand);
  const shooter = moonShooter(hand);
  const points: number[] = [];
  for (let seat = 0; seat < SEAT_COUNT; seat++) {
    if (shooter === null) {
      points.push(rules.handScore(seat, hand.taken[seat], ctx));
    } else if (seat === shooter) {
      points.push(0);
    } else {
      points.push(rules.moonPoints(shooter, ctx));
    }
  }
  return { handNumber: hand.handNumber, points, moonShooter: shooter };
}

/**
 * True when no card still in play can change anyone's score, so the rest of
 * the hand can be auto-played.
 */
export function isHandSettled(hand: HandState, rules: Rules): boolean {
  if (hand.phase !== 'playing') {
    return false;
  }
  const ctx = ruleContext(hand);
  const remaining = [...hand.hands.flat(), ...hand.currentTrick.plays.map((p) => p.card)];
  if (remaining.some((c) => rules.cardCouldScore(c, ctx))) {
    return false;
  }
  // A moon shot is still possible if one seat has every heart and the queen so far.
  return moonStillPossible(hand) === false;
}

function moonStillPossible(hand: HandState): boolean {
  const remaining = [...hand.hands.flat(), ...hand.currentTrick.plays.map((p) => p.card)];
  const pointsLeft = remaining.some((c) => c.suit === 'H' || isQueenOfSpades(c));
  if (!pointsLeft) {
    return false;
  }
  const holders = new Set<number>();
  for (let seat = 0; seat < SEAT_COUNT; seat++) {
    if (hand.taken[seat].some((t) => isPointCard(t.card))) {
      holders.add(seat);
    }
  }
  return holders.size <= 1;
}

/** Swaps one card between two seats mid-hand (Switch consumable). */
export function swapCards(hand: HandState, seatA: number, cardA: Card, seatB: number, cardB: Card): HandState {
  if (!containsCard(hand.hands[seatA], cardA) || !containsCard(hand.hands[seatB], cardB)) {
    throw new Error('Swap needs each seat to hold its card');
  }
  const hands = hand.hands.map((h) => [...h]);
  hands[seatA] = sortHand([...removeCard(hands[seatA], cardA), cardB]);
  hands[seatB] = sortHand([...removeCard(hands[seatB], cardB), cardA]);
  return { ...hand, hands };
}

export function setForcedLead(hand: HandState, suit: Suit): HandState {
  return { ...hand, forcedLeadSuit: suit };
}
