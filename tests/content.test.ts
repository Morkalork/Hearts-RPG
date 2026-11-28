import { describe, expect, it } from 'vitest';
import { Rules, parseCard } from '../src/engine';
import { relicModifiers } from '../src/content/relics';
import { enchantmentModifiers } from '../src/content/enchantments';
import { BOSSES } from '../src/content/bosses';
import { eliteModifier } from '../src/content/elites';

const ctx = { handNumber: 0, scores: [0, 0, 0, 0] };

function points(rules: Rules, id: string, taker: number, playedBy = 1): number {
  return rules.cardPoints({ ...ctx, card: parseCard(id), taker, playedBy });
}

describe('relics', () => {
  it('Lucky Jack makes the Jack of Diamonds negative for its owner only', () => {
    const rules = new Rules(relicModifiers([{ id: 'luckyJack', upgraded: false }], 0));
    expect(points(rules, 'JD', 0)).toBe(-10);
    expect(points(rules, 'JD', 1)).toBe(0);
  });

  it('Thick Skin ignores the first heart taken', () => {
    const rules = new Rules(relicModifiers([{ id: 'thickSkin', upgraded: false }], 0));
    const taken = ['5H', '9H', '2C'].map((id) => ({ card: parseCard(id), playedBy: 1, trickIndex: 0 }));
    expect(rules.handScore(0, taken, ctx)).toBe(1);
    expect(rules.handScore(1, taken, ctx)).toBe(2);
  });

  it('Iron Stomach and Gravity Well change the queen by taker', () => {
    const rules = new Rules(relicModifiers([{ id: 'ironStomach', upgraded: false }, { id: 'gravityWell', upgraded: false }], 0));
    expect(points(rules, 'QS', 0)).toBe(7);
    expect(points(rules, 'QS', 2)).toBe(18);
  });

  it('Thorns doubles hearts the owner plays onto opponent tricks', () => {
    const rules = new Rules(relicModifiers([{ id: 'thorns', upgraded: false }], 0));
    expect(points(rules, 'KH', 2, 0)).toBe(2);
    expect(points(rules, 'KH', 0, 0)).toBe(1);
    expect(points(rules, 'KH', 2, 1)).toBe(1);
  });

  it('Lunatic raises moon damage only for its owner', () => {
    const rules = new Rules(relicModifiers([{ id: 'lunatic', upgraded: false }], 0));
    expect(rules.moonPoints(0, ctx)).toBe(39);
    expect(rules.moonPoints(1, ctx)).toBe(26);
  });

  it('Ringleader lets its owner lead unbroken hearts', () => {
    const rules = new Rules(relicModifiers([{ id: 'ringleader', upgraded: false }], 0));
    expect(rules.canLeadUnbrokenHearts(0, ctx)).toBe(true);
    expect(rules.canLeadUnbrokenHearts(1, ctx)).toBe(false);
  });
});

describe('enchantments, bosses and elites', () => {
  it('applies Barbed, Hollow and Anchor to specific cards', () => {
    const rules = new Rules(enchantmentModifiers({ '2C': 'barbed', QS: 'hollow', AS: 'anchor' }));
    expect(points(rules, '2C', 0)).toBe(3);
    expect(points(rules, 'QS', 0)).toBe(0);
    expect(rules.canPass(parseCard('AS'), 0, ctx)).toBe(false);
    expect(rules.canPass(parseCard('KS'), 0, ctx)).toBe(true);
  });

  it('Gilded pays the trick winner', () => {
    const rules = new Rules(enchantmentModifiers({ '7D': 'gilded' }));
    const effects = rules.onTrickWon(
      { index: 0, winner: 2, points: 0, cards: [{ card: parseCard('7D'), playedBy: 1, trickIndex: 0 }] },
      ctx,
    );
    expect(effects).toEqual([{ type: 'gold', seat: 2, amount: 5, source: 'Gilded 7D' }]);
  });

  it('boss rules change the table', () => {
    expect(points(new Rules([BOSSES.widow.modifier]), 'QS', 0)).toBe(26);
    expect(points(new Rules([BOSSES.gravedigger.modifier]), '4S', 0)).toBe(1);
    expect(new Rules([BOSSES.mute.modifier]).passingEnabled(ctx)).toBe(false);
    expect(new Rules([BOSSES.glassHouse.modifier]).faceUp()).toBe(true);
  });

  it('elite traits are relic effects owned by an opponent', () => {
    const rules = new Rules([eliteModifier('queenproof', 2)]);
    expect(points(rules, 'QS', 2)).toBe(3);
    expect(points(rules, 'QS', 0)).toBe(13);
  });
});
