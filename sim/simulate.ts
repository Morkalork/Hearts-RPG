/**
 * Headless balance harness. AI plays every seat, including the player's.
 *
 *   npm run sim            all reports
 *   npm run sim -- tables  one report (tables | archetypes | relics | runs | profiles)
 *   SIM_RUNS=100 npm run sim -- profiles   fewer runs per profile (default 200)
 */
import { BOONS, BoonId } from '../src/content/boons';
import { FEATS, FeatId } from '../src/run';
import { PROFILES, BOON_IDS, RunStats, simulateRun as simulateProfileRun } from './profiles';
import { ALL_ARCHETYPES, COUNTER_PERSONALITY, Personality, simulateTable } from '../src/ai';
import { PLAYER_SEAT, Rng } from '../src/engine';
import { ALL_RELICS, RELICS, RelicId, relicModifiers } from '../src/content/relics';
import {
  BALANCE,
  RunState,
  TableSession,
  availableNodes,
  buildTableSetup,
  buyRelic,
  claimReward,
  createRun,
  eventOptionAvailable,
  findNode,
  finishTable,
  moveTo,
  needsTable,
  resolveEvent,
  rest,
  upgradeRelic,
  canClaim,
} from '../src/run';
import { EVENTS, EventId } from '../src/content/events';

function mean(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function pct(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function randomOpponents(rng: Rng): Personality[] {
  return [1, 2, 3].map(() => ({ archetype: rng.pick(ALL_ARCHETYPES), quirks: [] }));
}

function reportTables(): void {
  console.log('\n== Table length (AI in every seat, random archetypes) ==');
  for (const target of [BALANCE.tableTarget, BALANCE.bossTarget]) {
    const rng = new Rng(target);
    const lengths: number[] = [];
    const playerScores: number[] = [];
    let moons = 0;
    for (let i = 0; i < 500; i++) {
      const table = simulateTable(
        { seed: i * 31 + target, target, modifiers: [] },
        [COUNTER_PERSONALITY, ...randomOpponents(rng)],
      );
      lengths.push(table.results.length);
      playerScores.push(table.scores[PLAYER_SEAT]);
      moons += table.results.filter((r) => r.moonShooter !== null).length;
    }
    console.log(
      `target ${target}: hands avg ${mean(lengths).toFixed(2)} (p10 ${pct(lengths, 0.1)}, p90 ${pct(lengths, 0.9)}),` +
        ` player score avg ${mean(playerScores).toFixed(1)} (p90 ${pct(playerScores, 0.9)}), moons per table ${(moons / 500).toFixed(2)}`,
    );
  }
}

function reportArchetypes(): void {
  console.log('\n== Archetype strength (points per hand, lower is better) ==');
  const rng = new Rng(99);
  const stats = new Map<string, number[]>();
  for (let i = 0; i < 800; i++) {
    const personalities: Personality[] = [0, 1, 2, 3].map(() => ({ archetype: rng.pick(ALL_ARCHETYPES), quirks: [] }));
    const table = simulateTable({ seed: i * 17 + 3, target: 50, modifiers: [] }, personalities);
    for (let seat = 0; seat < 4; seat++) {
      const list = stats.get(personalities[seat].archetype) ?? [];
      list.push(table.scores[seat] / table.results.length);
      stats.set(personalities[seat].archetype, list);
    }
  }
  for (const [archetype, values] of stats) {
    console.log(`${archetype.padEnd(8)} ${mean(values).toFixed(2)}`);
  }
}

function reportRelics(): void {
  console.log('\n== Relic impact (player score at a 50 table, AI player, lower is better) ==');
  const tables = 400;
  const run = (relic: RelicId | null): number => {
    const rng = new Rng(7);
    const scores: number[] = [];
    for (let i = 0; i < tables; i++) {
      const modifiers = relic === null ? [] : relicModifiers([{ id: relic, upgraded: false }], PLAYER_SEAT);
      const table = simulateTable({ seed: i * 13 + 1, target: 50, modifiers }, [COUNTER_PERSONALITY, ...randomOpponents(rng)]);
      scores.push(table.scores[PLAYER_SEAT]);
    }
    return mean(scores);
  };
  const baseline = run(null);
  console.log(`${'none'.padEnd(12)} ${baseline.toFixed(1)}`);
  for (const relic of ALL_RELICS) {
    const value = run(relic);
    const delta = value - baseline;
    const note = RELICS[relic].modifier(PLAYER_SEAT, false) === null ? ' (information only, AI ignores it)' : '';
    console.log(`${RELICS[relic].name.padEnd(12)} ${value.toFixed(1)} (${delta >= 0 ? '+' : ''}${delta.toFixed(1)})${note}`);
  }
}

/** Plays a full run with simple choices. Returns the act reached and whether it was won. */
function simulateRun(seed: number): { run: RunState; actReached: number; tableDamage: Record<string, number[]> } {
  let run = createRun(seed);
  const rng = new Rng(seed ^ 0xabcdef);
  const tableDamage: Record<string, number[]> = { table: [], elite: [], boss: [] };
  for (let guard = 0; guard < 200 && run.status === 'active'; guard++) {
    if (run.pendingReward !== null) {
      const choice = run.pendingReward.choices.find((c) => canClaim(run, c)) ?? null;
      run = claimReward(run, choice);
      continue;
    }
    if (run.pendingEvent !== null) {
      const event = EVENTS[run.pendingEvent as EventId];
      const option = event.options.find((o) => eventOptionAvailable(run, o.id));
      run = resolveEvent(run, option?.id ?? 'leave').run;
      continue;
    }
    if (needsTable(run) && run.currentNode !== null) {
      const built = buildTableSetup(run, run.currentNode);
      run = built.run;
      const session = new TableSession(built.setup, run.relics);
      session.autoPlayTable(run.hp, run.maxHp);
      tableDamage[built.setup.kind].push(Math.max(0, session.table.scores[PLAYER_SEAT]));
      run = finishTable(run, built.setup, { table: session.table, revealed: session.revealed });
      continue;
    }
    if (run.currentNode !== null) {
      const node = findNode(run.map, run.currentNode);
      if (node.type === 'rest') {
        const upgradable = run.relics.filter((r) => !r.upgraded);
        if (run.hp < run.maxHp * 0.8 || upgradable.length === 0) {
          run = rest(run);
        } else {
          run = upgradeRelic(run, upgradable[0].id);
        }
      } else if (node.type === 'shop' && run.shop !== null) {
        const affordable = run.shop.relics.findIndex((r) => !r.sold && r.price <= run.gold);
        if (affordable >= 0) {
          run = buyRelic(run, affordable);
        }
      }
    }
    const options = availableNodes(run.map, run.currentNode);
    run = moveTo(run, rng.pick(options).id);
  }
  return { run, actReached: run.act, tableDamage };
}

function reportRuns(): void {
  console.log('\n== Full runs (AI player, random path, takes the first reward) ==');
  const count = 300;
  const reached = [0, 0, 0, 0];
  let won = 0;
  const damage: Record<string, number[]> = { table: [], elite: [], boss: [] };
  const relicsAtEnd: number[] = [];
  for (let i = 0; i < count; i++) {
    const { run, actReached, tableDamage } = simulateRun(1000 + i);
    if (run.status === 'won') {
      won++;
    } else {
      reached[actReached]++;
    }
    relicsAtEnd.push(run.relics.length);
    for (const key of Object.keys(damage)) {
      damage[key].push(...tableDamage[key]);
    }
  }
  console.log(`died in act 1: ${reached[1]}, act 2: ${reached[2]}, act 3: ${reached[3]}, won: ${won} of ${count}`);
  for (const key of Object.keys(damage)) {
    console.log(`${key.padEnd(6)} damage avg ${mean(damage[key]).toFixed(1)} (p90 ${pct(damage[key], 0.9)}) over ${damage[key].length} tables`);
  }
  console.log(`relics at end of run: avg ${mean(relicsAtEnd).toFixed(1)}`);
}

function reportProfiles(): void {
  const count = Number(process.env.SIM_RUNS ?? 200);
  console.log(`\n== Player profiles (${count} runs each, same seeds) ==`);
  console.log('Card play uses the opponent archetypes; boon and relic tastes come from src/content/styles.ts.\n');
  const header = ['profile', 'won', 'died a1/a2/a3', 'dmg table/elite/boss', 'moons', 'skip', 'replace', 'relics'];
  const rows: string[][] = [];
  const allTaken = new Map<BoonId, number>();
  const featLines: string[] = [];
  const boonLines: string[] = [];
  for (const profile of PROFILES) {
    const runs: RunStats[] = [];
    for (let i = 0; i < count; i++) {
      runs.push(simulateProfileRun(profile, 5000 + i));
    }
    const won = runs.filter((r) => r.won).length;
    const died = [1, 2, 3].map((act) => runs.filter((r) => !r.won && r.act === act).length);
    const dmg = (kind: 'table' | 'elite' | 'boss') => mean(runs.flatMap((r) => r.damage[kind])).toFixed(1);
    const offers = runs.reduce((a, r) => a + r.offers, 0);
    const skips = runs.reduce((a, r) => a + r.skips, 0);
    const replaces = runs.reduce((a, r) => a + r.replaces, 0);
    const hands = runs.reduce((a, r) => a + r.hands, 0);
    rows.push([
      profile.name,
      `${((won / count) * 100).toFixed(0)}%`,
      died.map((d) => `${((d / count) * 100).toFixed(0)}%`).join('/'),
      `${dmg('table')}/${dmg('elite')}/${dmg('boss')}`,
      (runs.reduce((a, r) => a + r.moons, 0) / count).toFixed(2),
      `${offers === 0 ? 0 : ((skips / offers) * 100).toFixed(0)}%`,
      `${offers === 0 ? 0 : ((replaces / offers) * 100).toFixed(0)}%`,
      mean(runs.map((r) => r.relics)).toFixed(1),
    ]);
    const feats = (Object.keys(FEATS) as FeatId[])
      .map((f) => `${FEATS[f].name} ${((runs.reduce((a, r) => a + r.feats[f], 0) / hands) * 100).toFixed(1)}`)
      .join(', ');
    featLines.push(`${profile.name.padEnd(13)} ${feats}`);
    const taken = new Map<BoonId, number>();
    for (const r of runs) {
      for (const [id, n] of Object.entries(r.boonsTaken) as [BoonId, number][]) {
        taken.set(id, (taken.get(id) ?? 0) + n);
        allTaken.set(id, (allTaken.get(id) ?? 0) + n);
      }
    }
    const top = [...taken].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id, n]) => `${BOONS[id].name} ${n}`).join(', ');
    boonLines.push(`${profile.name.padEnd(13)} ${top === '' ? '(none)' : top}`);
  }
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join('  ');
  console.log(line(header));
  for (const row of rows) {
    console.log(line(row));
  }
  console.log('\nFeats per 100 hands:');
  for (const l of featLines) {
    console.log(l);
  }
  console.log('\nMost taken boons:');
  for (const l of boonLines) {
    console.log(l);
  }
  const never = BOON_IDS.filter((id) => !allTaken.has(id)).map((id) => BOONS[id].name);
  console.log(`\nBoons no profile took: ${never.length === 0 ? 'none' : never.join(', ')}`);
}

const reports: Record<string, () => void> = {
  tables: reportTables,
  archetypes: reportArchetypes,
  relics: reportRelics,
  runs: reportRuns,
  profiles: reportProfiles,
};

const requested = process.argv.slice(2);
const toRun = requested.length > 0 ? requested : Object.keys(reports);
for (const name of toRun) {
  const report = reports[name];
  if (report === undefined) {
    console.error(`Unknown report ${name}. Options: ${Object.keys(reports).join(', ')}`);
    process.exit(1);
  }
  report();
}
