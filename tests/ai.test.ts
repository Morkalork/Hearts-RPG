import { describe, expect, it } from 'vitest';
import { ALL_ARCHETYPES, ALL_QUIRKS, Personality, decidePass, decidePlay, decideIntent, simulateTable } from '../src/ai';
import { Rng, Rules, cardId, createHand, dealHand, legalPlays, playCard, scoreHand, submitPass } from '../src/engine';
import { ALL_RELICS, relicModifiers } from '../src/content/relics';
import { ALL_BOSSES, BOSSES } from '../src/content/bosses';
import { randomPersonalities } from './helpers';


describe('AI', () => {
  it('only makes legal passes and plays for every archetype and quirk', () => {
    const rng = new Rng(11);
    for (let i = 0; i < 150; i++) {
      const rules = new Rules();
      const personalities = randomPersonalities(rng);
      let hand = createHand(i % 4, dealHand(i, 0), [0, 0, 0, 0], true);
      for (let seat = 0; seat < 4 && hand.phase === 'passing'; seat++) {
        const decision = decidePass(hand, seat, rules, personalities[seat]);
        expect(decision.cards).toHaveLength(3);
        hand = submitPass(hand, seat, decision.cards, rules);
      }
      const intents = [0, 1, 2, 3].map((s) => decideIntent(hand, s, personalities[s], 50));
      while (hand.phase === 'playing') {
        const seat = hand.turn;
        const legal = legalPlays(hand, seat, rules).map(cardId);
        const decision = decidePlay(hand, seat, rules, personalities[seat], intents[seat], 50);
        expect(legal).toContain(cardId(decision.card));
        hand = playCard(hand, seat, decision.card, rules);
      }
      expect(hand.completedTricks).toHaveLength(13);
    }
  });

  it('finishes tables with every relic and boss rule in play', () => {
    const rng = new Rng(3);
    for (const relic of ALL_RELICS) {
      const modifiers = relicModifiers([{ id: relic, upgraded: true }], 0);
      const table = simulateTable({ seed: 5, target: 50, modifiers }, randomPersonalities(rng));
      expect(table.finished).toBe(true);
    }
    for (const boss of ALL_BOSSES) {
      const table = simulateTable({ seed: 9, target: 100, modifiers: [BOSSES[boss].modifier] }, randomPersonalities(rng));
      expect(table.finished).toBe(true);
      expect(Math.max(...table.scores)).toBeGreaterThanOrEqual(100);
    }
  });

  it('keeps every hand worth 26 points without modifiers', () => {
    const rng = new Rng(21);
    const table = simulateTable({ seed: 77, target: 200, modifiers: [] }, randomPersonalities(rng));
    for (const result of table.results) {
      const total = result.points.reduce((a, b) => a + b, 0);
      if (result.moonShooter === null) {
        expect(total).toBe(26);
      } else {
        expect(total).toBe(78);
      }
    }
  });

  /** Average points per hand for `test`, rotated through every seat, against three plain counters. */
  function pointsAgainstCounters(test: Personality | 'random', deals: number): number {
    const counter: Personality = { archetype: 'counter', quirks: [] };
    const rng = new Rng(5);
    let total = 0;
    for (let deal = 0; deal < deals; deal++) {
      const seat = deal % 4;
      const rules = new Rules();
      let hand = createHand(deal % 4, dealHand(700 + deal, deal % 4), [0, 0, 0, 0], true);
      const personalityOf = (s: number): Personality => (s === seat && test !== 'random' ? test : counter);
      for (let s = 0; s < 4 && hand.phase === 'passing'; s++) {
        const cards = s === seat && test === 'random'
          ? rng.sample(hand.hands[s], 3)
          : decidePass(hand, s, rules, personalityOf(s)).cards;
        hand = submitPass(hand, s, cards, rules);
      }
      const intents = [0, 1, 2, 3].map((s) => decideIntent(hand, s, personalityOf(s), 100));
      while (hand.phase === 'playing') {
        const s = hand.turn;
        const card = s === seat && test === 'random'
          ? rng.pick(legalPlays(hand, s, rules))
          : decidePlay(hand, s, rules, personalityOf(s), intents[s], 100).card;
        hand = playCard(hand, s, card, rules);
      }
      total += scoreHand(hand, rules).points[seat];
    }
    return total / deals;
  }

  it('plays every archetype and habit competently, far better than random play', () => {
    const deals = 400;
    const random = pointsAgainstCounters('random', deals);
    const counter = pointsAgainstCounters({ archetype: 'counter', quirks: [] }, deals);
    expect(random).toBeGreaterThan(counter + 5);
    for (const archetype of ALL_ARCHETYPES) {
      expect(pointsAgainstCounters({ archetype, quirks: [] }, deals)).toBeLessThan(counter + 2.5);
    }
    for (const quirk of ALL_QUIRKS) {
      expect(pointsAgainstCounters({ archetype: 'counter', quirks: [quirk] }, deals)).toBeLessThan(counter + 2);
    }
  }, 30_000);
});
