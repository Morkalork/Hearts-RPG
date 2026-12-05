import { CONSUMABLES } from '../../content/consumables';
import { ENCHANTMENTS } from '../../content/enchantments';
import { RELICS, relicDescription, OwnedRelic } from '../../content/relics';
import { Card, cardId, createDeck } from '../../engine';
import { RunState, BALANCE } from '../../run';
import { renderCard } from '../cards';
import { Child, classes, h } from '../dom';
import type { App } from '../app';

export function hpBar(hp: number, maxHp: number, projected: number | null = null): HTMLElement {
  const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
  let projectedEl: HTMLElement | null = null;
  if (projected !== null && projected < hp) {
    const after = Math.max(0, projected);
    const lostPct = ((hp - after) / maxHp) * 100;
    projectedEl = h('div', { class: 'hp-projected', style: `left:${(after / maxHp) * 100}%;width:${lostPct}%` });
  }
  return h(
    'div',
    { class: 'hp', title: 'Health. Your score at each table is dealt to you as damage when the table ends.' },
    h('div', { class: 'hp-track' }, h('div', { class: 'hp-fill', style: `width:${pct}%` }), projectedEl),
    h('span', { class: 'hp-text' }, `♥ ${hp} / ${maxHp}`),
  );
}

export function relicChip(relic: OwnedRelic): HTMLElement {
  const def = RELICS[relic.id];
  const name = `${def.name}${relic.upgraded ? '+' : ''}`;
  const chip = h(
    'button',
    {
      type: 'button',
      class: classes('relic-chip', relic.upgraded && 'upgraded'),
      title: `${name}: ${relicDescription(relic)}`,
      'aria-label': `${name}. Show what it does.`,
      'aria-haspopup': 'dialog',
    },
    h('span', { class: 'relic-icon' }, def.icon),
    h('span', { class: 'relic-name' }, name),
  );
  chip.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleInfoPopover(`relic:${relic.id}`, chip, () => relicPopoverContent(relic));
  });
  return chip;
}

function relicPopoverContent(relic: OwnedRelic): HTMLElement[] {
  const def = RELICS[relic.id];
  const content: HTMLElement[] = [
    h('div', { class: 'relic-popover-head' },
      h('span', { class: 'relic-popover-icon' }, def.icon),
      h('strong', {}, def.name),
      relic.upgraded ? h('span', { class: 'relic-popover-tag' }, 'Upgraded') : null,
    ),
    h('p', { class: 'relic-popover-text' }, relicDescription(relic)),
  ];
  if (!relic.upgraded) {
    content.push(h('p', { class: 'relic-popover-upgrade' }, h('span', {}, 'Upgraded at a rest site: '), def.upgradedDescription));
  }
  return content;
}

/** The open info popover, if any. It lives on <body>, so re-renders of the screen leave it alone. */
let openPopover: { key: string; el: HTMLElement; close: () => void } | null = null;

function closeRelicPopover(): void {
  if (openPopover !== null) {
    openPopover.close();
  }
}

/**
 * Shows a small popover under `anchor` (relics, table boons). Tapping the same
 * thing again closes it. `key` says what it is about.
 */
export function toggleInfoPopover(key: string, anchor: HTMLElement, content: () => HTMLElement[]): void {
  const wasOpen = openPopover !== null && openPopover.key === key;
  closeRelicPopover();
  if (wasOpen) {
    return;
  }
  const chip = anchor;
  const popover = h('div', { class: 'relic-popover', role: 'dialog' }, content());
  document.body.append(popover);

  // Place it under the chip, kept inside the screen with a 8px margin.
  const margin = 8;
  const box = chip.getBoundingClientRect();
  const width = popover.offsetWidth;
  const left = Math.min(Math.max(margin, box.left + box.width / 2 - width / 2), window.innerWidth - width - margin);
  let top = box.bottom + 8;
  if (top + popover.offsetHeight > window.innerHeight - margin) {
    top = Math.max(margin, box.top - popover.offsetHeight - 8);
    popover.classList.add('above');
  }
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.style.setProperty('--arrow-x', `${box.left + box.width / 2 - left}px`);

  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target as Node;
    if (popover.contains(target) || chip.contains(target)) {
      return;
    }
    close();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      close();
    }
  };
  const close = (): void => {
    popover.remove();
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', close);
    window.removeEventListener('scroll', close, true);
    if (openPopover !== null && openPopover.el === popover) {
      openPopover = null;
    }
  };
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', close);
  window.addEventListener('scroll', close, true);
  openPopover = { key, el: popover, close };
}

export function runHeader(app: App, run: RunState, extra: Child = null, projectedHp: number | null = null): HTMLElement {
  return h(
    'header',
    { class: 'run-header' },
    h('div', { class: 'run-header-left' },
      h('button', { class: 'ghost small', onclick: () => app.toTitle(), title: 'Back to the title screen (the run is saved)' }, '☰'),
      h('span', { class: 'act' }, `Act ${run.act} / ${BALANCE.acts}`),
      hpBar(run.hp, run.maxHp, projectedHp),
      h('span', { class: 'gold', title: 'Gold' }, `🪙 ${run.gold}`),
    ),
    h('div', { class: 'run-header-relics' }, run.relics.map(relicChip)),
    h('div', { class: 'run-header-right' },
      extra,
      h('button', { class: 'ghost small', onclick: () => showDeck(app, run), title: 'View your deck and its enchantments' }, `🂠 Deck${Object.keys(run.enchantments).length > 0 ? ` (${Object.keys(run.enchantments).length}✦)` : ''}`),
    ),
  );
}

export function consumableList(run: RunState): HTMLElement {
  if (run.consumables.length === 0) {
    return h('div', { class: 'muted small-text' }, 'No consumables.');
  }
  return h(
    'div',
    { class: 'consumable-list' },
    run.consumables.map((id) => {
      const def = CONSUMABLES[id];
      return h('div', { class: 'consumable-chip', title: def.description }, `${def.icon} ${def.name}`);
    }),
  );
}

export function deckGrid(run: RunState, onPick: ((card: Card) => void) | null, filter: ((card: Card) => boolean) | null = null): HTMLElement {
  const deck = createDeck();
  return h(
    'div',
    { class: 'deck-grid' },
    deck.map((card) => {
      const id = cardId(card);
      const enchantment = run.enchantments[id];
      const allowed = filter === null || filter(card);
      return renderCard(card, {
        size: 'small',
        enchantment,
        disabled: onPick !== null && !allowed,
        onClick: onPick !== null && allowed ? () => onPick(card) : undefined,
      });
    }),
  );
}

export function showDeck(app: App, run: RunState): void {
  const enchanted = Object.entries(run.enchantments);
  app.showModal(
    h('div', { class: 'deck-view' },
      h('h2', {}, 'The Deck'),
      h('p', { class: 'muted' }, 'The deck is shared by everyone at the table. Enchantments stay on a card for the whole run, whoever is dealt it.'),
      deckGrid(run, null),
      enchanted.length > 0
        ? h('ul', { class: 'enchant-list' }, enchanted.map(([id, e]) => h('li', {}, `${ENCHANTMENTS[e].icon} ${id}: ${ENCHANTMENTS[e].name}. ${ENCHANTMENTS[e].description}`)))
        : h('p', { class: 'muted' }, 'No enchantments yet. Shops and events can add them.'),
      h('div', { class: 'actions' }, h('button', { onclick: () => app.closeModal() }, 'Close')),
    ),
  );
}

export function screen(className: string, ...children: Child[]): HTMLElement {
  return h('div', { class: classes('screen', className) }, children);
}
