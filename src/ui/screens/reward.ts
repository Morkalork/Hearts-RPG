import { CONSUMABLES, MAX_CONSUMABLES } from '../../content/consumables';
import { RELICS } from '../../content/relics';
import { RewardOption, canClaim, claimReward } from '../../run';
import { h } from '../dom';
import type { App } from '../app';
import { runHeader, screen } from './common';

const PLACE_NAMES = ['1st', '2nd', '3rd', '4th'];

function optionView(app: App, option: RewardOption): HTMLElement {
  const run = app.run;
  if (run === null) {
    return h('div', {});
  }
  const allowed = canClaim(run, option);
  let icon = '';
  let name = '';
  let text = '';
  switch (option.kind) {
    case 'relic': {
      const def = RELICS[option.relic];
      icon = def.icon;
      name = def.name;
      text = def.description;
      break;
    }
    case 'consumable': {
      const def = CONSUMABLES[option.consumable];
      icon = def.icon;
      name = def.name;
      text = def.description;
      if (!allowed) {
        text = `${text} (Your ${MAX_CONSUMABLES} slots are full.)`;
      }
      break;
    }
    case 'gold': {
      icon = '🪙';
      name = `${option.amount} gold`;
      text = 'Nothing left to find, so take the money.';
      break;
    }
  }
  return h(
    'button',
    {
      class: `reward-option kind-${option.kind}`,
      disabled: !allowed,
      onclick: () => app.setRun(claimReward(run, option)),
    },
    h('div', { class: 'reward-icon' }, icon),
    h('div', { class: 'reward-name' }, name),
    h('div', { class: 'reward-kind' }, option.kind === 'relic' ? 'Relic' : option.kind === 'consumable' ? 'Consumable' : 'Gold'),
    h('div', { class: 'reward-text' }, text),
  );
}

export function renderReward(app: App): HTMLElement {
  const run = app.run;
  if (run === null || run.pendingReward === null) {
    return h('div', {});
  }
  const reward = run.pendingReward;
  const title = reward.busted
    ? 'You hit the target.'
    : reward.placement === 1
      ? 'You took the table.'
      : `You finished ${PLACE_NAMES[reward.placement - 1]}.`;
  const kindLabel = reward.kind === 'boss' ? 'Boss table' : reward.kind === 'elite' ? 'Elite table' : 'Table';
  return screen(
    'reward-screen',
    runHeader(app, run),
    h('div', { class: 'panel reward-panel' },
      h('div', { class: 'eyebrow' }, `${kindLabel} · ${reward.hands} hands`),
      h('h2', {}, title),
      h('div', { class: 'reward-summary' },
        h('div', { class: 'stat bad' }, h('span', {}, 'Damage'), h('strong', {}, `−${reward.damage} HP`)),
        reward.heal > 0 ? h('div', { class: 'stat good' }, h('span', {}, 'First place'), h('strong', {}, `+${reward.heal} HP`)) : null,
        (reward.tableHeal ?? 0) > 0 ? h('div', { class: 'stat good' }, h('span', {}, 'Skipped boons'), h('strong', {}, `+${reward.tableHeal} HP`)) : null,
        h('div', { class: 'stat', title: 'Clean tricks, feats and boons' }, h('span', {}, 'Gold at the table'), h('strong', {}, `🪙 ${reward.trickGold}`)),
        h('div', { class: 'stat' }, h('span', {}, 'Placement gold'), h('strong', {}, `🪙 ${reward.placementGold}`)),
      ),
      h('div', { class: 'final-scores' }, 'Final scores: ', reward.scores.map((s, i) => h('span', { class: i === 0 ? 'you' : '' }, `${reward.names[i]} ${s}`))),
      reward.choices.length > 0
        ? h('div', {},
          h('h3', {}, 'Choose one'),
          h('div', { class: 'reward-options' }, reward.choices.map((o) => optionView(app, o))),
        )
        : h('p', { class: 'muted' }, reward.busted ? 'Hitting the target earns nothing.' : 'Last place earns nothing.'),
      h('div', { class: 'actions' },
        h('button', { class: reward.choices.length === 0 ? 'primary' : 'ghost', onclick: () => app.setRun(claimReward(run, null)) },
          reward.choices.length === 0 ? (reward.kind === 'boss' ? 'On to the next act' : 'Continue') : 'Skip'),
      ),
    ),
  );
}
