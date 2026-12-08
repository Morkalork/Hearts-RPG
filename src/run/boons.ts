import { Card, CardId, Rng, basePoints, cardId, createDeck, deriveSeed } from '../engine';
import { ALL_BOONS, BOONS, BoonId, BoonInstance, BoonRarity } from '../content/boons';
import { OwnedRelic } from '../content/relics';
import { BALANCE } from './balance';
import { OfferBoost } from './feats';

/** The boons on offer after a hand. */
export interface BoonOffer {
  options: BoonInstance[];
  rerollsLeft: number;
  /** How many times this offer has been rolled, so rerolls give new boons. */
  attempt: number;
  boost: OfferBoost;
}

export interface OfferContext {
  seed: number;
  handNumber: number;
  boost: OfferBoost;
  active: readonly BoonInstance[];
  relics: readonly OwnedRelic[];
  /** False when every opponent quirk is already known, so Tell would do nothing. */
  canTell: boolean;
  /** Only Common boons, for a hand you finished second in. */
  commonOnly?: boolean;
}

const RARITY_ORDER: readonly BoonRarity[] = ['common', 'rare', 'legendary'];

function available(ctx: OfferContext, taken: ReadonlySet<BoonId>): BoonId[] {
  const owned = new Set(ctx.relics.map((r) => r.id));
  const active = new Set(ctx.active.map((b) => b.id));
  return ALL_BOONS.filter((id) => {
    const def = BOONS[id];
    if (active.has(id) || taken.has(id)) {
      return false;
    }
    if (def.relic !== undefined && owned.has(def.relic)) {
      return false;
    }
    if (id === 'tell' && !ctx.canTell) {
      return false;
    }
    return true;
  });
}

/** A card for boons such as Lucky Draw: never a point card or the Jack of Diamonds. */
function pickCard(rng: Rng): CardId {
  const candidates = createDeck().filter((c: Card) => basePoints(c) === 0 && cardId(c) !== 'JD');
  return cardId(rng.pick(candidates));
}

export function rollOffer(ctx: OfferContext, attempt = 0): BoonOffer {
  const rng = new Rng(deriveSeed(ctx.seed, `boons-${ctx.handNumber}-${attempt}`));
  const slots = 3 + ctx.boost.extra;
  const rarities: BoonRarity[] = [];
  for (let i = 0; i < slots; i++) {
    if (ctx.commonOnly === true) {
      rarities.push('common');
    } else if (i < ctx.boost.legendary) {
      rarities.push('legendary');
    } else if (i < ctx.boost.legendary + ctx.boost.rare) {
      rarities.push('rare');
    } else {
      const roll = rng.next();
      if (roll < BALANCE.boonLegendaryChance) {
        rarities.push('legendary');
      } else if (roll < BALANCE.boonLegendaryChance + BALANCE.boonRareChance) {
        rarities.push('rare');
      } else {
        rarities.push('common');
      }
    }
  }
  const chosen = new Set<BoonId>();
  const options: BoonInstance[] = [];
  for (const rarity of rarities) {
    const pool = available(ctx, chosen);
    if (pool.length === 0) {
      break;
    }
    // Prefer the slot's rarity; otherwise the nearest one, lower first.
    const want = RARITY_ORDER.indexOf(rarity);
    const allowed = ctx.commonOnly === true ? (['common'] as const) : RARITY_ORDER;
    const order = [...allowed].sort((a, b) => {
      const da = Math.abs(RARITY_ORDER.indexOf(a) - want);
      const db = Math.abs(RARITY_ORDER.indexOf(b) - want);
      return da - db || RARITY_ORDER.indexOf(a) - RARITY_ORDER.indexOf(b);
    });
    let id: BoonId | null = null;
    for (const r of order) {
      const matching = pool.filter((b) => BOONS[b].rarity === r);
      if (matching.length > 0) {
        id = rng.pick(matching);
        break;
      }
    }
    if (id === null) {
      break;
    }
    chosen.add(id);
    const boon: BoonInstance = { id };
    if (BOONS[id].needsCard === true) {
      boon.card = pickCard(rng);
    }
    options.push(boon);
  }
  return { options, rerollsLeft: ctx.boost.rerolls, attempt, boost: ctx.boost };
}
