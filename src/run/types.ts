import { CardId } from '../engine';
import { Personality, QuirkId } from '../ai';
import { BossRuleId } from '../content/bosses';
import { ConsumableId } from '../content/consumables';
import { EliteTraitId } from '../content/elites';
import { DeckEnchantments, EnchantmentId } from '../content/enchantments';
import { OwnedRelic, RelicId } from '../content/relics';

export type NodeType = 'table' | 'elite' | 'boss' | 'shop' | 'rest' | 'event';

export interface MapNode {
  id: string;
  row: number;
  /** Horizontal position in [0, 1]. */
  x: number;
  type: NodeType;
  next: string[];
}

export interface ActMap {
  act: number;
  rows: MapNode[][];
  boss: BossRuleId;
}

export interface OpponentProfile {
  id: string;
  name: string;
  portrait: string;
  personality: Personality;
  /** Quirks the player has seen in action. */
  revealed: QuirkId[];
  timesMet: number;
  isBoss: boolean;
}

export interface ShopState {
  nodeId: string;
  relics: { id: RelicId; price: number; sold: boolean }[];
  consumables: { id: ConsumableId; price: number; sold: boolean }[];
  enchantments: { id: EnchantmentId; price: number; sold: boolean }[];
  removalPrice: number;
}

export type RewardOption =
  | { kind: 'relic'; relic: RelicId }
  | { kind: 'consumable'; consumable: ConsumableId }
  | { kind: 'gold'; amount: number };

export interface TableOutcome {
  kind: 'table' | 'elite' | 'boss';
  placement: number;
  scores: number[];
  /** Seat names, 'You' first. */
  names: string[];
  busted: boolean;
  damage: number;
  heal: number;
  /** Healing earned at the table, from skipped boons. */
  tableHeal: number;
  /** All gold earned at the table: clean tricks, feats and boons. */
  trickGold: number;
  placementGold: number;
  choices: RewardOption[];
  hands: number;
}

export interface RunStats {
  tables: number;
  firstPlaces: number;
  moons: number;
  damageTaken: number;
  goldEarned: number;
}

export type RunStatus = 'active' | 'won' | 'lost';

export interface RunState {
  version: 1;
  seed: number;
  act: number;
  hp: number;
  maxHp: number;
  gold: number;
  relics: OwnedRelic[];
  consumables: ConsumableId[];
  enchantments: DeckEnchantments;
  map: ActMap;
  /** The node the player is standing on, or null before the first move of an act. */
  currentNode: string | null;
  visited: string[];
  /** Nodes whose content is used up (table played, rest taken, event resolved). */
  cleared: string[];
  opponents: OpponentProfile[];
  bossesBeaten: BossRuleId[];
  shop: ShopState | null;
  /** Reward waiting to be claimed after a table. */
  pendingReward: TableOutcome | null;
  /** Event the player is standing in. */
  pendingEvent: string | null;
  stats: RunStats;
  status: RunStatus;
}

export interface TableSeatInfo {
  profile: OpponentProfile;
  isRival: boolean;
  eliteTrait: EliteTraitId | null;
}

export type { CardId };
