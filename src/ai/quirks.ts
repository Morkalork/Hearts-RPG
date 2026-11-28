import { Card, PASS_COUNT, cardId } from '../engine';
import { SeatView, highest, holds, isPoint, lowest, suitCounts } from './view';

export type QuirkId =
  | 'spadeShedder'
  | 'heartDumper'
  | 'queenKeeper'
  | 'shortLeader'
  | 'spadeAverse'
  | 'highOpener'
  | 'diamondDumper'
  | 'lateQueen'
  | 'showboat'
  | 'clubLover';

export interface PassHelpers {
  /** The base strategy's pass order, most wanted-gone first, limited to passable cards. */
  ranked: Card[];
  passable: Card[];
}

export interface QuirkDef {
  id: QuirkId;
  name: string;
  description: string;
  pass?(helpers: PassHelpers): Card[] | null;
  play?(view: SeatView): Card | null;
}

function fillPass(chosen: Card[], helpers: PassHelpers): Card[] {
  const ids = new Set(chosen.map(cardId));
  const result = [...chosen];
  for (const card of helpers.ranked) {
    if (result.length >= PASS_COUNT) {
      break;
    }
    if (!ids.has(cardId(card))) {
      result.push(card);
      ids.add(cardId(card));
    }
  }
  return result.slice(0, PASS_COUNT);
}

function isLeading(view: SeatView): boolean {
  return view.trick.plays.length === 0;
}

function isDiscarding(view: SeatView): boolean {
  if (view.trick.plays.length === 0) {
    return false;
  }
  const led = view.trick.plays[0].card.suit;
  return !view.myHand.some((c) => c.suit === led);
}

export const QUIRKS: Record<QuirkId, QuirkDef> = {
  spadeShedder: {
    id: 'spadeShedder',
    name: 'Spade Shedder',
    description: 'Always passes their two highest spades.',
    pass(helpers) {
      const spades = helpers.passable.filter((c) => c.suit === 'S').sort((a, b) => b.rank - a.rank);
      if (spades.length < 2) {
        return null;
      }
      return fillPass(spades.slice(0, 2), helpers);
    },
  },
  heartDumper: {
    id: 'heartDumper',
    name: 'Heart Dumper',
    description: 'Passes their highest hearts, whatever else they hold.',
    pass(helpers) {
      const hearts = helpers.passable.filter((c) => c.suit === 'H').sort((a, b) => b.rank - a.rank);
      if (hearts.length === 0) {
        return null;
      }
      return fillPass(hearts.slice(0, PASS_COUNT), helpers);
    },
  },
  queenKeeper: {
    id: 'queenKeeper',
    name: 'Queen Keeper',
    description: 'Never passes the Queen of Spades.',
    pass(helpers) {
      if (!helpers.ranked.slice(0, PASS_COUNT).some((c) => cardId(c) === 'QS')) {
        return null;
      }
      const ranked = helpers.ranked.filter((c) => cardId(c) !== 'QS');
      return ranked.slice(0, PASS_COUNT);
    },
  },
  shortLeader: {
    id: 'shortLeader',
    name: 'Short Leader',
    description: 'Leads from their shortest suit.',
    play(view) {
      if (!isLeading(view) || view.completedTricks.length === 0) {
        return null;
      }
      const counts = suitCounts(view.legal);
      const suits = (['C', 'D', 'S', 'H'] as const).filter((s) => counts[s] > 0);
      if (suits.length < 2) {
        return null;
      }
      suits.sort((a, b) => counts[a] - counts[b]);
      const pool = view.legal.filter((c) => c.suit === suits[0]);
      return lowest(pool);
    },
  },
  spadeAverse: {
    id: 'spadeAverse',
    name: 'Spade Averse',
    description: 'Never leads spades if they can avoid it.',
    play(view) {
      if (!isLeading(view)) {
        return null;
      }
      const nonSpades = view.legal.filter((c) => c.suit !== 'S');
      if (nonSpades.length === 0 || nonSpades.length === view.legal.length) {
        return null;
      }
      const safe = nonSpades.filter((c) => c.suit !== 'H');
      if (safe.length > 0) {
        return lowest(safe);
      }
      return lowest(nonSpades);
    },
  },
  highOpener: {
    id: 'highOpener',
    name: 'High Opener',
    description: 'Leads their highest club or diamond early in a hand.',
    play(view) {
      if (!isLeading(view) || view.completedTricks.length === 0 || view.completedTricks.length > 4) {
        return null;
      }
      const minors = view.legal.filter((c) => c.suit === 'C' || c.suit === 'D');
      if (minors.length === 0) {
        return null;
      }
      return highest(minors);
    },
  },
  diamondDumper: {
    id: 'diamondDumper',
    name: 'Diamond Dumper',
    description: 'Discards diamonds first when they cannot follow suit.',
    play(view) {
      if (!isDiscarding(view)) {
        return null;
      }
      const diamonds = view.legal.filter((c) => c.suit === 'D');
      if (diamonds.length === 0 || holds(view, 'QS')) {
        return null;
      }
      return highest(diamonds);
    },
  },
  lateQueen: {
    id: 'lateQueen',
    name: 'Late Queen',
    description: 'Holds on to the Queen of Spades instead of discarding it.',
    play(view) {
      if (!isDiscarding(view) || !holds(view, 'QS')) {
        return null;
      }
      const others = view.legal.filter((c) => cardId(c) !== 'QS');
      if (others.length === 0) {
        return null;
      }
      const nonPoints = others.filter((c) => !isPoint(c));
      if (nonPoints.length > 0) {
        return highest(nonPoints);
      }
      return highest(others);
    },
  },
  showboat: {
    id: 'showboat',
    name: 'Showboat',
    description: 'Plays their highest card when last to a trick, points or not.',
    play(view) {
      if (view.trick.plays.length !== 3 || isDiscarding(view)) {
        return null;
      }
      const pool = view.legal.filter((c) => cardId(c) !== 'QS');
      if (pool.length === 0) {
        return null;
      }
      return highest(pool);
    },
  },
  clubLover: {
    id: 'clubLover',
    name: 'Club Lover',
    description: 'Leads clubs whenever they can.',
    play(view) {
      if (!isLeading(view) || view.completedTricks.length === 0) {
        return null;
      }
      const clubs = view.legal.filter((c) => c.suit === 'C');
      if (clubs.length === 0 || clubs.length === view.legal.length) {
        return null;
      }
      return lowest(clubs);
    },
  },
};

export const ALL_QUIRKS: readonly QuirkId[] = Object.keys(QUIRKS) as QuirkId[];
