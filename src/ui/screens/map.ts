import { BOSSES } from '../../content/bosses';
import { ActMap, BALANCE, MapNode, NodeType, RunState, availableNodes, canMoveTo, findNode, moveTo } from '../../run';
import { classes, h, svg } from '../dom';
import type { App } from '../app';
import { consumableList, runHeader, screen } from './common';

interface NodeInfo {
  icon: string;
  /** Full name, used in the info panel and the legend. */
  label: string;
  /** Short name printed under the node on the map. */
  short: string;
  /** One line on what happens there. */
  summary: string;
}

const NODE_INFO: Record<NodeType, NodeInfo> = {
  table: {
    icon: '♥',
    label: 'Table',
    short: 'Table',
    summary: `Play Hearts against three opponents until someone reaches ${BALANCE.tableTarget} points.`,
  },
  elite: {
    icon: '💀',
    label: 'Elite table',
    short: 'Elite',
    summary: `A harder table to ${BALANCE.eliteTarget}: one opponent has a special trait that bends the rules.`,
  },
  boss: {
    icon: '👑',
    label: 'Boss',
    short: 'Boss',
    summary: `The end of the act. A table to ${BALANCE.bossTarget} under the boss's rule.`,
  },
  shop: {
    icon: '🪙',
    label: 'Shop',
    short: 'Shop',
    summary: 'Spend gold on relics, consumables and enchantments.',
  },
  rest: {
    icon: '🔥',
    label: 'Rest',
    short: 'Rest',
    summary: `Heal ${BALANCE.restHeal} HP, or upgrade one of your relics.`,
  },
  event: {
    icon: '❓',
    label: 'Event',
    short: 'Event',
    summary: 'Something unexpected: a choice with a trade-off.',
  },
};

const ROW_HEIGHT = 84;

/** The node whose info panel is open. Kept across re-renders of the same map. */
let selected: { mapKey: string; nodeId: string } | null = null;

function mapKey(run: RunState): string {
  return `${run.seed}:${run.map.act}`;
}

/** Every node that can still be reached from where the player stands. */
function reachableNodes(map: ActMap, current: string | null): Set<string> {
  const reachable = new Set<string>();
  const queue = availableNodes(map, current).map((n) => n.id);
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (reachable.has(id)) {
      continue;
    }
    reachable.add(id);
    for (const next of findNode(map, id).next) {
      queue.push(next);
    }
  }
  return reachable;
}

function placementLine(kind: 'table' | 'elite' | 'boss'): string {
  const gold = BALANCE.placementGold[kind];
  return `Gold for 1st / 2nd / 3rd: ${gold[0]} / ${gold[1]} / ${gold[2]}. 4th, or reaching the limit yourself, gets nothing.`;
}

function detailLines(run: RunState, node: MapNode): string[] {
  switch (node.type) {
    case 'table': {
      return [
        'You lose HP equal to your score at the table.',
        placementLine('table'),
        `1st place also heals ${BALANCE.firstPlaceHeal} HP and offers a relic or a consumable. 2nd and 3rd offer a consumable.`,
      ];
    }
    case 'elite': {
      return [
        'You lose HP equal to your score at the table.',
        placementLine('elite'),
        'Finishing in the top three offers a choice of three relics.',
      ];
    }
    case 'boss': {
      const boss = BOSSES[run.map.boss];
      return [
        `${boss.name}, ${boss.title}. Rule: ${boss.rule}`,
        'You lose HP equal to your score. Survive the table to finish the act.',
        placementLine('boss'),
        'Finishing in the top three offers a choice of three relics.',
      ];
    }
    case 'shop': {
      return [`You have ${run.gold} gold.`];
    }
    case 'rest': {
      return [`You have ${run.hp} / ${run.maxHp} HP.`];
    }
    case 'event': {
      return ['You will not know which event it is until you get there.'];
    }
  }
}

function statusFor(run: RunState, node: MapNode, isAvailable: boolean, reachable: ReadonlySet<string>): { text: string; kind: string } {
  if (run.currentNode === node.id) {
    return { text: 'You are here.', kind: 'here' };
  }
  if (run.visited.includes(node.id)) {
    return { text: 'Already visited.', kind: 'visited' };
  }
  if (isAvailable) {
    return { text: 'You can go here now.', kind: 'open' };
  }
  if (reachable.has(node.id)) {
    return { text: 'Further along a path you can still take.', kind: 'later' };
  }
  return { text: 'Out of reach: no path from where you are leads here.', kind: 'blocked' };
}

export function renderMap(app: App): HTMLElement {
  const run = app.run;
  if (run === null) {
    return h('div', {});
  }
  const map = run.map;
  const key = mapKey(run);
  const rows = map.rows.length;
  const height = rows * ROW_HEIGHT + 32;
  const available = new Set(availableNodes(map, run.currentNode).map((n) => n.id));
  const reachable = reachableNodes(map, run.currentNode);
  const visited = new Set(run.visited);
  const boss = BOSSES[map.boss];

  const yFor = (node: MapNode) => height - 60 - node.row * ROW_HEIGHT;

  const lines = svg('svg', { class: 'map-lines', viewBox: `0 0 1000 ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  for (const row of map.rows) {
    for (const node of row) {
      for (const nextId of node.next) {
        const next = map.rows[node.row + 1].find((n) => n.id === nextId);
        if (next === undefined) {
          continue;
        }
        const travelled = visited.has(node.id) && visited.has(next.id);
        const open = run.currentNode === node.id && available.has(next.id);
        lines.appendChild(
          svg('line', {
            x1: node.x * 1000,
            y1: yFor(node),
            x2: next.x * 1000,
            y2: yFor(next),
            class: classes('map-line', travelled && 'travelled', open && 'open'),
            'vector-effect': 'non-scaling-stroke',
          }),
        );
      }
    }
  }

  const infoPanel = h('div', { class: 'map-info', 'aria-live': 'polite' });
  const nodeButtons = new Map<string, HTMLElement>();

  const showInfo = (node: MapNode | null): void => {
    for (const [id, button] of nodeButtons) {
      button.classList.toggle('selected', node !== null && id === node.id);
    }
    infoPanel.replaceChildren();
    if (node === null) {
      infoPanel.classList.add('empty');
      infoPanel.append(
        h('div', { class: 'map-info-empty' }, 'Tap a node to see what it is.'),
      );
      return;
    }
    infoPanel.classList.remove('empty');
    const info = NODE_INFO[node.type];
    const isAvailable = available.has(node.id) && canMoveTo(run, node.id);
    const status = statusFor(run, node, isAvailable, reachable);
    const icon = node.type === 'boss' ? boss.portrait : info.icon;
    const title = node.type === 'boss' ? `Boss: ${boss.name}` : info.label;
    const goButton = isAvailable
      ? h('button', {
        class: 'primary map-info-go',
        onclick: () => {
          selected = null;
          app.setRun(moveTo(run, node.id));
        },
      }, `Go to ${node.type === 'boss' ? boss.name : info.label.toLowerCase()}`)
      : null;
    infoPanel.append(
      h('div', { class: 'map-info-head' },
        h('span', { class: classes('map-info-icon', `node-${node.type}`) }, icon),
        h('div', { class: 'map-info-title' },
          h('div', { class: 'map-info-name' }, title),
          h('div', { class: classes('map-info-status', `status-${status.kind}`) }, status.text),
        ),
        h('button', {
          class: 'ghost small map-info-close',
          'aria-label': 'Close',
          onclick: () => {
            selected = null;
            showInfo(null);
          },
        }, '✕'),
      ),
      h('p', { class: 'map-info-summary' }, info.summary),
      h('ul', { class: 'map-info-details' }, detailLines(run, node).map((line) => h('li', {}, line))),
    );
    if (goButton !== null) {
      infoPanel.append(goButton);
    }
  };

  const nodes: HTMLElement[] = [];
  for (const row of map.rows) {
    for (const node of row) {
      const info = NODE_INFO[node.type];
      const isAvailable = available.has(node.id) && canMoveTo(run, node.id);
      const icon = node.type === 'boss' ? boss.portrait : info.icon;
      const label = node.type === 'boss' ? `Boss: ${boss.name}` : info.label;
      const button = h(
        'button',
        {
          class: classes(
            'map-node',
            `node-${node.type}`,
            isAvailable && 'available',
            !isAvailable && 'locked',
            visited.has(node.id) && 'visited',
            run.currentNode === node.id && 'current',
          ),
          style: `left:${node.x * 100}%;top:${yFor(node)}px`,
          'aria-label': `${label}. Show details.`,
          onclick: () => {
            selected = { mapKey: key, nodeId: node.id };
            showInfo(node);
          },
        },
        h('span', { class: 'map-node-icon' }, icon),
        h('span', { class: 'map-node-label' }, node.type === 'boss' ? 'Boss' : info.short),
      );
      nodeButtons.set(node.id, button);
      nodes.push(button);
    }
  }

  let initial: MapNode | null = null;
  if (selected !== null && selected.mapKey === key) {
    initial = findNode(map, selected.nodeId);
  } else {
    selected = null;
  }
  showInfo(initial);

  const legend = h(
    'div',
    { class: 'map-legend' },
    (Object.keys(NODE_INFO) as NodeType[]).map((type) => h('span', {}, `${NODE_INFO[type].icon} ${NODE_INFO[type].label}`)),
  );

  return screen(
    'map-screen',
    runHeader(app, run),
    h('div', { class: 'map-layout' },
      h('aside', { class: 'map-side' },
        h('div', { class: 'boss-preview' },
          h('div', { class: 'boss-portrait' }, boss.portrait),
          h('div', {},
            h('div', { class: 'boss-name' }, `${boss.name}, ${boss.title}`),
            h('div', { class: 'boss-rule' }, boss.rule),
          ),
        ),
        h('h3', {}, 'Consumables'),
        consumableList(run),
        h('h3', {}, 'Known opponents'),
        run.opponents.length === 0
          ? h('div', { class: 'muted small-text' }, 'Nobody yet.')
          : h('ul', { class: 'known-opponents' }, run.opponents.map((o) => h('li', {}, `${o.portrait} ${o.name}`, h('span', { class: 'muted' }, ` · met ${o.timesMet}×`)))),
        legend,
      ),
      h('div', { class: 'map-scroll' },
        h('p', { class: 'map-hint' }, run.currentNode === null
          ? 'Choose where to start. Tap a node to see what it is.'
          : 'Choose your next node. Tap a node to see what it is.'),
        h('div', { class: 'map-canvas', style: `height:${height}px` }, lines, nodes),
        infoPanel,
      ),
    ),
  );
}
