import { Card, SUIT_SYMBOLS, Suit, rankLabel } from '../engine';
import { ENCHANTMENTS, EnchantmentId } from '../content/enchantments';
import { classes, h } from './dom';

export interface CardViewOptions {
  selected?: boolean;
  disabled?: boolean;
  playable?: boolean;
  highlight?: boolean;
  enchantment?: EnchantmentId;
  size?: 'normal' | 'small' | 'tiny';
  extraClass?: string;
  onClick?: () => void;
  title?: string;
}

export function renderCard(card: Card, options: CardViewOptions = {}): HTMLElement {
  const red = card.suit === 'H' || card.suit === 'D';
  const label = rankLabel(card.rank);
  const symbol = SUIT_SYMBOLS[card.suit];
  const enchant = options.enchantment;
  let title = options.title ?? '';
  if (enchant !== undefined) {
    const def = ENCHANTMENTS[enchant];
    title = `${title}${title.length > 0 ? ' · ' : ''}${def.name}: ${def.description}`;
  }
  const el = h(
    'div',
    {
      class: classes(
        'card',
        red ? 'red' : 'black',
        options.size === 'small' && 'small',
        options.size === 'tiny' && 'tiny',
        options.selected && 'selected',
        options.disabled && 'disabled',
        options.playable && 'playable',
        options.highlight && 'highlight',
        enchant !== undefined && `enchant-${enchant}`,
        options.onClick !== undefined && !options.disabled && 'clickable',
        options.extraClass,
      ),
      title: title.length > 0 ? title : null,
      role: options.onClick !== undefined ? 'button' : null,
      'aria-label': `${label} of ${symbol}`,
    },
    h('span', { class: 'corner tl' }, h('span', { class: classes('rank', label === '10' && 'ten') }, label), h('span', { class: 'suit' }, symbol)),
    h('span', { class: 'pip' }, symbol),
    h('span', { class: 'corner br' }, h('span', { class: classes('rank', label === '10' && 'ten') }, label), h('span', { class: 'suit' }, symbol)),
    enchant !== undefined ? h('span', { class: 'enchant-badge' }, ENCHANTMENTS[enchant].icon) : null,
  );
  if (options.onClick !== undefined && !options.disabled) {
    const handler = options.onClick;
    el.addEventListener('click', () => {
      handler();
    });
  }
  return el;
}

export function renderCardBack(size: 'normal' | 'small' | 'tiny' = 'tiny'): HTMLElement {
  return h('div', { class: classes('card', 'back', size === 'small' && 'small', size === 'tiny' && 'tiny') });
}

const DEFAULT_SUIT_ORDER: readonly Suit[] = ['C', 'D', 'S', 'H'];

function isRedSuit(suit: Suit): boolean {
  return suit === 'H' || suit === 'D';
}

/**
 * The order to show a hand in: suits grouped low to high, with red and black
 * suits alternating whenever the suits held allow it (so clubs never sit next
 * to spades just because you have no diamonds).
 */
export function displayOrder(cards: readonly Card[]): Card[] {
  const present = DEFAULT_SUIT_ORDER.filter((suit) => cards.some((c) => c.suit === suit));
  const permutations = (items: readonly Suit[]): Suit[][] => {
    if (items.length <= 1) {
      return [[...items]];
    }
    return items.flatMap((first, i) => permutations(items.filter((_, j) => j !== i)).map((rest) => [first, ...rest]));
  };
  const clashes = (order: readonly Suit[]): number => {
    let count = 0;
    for (let i = 1; i < order.length; i++) {
      if (isRedSuit(order[i]) === isRedSuit(order[i - 1])) {
        count++;
      }
    }
    return count;
  };
  // Fewest same-colour neighbours; among those, the one closest to the usual order.
  let best = present;
  for (const order of permutations(present)) {
    if (clashes(order) < clashes(best)) {
      best = order;
    }
  }
  return [...cards].sort((a, b) => best.indexOf(a.suit) - best.indexOf(b.suit) || a.rank - b.rank);
}

