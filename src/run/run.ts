import { Rng, SEAT_COUNT, TableState, cardId, createDeck, deriveSeed, placements } from '../engine';
import { QuirkId } from '../ai';
import { ALL_CONSUMABLES, ConsumableId, MAX_CONSUMABLES } from '../content/consumables';
import { ALL_ENCHANTMENTS, ENCHANTMENTS, EnchantmentId } from '../content/enchantments';
import { ALL_EVENTS, EVENTS, EventId } from '../content/events';
import { ALL_RELICS, RELICS, RelicId } from '../content/relics';
import { CONSUMABLES } from '../content/consumables';
import { BALANCE } from './balance';
import { availableNodes, findNode, generateMap, pickBoss } from './map';
import { TableSetup } from './tableSetup';
import { RewardOption, RunState, ShopState } from './types';

export function createRun(seed: number): RunState {
  const boss = pickBoss(seed, 1, []);
  return {
    version: 1,
    seed,
    act: 1,
    hp: BALANCE.startingHp,
    maxHp: BALANCE.startingHp,
    gold: BALANCE.startingGold,
    relics: [],
    consumables: [],
    enchantments: {},
    map: generateMap(seed, 1, boss),
    currentNode: null,
    visited: [],
    cleared: [],
    opponents: [],
    bossesBeaten: [],
    shop: null,
    pendingReward: null,
    pendingEvent: null,
    stats: { tables: 0, firstPlaces: 0, moons: 0, damageTaken: 0, goldEarned: 0 },
    status: 'active',
  };
}

function clone(run: RunState): RunState {
  return structuredClone(run);
}

function rngFor(run: RunState, salt: string): Rng {
  return new Rng(deriveSeed(run.seed, `${salt}-${run.act}-${run.visited.length}`));
}

export function canMoveTo(run: RunState, nodeId: string): boolean {
  if (run.status !== 'active' || run.pendingReward !== null || run.pendingEvent !== null) {
    return false;
  }
  return availableNodes(run.map, run.currentNode).some((n) => n.id === nodeId);
}

/** Moves onto a node. Tables are built by the caller with buildTableSetup. */
export function moveTo(run: RunState, nodeId: string): RunState {
  if (!canMoveTo(run, nodeId)) {
    throw new Error(`Cannot move to ${nodeId}`);
  }
  const next = clone(run);
  next.currentNode = nodeId;
  next.visited.push(nodeId);
  next.shop = null;
  const node = findNode(next.map, nodeId);
  if (node.type === 'shop') {
    next.shop = generateShop(next, nodeId);
  } else if (node.type === 'event') {
    next.pendingEvent = pickEvent(next);
  }
  return next;
}

// ---------------------------------------------------------------------------
// Rewards
// ---------------------------------------------------------------------------

function unownedRelics(run: RunState): RelicId[] {
  return ALL_RELICS.filter((id) => !run.relics.some((r) => r.id === id));
}

function relicChoices(run: RunState, rng: Rng, count: number): RewardOption[] {
  const relics = rng.sample(unownedRelics(run), count);
  const options: RewardOption[] = relics.map((relic) => ({ kind: 'relic', relic }));
  while (options.length < count) {
    options.push({ kind: 'gold', amount: 30 });
  }
  return options;
}

function consumableChoices(rng: Rng, count: number): RewardOption[] {
  return rng.sample(ALL_CONSUMABLES, count).map((consumable) => ({ kind: 'consumable', consumable }));
}

export interface TableRecord {
  table: TableState;
  /** Quirks the player saw during the table, by seat. */
  revealed: Map<number, Set<QuirkId>>;
}

export function finishTable(run: RunState, setup: TableSetup, record: TableRecord): RunState {
  const { table } = record;
  if (!table.finished) {
    throw new Error('Table is not finished');
  }
  const next = clone(run);
  next.cleared.push(setup.nodeId);
  const rng = rngFor(next, 'reward');
  const scores = table.scores;
  const placement = placements(scores)[0];
  const busted = scores[0] >= table.config.target;
  const damage = Math.max(0, scores[0]);
  const trickGold = table.effects
    .filter((e) => e.type === 'gold' && e.seat === 0)
    .reduce((sum, e) => sum + e.amount, 0);
  const tableHeal = table.effects
    .filter((e) => e.type === 'heal' && e.seat === 0)
    .reduce((sum, e) => sum + e.amount, 0);

  let placementGold = 0;
  let heal = 0;
  let choices: RewardOption[] = [];
  if (!busted && placement < SEAT_COUNT) {
    placementGold = BALANCE.placementGold[setup.kind][placement - 1];
    // Relics come from elites and bosses (and shops); normal tables give consumables.
    if (setup.kind === 'table') {
      choices = consumableChoices(rng, placement === 1 ? 3 : 2);
    } else {
      choices = relicChoices(next, rng, 3);
    }
  }
  if (placement === 1 && !busted) {
    heal = BALANCE.firstPlaceHeal;
  }

  next.hp = Math.min(next.maxHp, next.hp - damage + heal + tableHeal);
  next.gold += trickGold + placementGold;
  next.stats.tables++;
  next.stats.damageTaken += damage;
  next.stats.goldEarned += trickGold + placementGold;
  if (placement === 1) {
    next.stats.firstPlaces++;
  }
  next.stats.moons += table.results.filter((r) => r.moonShooter === 0).length;

  for (let seat = 1; seat < SEAT_COUNT; seat++) {
    const info = setup.seats[seat - 1];
    const profile = next.opponents.find((o) => o.id === info.profile.id);
    if (profile === undefined) {
      continue;
    }
    profile.personality = info.profile.personality;
    profile.timesMet++;
    const seen = record.revealed.get(seat);
    if (seen !== undefined) {
      for (const quirk of seen) {
        if (!profile.revealed.includes(quirk)) {
          profile.revealed.push(quirk);
        }
      }
    }
  }

  if (next.hp <= 0) {
    next.hp = 0;
    next.status = 'lost';
    return next;
  }

  next.pendingReward = {
    kind: setup.kind,
    placement,
    scores: [...scores],
    names: ['You', ...setup.seats.map((seat) => seat.profile.name)],
    busted,
    damage,
    heal,
    tableHeal,
    trickGold,
    placementGold,
    choices,
    hands: table.results.length,
  };
  return next;
}

export function canClaim(run: RunState, option: RewardOption): boolean {
  if (option.kind === 'consumable') {
    return run.consumables.length < MAX_CONSUMABLES;
  }
  return true;
}

/** Claims one reward option (or none) and finishes the node. */
export function claimReward(run: RunState, option: RewardOption | null): RunState {
  if (run.pendingReward === null) {
    throw new Error('No reward to claim');
  }
  const next = clone(run);
  const reward = next.pendingReward;
  if (option !== null) {
    if (!canClaim(next, option)) {
      throw new Error('Cannot claim that reward');
    }
    applyOption(next, option);
  }
  next.pendingReward = null;
  if (reward !== null && reward.kind === 'boss') {
    return advanceAct(next);
  }
  return next;
}

function applyOption(run: RunState, option: RewardOption): void {
  switch (option.kind) {
    case 'relic': {
      run.relics.push({ id: option.relic, upgraded: false });
      break;
    }
    case 'consumable': {
      run.consumables.push(option.consumable);
      break;
    }
    case 'gold': {
      run.gold += option.amount;
      break;
    }
  }
}

function advanceAct(run: RunState): RunState {
  run.bossesBeaten.push(run.map.boss);
  if (run.act >= BALANCE.acts) {
    run.status = 'won';
    return run;
  }
  run.act++;
  const missing = run.maxHp - run.hp;
  run.hp = Math.min(run.maxHp, run.hp + Math.round(missing * BALANCE.actHealFraction));
  const boss = pickBoss(run.seed, run.act, run.bossesBeaten);
  run.map = generateMap(run.seed, run.act, boss);
  run.currentNode = null;
  return run;
}

/** True when the current node is a table that still has to be played. */
export function needsTable(run: RunState): boolean {
  if (run.currentNode === null || run.pendingReward !== null || run.status !== 'active') {
    return false;
  }
  if (run.cleared.includes(run.currentNode)) {
    return false;
  }
  const node = findNode(run.map, run.currentNode);
  return node.type === 'table' || node.type === 'elite' || node.type === 'boss';
}

// ---------------------------------------------------------------------------
// Rest
// ---------------------------------------------------------------------------

export function canRest(run: RunState): boolean {
  if (run.currentNode === null || run.cleared.includes(run.currentNode)) {
    return false;
  }
  return findNode(run.map, run.currentNode).type === 'rest';
}

function markCleared(run: RunState): void {
  if (run.currentNode !== null && !run.cleared.includes(run.currentNode)) {
    run.cleared.push(run.currentNode);
  }
}

export function rest(run: RunState): RunState {
  if (!canRest(run)) {
    throw new Error('Cannot rest here');
  }
  const next = clone(run);
  markCleared(next);
  next.hp = Math.min(next.maxHp, next.hp + BALANCE.restHeal);
  return next;
}

export function upgradeRelic(run: RunState, relic: RelicId): RunState {
  if (!canRest(run)) {
    throw new Error('Cannot upgrade here');
  }
  const next = clone(run);
  markCleared(next);
  const owned = next.relics.find((r) => r.id === relic);
  if (owned === undefined || owned.upgraded) {
    throw new Error('Cannot upgrade that relic');
  }
  owned.upgraded = true;
  return next;
}

// ---------------------------------------------------------------------------
// Shop
// ---------------------------------------------------------------------------

function generateShop(run: RunState, nodeId: string): ShopState {
  const rng = rngFor(run, 'shop');
  return {
    nodeId,
    relics: rng.sample(unownedRelics(run), 3).map((id) => ({ id, price: RELICS[id].price + rng.int(-5, 10), sold: false })),
    consumables: rng.sample(ALL_CONSUMABLES, 3).map((id) => ({ id, price: CONSUMABLES[id].price, sold: false })),
    enchantments: rng.sample(ALL_ENCHANTMENTS, 2).map((id) => ({ id, price: ENCHANTMENTS[id].price, sold: false })),
    removalPrice: 25,
  };
}

export function buyRelic(run: RunState, index: number): RunState {
  const next = clone(run);
  const item = next.shop?.relics[index];
  if (item === undefined || item.sold || next.gold < item.price) {
    throw new Error('Cannot buy that relic');
  }
  next.gold -= item.price;
  item.sold = true;
  next.relics.push({ id: item.id, upgraded: false });
  return next;
}

export function buyConsumable(run: RunState, index: number): RunState {
  const next = clone(run);
  const item = next.shop?.consumables[index];
  if (item === undefined || item.sold || next.gold < item.price || next.consumables.length >= MAX_CONSUMABLES) {
    throw new Error('Cannot buy that consumable');
  }
  next.gold -= item.price;
  item.sold = true;
  next.consumables.push(item.id);
  return next;
}

export function buyEnchantment(run: RunState, index: number, card: string): RunState {
  const next = clone(run);
  const item = next.shop?.enchantments[index];
  if (item === undefined || item.sold || next.gold < item.price) {
    throw new Error('Cannot buy that enchantment');
  }
  if (!createDeck().some((c) => cardId(c) === card)) {
    throw new Error(`Unknown card ${card}`);
  }
  next.gold -= item.price;
  item.sold = true;
  next.enchantments[card] = item.id;
  return next;
}

export function removeEnchantment(run: RunState, card: string): RunState {
  const next = clone(run);
  if (next.shop === null || next.gold < next.shop.removalPrice || next.enchantments[card] === undefined) {
    throw new Error('Cannot remove that enchantment');
  }
  next.gold -= next.shop.removalPrice;
  delete next.enchantments[card];
  return next;
}

// ---------------------------------------------------------------------------
// Consumables
// ---------------------------------------------------------------------------

export function spendConsumable(run: RunState, index: number): RunState {
  const next = clone(run);
  if (index < 0 || index >= next.consumables.length) {
    throw new Error('No consumable in that slot');
  }
  next.consumables.splice(index, 1);
  return next;
}

export function discardConsumable(run: RunState, id: ConsumableId): RunState {
  const index = run.consumables.indexOf(id);
  return spendConsumable(run, index);
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

function pickEvent(run: RunState): EventId {
  const rng = rngFor(run, 'event');
  return rng.pick(ALL_EVENTS);
}

export function eventOptionAvailable(run: RunState, optionId: string): boolean {
  switch (optionId) {
    case 'pay': {
      return run.gold >= 30 && unownedRelics(run).length > 0;
    }
    case 'sign': {
      return run.hp > 20 && unownedRelics(run).length > 0;
    }
    case 'throw': {
      return run.gold >= 15;
    }
    case 'heal': {
      return run.gold >= 20;
    }
    case 'gossip': {
      return run.gold >= 10 && run.opponents.some((o) => o.revealed.length < o.personality.quirks.length);
    }
    case 'gild': {
      return createDeck().some((c) => run.enchantments[cardId(c)] === undefined);
    }
    case 'cleanse': {
      return Object.keys(run.enchantments).length > 0;
    }
    default: {
      return true;
    }
  }
}

export function resolveEvent(run: RunState, optionId: string): { run: RunState; message: string } {
  if (run.pendingEvent === null) {
    throw new Error('No event to resolve');
  }
  const event = EVENTS[run.pendingEvent as EventId];
  if (!event.options.some((o) => o.id === optionId) || !eventOptionAvailable(run, optionId)) {
    throw new Error(`Option ${optionId} is not available`);
  }
  const next = clone(run);
  const rng = rngFor(next, `event-${optionId}`);
  next.pendingEvent = null;
  markCleared(next);
  let message = 'You move on.';
  switch (optionId) {
    case 'pay': {
      next.gold -= 30;
      const relic = rng.pick(unownedRelics(next));
      next.relics.push({ id: relic, upgraded: false });
      message = `He shows you something clever. You gain ${RELICS[relic].name}.`;
      break;
    }
    case 'sign': {
      next.hp -= 20;
      const relic = rng.pick(unownedRelics(next));
      next.relics.push({ id: relic, upgraded: false });
      message = `The ink burns. You gain ${RELICS[relic].name}.`;
      break;
    }
    case 'throw': {
      next.gold -= 15;
      if (rng.chance(0.5)) {
        next.gold += 40;
        message = 'Something glints back up at you. You gain 40 gold.';
      } else {
        message = 'The coins sink without a sound.';
      }
      break;
    }
    case 'gild': {
      const options = createDeck().filter((c) => next.enchantments[cardId(c)] === undefined);
      const card = rng.pick(options);
      next.enchantments[cardId(card)] = 'gilded';
      message = `The ${cardId(card)} is now Gilded.`;
      break;
    }
    case 'cleanse': {
      const count = Object.keys(next.enchantments).length;
      next.enchantments = {};
      next.gold += count * 10;
      message = `Your deck is clean again. You gain ${count * 10} gold.`;
      break;
    }
    case 'heal': {
      next.gold -= 20;
      next.hp = Math.min(next.maxHp, next.hp + 25);
      message = 'You feel steadier. Heal 25 HP.';
      break;
    }
    case 'gossip': {
      next.gold -= 10;
      const candidates = next.opponents.filter((o) => o.revealed.length < o.personality.quirks.length);
      const target = rng.pick(candidates);
      target.revealed = [...target.personality.quirks];
      message = `You learn everything about ${target.name}.`;
      break;
    }
    case 'leave': {
      if (event.id === 'familiarFace') {
        next.gold += 15;
        message = 'You pocket 15 gold.';
      }
      break;
    }
  }
  return { run: next, message };
}

export function isEnchantmentId(id: string): id is EnchantmentId {
  return (ALL_ENCHANTMENTS as readonly string[]).includes(id);
}
