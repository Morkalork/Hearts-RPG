import { describe, expect, it } from 'vitest';
import { Intent } from '../src/ai';
import { ALL_BOONS, BOONS, BoonInstance, boonModifiers } from '../src/content/boons';
import {
  HandResult,
  HandState,
  PLAYER_SEAT,
  Rules,
  TakenCard,
  Trick,
  createHand,
  dealHand,
  explainHandScore,
  parseCard,
  scoreHand,
} from '../src/engine';
import {
  BALANCE,
  OfferBoost,
  TableSession,
  availableNodes,
  buildTableSetup,
  createRun,
  detectFeats,
  featBoost,
  handStanding,
  moveTo,
  rollOffer,
} from '../src/run';

const SAFE: Intent = { kind: 'safe', target: null };

/** Builds a finished hand from tricks given as [winner, [seat, card]...]. Unlisted tricks are filler clubs. */
function handFrom(tricks: { winner: number; plays: [number, string][] }[], scoresBefore = [0, 0, 0, 0], passed: string[] = []): HandState {
  const base = createHand(1, dealHand(1, 1), scoresBefore, false);
  const completed: Trick[] = tricks.map((t) => ({
    leader: t.plays[0][0],
    plays: t.plays.map(([seat, id]) => ({ seat, card: parseCard(id) })),
    winner: t.winner,
  }));
  const taken: TakenCard[][] = [[], [], [], []];
  completed.forEach((trick, index) => {
    for (const play of trick.plays) {
      taken[trick.winner as number].push({ card: play.card, playedBy: play.seat, trickIndex: index });
    }
  });
  return {
    ...base,
    phase: 'complete',
    completedTricks: completed,
    taken,
    passed: [passed.map(parseCard), null, null, null],
    hands: [[], [], [], []],
  };
}

function result(points: number[], moonShooter: number | null = null): HandResult {
  return { handNumber: 1, points, moonShooter };
}

/** Twelve tricks of no points, won by seat 1, to pad a hand to thirteen. */
function filler(count: number): { winner: number; plays: [number, string][] }[] {
  const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  return Array.from({ length: count }, (_, i) => ({
    winner: 1,
    plays: [[1, `${ranks[i]}C`], [2, `${ranks[i]}D`], [3, `${ranks[i]}S`], [0, `${ranks[i]}D`]] as [number, string][],
  }));
}

describe('hand feats', () => {
  it('spots a clean hand and a last laugh', () => {
    const tricks = [...filler(12), { winner: 0, plays: [[0, 'AC'], [1, '2C'], [2, '3C'], [3, '4C']] as [number, string][] }];
    const hand = handFrom(tricks);
    const feats = detectFeats(hand, result([0, 0, 0, 0]), [SAFE, SAFE, SAFE, SAFE]);
    expect(feats).toContain('cleanHand');
    expect(feats).toContain('lastLaugh');
  });

  it('a moon shot is a feat, and nobody else gets a clean hand from it', () => {
    const hand = handFrom([{ winner: 0, plays: [[0, 'AH'], [1, '2H'], [2, '3H'], [3, 'QS']] }]);
    const feats = detectFeats(hand, result([0, 26, 26, 26], PLAYER_SEAT), [SAFE, SAFE, SAFE, SAFE]);
    expect(feats).toEqual(['moonShot']);
  });

  it('Queen dodge and delivery when you play the Queen onto the leader', () => {
    const hand = handFrom([{ winner: 2, plays: [[2, 'AS'], [3, '2S'], [0, 'QS'], [1, '3S']] }], [10, 20, 4, 30]);
    const feats = detectFeats(hand, result([0, 0, 13, 0]), [SAFE, SAFE, SAFE, SAFE]);
    expect(feats).toContain('queenDodge');
    expect(feats).toContain('delivery');
  });

  it('Queen dodge when you passed the Queen away', () => {
    const hand = handFrom([{ winner: 3, plays: [[3, 'QS'], [0, '2S'], [1, '3S'], [2, '4S']] }], [0, 0, 0, 0], ['QS', '2C', '3C']);
    expect(detectFeats(hand, result([0, 0, 0, 13]), [SAFE, SAFE, SAFE, SAFE])).toContain('queenDodge');
  });

  it('Spoiler when you take a heart from a seat going for the moon', () => {
    const hand = handFrom([
      { winner: 1, plays: [[1, 'AH'], [2, '2H'], [3, '3H'], [0, '4H']] },
      { winner: 0, plays: [[1, '5D'], [2, '6H'], [3, '7D'], [0, 'AD']] },
    ]);
    const intents: Intent[] = [SAFE, { kind: 'moon', target: null }, SAFE, SAFE];
    expect(detectFeats(hand, result([1, 4, 0, 0]), intents)).toContain('spoiler');
  });

  it("Hunter's mark when the seat hunting you takes more points", () => {
    const hand = handFrom([{ winner: 1, plays: [[1, 'AH'], [2, '2H'], [3, '3H'], [0, '4H']] }]);
    const intents: Intent[] = [SAFE, { kind: 'hunt', target: 0 }, SAFE, SAFE];
    expect(detectFeats(hand, result([0, 4, 0, 0]), intents)).toContain('huntersMark');
  });

  it('adds feat boosts together', () => {
    expect(featBoost(['cleanHand', 'lastLaugh', 'moonShot'])).toEqual({ rare: 1, legendary: 1, extra: 0, rerolls: 1, gold: BALANCE.moonFeatGold });
  });
});

describe('boon offers', () => {
  const none: OfferBoost = { rare: 0, legendary: 0, extra: 0, rerolls: 0, gold: 0 };
  const ctx = { seed: 7, handNumber: 1, boost: none, active: [], relics: [], canTell: true };

  it('offers three different boons, the same ones for the same seed', () => {
    const offer = rollOffer(ctx);
    expect(offer.options).toHaveLength(3);
    expect(new Set(offer.options.map((b) => b.id)).size).toBe(3);
    expect(rollOffer(ctx)).toEqual(offer);
    expect(rollOffer(ctx, 1)).not.toEqual(offer);
  });

  it('feats guarantee rarities and an extra choice', () => {
    for (let seed = 0; seed < 30; seed++) {
      const offer = rollOffer({ ...ctx, seed, boost: { ...none, legendary: 1, rare: 1, extra: 1 } });
      expect(offer.options).toHaveLength(4);
      expect(BOONS[offer.options[0].id].rarity).toBe('legendary');
      expect(BOONS[offer.options[1].id].rarity).toBe('rare');
    }
  });

  it('offers only Common boons when asked, whatever the feats', () => {
    for (let seed = 0; seed < 100; seed++) {
      const offer = rollOffer({ ...ctx, seed, commonOnly: true, boost: { ...none, legendary: 1, rare: 2, extra: 1 } });
      expect(offer.options.length).toBeGreaterThan(0);
      for (const boon of offer.options) {
        expect(BOONS[boon.id].rarity).toBe('common');
      }
    }
  });

  it('never offers an active boon, a boon for a relic you own, or Tell with nothing to tell', () => {
    for (let seed = 0; seed < 200; seed++) {
      const offer = rollOffer({
        ...ctx,
        seed,
        boost: { ...none, extra: 3 },
        active: [{ id: 'cleanSweep' }],
        relics: [{ id: 'thickSkin', upgraded: false }],
        canTell: false,
      });
      const ids = offer.options.map((b) => b.id);
      expect(ids).not.toContain('cleanSweep');
      expect(ids).not.toContain('softHearts');
      expect(ids).not.toContain('tell');
      for (const boon of offer.options) {
        if (BOONS[boon.id].needsCard === true) {
          expect(boon.card).toBeDefined();
        }
      }
    }
  });
});

describe('boon rules', () => {
  const ctx = { handNumber: 0, scores: [0, 0, 0, 0] };
  const taken = (ids: [string, number][]): TakenCard[] => ids.map(([id, trickIndex]) => ({ card: parseCard(id), playedBy: 1, trickIndex }));
  const score = (boons: BoonInstance[], cards: TakenCard[]) => new Rules(boonModifiers(boons)).handScore(PLAYER_SEAT, cards, ctx);

  it('Clean Sweep takes 1 off per clean trick, not below 0', () => {
    expect(score([{ id: 'cleanSweep' }], taken([['2C', 0], ['3C', 0], ['4H', 1], ['5H', 1], ['6H', 1], ['9D', 2]]))).toBe(1);
    expect(score([{ id: 'cleanSweep' }], taken([['2C', 0], ['3C', 0], ['4H', 1], ['5H', 1], ['9D', 2]]))).toBe(0);
    expect(score([{ id: 'cleanSweep' }], taken([['2C', 0], ['3C', 1], ['4H', 2]]))).toBe(0);
  });

  it('First Blood rewards winning the first trick', () => {
    expect(score([{ id: 'firstBlood' }], taken([['2C', 0], ['4H', 3]]))).toBe(-1);
    expect(score([{ id: 'firstBlood' }], taken([['4H', 3]]))).toBe(1);
  });

  it('Last Word ignores points in the last trick', () => {
    expect(score([{ id: 'lastWord' }], taken([['4H', 5], ['QS', 12], ['5H', 12]]))).toBe(1);
  });

  it('All In doubles your hearts and pays out for a hand without points', () => {
    expect(score([{ id: 'allIn' }], taken([['4H', 1], ['5H', 2]]))).toBe(4);
    expect(score([{ id: 'allIn' }], taken([['4C', 1]]))).toBe(-10);
  });

  it('Lucky Draw makes its card worth -3', () => {
    expect(score([{ id: 'luckyDraw', card: '9C' }], taken([['9C', 1], ['4H', 1]]))).toBe(-2);
  });

  it('Dead Weight adds 5 to a Queen you play onto someone else', () => {
    const rules = new Rules(boonModifiers([{ id: 'deadWeight' }]));
    expect(rules.cardPoints({ ...ctx, card: parseCard('QS'), taker: 2, playedBy: PLAYER_SEAT })).toBe(18);
    expect(rules.cardPoints({ ...ctx, card: parseCard('QS'), taker: 2, playedBy: 1 })).toBe(13);
  });

  it('every boon builds, and score breakdowns still add up with all of them active', () => {
    const all: BoonInstance[] = ALL_BOONS.map((id) => (BOONS[id].needsCard === true ? { id, card: '9C' } : { id }));
    const rules = new Rules(boonModifiers(all));
    const hand = handFrom([
      { winner: 0, plays: [[0, 'AC'], [1, '9C'], [2, '3H'], [3, 'JD']] },
      { winner: 2, plays: [[0, 'QS'], [1, '2S'], [2, 'AS'], [3, '5H']] },
    ]);
    const real = scoreHand(hand, rules);
    for (let seat = 0; seat < 4; seat++) {
      const sum = explainHandScore(hand, rules, seat).reduce((total, line) => total + line.points, 0);
      expect(sum).toBe(real.points[seat]);
    }
  });
});

describe('boons at the table', () => {
  function session(seed = 5): TableSession {
    let run = createRun(seed);
    const first = availableNodes(run.map, null)[0];
    run = moveTo(run, first.id);
    return new TableSession(buildTableSetup(run, first.id).setup, run.relics);
  }

  function playHand(s: TableSession): void {
    if (s.hand.phase === 'passing') {
      s.passCards(s.suggestedPass());
    }
    while (s.hand.phase === 'playing') {
      s.step();
    }
    s.finishHand();
  }

  /** Plays hands, passing on any offer, until one comes with an offer. False if the table ended first. */
  function playUntilOffer(s: TableSession): boolean {
    for (let guard = 0; guard < 30; guard++) {
      playHand(s);
      if (s.finished) {
        return false;
      }
      if (s.offer !== null) {
        return true;
      }
      s.nextHand();
    }
    return false;
  }

  it('ranks your hand by the points taken in it, ties counting as the better place', () => {
    expect(handStanding([0, 5, 8, 13], 0)).toBe('best');
    expect(handStanding([0, 0, 13, 13], 1)).toBe('best');
    expect(handStanding([5, 0, 8, 13], 0)).toBe('second');
    expect(handStanding([8, 0, 5, 13], 0)).toBe('middle');
    expect(handStanding([13, 0, 5, 8], 0)).toBe('worst');
    expect(handStanding([13, 0, 0, 13], 0)).toBe('worst');
    expect(handStanding([0, 26, 26, 26], 0)).toBe('best');
    expect(handStanding([26, 0, 26, 26], 0)).toBe('worst');
  });

  it('offers any rarity for the best hand, Commons for second, nothing otherwise, and takes a boon for the worst', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 12; seed++) {
      const s = session(seed);
      for (let guard = 0; guard < 30; guard++) {
        const before = [...s.boons];
        playHand(s);
        if (s.finished) {
          break;
        }
        const standing = s.lastStanding;
        expect(standing).toBe(handStanding(s.lastResult?.points ?? [], 0));
        seen.add(standing ?? '');
        if (standing === 'best' || standing === 'second') {
          expect(s.offer).not.toBeNull();
          if (standing === 'second') {
            expect(s.offer?.options.every((b) => BOONS[b.id].rarity === 'common')).toBe(true);
          }
        } else {
          expect(s.offer).toBeNull();
        }
        if (standing === 'worst' && before.length > 0) {
          expect(s.boons).toHaveLength(before.length - 1);
          expect(before).toContainEqual(s.lostBoon);
        } else {
          expect(s.boons).toEqual(before);
          expect(s.lostBoon).toBeNull();
        }
        if (s.offer !== null) {
          if (s.boonsFull) {
            s.chooseBoon(0, 0);
          } else {
            s.chooseBoon(0);
          }
        }
        s.nextHand();
      }
    }
    expect([...seen].sort()).toEqual(['best', 'middle', 'second', 'worst']);
  });

  it('offers a boon after a good hand, and waits for a choice', () => {
    const s = session();
    expect(playUntilOffer(s)).toBe(true);
    expect(() => s.nextHand()).toThrow();
    s.chooseBoon(0);
    expect(s.boons).toHaveLength(1);
    expect(s.offer).toBeNull();
    s.nextHand();
  });

  it('caps active boons and asks which one to replace', () => {
    // Boons can be lost on a bad hand, so keep going until the cap is reached.
    let s: TableSession | null = null;
    for (let seed = 1; seed < 40 && s === null; seed++) {
      const candidate = session(seed);
      while (playUntilOffer(candidate)) {
        if (candidate.boonsFull) {
          s = candidate;
          break;
        }
        candidate.chooseBoon(0);
        candidate.nextHand();
      }
    }
    if (s === null) {
      throw new Error('No table reached the boon cap');
    }
    expect(s.boonsFull).toBe(true);
    expect(() => s.chooseBoon(0)).toThrow();
    const kept = s.boons[1];
    const incoming = s.offer?.options[0];
    s.chooseBoon(0, 0);
    expect(s.boons).toHaveLength(BALANCE.boonCap);
    expect(s.boons).toContainEqual(kept);
    expect(s.boons[BALANCE.boonCap - 1]).toEqual(incoming);
  });

  it('skipping heals when you would not be at full HP, and pays gold when you would', () => {
    const s = session();
    expect(playUntilOffer(s)).toBe(true);
    expect(s.skipReward(50, 120)).toEqual({ kind: 'heal', amount: BALANCE.boonSkipHeal });
    const full = s.skipReward(120 + Math.max(0, s.table.scores[0]), 120);
    expect(full).toEqual({ kind: 'gold', amount: BALANCE.boonSkipGold });
    s.skipOffer(50, 120);
    expect(s.table.effects).toContainEqual({ type: 'heal', seat: 0, amount: BALANCE.boonSkipHeal, source: 'Skipped boon' });
  });

  it('saves and restores boons, the offer and the rules they change', () => {
    const original = session(11);
    expect(playUntilOffer(original)).toBe(true);
    original.chooseBoon(0);
    original.nextHand();
    playHand(original);
    const saved = JSON.parse(JSON.stringify(original.snapshot())) as ReturnType<TableSession['snapshot']>;
    const resumed = session(11);
    resumed.restore(saved);
    expect(resumed.boons).toEqual(original.boons);
    expect(resumed.offer).toEqual(original.offer);
    expect(resumed.lastStanding).toEqual(original.lastStanding);
    expect(resumed.lostBoon).toEqual(original.lostBoon);
    expect(resumed.table.extraModifiers.map((m) => m.id)).toEqual(original.table.extraModifiers.map((m) => m.id));
    original.autoPlayTable(60, 120);
    resumed.autoPlayTable(60, 120);
    expect(resumed.table.scores).toEqual(original.table.scores);
    expect(resumed.table.effects).toEqual(original.table.effects);
  });
});
