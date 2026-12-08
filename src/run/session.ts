import {
  Card,
  CardId,
  HandResult,
  HandState,
  PLAYER_SEAT,
  Rng,
  Rules,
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
  withEffects,
  withExtraModifiers,
  withHand,
} from '../engine';
import { Intent, QuirkId, decideIntent, decidePass, decidePlay } from '../ai';
import { ConsumableUse, applyConsumable, canUseConsumables } from '../content/consumables';
import { OwnedRelic } from '../content/relics';
import { BOONS, BoonInstance, boonModifiers } from '../content/boons';
import { BALANCE } from './balance';
import { BoonOffer, rollOffer } from './boons';
import { FEATS, FeatId, detectFeats, featBoost } from './feats';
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
  /** Added with table boons; missing in older saves. */
  boons?: BoonInstance[];
  offer?: BoonOffer | null;
  lastFeats?: FeatId[];
  scoredWith?: BoonInstance[];
  /** Added with placement-based offers; missing in older saves. */
  lastStanding?: HandStanding | null;
  lostBoon?: BoonInstance | null;
}

/** How you placed in the last hand, by points taken in that hand alone. */
export type HandStanding = 'best' | 'second' | 'middle' | 'worst';

/**
 * Best (ties included) gets a full boon offer, second a Common-only offer,
 * anyone else none. Taking the most points of anyone loses a random boon.
 */
export function handStanding(points: readonly number[], seat: number): HandStanding {
  const mine = points[seat];
  const others = points.filter((_, s) => s !== seat);
  const better = others.filter((p) => p < mine).length;
  const worse = others.filter((p) => p > mine).length;
  if (better === 0) {
    return 'best';
  }
  if (worse === 0) {
    return 'worst';
  }
  if (better === 1) {
    return 'second';
  }
  return 'middle';
}

/** What skipping the boon offer gives: healing if you need it, gold if not. */
export interface SkipReward {
  kind: 'heal' | 'gold';
  amount: number;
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
  /** Table boons in effect, at most BALANCE.boonCap. They end with the table. */
  boons: BoonInstance[] = [];
  /** The boon offer waiting for a choice after a hand, if any. */
  offer: BoonOffer | null = null;
  /** Feats earned in the last scored hand. */
  lastFeats: FeatId[] = [];
  /** How you placed in the last scored hand. */
  lastStanding: HandStanding | null = null;
  /** The boon taken away for the worst hand, if any. */
  lostBoon: BoonInstance | null = null;
  /** Boons that were active when the last hand was scored, to explain that score later. */
  private scoredWith: BoonInstance[] = [];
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

  /** Seats and quirks the player has not seen yet. */
  private hiddenQuirks(): QuirkReveal[] {
    const hidden: QuirkReveal[] = [];
    for (let seat = 1; seat < SEAT_COUNT; seat++) {
      for (const quirk of this.setup.personalities[seat].quirks) {
        if (!this.isRevealed(seat, quirk)) {
          hidden.push({ seat, quirk });
        }
      }
    }
    return hidden;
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
    for (const boon of this.boons) {
      if (boon.id === 'sleight') {
        for (let seat = 1; seat < SEAT_COUNT; seat++) {
          for (const card of rng.sample(this.hand.hands[seat], 1)) {
            known.add(cardId(card));
          }
        }
      }
      if (boon.id === 'secondSight') {
        known.add('QS');
      }
    }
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
    const scoredHand = this.hand;
    this.scoredWith = [...this.boons];
    const { table, result } = finishHand(this.table);
    this.table = table;
    this.lastResult = result;
    this.lastFeats = detectFeats(scoredHand, result, this.intents);
    const boost = featBoost(this.lastFeats);
    if (boost.gold > 0) {
      const sources = this.lastFeats.filter((f) => (FEATS[f].boost.gold ?? 0) > 0).map((f) => FEATS[f].name).join(', ');
      this.table = withEffects(this.table, [{ type: 'gold', seat: PLAYER_SEAT, amount: boost.gold, source: sources }]);
    }
    this.offer = null;
    this.lostBoon = null;
    this.lastStanding = handStanding(result.points, PLAYER_SEAT);
    if (!this.table.finished) {
      if (this.lastStanding === 'worst' && this.boons.length > 0) {
        const rng = new Rng(deriveSeed(this.setup.config.seed, `lose-boon-${result.handNumber}`));
        const index = rng.int(0, this.boons.length - 1);
        this.lostBoon = this.boons[index];
        this.setBoons(this.boons.filter((_, i) => i !== index));
      }
      if (this.lastStanding === 'best' || this.lastStanding === 'second') {
        this.offer = rollOffer(this.offerContext(boost));
      }
    }
    return result;
  }

  private offerContext(boost: ReturnType<typeof featBoost>) {
    return {
      seed: this.setup.config.seed,
      handNumber: this.table.results.length,
      boost,
      active: this.boons,
      relics: this.relics,
      canTell: this.hiddenQuirks().length > 0,
      commonOnly: this.lastStanding !== 'best',
    };
  }

  // -------------------------------------------------------------------------
  // Table boons
  // -------------------------------------------------------------------------

  /** The rules the last hand was scored with, before any boon picked after it. */
  scoringRules(): Rules {
    return new Rules([...this.table.config.modifiers, ...boonModifiers(this.scoredWith)]);
  }

  get boonsFull(): boolean {
    return this.boons.length >= BALANCE.boonCap;
  }

  /**
   * Takes one boon from the offer. When you already hold the most boons
   * allowed, `replace` says which one goes. Returns a quirk revealed by Tell.
   */
  chooseBoon(index: number, replace: number | null = null): QuirkReveal | null {
    const offer = this.offer;
    if (offer === null) {
      throw new Error('No boon offer');
    }
    const boon = offer.options[index];
    if (boon === undefined) {
      throw new Error('No such boon');
    }
    const boons = [...this.boons];
    if (boons.length >= BALANCE.boonCap) {
      if (replace === null || boons[replace] === undefined) {
        throw new Error('Choose a boon to replace');
      }
      boons.splice(replace, 1);
    }
    boons.push(boon);
    this.setBoons(boons);
    this.offer = null;
    const def = BOONS[boon.id];
    if (def.goldOnTake !== undefined) {
      this.table = withEffects(this.table, [{ type: 'gold', seat: PLAYER_SEAT, amount: def.goldOnTake, source: def.name }]);
    }
    if (boon.id === 'tell') {
      const hidden = this.hiddenQuirks();
      if (hidden.length > 0) {
        const rng = new Rng(deriveSeed(this.setup.config.seed, `tell-${this.table.results.length}`));
        const pick = rng.pick(hidden);
        return this.reveal(pick.seat, pick.quirk);
      }
    }
    return null;
  }

  rerollOffer(): void {
    const offer = this.offer;
    if (offer === null || offer.rerollsLeft <= 0) {
      throw new Error('No reroll left');
    }
    const next = rollOffer(this.offerContext(offer.boost), offer.attempt + 1);
    this.offer = { ...next, rerollsLeft: offer.rerollsLeft - 1 };
  }

  /**
   * What skipping gives: healing, unless your HP would be full when the table
   * ends anyway (counting the damage you have taken so far), then gold.
   */
  skipReward(runHp: number, maxHp: number): SkipReward {
    const pendingHeal = this.table.effects
      .filter((e) => e.type === 'heal' && e.seat === PLAYER_SEAT)
      .reduce((sum, e) => sum + e.amount, 0);
    const projected = runHp - Math.max(0, this.table.scores[PLAYER_SEAT]) + pendingHeal;
    if (projected < maxHp) {
      return { kind: 'heal', amount: BALANCE.boonSkipHeal };
    }
    return { kind: 'gold', amount: BALANCE.boonSkipGold };
  }

  skipOffer(runHp: number, maxHp: number): SkipReward {
    if (this.offer === null) {
      throw new Error('No boon offer');
    }
    const reward = this.skipReward(runHp, maxHp);
    this.table = withEffects(this.table, [{ type: reward.kind, seat: PLAYER_SEAT, amount: reward.amount, source: 'Skipped boon' }]);
    this.offer = null;
    return reward;
  }

  private setBoons(boons: BoonInstance[]): void {
    this.boons = boons;
    this.table = withExtraModifiers(this.table, boonModifiers(boons));
  }

  /** Simple boon choice for the AI player in the simulator: the rarest rule boon, or skip when full. */
  autoChooseBoon(runHp: number, maxHp: number): void {
    const offer = this.offer;
    if (offer === null) {
      return;
    }
    if (this.boonsFull) {
      this.skipOffer(runHp, maxHp);
      return;
    }
    const rank = (index: number): number => {
      const def = BOONS[offer.options[index].id];
      const rarity = def.rarity === 'legendary' ? 3 : def.rarity === 'rare' ? 2 : 1;
      // The simulated player cannot use information or quirk knowledge.
      return def.kind === 'info' ? 0 : rarity;
    };
    let best = -1;
    for (let i = 0; i < offer.options.length; i++) {
      if (best < 0 || rank(i) > rank(best)) {
        best = i;
      }
    }
    if (best < 0 || rank(best) === 0) {
      this.skipOffer(runHp, maxHp);
      return;
    }
    this.chooseBoon(best);
  }

  nextHand(): void {
    if (this.offer !== null) {
      throw new Error('Choose or skip the boon offer first');
    }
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
      boons: this.boons,
      offer: this.offer,
      lastFeats: this.lastFeats,
      scoredWith: this.scoredWith,
      lastStanding: this.lastStanding,
      lostBoon: this.lostBoon,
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
    this.setBoons((data.boons ?? []).filter((b) => BOONS[b.id] !== undefined));
    this.offer = data.offer ?? null;
    this.lastFeats = data.lastFeats ?? [];
    this.lastStanding = data.lastStanding ?? null;
    this.lostBoon = data.lostBoon !== undefined && data.lostBoon !== null && BOONS[data.lostBoon.id] !== undefined ? data.lostBoon : null;
    this.scoredWith = (data.scoredWith ?? data.boons ?? []).filter((b) => BOONS[b.id] !== undefined);
  }

  /**
   * Plays the rest of the table with the AI in every seat (used by the
   * simulator). The player's HP decides what skipping a boon gives.
   */
  autoPlayTable(runHp = 0, maxHp = 1): void {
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
      this.autoChooseBoon(runHp, maxHp);
      this.nextHand();
    }
    throw new Error('Table did not finish');
  }
}
