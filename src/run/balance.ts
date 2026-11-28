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
  acts: 3,
  mapRows: 8,
};
