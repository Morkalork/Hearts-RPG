import { Rng, deriveSeed } from '../engine';
import { ALL_BOSSES, BossRuleId } from '../content/bosses';
import { BALANCE } from './balance';
import { ActMap, MapNode, NodeType } from './types';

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
      nodes.push({ id: `a${act}r${row}c${col}`, row, x, type: 'table', next: [] });
    }
    rows.push(nodes);
  }
  for (let row = 0; row < rowCount - 1; row++) {
    connectRows(rows[row], rows[row + 1], rng);
  }
  assignTypes(rows, rng);
  return { act, rows, boss };
}

// ---------------------------------------------------------------------------
// Node types
//
// The paths are laid out first, then types are dealt row by row so each node
// can look at what leads into it:
// - each act has a set number of elites, shops and rests, so maps feel alike;
// - no elite, shop or rest follows another of the same kind on a path, and
//   two choices from the same node are rarely the same special;
// - after an elite a rest is much more likely;
// - the longer a path has gone with only tables and events, the less likely
//   another one becomes.
// ---------------------------------------------------------------------------

type Special = 'elite' | 'shop' | 'rest';

const SPECIALS: readonly Special[] = ['elite', 'shop', 'rest'];

/** How many of each special the middle rows get: [count, weight] options. */
const SPECIAL_COUNTS: Record<Special, readonly [number, number][]> = {
  elite: [[3, 1], [4, 1]],
  shop: [[1, 3], [2, 5], [3, 2]],
  // On top of the row of rests before the boss.
  rest: [[1, 3], [2, 1]],
};

/** Fewest of each special an act should have. */
const SPECIAL_MIN: Record<Special, number> = {
  elite: Math.min(...SPECIAL_COUNTS.elite.map(([count]) => count)),
  shop: Math.min(...SPECIAL_COUNTS.shop.map(([count]) => count)),
  rest: Math.min(...SPECIAL_COUNTS.rest.map(([count]) => count)),
};

/** Never more than this many of a special, even when breaking up a long plain stretch. */
const SPECIAL_MAX: Record<Special, number> = { elite: 4, shop: 3, rest: 2 };

/** Longest run of tables and events allowed on any path, counting the first row. */
const MAX_PLAIN_RUN = 4;

/** Most of one special in a single row, so they spread over the act. */
const PER_ROW: Record<Special, number> = { elite: 2, shop: 1, rest: 1 };

const PLAIN_WEIGHTS = { table: 55, event: 25 };

interface Streak {
  /** Tables and events in a row, ending here. */
  plain: number;
  table: number;
  event: number;
}

function weightedPick<T>(rng: Rng, options: readonly [T, number][]): T {
  const total = options.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng.next() * total;
  for (const [value, weight] of options) {
    roll -= weight;
    if (roll < 0) {
      return value;
    }
  }
  return options[options.length - 1][0];
}

function isPlain(type: NodeType): boolean {
  return type === 'table' || type === 'event';
}

function isSpecial(type: NodeType): type is Special {
  return type === 'elite' || type === 'shop' || type === 'rest';
}

class TypeDealer {
  private readonly rows: MapNode[][];
  private readonly rng: Rng;
  private readonly parents = new Map<string, MapNode[]>();
  private readonly children = new Map<string, MapNode[]>();
  private readonly streaks = new Map<string, Streak>();
  private readonly assigned = new Set<string>();
  private readonly targets: Record<Special, number>;
  private readonly placed: Record<Special, number> = { elite: 0, shop: 0, rest: 0 };

  constructor(rows: MapNode[][], rng: Rng) {
    this.rows = rows;
    this.rng = rng;
    const byId = new Map(rows.flat().map((n) => [n.id, n]));
    for (const node of rows.flat()) {
      this.parents.set(node.id, []);
    }
    for (const node of rows.flat()) {
      const next = node.next.map((id) => byId.get(id)).filter((n): n is MapNode => n !== undefined);
      this.children.set(node.id, next);
      for (const child of next) {
        this.parents.get(child.id)?.push(node);
      }
    }
    this.targets = {
      elite: weightedPick(rng, SPECIAL_COUNTS.elite),
      shop: weightedPick(rng, SPECIAL_COUNTS.shop),
      rest: weightedPick(rng, SPECIAL_COUNTS.rest),
    };
  }

  private get lastRow(): number {
    return this.rows.length - 1;
  }

  /** Rows a special may appear in. */
  private inRange(type: Special, row: number): boolean {
    switch (type) {
      case 'elite': {
        return row >= 2 && row <= this.lastRow - 2;
      }
      case 'shop': {
        return row >= 2 && row <= this.lastRow - 2;
      }
      case 'rest': {
        // Not right before the row of rests, and not before the first elites.
        return row >= 3 && row <= this.lastRow - 3;
      }
    }
  }

  private siblings(node: MapNode): MapNode[] {
    const result = new Map<string, MapNode>();
    for (const parent of this.parents.get(node.id) ?? []) {
      for (const child of this.children.get(parent.id) ?? []) {
        if (child.id !== node.id) {
          result.set(child.id, child);
        }
      }
    }
    return [...result.values()];
  }

  /**
   * Whether `type` may go on `node` given everything already dealt around it.
   * `limit` caps the count; `strict` also keeps it off siblings and spread over rows.
   */
  private allowed(node: MapNode, type: Special, limit = this.targets[type], strict = true): boolean {
    if (!this.inRange(type, node.row) || this.placed[type] >= limit) {
      return false;
    }
    const adjacent = [...(this.parents.get(node.id) ?? []), ...(this.children.get(node.id) ?? [])];
    if (adjacent.some((n) => this.assigned.has(n.id) && n.type === type)) {
      return false;
    }
    if (!strict) {
      return true;
    }
    const inRow = this.rows[node.row].filter((n) => n.id !== node.id && n.type === type).length;
    if (inRow >= PER_ROW[type]) {
      return false;
    }
    return !this.siblings(node).some((n) => this.assigned.has(n.id) && n.type === type);
  }

  private streakOf(node: MapNode): Streak {
    return this.streaks.get(node.id) ?? { plain: 0, table: 0, event: 0 };
  }

  private updateStreak(node: MapNode): void {
    const incoming = (this.parents.get(node.id) ?? []).map((p) => this.streakOf(p));
    const longest = (key: keyof Streak) => Math.max(0, ...incoming.map((s) => s[key]));
    this.streaks.set(node.id, {
      plain: isPlain(node.type) ? longest('plain') + 1 : 0,
      table: node.type === 'table' ? longest('table') + 1 : 0,
      event: node.type === 'event' ? longest('event') + 1 : 0,
    });
  }

  /** Nodes in this row and later that could still take `type`, for spreading the quota. */
  private slotsLeft(type: Special, fromRow: number): number {
    let slots = 0;
    for (let row = fromRow; row < this.rows.length; row++) {
      if (this.inRange(type, row)) {
        slots += this.rows[row].filter((n) => !this.assigned.has(n.id)).length;
      }
    }
    return Math.max(1, slots);
  }

  private weights(node: MapNode): [NodeType, number][] {
    const parents = this.parents.get(node.id) ?? [];
    const incoming = parents.map((p) => this.streakOf(p));
    const plainRun = Math.max(0, ...incoming.map((s) => s.plain));
    const tableRun = Math.max(0, ...incoming.map((s) => s.table));
    const eventRun = Math.max(0, ...incoming.map((s) => s.event));
    const afterElite = parents.some((p) => p.type === 'elite');
    const siblingEvent = this.siblings(node).some((n) => this.assigned.has(n.id) && n.type === 'event');

    let table = PLAIN_WEIGHTS.table;
    let event = PLAIN_WEIGHTS.event;
    let specialBoost = 1;
    if (plainRun >= 2) {
      table *= 0.35;
      event *= 0.6;
      specialBoost = 2;
    }
    if (plainRun >= 3) {
      table *= 0.3;
      event *= 0.6;
      specialBoost = 3;
    }
    if (tableRun >= 2) {
      table *= 0.5;
    }
    if (eventRun >= 1) {
      event *= 0.4;
    }
    if (eventRun >= 2) {
      event = 0;
    }
    if (siblingEvent) {
      event *= 0.6;
    }
    if (afterElite) {
      table *= 0.6;
    }

    const options: [NodeType, number][] = [['table', table], ['event', event]];
    for (const type of SPECIALS) {
      if (!this.allowed(node, type)) {
        continue;
      }
      const need = this.targets[type] - this.placed[type];
      let weight = (100 * need) / this.slotsLeft(type, node.row) * specialBoost;
      if (type === 'rest' && afterElite) {
        weight *= 5;
      }
      if (type === 'shop' && afterElite) {
        weight *= 1.5;
      }
      options.push([type, weight]);
    }
    return options.filter(([, w]) => w > 0);
  }

  private set(node: MapNode, type: NodeType): void {
    // The quotas are for the middle rows; the row of rests before the boss is extra.
    const middle = node.row < this.lastRow - 1;
    if (middle && this.assigned.has(node.id) && isSpecial(node.type)) {
      this.placed[node.type]--;
    }
    node.type = type;
    this.assigned.add(node.id);
    if (middle && isSpecial(type)) {
      this.placed[type]++;
    }
  }

  /** A node that may be repurposed: a table or event, or (loosely) a special the act has spare. */
  private replaceable(node: MapNode, type: Special, strict: boolean): boolean {
    if (node.row === 0 || node.row >= this.lastRow - 1) {
      return false;
    }
    if (isPlain(node.type)) {
      return true;
    }
    return !strict && isSpecial(node.type) && node.type !== type && this.placed[node.type] > SPECIAL_MIN[node.type];
  }

  deal(): void {
    for (const node of this.rows[0]) {
      this.set(node, 'table');
      this.updateStreak(node);
    }
    for (let row = 1; row <= this.lastRow - 2; row++) {
      const order = this.rng.shuffle([...this.rows[row]]);
      for (const node of order) {
        const options = this.weights(node);
        this.set(node, options.length > 0 ? weightedPick(this.rng, options) : 'table');
      }
      for (const node of this.rows[row]) {
        this.updateStreak(node);
      }
    }
    for (const node of this.rows[this.lastRow - 1]) {
      this.set(node, 'rest');
    }
    this.set(this.rows[this.lastRow][0], 'boss');
    this.fillQuotas(true);
    this.fillQuotas(false);
    this.breakLongRuns();
  }

  /**
   * Tops up any special the dealing fell short on, breaking the longest plain
   * stretches first. The strict pass keeps all the spacing rules; the loose
   * pass only keeps specials from following each other, for narrow maps.
   */
  private fillQuotas(strict: boolean): void {
    for (const type of SPECIALS) {
      while (this.placed[type] < this.targets[type]) {
        const candidates = this.rows.flat().filter((n) => this.replaceable(n, type, strict) && this.allowed(n, type, this.targets[type], strict));
        if (candidates.length === 0) {
          break;
        }
        const score = (n: MapNode): number => {
          // Tables and events first; a spare special only if nothing else fits.
          let value = this.streakOf(n).plain + this.rng.next() + (isPlain(n.type) ? 10 : 0);
          if (type === 'rest' && (this.parents.get(n.id) ?? []).some((p) => p.type === 'elite')) {
            value += 3;
          }
          return value;
        };
        const scored = candidates.map((n): [MapNode, number] => [n, score(n)]);
        scored.sort((a, b) => b[1] - a[1]);
        this.set(scored[0][0], type);
        this.recomputeStreaks();
      }
    }
  }

  /** Turns a node into a special wherever a path runs too long on tables and events alone. */
  private breakLongRuns(): void {
    for (let guard = 0; guard < 20; guard++) {
      const tooLong = this.rows.flat().find((n) => this.streakOf(n).plain > MAX_PLAIN_RUN);
      if (tooLong === undefined) {
        return;
      }
      // The offending node or one of the plain nodes before it on the run, latest first.
      const candidates: MapNode[] = [];
      let frontier = [tooLong];
      while (frontier.length > 0) {
        candidates.push(...frontier.filter((n) => n.row >= 2 && !candidates.includes(n)));
        frontier = frontier.flatMap((n) => (this.parents.get(n.id) ?? []).filter((p) => isPlain(p.type)));
      }
      let fixed = false;
      for (const node of candidates) {
        const types = SPECIALS.filter((t) => this.allowed(node, t, SPECIAL_MAX[t], false));
        if (types.length > 0) {
          // Prefer whichever special the act has fewest of compared with its cap.
          types.sort((a, b) => this.placed[a] / SPECIAL_MAX[a] - this.placed[b] / SPECIAL_MAX[b]);
          this.set(node, types[0]);
          this.recomputeStreaks();
          fixed = true;
          break;
        }
      }
      if (!fixed) {
        return;
      }
    }
  }

  private recomputeStreaks(): void {
    this.streaks.clear();
    for (const row of this.rows) {
      for (const node of row) {
        this.updateStreak(node);
      }
    }
  }
}

function assignTypes(rows: MapNode[][], rng: Rng): void {
  new TypeDealer(rows, rng).deal();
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
