import { ALL_ARCHETYPES, ALL_QUIRKS, Personality } from '../src/ai';
import { Card, HandState, Rng, Rules, createHand, parseCard } from '../src/engine';

export function cards(ids: string): Card[] {
  return ids
    .split(/\s+/)
    .filter((s) => s.length > 0)
    .map(parseCard);
}

/** Builds a hand already in the playing phase (hold hand) from explicit deals. */
export function playingHand(deals: string[], rules = new Rules()): { hand: HandState; rules: Rules } {
  const hand = createHand(3, deals.map(cards), [0, 0, 0, 0], true);
  return { hand, rules };
}

export function randomPersonalities(rng: Rng): Personality[] {
  return [0, 1, 2, 3].map(() => ({
    archetype: rng.pick(ALL_ARCHETYPES),
    quirks: rng.sample(ALL_QUIRKS, rng.int(0, 2)),
  }));
}
