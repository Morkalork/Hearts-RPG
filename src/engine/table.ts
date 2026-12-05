import { Card, createDeck } from './cards';
import { HandResult, HandState, createHand, ruleContext, scoreHand } from './hand';
import { Modifier, Rules, SEAT_COUNT, TableEffect } from './modifiers';
import { Rng, deriveSeed } from './rng';

export interface TableConfig {
  seed: number;
  /** The table ends when any seat reaches this score. */
  target: number;
  modifiers: readonly Modifier[];
}

export interface TableState {
  config: TableConfig;
  /** Rules from the config's modifiers plus extraModifiers. */
  rules: Rules;
  /** Modifiers added during the table (table boons). They end with the table. */
  extraModifiers: readonly Modifier[];
  scores: number[];
  hand: HandState;
  results: HandResult[];
  /** Effects (such as gold) from completed hands. */
  effects: TableEffect[];
  finished: boolean;
}

export function dealHand(seed: number, handNumber: number): Card[][] {
  const rng = new Rng(deriveSeed(seed, `hand-${handNumber}`));
  const deck = rng.shuffle(createDeck());
  const hands: Card[][] = [];
  for (let seat = 0; seat < SEAT_COUNT; seat++) {
    hands.push(deck.slice(seat * 13, seat * 13 + 13));
  }
  return hands;
}

function newHand(config: TableConfig, rules: Rules, handNumber: number, scores: number[]): HandState {
  const ctx = { handNumber, scores };
  return createHand(handNumber, dealHand(config.seed, handNumber), scores, rules.passingEnabled(ctx));
}

export function createTable(config: TableConfig): TableState {
  const rules = new Rules(config.modifiers);
  const scores = [0, 0, 0, 0];
  return {
    config,
    rules,
    extraModifiers: [],
    scores,
    hand: newHand(config, rules, 0, scores),
    results: [],
    effects: [],
    finished: false,
  };
}

export function withHand(table: TableState, hand: HandState): TableState {
  return { ...table, hand };
}

/**
 * Replaces the table-scoped modifiers and rebuilds the rules. Takes effect
 * from the next scoring or the next hand; call it between hands.
 */
export function withExtraModifiers(table: TableState, extraModifiers: readonly Modifier[]): TableState {
  return {
    ...table,
    extraModifiers: [...extraModifiers],
    rules: new Rules([...table.config.modifiers, ...extraModifiers]),
  };
}

/** Adds effects (gold, healing) that happen between hands, such as skipping a boon. */
export function withEffects(table: TableState, effects: readonly TableEffect[]): TableState {
  return { ...table, effects: [...table.effects, ...effects] };
}

/** Scores the completed current hand and checks whether the table is over. */
export function finishHand(table: TableState): { table: TableState; result: HandResult } {
  const result = scoreHand(table.hand, table.rules);
  const scores = table.scores.map((s, i) => s + result.points[i]);
  const finished = scores.some((s) => s >= table.config.target);
  return {
    result,
    table: {
      ...table,
      scores,
      results: [...table.results, result],
      effects: [...table.effects, ...table.hand.effects],
      finished,
    },
  };
}

export function startNextHand(table: TableState): TableState {
  if (table.finished) {
    throw new Error('Table is finished');
  }
  const handNumber = table.results.length;
  return { ...table, hand: newHand(table.config, table.rules, handNumber, table.scores) };
}

/** Placement (1 = best) by lowest score. Tied seats share the better placement. */
export function placements(scores: readonly number[]): number[] {
  return scores.map((score) => 1 + scores.filter((other) => other < score).length);
}

export function handContext(table: TableState) {
  return ruleContext(table.hand);
}
