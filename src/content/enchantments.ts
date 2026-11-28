import { CardId, Modifier, cardId } from '../engine';

export type EnchantmentId = 'gilded' | 'barbed' | 'hollow' | 'anchor';

export interface EnchantmentDef {
  id: EnchantmentId;
  name: string;
  description: string;
  price: number;
  icon: string;
}

export const ENCHANTMENTS: Record<EnchantmentId, EnchantmentDef> = {
  gilded: {
    id: 'gilded',
    name: 'Gilded',
    description: 'Whoever takes the trick containing this card gains 5 gold.',
    price: 35,
    icon: '🪙',
  },
  barbed: {
    id: 'barbed',
    name: 'Barbed',
    description: 'This card is worth 3 more points.',
    price: 30,
    icon: '🗡️',
  },
  hollow: {
    id: 'hollow',
    name: 'Hollow',
    description: 'This card is worth 0 points.',
    price: 75,
    icon: '🫥',
  },
  anchor: {
    id: 'anchor',
    name: 'Anchor',
    description: 'This card cannot be passed.',
    price: 30,
    icon: '⚓',
  },
};

export const ALL_ENCHANTMENTS: readonly EnchantmentId[] = Object.keys(ENCHANTMENTS) as EnchantmentId[];

export const GILDED_GOLD = 5;

export type DeckEnchantments = Record<CardId, EnchantmentId>;

export function enchantmentModifiers(enchantments: DeckEnchantments): Modifier[] {
  const modifiers: Modifier[] = [];
  for (const [id, enchantment] of Object.entries(enchantments)) {
    const def = ENCHANTMENTS[enchantment];
    const common = {
      id: `enchant:${enchantment}:${id}`,
      name: `${def.name} ${id}`,
      description: def.description,
      owner: null,
      priority: 10,
    };
    switch (enchantment) {
      case 'gilded': {
        modifiers.push({
          ...common,
          onTrickWon(trick) {
            if (trick.cards.some((t) => cardId(t.card) === id)) {
              return [{ type: 'gold', seat: trick.winner, amount: GILDED_GOLD, source: `Gilded ${id}` }];
            }
            return [];
          },
        });
        break;
      }
      case 'barbed': {
        modifiers.push({
          ...common,
          cardPoints(value, ctx) {
            if (cardId(ctx.card) === id) {
              return value + 3;
            }
            return value;
          },
        });
        break;
      }
      case 'hollow': {
        modifiers.push({
          ...common,
          cardPoints(value, ctx) {
            if (cardId(ctx.card) === id) {
              return 0;
            }
            return value;
          },
        });
        break;
      }
      case 'anchor': {
        modifiers.push({
          ...common,
          canPass(card) {
            return cardId(card) !== id;
          },
        });
        break;
      }
    }
  }
  return modifiers;
}
