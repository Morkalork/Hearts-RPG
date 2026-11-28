import { Modifier } from '../engine';
import { RELICS, RelicId } from './relics';

export type EliteTraitId = 'stoneheart' | 'queenproof' | 'jackpot' | 'moonstruck' | 'spiteful';

export interface EliteTraitDef {
  id: EliteTraitId;
  name: string;
  description: string;
  relic: RelicId;
  upgraded: boolean;
}

/** Elite traits are relic effects given to an opponent. */
export const ELITE_TRAITS: Record<EliteTraitId, EliteTraitDef> = {
  stoneheart: {
    id: 'stoneheart',
    name: 'Stoneheart',
    description: 'The first two hearts they take each hand score 0.',
    relic: 'thickSkin',
    upgraded: true,
  },
  queenproof: {
    id: 'queenproof',
    name: 'Queenproof',
    description: 'The Queen of Spades is worth 3 to them.',
    relic: 'ironStomach',
    upgraded: true,
  },
  jackpot: {
    id: 'jackpot',
    name: 'Jackpot',
    description: 'The Jack of Diamonds is worth −10 to them.',
    relic: 'luckyJack',
    upgraded: false,
  },
  moonstruck: {
    id: 'moonstruck',
    name: 'Moonstruck',
    description: 'Their moon shots give 39 points instead of 26.',
    relic: 'lunatic',
    upgraded: false,
  },
  spiteful: {
    id: 'spiteful',
    name: 'Spiteful',
    description: 'Hearts they play onto tricks someone else wins are worth double.',
    relic: 'thorns',
    upgraded: false,
  },
};

export const ALL_ELITE_TRAITS: readonly EliteTraitId[] = Object.keys(ELITE_TRAITS) as EliteTraitId[];

export function eliteModifier(trait: EliteTraitId, owner: number): Modifier {
  const def = ELITE_TRAITS[trait];
  const modifier = RELICS[def.relic].modifier(owner, def.upgraded);
  if (modifier === null) {
    throw new Error(`Elite trait ${trait} has no rule effect`);
  }
  return { ...modifier, id: `elite:${trait}:${owner}`, name: def.name, description: def.description };
}
