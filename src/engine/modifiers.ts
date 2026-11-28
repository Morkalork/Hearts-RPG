import { Card, isQueenOfSpades } from './cards';

export const PLAYER_SEAT = 0;
export const SEAT_COUNT = 4;

export interface RuleContext {
  handNumber: number;
  /** Table scores before the current hand. */
  scores: readonly number[];
}

export interface PointContext extends RuleContext {
  card: Card;
  /** Seat that won the trick containing the card. */
  taker: number;
  /** Seat that played the card. */
  playedBy: number;
}

export interface TakenCard {
  card: Card;
  playedBy: number;
  trickIndex: number;
}

export interface GoldEffect {
  type: 'gold';
  seat: number;
  amount: number;
  source: string;
}

export type TableEffect = GoldEffect;

export interface TrickSummary {
  index: number;
  winner: number;
  cards: readonly TakenCard[];
  /** Points the winner takes from this trick, after modifiers. */
  points: number;
}

/**
 * A modifier hooks into the rules. Relics, enchantments, boss rules and elite
 * traits are all modifiers. Baseline Hearts is the rules with no modifiers.
 *
 * Point hooks are chained in priority order: each receives the value produced
 * by the previous one.
 */
export interface Modifier {
  id: string;
  name: string;
  description: string;
  /** Seat that owns this modifier, or null for table-wide rules. */
  owner: number | null;
  /** Lower runs first. Table rules 0, enchantments 10, seat modifiers 20. */
  priority: number;
  passingEnabled?(ctx: RuleContext): boolean;
  canPass?(card: Card, seat: number, ctx: RuleContext): boolean;
  canLeadUnbrokenHearts?(seat: number, ctx: RuleContext): boolean;
  canPlayPointsOnFirstTrick?(seat: number, ctx: RuleContext): boolean;
  cardPoints?(value: number, ctx: PointContext): number;
  moonPoints?(value: number, shooter: number, ctx: RuleContext): number;
  adjustHandScore?(score: number, seat: number, taken: readonly TakenCard[], ctx: RuleContext, rules: Rules): number;
  onTrickWon?(trick: TrickSummary, ctx: RuleContext): TableEffect[];
  faceUp?(): boolean;
}

export const BASE_MOON_POINTS = 26;

export function basePoints(card: Card): number {
  if (card.suit === 'H') {
    return 1;
  }
  if (isQueenOfSpades(card)) {
    return 13;
  }
  return 0;
}

/** Evaluates the modifier pipeline. */
export class Rules {
  readonly modifiers: readonly Modifier[];

  constructor(modifiers: readonly Modifier[] = []) {
    this.modifiers = [...modifiers].sort((a, b) => a.priority - b.priority);
  }

  passingEnabled(ctx: RuleContext): boolean {
    return this.modifiers.every((m) => {
      if (m.passingEnabled === undefined) {
        return true;
      }
      return m.passingEnabled(ctx);
    });
  }

  canPass(card: Card, seat: number, ctx: RuleContext): boolean {
    return this.modifiers.every((m) => {
      if (m.canPass === undefined) {
        return true;
      }
      return m.canPass(card, seat, ctx);
    });
  }

  canLeadUnbrokenHearts(seat: number, ctx: RuleContext): boolean {
    return this.modifiers.some((m) => {
      if (m.canLeadUnbrokenHearts === undefined) {
        return false;
      }
      return m.canLeadUnbrokenHearts(seat, ctx);
    });
  }

  canPlayPointsOnFirstTrick(seat: number, ctx: RuleContext): boolean {
    return this.modifiers.some((m) => {
      if (m.canPlayPointsOnFirstTrick === undefined) {
        return false;
      }
      return m.canPlayPointsOnFirstTrick(seat, ctx);
    });
  }

  cardPoints(ctx: PointContext): number {
    let value = basePoints(ctx.card);
    for (const m of this.modifiers) {
      if (m.cardPoints !== undefined) {
        value = m.cardPoints(value, ctx);
      }
    }
    return value;
  }

  /** Whether a card could be worth anything to anyone. Used to detect a settled hand. */
  cardCouldScore(card: Card, ctx: RuleContext): boolean {
    for (let taker = 0; taker < SEAT_COUNT; taker++) {
      for (let playedBy = 0; playedBy < SEAT_COUNT; playedBy++) {
        if (this.cardPoints({ ...ctx, card, taker, playedBy }) !== 0) {
          return true;
        }
      }
    }
    return false;
  }

  moonPoints(shooter: number, ctx: RuleContext): number {
    let value = BASE_MOON_POINTS;
    for (const m of this.modifiers) {
      if (m.moonPoints !== undefined) {
        value = m.moonPoints(value, shooter, ctx);
      }
    }
    return value;
  }

  takenPoints(seat: number, taken: readonly TakenCard[], ctx: RuleContext): number {
    let total = 0;
    for (const t of taken) {
      total += this.cardPoints({ ...ctx, card: t.card, taker: seat, playedBy: t.playedBy });
    }
    return total;
  }

  handScore(seat: number, taken: readonly TakenCard[], ctx: RuleContext): number {
    let score = this.takenPoints(seat, taken, ctx);
    for (const m of this.modifiers) {
      if (m.adjustHandScore !== undefined) {
        score = m.adjustHandScore(score, seat, taken, ctx, this);
      }
    }
    return score;
  }

  onTrickWon(trick: TrickSummary, ctx: RuleContext): TableEffect[] {
    const effects: TableEffect[] = [];
    for (const m of this.modifiers) {
      if (m.onTrickWon !== undefined) {
        effects.push(...m.onTrickWon(trick, ctx));
      }
    }
    return effects;
  }

  faceUp(): boolean {
    return this.modifiers.some((m) => {
      if (m.faceUp === undefined) {
        return false;
      }
      return m.faceUp();
    });
  }
}
