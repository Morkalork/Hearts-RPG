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
  return h(
    'div',
    { class: classes('relic-chip', relic.upgraded && 'upgraded'), title: `${def.name}${relic.upgraded ? '+' : ''}: ${relicDescription(relic)}` },
    h('span', { class: 'relic-icon' }, def.icon),
    h('span', { class: 'relic-name' }, `${def.name}${relic.upgraded ? '+' : ''}`),
  );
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
