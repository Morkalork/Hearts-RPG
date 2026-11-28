import { describe, expect, it } from 'vitest';
import {
  BALANCE,
  TableSession,
  availableNodes,
  buildTableSetup,
  claimReward,
  createRun,
  finishTable,
  generateMap,
  moveTo,
  needsTable,
} from '../src/run';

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
      expect(run.hp).toBe(Math.min(run.maxHp, hpBefore - damage + (run.pendingReward?.heal ?? 0)));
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
