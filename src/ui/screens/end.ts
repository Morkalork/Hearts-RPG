import { RELICS } from '../../content/relics';
import { h } from '../dom';
import type { App } from '../app';

export function renderEnd(app: App): HTMLElement {
  const run = app.run;
  if (run === null) {
    return h('div', {});
  }
  const won = run.status === 'won';
  return h(
    'div',
    { class: 'screen end-screen' },
    h('div', { class: 'panel end-panel' },
      h('div', { class: 'title-suits' }, won ? '👑' : '🥀'),
      h('h1', {}, won ? 'Tournament champion' : 'Knocked out'),
      h('p', { class: 'muted' }, won ? 'Three acts, three bosses, and you are still standing.' : `Your run ended in act ${run.act}.`),
      h('div', { class: 'reward-summary' },
        h('div', { class: 'stat' }, h('span', {}, 'Tables played'), h('strong', {}, String(run.stats.tables))),
        h('div', { class: 'stat' }, h('span', {}, 'First places'), h('strong', {}, String(run.stats.firstPlaces))),
        h('div', { class: 'stat' }, h('span', {}, 'Moons shot'), h('strong', {}, String(run.stats.moons))),
        h('div', { class: 'stat' }, h('span', {}, 'Damage taken'), h('strong', {}, String(run.stats.damageTaken))),
        h('div', { class: 'stat' }, h('span', {}, 'Gold earned'), h('strong', {}, String(run.stats.goldEarned))),
      ),
      run.relics.length > 0 ? h('p', {}, 'Relics: ', run.relics.map((r) => `${RELICS[r.id].icon} ${RELICS[r.id].name}${r.upgraded ? '+' : ''}`).join(', ')) : null,
      h('p', { class: 'muted small-text' }, `Seed ${run.seed}`),
      h('div', { class: 'actions' },
        h('button', { class: 'primary', onclick: () => app.newRun() }, 'New run'),
        h('button', { onclick: () => app.newRun(run.seed) }, 'Replay this seed'),
      ),
    ),
  );
}
