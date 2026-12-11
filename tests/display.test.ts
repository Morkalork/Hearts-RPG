import { describe, expect, it } from 'vitest';
import { cardId, parseCard } from '../src/engine';
import { displayOrder } from '../src/ui/cards';

const order = (ids: string[]): string[] => displayOrder(ids.map(parseCard)).map(cardId);

describe('hand display order', () => {
  it('keeps clubs, diamonds, spades, hearts when all four suits are held', () => {
    expect(order(['AH', '2C', 'KS', '5D', '3C'])).toEqual(['2C', '3C', '5D', 'KS', 'AH']);
  });

  it('alternates red and black when a suit is missing', () => {
    expect(order(['9C', '3S', '2H', '4C'])).toEqual(['4C', '9C', '2H', '3S']);
    expect(order(['5D', 'QH', 'JS'])).toEqual(['5D', 'JS', 'QH']);
  });

  it('cannot alternate with only one colour, and keeps the usual order then', () => {
    expect(order(['3S', 'AC', '2C'])).toEqual(['2C', 'AC', '3S']);
  });
});
