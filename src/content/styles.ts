import { ArchetypeId } from '../ai';
import { BoonId } from './boons';
import { RelicId } from './relics';

/**
 * What each opponent archetype values outside of card play: the boons and
 * relics that suit how it plays. The simulator's player profiles use these
 * today; opponents picking their own boons can use the same lists later, so a
 * Shark reaching for Overreach is something you learn to expect.
 */
export interface PlayStyle {
  archetype: ArchetypeId;
  /** Best first. Boons not listed are ranked below these, by rarity. */
  boons: readonly BoonId[];
  /** Best first. */
  relics: readonly RelicId[];
}

export const PLAY_STYLES: Record<ArchetypeId, PlayStyle> = {
  counter: {
    archetype: 'counter',
    boons: ['feather', 'crownJewel', 'queensFavour', 'lastWord', 'softHearts', 'cleanSweep', 'diamondCutter', 'luckyDraw'],
    relics: ['luckyJack', 'ironStomach', 'thickSkin', 'gravityWell'],
  },
  shark: {
    archetype: 'shark',
    boons: ['overreach', 'freeLead', 'allIn', 'quietTable', 'crownJewel', 'feather', 'firstBlood'],
    relics: ['lunatic', 'ringleader', 'luckyJack', 'ironStomach'],
  },
  hoarder: {
    archetype: 'hoarder',
    boons: ['quietTable', 'lastWord', 'softHearts', 'crownJewel', 'feather', 'cleanSweep'],
    relics: ['thickSkin', 'luckyJack', 'ironStomach'],
  },
  coward: {
    archetype: 'coward',
    boons: ['feather', 'queensFavour', 'softHearts', 'cleanSweep', 'lastWord', 'glassJaw'],
    relics: ['ironStomach', 'thickSkin', 'luckyJack'],
  },
  bully: {
    archetype: 'bully',
    boons: ['deadWeight', 'thorns', 'crownJewel', 'firstBlood', 'cutpurse'],
    relics: ['gravityWell', 'thorns', 'luckyJack'],
  },
};
