export type Suit = 'C' | 'D' | 'S' | 'H';
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  suit: Suit;
  rank: Rank;
}

export type CardId = string;

export const SUITS: readonly Suit[] = ['C', 'D', 'S', 'H'];
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export const SUIT_NAMES: Record<Suit, string> = {
  C: 'Clubs',
  D: 'Diamonds',
  S: 'Spades',
  H: 'Hearts',
};

export const SUIT_SYMBOLS: Record<Suit, string> = {
  C: '♣',
  D: '♦',
  S: '♠',
  H: '♥',
};

export function rankLabel(rank: Rank): string {
  switch (rank) {
    case 11: {
      return 'J';
    }
    case 12: {
      return 'Q';
    }
    case 13: {
      return 'K';
    }
    case 14: {
      return 'A';
    }
    default: {
      return String(rank);
    }
  }
}

export function cardId(card: Card): CardId {
  return `${rankLabel(card.rank)}${card.suit}`;
}

export function cardLabel(card: Card): string {
  return `${rankLabel(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
}

export function parseCard(id: CardId): Card {
  const suit = id.slice(-1) as Suit;
  const rankText = id.slice(0, -1);
  const named: Record<string, Rank> = { J: 11, Q: 12, K: 13, A: 14 };
  let rank: Rank;
  if (rankText in named) {
    rank = named[rankText];
  } else {
    rank = Number(rankText) as Rank;
  }
  if (!SUITS.includes(suit) || !RANKS.includes(rank)) {
    throw new Error(`Invalid card id: ${id}`);
  }
  return { suit, rank };
}

export function sameCard(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, rank });
    }
  }
  return deck;
}

export const QUEEN_OF_SPADES: Card = { suit: 'S', rank: 12 };
export const TWO_OF_CLUBS: Card = { suit: 'C', rank: 2 };
export const JACK_OF_DIAMONDS: Card = { suit: 'D', rank: 11 };

export function isQueenOfSpades(card: Card): boolean {
  return sameCard(card, QUEEN_OF_SPADES);
}

/** Sort order used for displaying a hand: clubs, diamonds, spades, hearts, low to high. */
export function compareForDisplay(a: Card, b: Card): number {
  const suitDiff = SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
  if (suitDiff !== 0) {
    return suitDiff;
  }
  return a.rank - b.rank;
}

export function sortHand(cards: readonly Card[]): Card[] {
  return [...cards].sort(compareForDisplay);
}

export function containsCard(cards: readonly Card[], card: Card): boolean {
  return cards.some((c) => sameCard(c, card));
}

export function removeCard(cards: readonly Card[], card: Card): Card[] {
  const index = cards.findIndex((c) => sameCard(c, card));
  if (index < 0) {
    throw new Error(`Card ${cardId(card)} not found`);
  }
  return [...cards.slice(0, index), ...cards.slice(index + 1)];
}

export function cardsOfSuit(cards: readonly Card[], suit: Suit): Card[] {
  return cards.filter((c) => c.suit === suit);
}
