import { CONSUMABLES, MAX_CONSUMABLES } from '../../content/consumables';
import { ENCHANTMENTS } from '../../content/enchantments';
import { RELICS } from '../../content/relics';
import { cardId } from '../../engine';
import { buyConsumable, buyEnchantment, buyRelic, removeEnchantment } from '../../run';
import { h } from '../dom';
import type { App } from '../app';
import { deckGrid, runHeader, screen } from './common';

function item(icon: string, name: string, text: string, price: number, sold: boolean, disabled: boolean, onBuy: () => void): HTMLElement {
  return h(
    'div',
    { class: `shop-item${sold ? ' sold' : ''}` },
    h('div', { class: 'shop-icon' }, icon),
    h('div', { class: 'shop-body' },
      h('div', { class: 'shop-name' }, name),
      h('div', { class: 'shop-text' }, text),
    ),
    h('button', { class: 'buy', disabled: sold || disabled, onclick: onBuy }, sold ? 'Sold' : `🪙 ${price}`),
  );
}

export function renderShop(app: App): HTMLElement {
  const run = app.run;
  if (run === null || run.shop === null) {
    return h('div', {});
  }
  const shop = run.shop;
  const enchantedCount = Object.keys(run.enchantments).length;

  const pickCardFor = (index: number) => {
    const offer = shop.enchantments[index];
    const def = ENCHANTMENTS[offer.id];
    app.showModal(
      h('div', { class: 'deck-view' },
        h('h2', {}, `${def.icon} Apply ${def.name}`),
        h('p', { class: 'muted' }, `${def.description} Choose a card. It replaces any enchantment already on it.`),
        deckGrid(run, (card) => {
          app.closeModal();
          app.setRun(buyEnchantment(run, index, cardId(card)));
        }),
        h('div', { class: 'actions' }, h('button', { onclick: () => app.closeModal() }, 'Cancel')),
      ),
    );
  };

  const pickRemoval = () => {
    app.showModal(
      h('div', { class: 'deck-view' },
        h('h2', {}, 'Remove an enchantment'),
        h('p', { class: 'muted' }, 'Choose an enchanted card to clean.'),
        deckGrid(
          run,
          (card) => {
            app.closeModal();
            app.setRun(removeEnchantment(run, cardId(card)));
          },
          (card) => run.enchantments[cardId(card)] !== undefined,
        ),
        h('div', { class: 'actions' }, h('button', { onclick: () => app.closeModal() }, 'Cancel')),
      ),
    );
  };

  return screen(
    'shop-screen',
    runHeader(app, run),
    h('div', { class: 'panel shop-panel' },
      h('h2', {}, '🪙 The Back Room'),
      h('p', { class: 'muted' }, 'A quiet shop behind the tables. Everything has a price.'),
      h('div', { class: 'shop-columns' },
        h('section', {},
          h('h3', {}, 'Relics'),
          shop.relics.length === 0 ? h('p', { class: 'muted' }, 'You own every relic.') : null,
          shop.relics.map((r, i) => {
            const def = RELICS[r.id];
            return item(def.icon, def.name, def.description, r.price, r.sold, run.gold < r.price, () => app.setRun(buyRelic(run, i)));
          }),
        ),
        h('section', {},
          h('h3', {}, `Consumables (${run.consumables.length}/${MAX_CONSUMABLES})`),
          shop.consumables.map((c, i) => {
            const def = CONSUMABLES[c.id];
            const full = run.consumables.length >= MAX_CONSUMABLES;
            return item(def.icon, def.name, def.description, c.price, c.sold, run.gold < c.price || full, () => app.setRun(buyConsumable(run, i)));
          }),
        ),
        h('section', {},
          h('h3', {}, 'Enchantments'),
          shop.enchantments.map((e, i) => {
            const def = ENCHANTMENTS[e.id];
            return item(def.icon, def.name, def.description, e.price, e.sold, run.gold < e.price, () => pickCardFor(i));
          }),
          item('🧽', 'Remove an enchantment', 'Clean one enchanted card.', shop.removalPrice, false, run.gold < shop.removalPrice || enchantedCount === 0, pickRemoval),
        ),
      ),
      h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => app.leaveNode() }, 'Leave the shop')),
    ),
  );
}
