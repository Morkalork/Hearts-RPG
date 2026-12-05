/** All the tunable numbers in one place. Tuned with `npm run sim`. */
export const BALANCE = {
  startingHp: 120,
  startingGold: 50,
  tableTarget: 50,
  eliteTarget: 50,
  bossTarget: 100,
  firstPlaceHeal: 10,
  restHeal: 30,
  /** Fraction of missing HP healed after beating a boss. */
  actHealFraction: 0.5,
  cleanTrickGold: 1,
  placementGold: {
    table: [25, 15, 10, 0],
    elite: [40, 25, 15, 0],
    boss: [60, 40, 30, 0],
  },
  rivalChance: 0.3,
  rivalExtraQuirkChance: 0.5,
  /** Table boons: most you can hold at once at a table. */
  boonCap: 3,
  /** Skipping a boon heals this much (paid when the table ends)... */
  boonSkipHeal: 3,
  /** ...or pays this much gold if you would be at full HP anyway. */
  boonSkipGold: 10,
  /** Chance that a normal offer slot is Rare, and Legendary. */
  boonRareChance: 0.14,
  boonLegendaryChance: 0.02,
  moonFeatGold: 25,
  deliveryFeatGold: 10,
  acts: 3,
  mapRows: 8,
};
