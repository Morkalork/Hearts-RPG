import { RELICS } from '../../content/relics';
import { BALANCE, rest, upgradeRelic } from '../../run';
import { h } from '../dom';
import type { App } from '../app';
import { runHeader, screen } from './common';

export function renderRest(app: App): HTMLElement {
  const run = app.run;
  if (run === null) {
    return h('div', {});
  }
  const upgradable = run.relics.filter((r) => !r.upgraded);
  return screen(
    'rest-screen',
    runHeader(app, run),
    h('div', { class: 'panel rest-panel' },
      h('h2', {}, '🔥 A quiet corner'),
      h('p', { class: 'muted' }, 'Somewhere to sit down between tables. You have time for one thing.'),
      h('div', { class: 'rest-options' },
        h('button', { class: 'rest-option', disabled: run.hp >= run.maxHp, onclick: () => app.setRun(rest(run)) },
          h('div', { class: 'reward-icon' }, '🛏️'),
          h('div', { class: 'reward-name' }, 'Rest'),
          h('div', { class: 'reward-text' }, `Heal ${BALANCE.restHeal} HP.`),
        ),
      ),
      h('h3', {}, 'Or upgrade a relic'),
      upgradable.length === 0
        ? h('p', { class: 'muted' }, 'No relics to upgrade.')
        : h('div', { class: 'reward-options' }, upgradable.map((r) => {
          const def = RELICS[r.id];
          return h('button', { class: 'reward-option kind-relic', onclick: () => app.setRun(upgradeRelic(run, r.id)) },
            h('div', { class: 'reward-icon' }, def.icon),
            h('div', { class: 'reward-name' }, `${def.name}+`),
            h('div', { class: 'reward-text' }, def.upgradedDescription),
          );
        })),
      h('div', { class: 'actions' }, h('button', { class: 'ghost', onclick: () => app.leaveNode() }, 'Leave')),
    ),
  );
}
