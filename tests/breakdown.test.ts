import { describe, expect, it } from 'vitest';
import { decideIntent, decidePass, decidePlay } from '../src/ai';
import { ALL_BOSSES, BOSSES } from '../src/content/bosses';
import { enchantmentModifiers } from '../src/content/enchantments';
import { relicModifiers } from '../src/content/relics';
import {
  HandState,
  Rng,
  Rules,
  TakenCard,
  createHand,
  dealHand,
  explainHandScore,
  parseCard,
  playCard,
  scoreHand,
  submitPass,
} from '../src/engine';
import { randomPersonalities } from './helpers';

function playOut(seed: number, rules: Rules, rng: Rng): HandState {
  const personalities = randomPersonalities(rng);
  let hand = createHand(seed % 4, dealHand(seed, 0), [0, 0, 0, 0], true);
  for (let seat = 0; seat < 4 && hand.phase === 'passing'; seat++) {
    hand = submitPass(hand, seat, decidePass(hand, seat, rules, personalities[seat]).cards, rules);
  }
  const intents = [0, 1, 2, 3].map((s) => decideIntent(hand, s, personalities[s], 50));
  while (hand.phase === 'playing') {
    const seat = hand.turn;
    hand = playCard(hand, seat, decidePlay(hand, seat, rules, personalities[seat], intents[seat], 50).card, rules);
  }
  return hand;
}

function sum(hand: HandState, rules: Rules, seat: number): number {
  return explainHandScore(hand, rules, seat).reduce((total, line) => total + line.points, 0);
}

describe('hand score breakdown', () => {
  it('adds up to the real hand score with relics, enchantments and boss rules in play', () => {
    const rng = new Rng(21);
    for (let i = 0; i < 120; i++) {
      const boss = BOSSES[ALL_BOSSES[i % ALL_BOSSES.length]];
      const rules = new Rules([
        ...relicModifiers([
          { id: 'luckyJack', upgraded: i % 2 === 0 },
          { id: 'thickSkin', upgraded: false },
          { id: 'ironStomach', upgraded: false },
          { id: 'thorns', upgraded: false },
          { id: 'lunatic', upgraded: false },
        ], 0),
        ...relicModifiers([{ id: 'gravityWell', upgraded: false }], 2),
        ...enchantmentModifiers({ '7H': 'barbed', KH: 'hollow', '2S': 'barbed' }),
        boss.modifier,
      ]);
      const hand = playOut(i, rules, rng);
      const result = scoreHand(hand, rules);
      for (let seat = 0; seat < 4; seat++) {
        expect(sum(hand, rules, seat)).toBe(result.points[seat]);
      }
    }
  });

  it('names the relic that turned the Jack of Diamonds negative', () => {
    const rules = new Rules(relicModifiers([{ id: 'luckyJack', upgraded: true }], 0));
    const taken: TakenCard[] = ['JD', '4H', '9H'].map((id) => ({ card: parseCard(id), playedBy: 1, trickIndex: 0 }));
    const base = createHand(0, dealHand(1, 0), [0, 0, 0, 0], false);
    const hand: HandState = { ...base, taken: [taken, [], [], []] };
    const lines = explainHandScore(hand, rules, 0);
    expect(lines).toEqual([
      { kind: 'cards', cards: [parseCard('4H'), parseCard('9H')], modifiers: [], points: 2 },
      { kind: 'cards', cards: [parseCard('JD')], modifiers: ['Lucky Jack'], points: -15 },
    ]);
  });

  it('explains a moon shot for the shooter and everyone else', () => {
    const rules = new Rules(relicModifiers([{ id: 'lunatic', upgraded: false }], 0));
    const hearts = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'].map((r) => `${r}H`);
    const taken: TakenCard[] = [...hearts, 'QS'].map((id) => ({ card: parseCard(id), playedBy: 1, trickIndex: 0 }));
    const base = createHand(0, dealHand(1, 0), [0, 0, 0, 0], false);
    const hand: HandState = { ...base, taken: [taken, [], [], []] };
    expect(explainHandScore(hand, rules, 0)).toEqual([{ kind: 'moonShot', points: 0 }]);
    expect(explainHandScore(hand, rules, 2)).toEqual([{ kind: 'moon', shooter: 0, modifiers: ['Lunatic'], points: 39 }]);
  });
});
