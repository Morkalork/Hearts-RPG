import { describe, expect, it } from 'vitest';
import {
  Modifier,
  Rng,
  Rules,
  TRICKS_PER_HAND,
  cardId,
  createDeck,
  createHand,
  dealHand,
  legalPlays,
  parseCard,
  passDirectionFor,
  passTarget,
  placements,
  playCard,
  scoreHand,
  submitPass,
} from '../src/engine';
import { cards, playingHand } from './helpers';

const SUITED_DEAL = [
  '2C 3C 4C 5C 6C 7C 8C 9C 10C JC QC KC AC',
  '2D 3D 4D 5D 6D 7D 8D 9D 10D JD QD KD AD',
  '2S 3S 4S 5S 6S 7S 8S 9S 10S JS QS KS AS',
  '2H 3H 4H 5H 6H 7H 8H 9H 10H JH QH KH AH',
];

describe('cards and rng', () => {
  it('builds a 52 card deck with unique ids', () => {
    const ids = new Set(createDeck().map(cardId));
    expect(ids.size).toBe(52);
  });

  it('round-trips card ids', () => {
    for (const card of createDeck()) {
      expect(parseCard(cardId(card))).toEqual(card);
    }
  });

  it('is deterministic for a seed', () => {
    const a = new Rng(42).shuffle(createDeck()).map(cardId);
    const b = new Rng(42).shuffle(createDeck()).map(cardId);
    const c = new Rng(43).shuffle(createDeck()).map(cardId);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('deals 13 cards to each seat', () => {
    const hands = dealHand(7, 0);
    expect(hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(hands.flat().map(cardId)).size).toBe(52);
  });
});

describe('passing', () => {
  it('rotates left, right, across, hold', () => {
    expect([0, 1, 2, 3, 4].map((n) => passDirectionFor(n, true))).toEqual(['left', 'right', 'across', 'hold', 'left']);
    expect(passDirectionFor(0, false)).toBe('hold');
  });

  it('maps pass targets clockwise', () => {
    expect(passTarget(0, 'left')).toBe(1);
    expect(passTarget(0, 'right')).toBe(3);
    expect(passTarget(1, 'across')).toBe(3);
  });

  it('moves passed cards and starts play with the 2 of clubs', () => {
    const rules = new Rules();
    let hand = createHand(0, dealHand(1, 0), [0, 0, 0, 0], true);
    expect(hand.phase).toBe('passing');
    const passes = hand.hands.map((h) => h.slice(0, 3));
    for (let seat = 0; seat < 4; seat++) {
      hand = submitPass(hand, seat, passes[seat], rules);
    }
    expect(hand.phase).toBe('playing');
    expect(hand.received[1].map(cardId)).toEqual(passes[0].map(cardId));
    expect(hand.hands.every((h) => h.length === 13)).toBe(true);
    const leader = hand.turn;
    expect(hand.hands[leader].some((c) => cardId(c) === '2C')).toBe(true);
  });

  it('rejects passing a card that a modifier anchors', () => {
    const anchor: Modifier = {
      id: 'anchor',
      name: 'Anchor',
      description: '',
      owner: null,
      priority: 10,
      canPass: (card) => cardId(card) !== '2C',
    };
    const rules = new Rules([anchor]);
    const hand = createHand(0, SUITED_DEAL.map(cards), [0, 0, 0, 0], true);
    expect(() => submitPass(hand, 0, cards('2C 3C 4C'), rules)).toThrow();
    expect(() => submitPass(hand, 0, cards('3C 4C 5C'), rules)).not.toThrow();
  });
});

describe('legal plays', () => {
  it('forces the 2 of clubs on the first lead', () => {
    const { hand, rules } = playingHand(SUITED_DEAL);
    expect(legalPlays(hand, 0, rules).map(cardId)).toEqual(['2C']);
  });

  it('forbids points on the first trick when void', () => {
    const { hand, rules } = playingHand([
      '2C 3C 4C 5C 6C 7C 8C 9C 10C JC QC KC AC',
      '2D 3D 4D 5D 6D 7D 8D 9D 10D JD 2H QS KH',
      '2S 3S 4S 5S 6S 7S 8S 9S 10S JS QD KS AS',
      '3H 4H 5H 6H 7H 8H 9H 10H JH QH KD AH AD',
    ]);
    const next = playCard(hand, 0, parseCard('2C'), rules);
    const legal = legalPlays(next, 1, rules).map(cardId);
    expect(legal).not.toContain('QS');
    expect(legal).not.toContain('2H');
    expect(legal).toContain('2D');
  });

  it('does not allow leading hearts before they are broken', () => {
    const { hand, rules } = playingHand([
      '2C 3H 4H',
      '3C 5H 6H',
      '4C 7H 8H',
      '5C 9H 10H',
    ].map((h, i) => h + ' ' + ['2D 3D 4D 5D 6D 7D 8D 9D 10D', '2S 3S 4S 5S 6S 7S 8S 9S 10S', 'JD QD KD AD JS QS KS AS JH', 'QH KH AH 6C 7C 8C 9C 10C JC'][i]));
    let next = hand;
    for (const id of ['2C', '3C', '4C', '5C']) {
      next = playCard(next, next.turn, parseCard(id), rules);
    }
    // Seat 3 won with the 5 of clubs and holds hearts and clubs.
    expect(next.turn).toBe(3);
    const legal = legalPlays(next, 3, rules).map(cardId);
    expect(legal.some((id) => id.endsWith('H'))).toBe(false);
  });

  it('requires following suit', () => {
    const { hand, rules } = playingHand(SUITED_DEAL);
    const next = playCard(hand, 0, parseCard('2C'), rules);
    // Seat 1 has no clubs, so anything non-point goes.
    expect(legalPlays(next, 1, rules).length).toBe(13);
  });
});

describe('scoring', () => {
  it('scores hearts and the queen and detects moon shots', () => {
    // Seat 0 holds every club, so wins every trick it leads; the others dump everything on it.
    let { hand, rules } = playingHand(SUITED_DEAL);
    let tricks = 0;
    while (hand.phase === 'playing') {
      const seat = hand.turn;
      const legal = legalPlays(hand, seat, rules);
      // Seat 3 dumps hearts high to low; others play the first legal card.
      const card = legal[legal.length - 1];
      hand = playCard(hand, seat, card, rules);
      if (hand.currentTrick.plays.length === 0) {
        tricks++;
      }
    }
    expect(tricks).toBe(TRICKS_PER_HAND);
    const result = scoreHand(hand, rules);
    // Seat 0 wins every trick (only clubs are led), so takes all hearts and the queen.
    expect(result.moonShooter).toBe(0);
    expect(result.points).toEqual([0, 26, 26, 26]);
  });

  it('applies card point modifiers', () => {
    const widow: Modifier = {
      id: 'widow',
      name: 'Widow',
      description: '',
      owner: null,
      priority: 0,
      cardPoints: (value, ctx) => (cardId(ctx.card) === 'QS' ? 26 : value),
    };
    const rules = new Rules([widow]);
    expect(rules.cardPoints({ handNumber: 0, scores: [0, 0, 0, 0], card: parseCard('QS'), taker: 0, playedBy: 1 })).toBe(26);
    expect(rules.cardPoints({ handNumber: 0, scores: [0, 0, 0, 0], card: parseCard('5H'), taker: 0, playedBy: 1 })).toBe(1);
  });

  it('ranks placements with ties sharing the better place', () => {
    expect(placements([10, 30, 10, 50])).toEqual([1, 3, 1, 4]);
  });
});

