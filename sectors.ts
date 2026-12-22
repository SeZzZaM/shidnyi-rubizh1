import { Faction, Province, TerrainType, WeatherType } from '../core/types';

export interface LegacySector {
  id: string;
  name?: string;
  owner?: Faction;
  terrain?: string;
  weather?: string;
  combatWidth?: number;
  fortLevel?: number;
  supplyCapacity?: number;
  neighbors?: string[];
  isBridge?: boolean;
  isHub?: boolean;
  isCapital?: boolean;
  vp?: number;
}

const VALID_TERRAINS: ReadonlySet<TerrainType> = new Set([
  'steppe',
  'forest',
  'urban',
  'river',
  'marsh',
  'hills',
]);

const VALID_WEATHERS: ReadonlySet<WeatherType> = new Set([
  'clear',
  'mud',
  'frost',
  'rain',
  'fog',
]);

function normalizeTerrain(raw?: string): TerrainType {
  if (raw && VALID_TERRAINS.has(raw as TerrainType)) {
    return raw as TerrainType;
  }
  return 'steppe';
}

function normalizeWeather(raw?: string): WeatherType {
  if (raw && VALID_WEATHERS.has(raw as WeatherType)) {
    return raw as WeatherType;
  }
  return 'clear';
}

export function adaptLegacySectors(legacy: LegacySector[]): Record<string, Province> {
  const result: Record<string, Province> = {};

  for (const s of legacy) {
    if (!s.id) continue;
    const terrain = normalizeTerrain(s.terrain);
    const defaultWidth =
      terrain === 'urban' ? 96 : terrain === 'marsh' || terrain === 'hills' ? 60 : 80;

    result[s.id] = {
      id: s.id,
      name: s.name ?? s.id,
      owner: s.owner ?? 'UA',
      terrain,
      weather: normalizeWeather(s.weather),
      combatWidth: s.combatWidth ?? defaultWidth,
      fortLevel: s.fortLevel ?? 0,
      supplyCapacity: s.supplyCapacity ?? 8,
      neighbors: Array.isArray(s.neighbors) ? [...s.neighbors] : [],
      isBridge: s.isBridge,
      isHub: s.isHub,
      isCapital: s.isCapital,
      vp: s.vp,
    };
  }

  return result;
}
