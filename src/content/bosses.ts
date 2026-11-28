import { Modifier, cardId } from '../engine';

export type BossRuleId = 'widow' | 'mute' | 'glassHouse' | 'gravedigger';

export interface BossDef {
  id: BossRuleId;
  name: string;
  title: string;
  rule: string;
  portrait: string;
  modifier: Modifier;
}

function rule(id: BossRuleId, name: string, description: string, hooks: Partial<Modifier>): Modifier {
  return { id: `boss:${id}`, name, description, owner: null, priority: 0, ...hooks };
}

export const BOSSES: Record<BossRuleId, BossDef> = {
  widow: {
    id: 'widow',
    name: 'The Widow',
    title: 'Mistress of Spades',
    rule: 'The Queen of Spades is worth 26.',
    portrait: '🕷️',
    modifier: rule('widow', 'The Widow', 'The Queen of Spades is worth 26.', {
      cardPoints(value, ctx) {
        if (cardId(ctx.card) === 'QS') {
          return value + 13;
        }
        return value;
      },
    }),
  },
  mute: {
    id: 'mute',
    name: 'The Mute',
    title: 'Keeper of Silence',
    rule: 'There is no passing.',
    portrait: '🤐',
    modifier: rule('mute', 'The Mute', 'There is no passing.', {
      passingEnabled() {
        return false;
      },
    }),
  },
  glassHouse: {
    id: 'glassHouse',
    name: 'The Glass House',
    title: 'Who Sees All',
    rule: 'Every hand is played face-up.',
    portrait: '🔮',
    modifier: rule('glassHouse', 'The Glass House', 'Every hand is played face-up.', {
      faceUp() {
        return true;
      },
    }),
  },
  gravedigger: {
    id: 'gravedigger',
    name: 'The Gravedigger',
    title: 'Who Buries Spades',
    rule: 'Every spade is worth 1 point as well.',
    portrait: '⚰️',
    modifier: rule('gravedigger', 'The Gravedigger', 'Every spade is worth 1 point as well.', {
      cardPoints(value, ctx) {
        if (ctx.card.suit === 'S' && cardId(ctx.card) !== 'QS') {
          return value + 1;
        }
        return value;
      },
    }),
  },
};

export const ALL_BOSSES: readonly BossRuleId[] = Object.keys(BOSSES) as BossRuleId[];
