import {
  Card,
  CardId,
  HandResult,
  HandState,
  PLAYER_SEAT,
  Rng,
  SEAT_COUNT,
  TableEffect,
  TableState,
  cardId,
  createTable,
  deriveSeed,
  finishHand,
  isHandSettled,
  legalPlays,
  passTarget,
  playCard,
  startNextHand,
  submitPass,
  withHand,
} from '../engine';
import { Intent, QuirkId, decideIntent, decidePass, decidePlay } from '../ai';
import { ConsumableUse, applyConsumable, canUseConsumables } from '../content/consumables';
import { OwnedRelic } from '../content/relics';
import { TableSetup } from './tableSetup';

export interface QuirkReveal {
  seat: number;
  quirk: QuirkId;
}

export interface PlayEvent {
  seat: number;
  card: Card;
  quirk: QuirkId | null;
  trickComplete: boolean;
}

/**
 * Everything needed to pick a table up where it was left, as plain data that
 * survives JSON. The rules and modifiers are rebuilt from the table setup.
 */
export interface SessionSnapshot {
  scores: number[];
  hand: HandState;
  results: HandResult[];
  effects: TableEffect[];
  finished: boolean;
  intents: Intent[];
  revealed: [number, QuirkId[]][];
  knownCards: CardId[];
  peekSeat: number | null;
  lastResult: HandResult | null;
  consumableUses: number;
}

/**
 * Drives one table: AI seats, intents, quirk reveals, info relics and
 * consumables. Seat 0 is the player; it can be driven by a human or the AI.
 */
export class TableSession {
  readonly setup: TableSetup;
  readonly relics: readonly OwnedRelic[];
  table: TableState;
  intents: Intent[] = [];
  /** Quirks seen by the player, by seat (persisted to the run at the end). */
  readonly revealed = new Map<number, Set<QuirkId>>();
  /** Card ids the player has been shown by info relics this hand. */
  knownCards = new Set<CardId>();
  peekSeat: number | null = null;
  lastResult: HandResult | null = null;
  private consumableUses = 0;

  constructor(setup: TableSetup, relics: readonly OwnedRelic[]) {
    this.setup = setup;
    this.relics = relics;
    this.table = createTable(setup.config);
    for (let seat = 1; seat < SEAT_COUNT; seat++) {
      this.revealed.set(seat, new Set(setup.seats[seat - 1].profile.revealed));
    }
    if (this.table.hand.phase === 'playing') {
      this.onPlayStart();
    }
  }

  get hand() {
    return this.table.hand;
  }

  get rules() {
    return this.table.rules;
  }

  get target(): number {
    return this.table.config.target;
  }

  get faceUp(): boolean {
    return this.rules.faceUp();
  }

  private reveal(seat: number, quirk: QuirkId): QuirkReveal | null {
    if (seat === PLAYER_SEAT) {
      return null;
    }
    const set = this.revealed.get(seat);
    if (set === undefined || set.has(quirk)) {
      return null;
    }
    set.add(quirk);
    return { seat, quirk };
  }

  isRevealed(seat: number, quirk: QuirkId): boolean {
    return this.revealed.get(seat)?.has(quirk) ?? false;
  }

  // -------------------------------------------------------------------------
  // Passing
  // -------------------------------------------------------------------------

  /** Submits the player's pass, has the AI pass, and starts play. */
  passCards(cards: Card[]): QuirkReveal[] {
    const reveals: QuirkReveal[] = [];
    let hand = submitPass(this.hand, PLAYER_SEAT, cards, this.rules);
    for (let seat = 1; seat < SEAT_COUNT; seat++) {
      const decision = decidePass(hand, seat, this.rules, this.setup.personalities[seat]);
      const visible = this.faceUp || passTarget(seat, hand.passDirection) === PLAYER_SEAT;
      if (decision.quirk !== null && visible) {
        const reveal = this.reveal(seat, decision.quirk);
        if (reveal !== null) {
          reveals.push(reveal);
        }
      }
      hand = submitPass(hand, seat, decision.cards, this.rules);
    }
    this.table = withHand(this.table, hand);
    this.onPlayStart();
    return reveals;
  }

  /** The AI's suggested pass for the player (used by auto-play and the hint button). */
  suggestedPass(): Card[] {
    return decidePass(this.hand, PLAYER_SEAT, this.rules, this.setup.personalities[PLAYER_SEAT]).cards;
  }

  private onPlayStart(): void {
    this.intents = [];
    for (let seat = 0; seat < SEAT_COUNT; seat++) {
      this.intents.push(decideIntent(this.hand, seat, this.setup.personalities[seat], this.target));
    }
    this.knownCards = this.computeKnownCards();
    this.peekSeat = null;
  }

  private computeKnownCards(): Set<CardId> {
    const known = new Set<CardId>();
    const rng = new Rng(deriveSeed(this.setup.config.seed, `marked-${this.hand.handNumber}`));
    for (const relic of this.relics) {
      if (relic.id === 'markedDeck') {
        const count = relic.upgraded ? 2 : 1;
        for (let seat = 1; seat < SEAT_COUNT; seat++) {
          for (const card of rng.sample(this.hand.hands[seat], count)) {
            known.add(cardId(card));
          }
        }
      }
      if (relic.id === 'spadeSense') {
        known.add('QS');
        if (relic.upgraded) {
          known.add('KS');
          known.add('AS');
        }
      }
    }
    for (const card of this.hand.hands[PLAYER_SEAT]) {
      known.delete(cardId(card));
    }
    return known;
  }

  /** Cards of `seat` the player can currently see. */
  visibleCards(seat: number): Card[] {
    if (seat === PLAYER_SEAT || this.faceUp || this.peekSeat === seat) {
      return this.hand.hands[seat];
    }
    return this.hand.hands[seat].filter((c) => this.knownCards.has(cardId(c)));
  }

  // -------------------------------------------------------------------------
  // Playing
  // -------------------------------------------------------------------------

  isPlayerTurn(): boolean {
    return this.hand.phase === 'playing' && this.hand.turn === PLAYER_SEAT;
  }

  playerLegal(): Card[] {
    return legalPlays(this.hand, PLAYER_SEAT, this.rules);
  }

  isSettled(): boolean {
    return isHandSettled(this.hand, this.rules);
  }

  /** Plays the next card: the given card for the player, or the AI's choice. */
  step(card: Card | null = null): { event: PlayEvent; reveal: QuirkReveal | null } {
    const hand = this.hand;
    const seat = hand.turn;
    let chosen: Card;
    let quirk: QuirkId | null = null;
    if (seat === PLAYER_SEAT && card !== null) {
      chosen = card;
    } else {
      const decision = decidePlay(hand, seat, this.rules, this.setup.personalities[seat], this.intents[seat], this.target);
      chosen = decision.card;
      quirk = decision.quirk;
    }
    const next = playCard(hand, seat, chosen, this.rules);
    const trickComplete = next.completedTricks.length > hand.completedTricks.length;
    this.table = withHand(this.table, next);
    if (trickComplete) {
      this.peekSeat = null;
    }
    let reveal: QuirkReveal | null = null;
    if (quirk !== null) {
      reveal = this.reveal(seat, quirk);
    }
    return { event: { seat, card: chosen, quirk, trickComplete }, reveal };
  }

  useConsumable(use: ConsumableUse): string {
    if (!canUseConsumables(this.hand, PLAYER_SEAT)) {
      throw new Error('Consumables can only be used on your turn');
    }
    const rng = new Rng(deriveSeed(this.setup.config.seed, `consumable-${this.consumableUses}`));
    this.consumableUses++;
    const result = applyConsumable(this.hand, use, rng);
    this.table = withHand(this.table, result.hand);
    if (result.peek !== null) {
      this.peekSeat = result.peek;
    }
    for (const card of this.hand.hands[PLAYER_SEAT]) {
      this.knownCards.delete(cardId(card));
    }
    return result.message;
  }

  // -------------------------------------------------------------------------
  // Hands
  // -------------------------------------------------------------------------

  finishHand(): HandResult {
    const { table, result } = finishHand(this.table);
    this.table = table;
    this.lastResult = result;
    return result;
  }

  nextHand(): void {
    this.table = startNextHand(this.table);
    if (this.hand.phase === 'playing') {
      this.onPlayStart();
    }
  }

  get finished(): boolean {
    return this.table.finished;
  }

  // -------------------------------------------------------------------------
  // Saving
  // -------------------------------------------------------------------------

  snapshot(): SessionSnapshot {
    return structuredClone({
      scores: this.table.scores,
      hand: this.table.hand,
      results: this.table.results,
      effects: this.table.effects,
      finished: this.table.finished,
      intents: this.intents,
      revealed: [...this.revealed].map(([seat, quirks]): [number, QuirkId[]] => [seat, [...quirks]]),
      knownCards: [...this.knownCards],
      peekSeat: this.peekSeat,
      lastResult: this.lastResult,
      consumableUses: this.consumableUses,
    });
  }

  /** Puts a session built from the same setup back to a saved point. */
  restore(saved: SessionSnapshot): void {
    const data = structuredClone(saved);
    if (data.scores.length !== SEAT_COUNT || data.hand.hands.length !== SEAT_COUNT) {
      throw new Error('Saved table does not match this table');
    }
    this.table = {
      ...this.table,
      scores: data.scores,
      hand: data.hand,
      results: data.results,
      effects: data.effects,
      finished: data.finished,
    };
    this.intents = data.intents;
    this.revealed.clear();
    for (const [seat, quirks] of data.revealed) {
      this.revealed.set(seat, new Set(quirks));
    }
    this.knownCards = new Set(data.knownCards);
    this.peekSeat = data.peekSeat;
    this.lastResult = data.lastResult;
    this.consumableUses = data.consumableUses;
  }

  /** Plays the rest of the table with the AI in every seat (used by the simulator). */
  autoPlayTable(): void {
    for (let guard = 0; guard < 500; guard++) {
      if (this.hand.phase === 'passing') {
        this.passCards(this.suggestedPass());
      }
      while (this.hand.phase === 'playing') {
        this.step();
      }
      this.finishHand();
      if (this.finished) {
        return;
      }
      this.nextHand();
    }
    throw new Error('Table did not finish');
  }
}
