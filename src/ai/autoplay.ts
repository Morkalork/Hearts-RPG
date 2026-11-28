import { HandState, Rules, SEAT_COUNT, TableConfig, TableState, createTable, finishHand, playCard, startNextHand, submitPass, withHand } from '../engine';
import { Intent, Personality, decideIntent, decidePass, decidePlay } from './strategy';

export interface QuirkTrigger {
  seat: number;
  quirk: string;
  phase: 'pass' | 'play';
}

/** Has every seat that has not passed yet pass with its AI. */
export function autoPass(
  hand: HandState,
  rules: Rules,
  personalities: readonly Personality[],
  seats: readonly number[],
): { hand: HandState; triggers: QuirkTrigger[] } {
  let next = hand;
  const triggers: QuirkTrigger[] = [];
  for (const seat of seats) {
    if (next.phase !== 'passing' || next.passed[seat] !== null) {
      continue;
    }
    const decision = decidePass(next, seat, rules, personalities[seat]);
    if (decision.quirk !== null) {
      triggers.push({ seat, quirk: decision.quirk, phase: 'pass' });
    }
    next = submitPass(next, seat, decision.cards, rules);
  }
  return { hand: next, triggers };
}

export function decideIntents(hand: HandState, personalities: readonly Personality[], target: number): Intent[] {
  const intents: Intent[] = [];
  for (let seat = 0; seat < SEAT_COUNT; seat++) {
    intents.push(decideIntent(hand, seat, personalities[seat], target));
  }
  return intents;
}

/** Plays the whole current hand with AI for every seat. */
export function autoPlayHand(table: TableState, personalities: readonly Personality[]): TableState {
  const rules = table.rules;
  let hand = table.hand;
  if (hand.phase === 'passing') {
    hand = autoPass(hand, rules, personalities, [0, 1, 2, 3]).hand;
  }
  const intents = decideIntents(hand, personalities, table.config.target);
  while (hand.phase === 'playing') {
    const seat = hand.turn;
    const decision = decidePlay(hand, seat, rules, personalities[seat], intents[seat], table.config.target);
    hand = playCard(hand, seat, decision.card, rules);
  }
  return withHand(table, hand);
}

/** Plays a whole table with AI in every seat. */
export function simulateTable(config: TableConfig, personalities: readonly Personality[]): TableState {
  let table = createTable(config);
  for (let guard = 0; guard < 200; guard++) {
    table = autoPlayHand(table, personalities);
    table = finishHand(table).table;
    if (table.finished) {
      return table;
    }
    table = startNextHand(table);
  }
  throw new Error('Table did not finish');
}
