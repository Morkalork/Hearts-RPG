import { Modifier, Rules, TakenCard, cardId } from '../engine';

export type RelicId =
  | 'thickSkin'
  | 'luckyJack'
  | 'ringleader'
  | 'lunatic'
  | 'markedDeck'
  | 'pickpocket'
  | 'spadeSense'
  | 'ironStomach'
  | 'gravityWell'
  | 'thorns';

export type BuildTag = 'dodger' | 'moon' | 'sniper' | 'greed';

export interface RelicDef {
  id: RelicId;
  name: string;
  description: string;
  upgradedDescription: string;
  tag: BuildTag;
  price: number;
  icon: string;
  /** Builds the rule modifier for this relic, owned by `owner`. Info relics return null. */
  modifier(owner: number, upgraded: boolean): Modifier | null;
}

export interface OwnedRelic {
  id: RelicId;
  upgraded: boolean;
}

function base(id: RelicId, owner: number): Pick<Modifier, 'id' | 'name' | 'description' | 'owner' | 'priority'> {
  const def = RELICS[id];
  return { id: `relic:${id}:${owner}`, name: def.name, description: def.description, owner, priority: 20 };
}

function thickSkinAdjust(
  score: number,
  seat: number,
  owner: number,
  count: number,
  taken: readonly TakenCard[],
  ctx: Parameters<NonNullable<Modifier['adjustHandScore']>>[3],
  rules: Rules,
): number {
  if (seat !== owner) {
    return score;
  }
  let remaining = count;
  let adjusted = score;
  for (const t of taken) {
    if (remaining === 0) {
      break;
    }
    if (t.card.suit === 'H') {
      const value = rules.cardPoints({ ...ctx, card: t.card, taker: seat, playedBy: t.playedBy });
      if (value > 0) {
        adjusted -= value;
      }
      remaining--;
    }
  }
  return adjusted;
}

export const RELICS: Record<RelicId, RelicDef> = {
  thickSkin: {
    id: 'thickSkin',
    name: 'Thick Skin',
    description: 'The first heart you take each hand scores 0.',
    upgradedDescription: 'The first two hearts you take each hand score 0.',
    tag: 'dodger',
    price: 70,
    icon: '🛡️',
    modifier(owner, upgraded) {
      const count = upgraded ? 2 : 1;
      return {
        ...base('thickSkin', owner),
        adjustHandScore(score, seat, taken, ctx, rules) {
          return thickSkinAdjust(score, seat, owner, count, taken, ctx, rules);
        },
      };
    },
  },
  luckyJack: {
    id: 'luckyJack',
    name: 'Lucky Jack',
    description: 'The Jack of Diamonds is worth −10 to you.',
    upgradedDescription: 'The Jack of Diamonds is worth −15 to you.',
    tag: 'greed',
    price: 80,
    icon: '🃏',
    modifier(owner, upgraded) {
      const value = upgraded ? -15 : -10;
      return {
        ...base('luckyJack', owner),
        cardPoints(current, ctx) {
          if (ctx.taker === owner && cardId(ctx.card) === 'JD') {
            return current + value;
          }
          return current;
        },
      };
    },
  },
  ringleader: {
    id: 'ringleader',
    name: 'Ringleader',
    description: 'You may lead hearts before they are broken.',
    upgradedDescription: 'You may lead hearts before they are broken, and play points on the first trick.',
    tag: 'moon',
    price: 60,
    icon: '📣',
    modifier(owner, upgraded) {
      return {
        ...base('ringleader', owner),
        canLeadUnbrokenHearts(seat) {
          return seat === owner;
        },
        canPlayPointsOnFirstTrick(seat) {
          return upgraded && seat === owner;
        },
      };
    },
  },
  lunatic: {
    id: 'lunatic',
    name: 'Lunatic',
    description: 'Your moon shots give 39 points to each opponent instead of 26.',
    upgradedDescription: 'Your moon shots give 52 points to each opponent.',
    tag: 'moon',
    price: 75,
    icon: '🌕',
    modifier(owner, upgraded) {
      const value = upgraded ? 52 : 39;
      return {
        ...base('lunatic', owner),
        moonPoints(current, shooter) {
          if (shooter === owner) {
            return Math.max(current, value);
          }
          return current;
        },
      };
    },
  },
  markedDeck: {
    id: 'markedDeck',
    name: 'Marked Deck',
    description: 'At the start of each hand, one random card from each opponent is revealed to you.',
    upgradedDescription: 'At the start of each hand, two random cards from each opponent are revealed to you.',
    tag: 'sniper',
    price: 65,
    icon: '👁️',
    modifier() {
      return null;
    },
  },
  pickpocket: {
    id: 'pickpocket',
    name: 'Pickpocket',
    description: 'Gain 2 extra gold for each trick you win without points.',
    upgradedDescription: 'Gain 4 extra gold for each trick you win without points.',
    tag: 'greed',
    price: 55,
    icon: '👛',
    modifier(owner, upgraded) {
      const amount = upgraded ? 4 : 2;
      return {
        ...base('pickpocket', owner),
        onTrickWon(trick) {
          if (trick.winner === owner && trick.points <= 0) {
            return [{ type: 'gold', seat: owner, amount, source: 'Pickpocket' }];
          }
          return [];
        },
      };
    },
  },
  spadeSense: {
    id: 'spadeSense',
    name: 'Spade Sense',
    description: 'You always know who holds the Queen of Spades.',
    upgradedDescription: 'You always know who holds the Queen, King and Ace of Spades.',
    tag: 'sniper',
    price: 60,
    icon: '♠️',
    modifier() {
      return null;
    },
  },
  ironStomach: {
    id: 'ironStomach',
    name: 'Iron Stomach',
    description: 'The Queen of Spades is worth 7 to you.',
    upgradedDescription: 'The Queen of Spades is worth 3 to you.',
    tag: 'dodger',
    price: 70,
    icon: '🍖',
    modifier(owner, upgraded) {
      const value = upgraded ? 3 : 7;
      return {
        ...base('ironStomach', owner),
        cardPoints(current, ctx) {
          if (ctx.taker === owner && cardId(ctx.card) === 'QS') {
            return Math.min(current, value);
          }
          return current;
        },
      };
    },
  },
  gravityWell: {
    id: 'gravityWell',
    name: 'Gravity Well',
    description: 'The Queen of Spades is worth 5 more to your opponents.',
    upgradedDescription: 'The Queen of Spades is worth 10 more to your opponents.',
    tag: 'sniper',
    price: 65,
    icon: '🕳️',
    modifier(owner, upgraded) {
      const bonus = upgraded ? 10 : 5;
      return {
        ...base('gravityWell', owner),
        cardPoints(current, ctx) {
          if (ctx.taker !== owner && cardId(ctx.card) === 'QS') {
            return current + bonus;
          }
          return current;
        },
      };
    },
  },
  thorns: {
    id: 'thorns',
    name: 'Thorns',
    description: 'Hearts you play onto tricks an opponent wins are worth double.',
    upgradedDescription: 'Hearts you play onto tricks an opponent wins are worth triple.',
    tag: 'sniper',
    price: 70,
    icon: '🌹',
    modifier(owner, upgraded) {
      const factor = upgraded ? 3 : 2;
      return {
        ...base('thorns', owner),
        cardPoints(current, ctx) {
          if (ctx.card.suit === 'H' && ctx.playedBy === owner && ctx.taker !== owner) {
            return current * factor;
          }
          return current;
        },
      };
    },
  },
};

export const ALL_RELICS: readonly RelicId[] = Object.keys(RELICS) as RelicId[];

export function relicModifiers(relics: readonly OwnedRelic[], owner: number): Modifier[] {
  const result: Modifier[] = [];
  for (const relic of relics) {
    const modifier = RELICS[relic.id].modifier(owner, relic.upgraded);
    if (modifier !== null) {
      result.push(modifier);
    }
  }
  return result;
}

export function relicDescription(relic: OwnedRelic): string {
  const def = RELICS[relic.id];
  if (relic.upgraded) {
    return def.upgradedDescription;
  }
  return def.description;
}
