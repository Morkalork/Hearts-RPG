export type EventId = 'cardSharp' | 'bloodPact' | 'wishingWell' | 'oldDealer' | 'fieldMedic' | 'familiarFace';

export interface EventOptionDef {
  id: string;
  label: string;
  detail: string;
}

export interface EventDef {
  id: EventId;
  title: string;
  icon: string;
  text: string;
  options: EventOptionDef[];
}

export const EVENTS: Record<EventId, EventDef> = {
  cardSharp: {
    id: 'cardSharp',
    title: 'The Card Sharp',
    icon: '🎩',
    text: 'A man in a velvet coat fans a deck one-handed. "Thirty gold and I will teach you a trick. A real one."',
    options: [
      { id: 'pay', label: 'Pay 30 gold', detail: 'Gain a random relic.' },
      { id: 'leave', label: 'Walk away', detail: 'Nothing happens.' },
    ],
  },
  bloodPact: {
    id: 'bloodPact',
    title: 'Blood Pact',
    icon: '🩸',
    text: 'A contract lies on the table, already signed by someone else. There is space for one more name.',
    options: [
      { id: 'sign', label: 'Sign it (lose 20 HP)', detail: 'Gain a random relic.' },
      { id: 'leave', label: 'Leave it', detail: 'Nothing happens.' },
    ],
  },
  wishingWell: {
    id: 'wishingWell',
    title: 'Wishing Well',
    icon: '⛲',
    text: 'Coins glint at the bottom of an old well. Some of them look recent.',
    options: [
      { id: 'throw', label: 'Throw in 15 gold', detail: 'Half the time, the well pays back 40.' },
      { id: 'leave', label: 'Keep your coins', detail: 'Nothing happens.' },
    ],
  },
  oldDealer: {
    id: 'oldDealer',
    title: 'The Old Dealer',
    icon: '🧓',
    text: 'An old dealer offers to work on your deck. "Gold leaf or a clean slate, your choice."',
    options: [
      { id: 'gild', label: 'Gild a card', detail: 'A random unenchanted card becomes Gilded.' },
      { id: 'cleanse', label: 'Clean slate', detail: 'Remove every enchantment and gain 10 gold for each.' },
      { id: 'leave', label: 'Decline', detail: 'Nothing happens.' },
    ],
  },
  fieldMedic: {
    id: 'fieldMedic',
    title: 'Field Medic',
    icon: '🩹',
    text: 'A medic is patching up players between tables. Her rates are steep but fair.',
    options: [
      { id: 'heal', label: 'Pay 20 gold', detail: 'Heal 25 HP.' },
      { id: 'leave', label: 'Move on', detail: 'Nothing happens.' },
    ],
  },
  familiarFace: {
    id: 'familiarFace',
    title: 'A Familiar Face',
    icon: '🍺',
    text: 'Someone at the bar has played against everybody in this tournament, and is happy to talk for a drink.',
    options: [
      { id: 'gossip', label: 'Buy a round (10 gold)', detail: 'Reveal every habit of one opponent you have met.' },
      { id: 'leave', label: 'Take their tip money', detail: 'Gain 15 gold.' },
    ],
  },
};

export const ALL_EVENTS: readonly EventId[] = Object.keys(EVENTS) as EventId[];
