import { describe, expect, it } from 'vitest';
import {
  BALANCE,
  TableSession,
  availableNodes,
  buildTableSetup,
  claimReward,
  createRun,
  findNode,
  finishTable,
  generateMap,
  moveTo,
  needsTable,
} from '../src/run';
import type { ActMap } from '../src/run';

describe('map', () => {
  it('connects every node and ends in a single boss', () => {
    for (let seed = 0; seed < 50; seed++) {
      const map = generateMap(seed, 1, 'widow');
      expect(map.rows).toHaveLength(BALANCE.mapRows);
      const last = map.rows[map.rows.length - 1];
      expect(last).toHaveLength(1);
      expect(last[0].type).toBe('boss');
      for (let row = 1; row < map.rows.length; row++) {
        for (const node of map.rows[row]) {
          const incoming = map.rows[row - 1].some((n) => n.next.includes(node.id));
          expect(incoming).toBe(true);
        }
      }
      for (let row = 0; row < map.rows.length - 1; row++) {
        for (const node of map.rows[row]) {
          expect(node.next.length).toBeGreaterThan(0);
        }
      }
      expect(map.rows[0].every((n) => n.type === 'table')).toBe(true);
    }
  });
});

describe('map node types', () => {
  const maps = Array.from({ length: 300 }, (_, i) => generateMap(i, 1 + (i % 3), 'widow'));
  const middleOf = (map: ActMap) => map.rows.slice(1, map.rows.length - 2).flat();
  const count = (map: ActMap, type: string) => middleOf(map).filter((n) => n.type === type).length;

  it('gives every act 3-4 elites, 1-3 shops and 1-2 rests before the last row', () => {
    for (const map of maps) {
      expect(count(map, 'elite')).toBeGreaterThanOrEqual(3);
      expect(count(map, 'elite')).toBeLessThanOrEqual(4);
      expect(count(map, 'shop')).toBeGreaterThanOrEqual(1);
      expect(count(map, 'shop')).toBeLessThanOrEqual(3);
      expect(count(map, 'rest')).toBeGreaterThanOrEqual(1);
      expect(count(map, 'rest')).toBeLessThanOrEqual(2);
    }
  });

  it('keeps the first two rows and the last two fixed', () => {
    for (const map of maps) {
      const last = map.rows.length - 1;
      expect(map.rows[0].every((n) => n.type === 'table')).toBe(true);
      expect(map.rows[1].every((n) => n.type === 'table' || n.type === 'event')).toBe(true);
      expect(map.rows[last - 1].every((n) => n.type === 'rest')).toBe(true);
      expect(map.rows[last][0].type).toBe('boss');
    }
  });

  it('never puts an elite, shop or rest straight after another of the same kind', () => {
    for (const map of maps) {
      const middle = middleOf(map);
      for (const node of middle) {
        for (const id of node.next) {
          const child = findNode(map, id);
          if (child.row < map.rows.length - 2 && ['elite', 'shop', 'rest'].includes(node.type)) {
            expect(child.type).not.toBe(node.type);
          }
        }
      }
    }
  });

  it('usually follows an elite with a chance to rest', () => {
    let rests = 0;
    let afterElite = 0;
    for (const map of maps) {
      for (const node of middleOf(map).filter((n) => n.type === 'rest')) {
        rests++;
        if (map.rows.flat().some((p) => p.type === 'elite' && p.next.includes(node.id))) {
          afterElite++;
        }
      }
    }
    expect(afterElite / rests).toBeGreaterThan(0.6);
  });

  it('rarely lets a path go more than four tables and events in a row', () => {
    let tooLong = 0;
    for (const map of maps) {
      const run = new Map<string, number>();
      for (const row of map.rows) {
        for (const node of row) {
          const parents = map.rows.flat().filter((p) => p.next.includes(node.id));
          const before = Math.max(0, ...parents.map((p) => run.get(p.id) ?? 0));
          run.set(node.id, node.type === 'table' || node.type === 'event' ? before + 1 : 0);
        }
      }
      if (Math.max(...run.values()) > 4) {
        tooLong++;
      }
    }
    expect(tooLong).toBeLessThanOrEqual(1);
  });

  it('is the same for the same seed', () => {
    expect(generateMap(77, 2, 'widow')).toEqual(generateMap(77, 2, 'widow'));
  });
});

describe('saving a table', () => {
  it('resumes mid-hand from a JSON snapshot and plays out the same', () => {
    let run = createRun(321);
    const first = availableNodes(run.map, null)[0];
    run = moveTo(run, first.id);
    const original = new TableSession(buildTableSetup(run, first.id).setup, run.relics);
    original.passCards(original.suggestedPass());
    for (let i = 0; i < 18; i++) {
      original.step();
    }
    const saved = JSON.parse(JSON.stringify(original.snapshot())) as ReturnType<TableSession['snapshot']>;

    const resumed = new TableSession(buildTableSetup(run, first.id).setup, run.relics);
    resumed.restore(saved);
    expect(resumed.hand).toEqual(original.hand);
    expect(resumed.intents).toEqual(original.intents);
    expect(resumed.revealed).toEqual(original.revealed);

    original.autoPlayTable();
    resumed.autoPlayTable();
    expect(resumed.table.scores).toEqual(original.table.scores);
    expect(resumed.table.results).toEqual(original.table.results);
    expect(resumed.table.effects).toEqual(original.table.effects);
  });

  it('refuses a snapshot that is not a four-seat table', () => {
    let run = createRun(321);
    const first = availableNodes(run.map, null)[0];
    run = moveTo(run, first.id);
    const session = new TableSession(buildTableSetup(run, first.id).setup, run.relics);
    const broken = { ...session.snapshot(), scores: [0, 0] };
    expect(() => session.restore(broken)).toThrow();
  });
});

describe('run', () => {
  it('plays a table, deals damage and offers a reward', () => {
    let run = createRun(123);
    const first = availableNodes(run.map, null)[0];
    run = moveTo(run, first.id);
    expect(needsTable(run)).toBe(true);
    const built = buildTableSetup(run, first.id);
    run = built.run;
    expect(built.setup.seats).toHaveLength(3);
    const session = new TableSession(built.setup, run.relics);
    session.autoPlayTable();
    const hpBefore = run.hp;
    run = finishTable(run, built.setup, { table: session.table, revealed: session.revealed });
    expect(needsTable(run)).toBe(false);
    const damage = Math.max(0, session.table.scores[0]);
    if (run.status === 'active') {
      expect(run.pendingReward).not.toBeNull();
      expect(run.hp).toBe(Math.min(run.maxHp, hpBefore - damage + (run.pendingReward?.heal ?? 0) + (run.pendingReward?.tableHeal ?? 0)));
      run = claimReward(run, null);
      expect(run.pendingReward).toBeNull();
      expect(run.opponents.every((o) => o.timesMet === 1)).toBe(true);
    }
  });

  it('is deterministic for a seed', () => {
    const a = buildTableSetup(moveTo(createRun(5), createRun(5).map.rows[0][1].id), createRun(5).map.rows[0][1].id);
    const b = buildTableSetup(moveTo(createRun(5), createRun(5).map.rows[0][1].id), createRun(5).map.rows[0][1].id);
    expect(a.setup.seats.map((s) => s.profile.name)).toEqual(b.setup.seats.map((s) => s.profile.name));
    expect(a.setup.config.seed).toBe(b.setup.config.seed);
  });
});
