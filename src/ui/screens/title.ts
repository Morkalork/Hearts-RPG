import { h } from '../dom';
import type { App } from '../app';
import { BALANCE } from '../../run';

export function renderTitle(app: App): HTMLElement {
  const saved = app.savedRun();
  const seedInput = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'Random seed', class: 'seed-input', 'aria-label': 'Seed' });
  const start = () => {
    const value = seedInput.value.trim();
    if (value.length > 0 && Number.isFinite(Number(value))) {
      app.newRun(Math.abs(Math.floor(Number(value))));
    } else {
      app.newRun();
    }
  };
  return h(
    'div',
    { class: 'screen title-screen' },
    h('div', { class: 'title-card' },
      h('div', { class: 'title-suits' }, '♣ ♦ ♠ ♥'),
      h('h1', {}, 'Hearts RPG'),
      h('p', { class: 'tagline' }, 'A long tournament of Hearts. Every point you take is a wound.'),
      h('div', { class: 'title-actions' },
        saved !== null
          ? h('button', { class: 'primary', onclick: () => app.continueRun() }, `Continue (Act ${saved.act}, ♥ ${saved.hp})`)
          : null,
        h('button', { class: saved === null ? 'primary' : '', onclick: start }, 'New run'),
        seedInput,
      ),
      h('details', { class: 'how-to' },
        h('summary', {}, 'How it works'),
        h('ul', {},
          h('li', {}, `Standard Hearts: pass three cards, follow suit, hearts are 1 point and the Queen of Spades is 13. A table ends when anyone reaches ${BALANCE.tableTarget} (bosses: ${BALANCE.bossTarget}).`),
          h('li', {}, `You start with ${BALANCE.startingHp} HP. When a table ends, your score at that table is dealt to you as damage.`),
          h('li', {}, 'Finish lower to earn better rewards. Finishing last, or being the one who hits the target, earns nothing.'),
          h('li', {}, 'Ending a table early is a weapon: feed points to an opponent, or shoot the moon, to close it out before you bleed.'),
          h('li', {}, 'Opponents have an archetype you can see and habits you cannot, until they show them. Some will come back later as rivals.'),
          h('li', {}, `Three acts, each ending with a boss who bends the rules. Beat the third and you win the tournament.`),
        ),
      ),
    ),
  );
}
