import { BOSSES } from '../../content/bosses';
import { MapNode, NodeType, availableNodes, canMoveTo, moveTo } from '../../run';
import { classes, h, svg } from '../dom';
import type { App } from '../app';
import { consumableList, runHeader, screen } from './common';

const NODE_INFO: Record<NodeType, { icon: string; label: string }> = {
  table: { icon: '♥', label: 'Table' },
  elite: { icon: '💀', label: 'Elite table' },
  boss: { icon: '👑', label: 'Boss' },
  shop: { icon: '🪙', label: 'Shop' },
  rest: { icon: '🔥', label: 'Rest' },
  event: { icon: '❓', label: 'Event' },
};

const ROW_HEIGHT = 84;

export function renderMap(app: App): HTMLElement {
  const run = app.run;
  if (run === null) {
    return h('div', {});
  }
  const map = run.map;
  const rows = map.rows.length;
  const height = rows * ROW_HEIGHT + 20;
  const available = new Set(availableNodes(map, run.currentNode).map((n) => n.id));
  const visited = new Set(run.visited);
  const boss = BOSSES[map.boss];

  const yFor = (node: MapNode) => height - 50 - node.row * ROW_HEIGHT;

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

  const nodes: HTMLElement[] = [];
  for (const row of map.rows) {
    for (const node of row) {
      const info = NODE_INFO[node.type];
      const isAvailable = available.has(node.id) && canMoveTo(run, node.id);
      const icon = node.type === 'boss' ? boss.portrait : info.icon;
      const label = node.type === 'boss' ? `${boss.name}: ${boss.rule}` : info.label;
      nodes.push(
        h(
          'button',
          {
            class: classes(
              'map-node',
              `node-${node.type}`,
              isAvailable && 'available',
              visited.has(node.id) && 'visited',
              run.currentNode === node.id && 'current',
            ),
            style: `left:${node.x * 100}%;top:${yFor(node)}px`,
            disabled: !isAvailable,
            title: label,
            'aria-label': label,
            onclick: () => {
              if (isAvailable) {
                app.setRun(moveTo(run, node.id));
              }
            },
          },
          h('span', { class: 'map-node-icon' }, icon),
        ),
      );
    }
  }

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
        h('div', { class: 'map-canvas', style: `height:${height}px` }, lines, nodes),
        h('p', { class: 'map-hint' }, run.currentNode === null ? 'Choose where to start.' : 'Choose your next node.'),
      ),
    ),
  );
}
