export type Faction = 'UA' | 'RU' | string;

export type TerrainType = 'steppe' | 'forest' | 'urban' | 'river' | 'marsh' | 'hills';

export type WeatherType = 'clear' | 'mud' | 'frost' | 'rain' | 'fog';

export type ArmyOrderMode = 'defense' | 'cautious' | 'normal' | 'aggressive';

export type AIDifficulty = 'casual' | 'normal' | 'hard' | 'hardcore';

export type TacticalEventType =
  | 'breakthrough'
  | 'counterattack'
  | 'artillery_prep'
  | 'ambush'
  | 'counter_battery';

export interface ClockState {
  year: number;
  month: number;
  day: number;
  hour: number;
  speed: 0 | 1 | 2 | 3 | 4 | 5;
  isNight: boolean;
}

export interface Province {
  id: string;
  name: string;
  owner: Faction;
  terrain: TerrainType;
  weather: WeatherType;
  combatWidth: number;
  fortLevel: number;
  supplyCapacity: number;
  neighbors: string[];
  isBridge?: boolean;
  isHub?: boolean;
  isCapital?: boolean;
  vp?: number;
}

export interface Division {
  id: string;
  name: string;
  faction: Faction;
  provinceId: string;
  hp: number;
  maxHp: number;
  org: number;
  maxOrg: number;
  softAttack: number;
  hardAttack: number;
  defense: number;
  width: number;
  entrenchment: number;
  supplied: boolean;
  encircled: boolean;
  armyId: string;
  queue: string[];
  supportAttackTarget?: string;
  moveProgress?: number;
  encircledHours?: number;
}

export interface ActiveCombat {
  id: string;
  attackerProvinceId: string;
  defenderProvinceId: string;
  attackerIds: string[];
  defenderIds: string[];
  reserveAttackerIds: string[];
  reserveDefenderIds: string[];
  progress: number; // 0..100 (% переваги атакуючого)
  activeEvent?: TacticalEventType;
}
