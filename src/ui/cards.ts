import { Card, SUIT_SYMBOLS, rankLabel } from '../engine';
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
    h('span', { class: 'corner tl' }, h('span', { class: 'rank' }, label), h('span', { class: 'suit' }, symbol)),
    h('span', { class: 'pip' }, symbol),
    h('span', { class: 'corner br' }, h('span', { class: 'rank' }, label), h('span', { class: 'suit' }, symbol)),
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
