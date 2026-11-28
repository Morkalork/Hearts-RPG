import { Rng, deriveSeed } from '../engine';
import { ALL_BOSSES, BossRuleId } from '../content/bosses';
import { BALANCE } from './balance';
import { ActMap, MapNode, NodeType } from './types';

const MIDDLE_WEIGHTS: readonly [NodeType, number][] = [
  ['table', 45],
  ['elite', 12],
  ['shop', 13],
  ['rest', 10],
  ['event', 20],
];

function weightedType(rng: Rng, weights: readonly [NodeType, number][]): NodeType {
  const total = weights.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng.next() * total;
  for (const [type, weight] of weights) {
    roll -= weight;
    if (roll < 0) {
      return type;
    }
  }
  return weights[weights.length - 1][0];
}

function rowType(row: number, rows: number, rng: Rng): NodeType {
  if (row === 0) {
    return 'table';
  }
  if (row === rows - 1) {
    return 'boss';
  }
  if (row === rows - 2) {
    return 'rest';
  }
  if (row === 1) {
    return weightedType(rng, [
      ['table', 60],
      ['event', 25],
      ['shop', 15],
    ]);
  }
  return weightedType(rng, MIDDLE_WEIGHTS);
}

export function pickBoss(seed: number, act: number, beaten: readonly BossRuleId[]): BossRuleId {
  const rng = new Rng(deriveSeed(seed, `boss-${act}`));
  const options = ALL_BOSSES.filter((b) => !beaten.includes(b));
  if (options.length === 0) {
    return rng.pick(ALL_BOSSES);
  }
  return rng.pick(options);
}

export function generateMap(seed: number, act: number, boss: BossRuleId): ActMap {
  const rng = new Rng(deriveSeed(seed, `map-${act}`));
  const rowCount = BALANCE.mapRows;
  const rows: MapNode[][] = [];
  for (let row = 0; row < rowCount; row++) {
    let width: number;
    if (row === rowCount - 1) {
      width = 1;
    } else if (row === 0) {
      width = 3;
    } else {
      width = rng.int(2, 4);
    }
    const nodes: MapNode[] = [];
    for (let col = 0; col < width; col++) {
      const x = width === 1 ? 0.5 : 0.1 + (0.8 * col) / (width - 1);
      nodes.push({ id: `a${act}r${row}c${col}`, row, x, type: rowType(row, rowCount, rng), next: [] });
    }
    rows.push(nodes);
  }
  ensureVariety(rows, rng);
  for (let row = 0; row < rowCount - 1; row++) {
    connectRows(rows[row], rows[row + 1], rng);
  }
  return { act, rows, boss };
}

/** Makes sure each act has at least one shop and one elite in the middle rows. */
function ensureVariety(rows: MapNode[][], rng: Rng): void {
  const middle = rows.slice(2, rows.length - 2).flat();
  for (const needed of ['shop', 'elite'] as const) {
    if (!middle.some((n) => n.type === needed)) {
      const candidates = middle.filter((n) => n.type === 'table' || n.type === 'event');
      if (candidates.length > 0) {
        rng.pick(candidates).type = needed;
      }
    }
  }
}

function connectRows(from: MapNode[], to: MapNode[], rng: Rng): void {
  for (const node of from) {
    const byDistance = [...to].sort((a, b) => Math.abs(a.x - node.x) - Math.abs(b.x - node.x));
    node.next.push(byDistance[0].id);
    const secondIsClose = byDistance.length > 1 && Math.abs(byDistance[1].x - node.x) <= 0.35;
    if (secondIsClose && rng.chance(0.55)) {
      node.next.push(byDistance[1].id);
    }
  }
  for (const target of to) {
    const hasIncoming = from.some((n) => n.next.includes(target.id));
    if (!hasIncoming) {
      const nearest = [...from].sort((a, b) => Math.abs(a.x - target.x) - Math.abs(b.x - target.x))[0];
      nearest.next.push(target.id);
    }
  }
  for (const node of from) {
    node.next.sort((a, b) => {
      const xa = to.find((n) => n.id === a)?.x ?? 0;
      const xb = to.find((n) => n.id === b)?.x ?? 0;
      return xa - xb;
    });
  }
}

export function findNode(map: ActMap, id: string): MapNode {
  for (const row of map.rows) {
    for (const node of row) {
      if (node.id === id) {
        return node;
      }
    }
  }
  throw new Error(`No map node ${id}`);
}

export function availableNodes(map: ActMap, current: string | null): MapNode[] {
  if (current === null) {
    return map.rows[0];
  }
  const node = findNode(map, current);
  return node.next.map((id) => findNode(map, id));
}
