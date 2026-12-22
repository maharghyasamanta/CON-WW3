import southAsiaGeoRaw from './southAsiaGeo.json';
import {
  AA_RELOAD_SEC,
  ARENA_LIST,
  BUILDING_DEFS,
  DEFAULT_ARENA_ID,
  DOCTRINE_CONFIG,
  DOCTRINE_LIST,
  HEALING_RATES_PER_DAY,
  INSURGENCY_MORALE_THRESHOLD,
  LOADOUT_DEFS,
  MARKET_BASE_PRICES,
  MARKET_LOT_SIZE,
  MARKET_SPREAD,
  MAX_RESEARCH_SLOTS,
  MISSILE_DEFS,
  RESOURCE_KEYS,
  RESOURCE_META,
  RIVER_CROSSING_MODIFIER,
  SECONDS_PER_GAME_HOUR,
  SPY_MISSION_DEFS,
  TEAM_UP_DURATION_SEC,
  TECH_BRANCHES,
  TECH_MAP,
  TECH_NODES,
  TERRAIN_MODIFIERS,
  TRADEABLE_RESOURCES,
  UNIT_DEFS,
  UNIT_LIST,
  WAR_CRIME_MORALE_PENALTY,
  createInitialMarket,
  createMulberry32,
  emptyResources,
  getDoctrineEarlyTechIds,
  getEffectiveTechUnlockDay,
  getNationTechLevel,
  getTechLevelCost,
  getTechLevelSec,
  getTechMaxLevel,
  stepSeededRng,
} from './balance';
import {
  ALL_FACTION_IDS,
  COUNTRY_LIST,
  DEFAULT_PLAYER_FACTION,
  FACTION_DEFS,
  INITIAL_RELATIONS,
  NEUTRAL_FACTION_DEF,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  getFactionDef,
  isPlayableFaction,
} from './countries';
import {
  BuildingType,
  IntelCorpusEntry,
  ProvinceDef,
  ProvinceTerrain,
  Resources,
  TradeableResourceKey,
} from './types';

export {
  AA_RELOAD_SEC,
  ALL_FACTION_IDS,
  ARENA_LIST,
  BUILDING_DEFS,
  COUNTRY_LIST,
  DEFAULT_ARENA_ID,
  DEFAULT_PLAYER_FACTION,
  DOCTRINE_CONFIG,
  DOCTRINE_LIST,
  FACTION_DEFS,
  HEALING_RATES_PER_DAY,
  INITIAL_RELATIONS,
  INSURGENCY_MORALE_THRESHOLD,
  LOADOUT_DEFS,
  MARKET_BASE_PRICES,
  MARKET_LOT_SIZE,
  MARKET_SPREAD,
  MAX_RESEARCH_SLOTS,
  MISSILE_DEFS,
  NEUTRAL_FACTION_DEF,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  RESOURCE_KEYS,
  RESOURCE_META,
  RIVER_CROSSING_MODIFIER,
  SECONDS_PER_GAME_HOUR,
  SPY_MISSION_DEFS,
  TEAM_UP_DURATION_SEC,
  TECH_BRANCHES,
  TECH_MAP,
  TECH_NODES,
  TERRAIN_MODIFIERS,
  TRADEABLE_RESOURCES,
  UNIT_DEFS,
  UNIT_LIST,
  WAR_CRIME_MORALE_PENALTY,
  createInitialMarket,
  createMulberry32,
  emptyResources,
  getDoctrineEarlyTechIds,
  getEffectiveTechUnlockDay,
  getFactionDef,
  getNationTechLevel,
  getTechLevelCost,
  getTechLevelSec,
  getTechMaxLevel,
  isPlayableFaction,
  stepSeededRng,
};

export interface GeoBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface GeoCountryOutline {
  id: string;
  iso3: string;
  rings: Array<Array<[number, number]>>;
}

export interface GeoContextOutline {
  iso3: string;
  rings: Array<Array<[number, number]>>;
}

export interface GeoRiverFeature {
  name: string;
  rank: number;
  lines: Array<Array<[number, number]>>;
}

export interface GeoLakeFeature {
  name: string;
  rings: Array<Array<[number, number]>>;
}

export interface GeoLandformFeature {
  name: string;
  kind: 'mountain' | 'desert' | 'plateau' | 'forest';
  rings: Array<Array<[number, number]>>;
}

export interface SouthAsiaGeoData {
  source: string;
  bounds: GeoBounds;
  countries: GeoCountryOutline[];
  context: GeoContextOutline[];
  provinces: Record<string, Array<Array<[number, number]>>>;
  rivers?: GeoRiverFeature[];
  lakes?: GeoLakeFeature[];
  landforms?: GeoLandformFeature[];
}

export const GEO_DATA = southAsiaGeoRaw as unknown as SouthAsiaGeoData;
export const MAP_BOUNDS: GeoBounds = GEO_DATA.bounds;

const ISO3_TO_FACTION_ID: Record<string, string> = Object.fromEntries(
  COUNTRY_LIST.filter((c) => c.iso3).map((c) => [c.iso3 as string, c.id])
);

const BASE_COUNTRY_IDS = new Set(GEO_DATA.countries.map((c) => c.id));
const CONTEXT_RINGS_BY_FACTION: Record<string, Array<Array<[number, number]>>> = {};
for (const ctx of GEO_DATA.context) {
  const fid = ISO3_TO_FACTION_ID[ctx.iso3];
  if (fid && !BASE_COUNTRY_IDS.has(fid)) {
    CONTEXT_RINGS_BY_FACTION[fid] = ctx.rings;
  }
}

export const ALL_COUNTRY_OUTLINES: GeoCountryOutline[] = [
  ...GEO_DATA.countries,
  ...Object.entries(CONTEXT_RINGS_BY_FACTION).map(([id, rings]) => {
    const iso3 = COUNTRY_LIST.find((c) => c.id === id)?.iso3 ?? id.toUpperCase();
    return { id, iso3, rings };
  }),
];

export const CONTEXT_ONLY_OUTLINES: GeoContextOutline[] = GEO_DATA.context.filter((ctx) => {
  const fid = ISO3_TO_FACTION_ID[ctx.iso3];
  return !fid || (!BASE_COUNTRY_IDS.has(fid) && !CONTEXT_RINGS_BY_FACTION[fid]);
});

export const BUILDING_LIST: BuildingType[] = [
  'industry',
  'local_industry',
  'recruiting',
  'army_base',
  'airbase',
  'navalbase',
  'hospital',
  'fort',
  'antiair',
  'silo',
];

function geoPoly(id: string): Pick<ProvinceDef, 'polygon' | 'polygons'> {
  const rings = GEO_DATA.provinces[id] ?? [];
  return {
    polygon: rings[0] ?? [],
    polygons: rings,
  };
}

// Pure-TS Sutherland-Hodgman half-plane clipper for exact Voronoi sub-polygons inside Natural Earth rings
function clipRingToHalfPlane(
  ring: Array<[number, number]>,
  midLat: number,
  midLng: number,
  nx: number,
  ny: number
): Array<[number, number]> {
  if (ring.length < 3) return [];
  const inside = (p: [number, number]) => (p[1] - midLng) * nx + (p[0] - midLat) * ny <= 0;
  const intersect = (a: [number, number], b: [number, number]): [number, number] => {
    const da = (a[1] - midLng) * nx + (a[0] - midLat) * ny;
    const db = (b[1] - midLng) * nx + (b[0] - midLat) * ny;
    const t = Math.abs(db - da) < 1e-12 ? 0.5 : da / (da - db);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  const out: Array<[number, number]> = [];
  for (let i = 0; i < ring.length; i++) {
    const cur = ring[i];
    const nxt = ring[(i + 1) % ring.length];
    const curIn = inside(cur);
    const nxtIn = inside(nxt);
    if (curIn && nxtIn) {
      out.push(nxt);
    } else if (curIn && !nxtIn) {
      out.push(intersect(cur, nxt));
    } else if (!curIn && nxtIn) {
      out.push(intersect(cur, nxt));
      out.push(nxt);
    }
  }
  return out.length >= 3 ? out : [];
}

function ringBBoxCenter(ring: Array<[number, number]>): [number, number] {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of ring) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return [(minLat + maxLat) / 2, (minLng + maxLng) / 2];
}

function pointInRing(lat: number, lng: number, ring: Array<[number, number]>): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][0];
    const xi = ring[i][1];
    const yj = ring[j][0];
    const xj = ring[j][1];
    const cross =
      (yi > lat) !== (yj > lat) &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (cross) hit = !hit;
  }
  return hit;
}

function attachPromotedCountryPolygons(defs: ProvinceDef[]): void {
  const byOwner = new Map<string, ProvinceDef[]>();
  for (const d of defs) {
    if (d.isSea || !CONTEXT_RINGS_BY_FACTION[d.initialOwner]) continue;
    const arr = byOwner.get(d.initialOwner) ?? [];
    arr.push(d);
    byOwner.set(d.initialOwner, arr);
  }

  for (const [owner, provs] of byOwner.entries()) {
    const rings = CONTEXT_RINGS_BY_FACTION[owner];
    if (!rings || rings.length === 0) continue;
    if (provs.length === 1) {
      provs[0].polygons = rings;
      provs[0].polygon = rings[0] ?? [];
      continue;
    }

    const assigned = new Map<string, Array<Array<[number, number]>>>();
    for (const p of provs) assigned.set(p.id, []);

    for (const ring of rings) {
      const members = provs.filter((p) => pointInRing(p.lat, p.lng, ring));
      if (members.length === 0) {
        // Assign disjoint minor island ring to closest province center
        const [clat, clng] = ringBBoxCenter(ring);
        let best = provs[0];
        let bestD = Infinity;
        for (const p of provs) {
          const d = (p.lat - clat) ** 2 + (p.lng - clng) ** 2;
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
        assigned.get(best.id)!.push(ring);
      } else if (members.length === 1) {
        assigned.get(members[0].id)!.push(ring);
      } else {
        // Voronoi-clip the shared ring between all member provinces in that ring
        for (const site of members) {
          let cell: Array<[number, number]> = ring;
          for (const other of members) {
            if (other.id === site.id) continue;
            const midLat = (site.lat + other.lat) / 2;
            const midLng = (site.lng + other.lng) / 2;
            const nx = other.lng - site.lng;
            const ny = other.lat - site.lat;
            cell = clipRingToHalfPlane(cell, midLat, midLng, nx, ny);
            if (cell.length < 3) break;
          }
          if (cell.length >= 3) {
            assigned.get(site.id)!.push(cell);
          }
        }
      }
    }

    for (const p of provs) {
      const list = assigned.get(p.id) ?? [];
      p.polygons = list.length > 0 ? list : rings;
      p.polygon = p.polygons[0] ?? [];
    }
  }
}

function normalizeBidirectionalLinks(defs: ProvinceDef[]): void {
  const byId = new Map<string, ProvinceDef>(defs.map((d) => [d.id, d]));
  for (const d of defs) {
    d.neighbors = Array.from(new Set(d.neighbors.filter((id) => id !== d.id && byId.has(id))));
    if (d.seaNeighbors) {
      d.seaNeighbors = Array.from(new Set(d.seaNeighbors.filter((id) => id !== d.id && byId.has(id))));
    }
  }
  for (const d of defs) {
    for (const nid of d.neighbors) {
      const target = byId.get(nid)!;
      if (!target.neighbors.includes(d.id)) target.neighbors.push(d.id);
    }
    for (const sid of d.seaNeighbors ?? []) {
      const target = byId.get(sid)!;
      if (!target.seaNeighbors) target.seaNeighbors = [];
      if (!target.seaNeighbors.includes(d.id)) target.seaNeighbors.push(d.id);
    }
  }
}

interface RawProvinceInput {
  id: string;
  name: string;
  countryLabel: string;
  lat: number;
  lng: number;
  isSea: boolean;
  isCapital?: boolean;
  isCoastal?: boolean;
  vpValue: number;
  initialOwner: string;
  specialty?: TradeableResourceKey;
  legacyIncome: {
    funds?: number;
    supplies?: number;
    fuel?: number;
    manpower?: number;
    rare?: number;
    components?: number;
    electronics?: number;
  };
  neighbors: string[];
  seaNeighbors?: string[];
  polygon?: Array<[number, number]>;
  polygons?: Array<Array<[number, number]>>;
}

const SPECIALTY_BY_ID: Record<string, TradeableResourceKey> = {
  ind_ladakh: 'rare',
  ind_jk: 'supplies',
  ind_delhi: 'electronics',
  ind_rajasthan: 'fuel',
  ind_gujarat: 'fuel',
  ind_up: 'supplies',
  ind_mp: 'components',
  ind_west: 'components',
  ind_east: 'supplies',
  ind_northeast: 'rare',
  ind_odisha: 'components',
  ind_south: 'electronics',
  ind_deep_south: 'components',
  ind_andaman: 'fuel',
  pak_islamabad: 'components',
  pak_kp: 'supplies',
  pak_sindh: 'fuel',
  pak_balochistan: 'rare',
  chn_xinjiang: 'fuel',
  chn_tibet: 'rare',
  chn_qinghai: 'rare',
  chn_sichuan: 'components',
  chn_yunnan: 'supplies',
  chn_beijing: 'electronics',
  chn_northeast: 'components',
  chn_central: 'supplies',
  chn_east: 'electronics',
  chn_south: 'components',
  afg_kabul: 'supplies',
  afg_herat: 'supplies',
  afg_kandahar: 'rare',
  mmr_kachin: 'rare',
  mmr_naypyidaw: 'supplies',
  mmr_yangon: 'fuel',
  bgd_dhaka: 'supplies',
  bgd_chittagong: 'fuel',
  npl_west: 'supplies',
  npl_kathmandu: 'rare',
  btn_thimphu: 'rare',
  lka_colombo: 'electronics',
  mdv_male: 'fuel',
  // Newly promoted 22 nations
  rus_omsk: 'fuel',
  rus_novosibirsk: 'components',
  rus_irkutsk: 'rare',
  rus_chita: 'supplies',
  rus_vladivostok: 'electronics',
  kaz_aktobe: 'fuel',
  kaz_astana: 'rare',
  kaz_almaty: 'supplies',
  mng_khovd: 'rare',
  mng_ulaanbaatar: 'components',
  uzb_tashkent: 'supplies',
  tkm_ashgabat: 'fuel',
  kgz_bishkek: 'rare',
  tjk_dushanbe: 'rare',
  irn_mashhad: 'components',
  irn_bandar: 'fuel',
  omn_muscat: 'fuel',
  are_fujairah: 'electronics',
  prk_pyongyang: 'components',
  kor_seoul: 'electronics',
  jpn_fukuoka: 'components',
  jpn_osaka: 'electronics',
  jpn_tokyo: 'electronics',
  twn_taipei: 'electronics',
  lao_vientiane: 'supplies',
  vnm_hanoi: 'supplies',
  vnm_hcmc: 'electronics',
  tha_chiangmai: 'supplies',
  tha_bangkok: 'components',
  khm_phnompenh: 'supplies',
  mys_kl: 'electronics',
  mys_sarawak: 'fuel',
  brn_bsb: 'fuel',
  phl_manila: 'components',
  phl_davao: 'supplies',
  idn_medan: 'fuel',
  idn_kalimantan: 'rare',
  idn_sulawesi: 'supplies',
  idn_papua: 'rare',
};

const TERRAIN_BY_ID: Record<string, ProvinceTerrain> = {
  ind_ladakh: 'mountain',
  ind_jk: 'mountain',
  ind_delhi: 'urban',
  ind_rajasthan: 'desert',
  ind_gujarat: 'plains',
  ind_up: 'plains',
  ind_mp: 'forest',
  ind_west: 'urban',
  ind_east: 'urban',
  ind_northeast: 'forest',
  ind_odisha: 'forest',
  ind_south: 'plains',
  ind_deep_south: 'forest',
  ind_andaman: 'forest',
  pak_islamabad: 'urban',
  pak_kp: 'mountain',
  pak_sindh: 'desert',
  pak_balochistan: 'desert',
  chn_xinjiang: 'desert',
  chn_tibet: 'mountain',
  chn_qinghai: 'mountain',
  chn_sichuan: 'mountain',
  chn_yunnan: 'forest',
  chn_beijing: 'urban',
  chn_northeast: 'plains',
  chn_central: 'plains',
  chn_east: 'urban',
  chn_south: 'forest',
  afg_kabul: 'mountain',
  afg_herat: 'desert',
  afg_kandahar: 'desert',
  mmr_kachin: 'mountain',
  mmr_naypyidaw: 'forest',
  mmr_yangon: 'urban',
  bgd_dhaka: 'urban',
  bgd_chittagong: 'forest',
  npl_west: 'mountain',
  npl_kathmandu: 'mountain',
  btn_thimphu: 'mountain',
  lka_colombo: 'forest',
  mdv_male: 'plains',
};

// Symmetric major river crossings across the theater (Indus, Ganga, Brahmaputra, Irrawaddy, Yangtze)
const RIVER_CROSSINGS_BY_ID: Record<string, string[]> = {
  ind_delhi: ['pak_islamabad', 'ind_up'],
  pak_islamabad: ['ind_delhi', 'pak_kp', 'pak_sindh'],
  pak_kp: ['pak_islamabad'],
  pak_sindh: ['pak_islamabad'],
  ind_up: ['ind_delhi', 'ind_east'],
  ind_east: ['ind_up', 'bgd_dhaka'],
  bgd_dhaka: ['ind_east', 'ind_northeast', 'bgd_chittagong'],
  bgd_chittagong: ['bgd_dhaka'],
  ind_northeast: ['bgd_dhaka', 'chn_tibet'],
  chn_tibet: ['ind_northeast', 'chn_sichuan'],
  chn_sichuan: ['chn_tibet', 'chn_central'],
  chn_central: ['chn_sichuan', 'chn_east'],
  chn_east: ['chn_central'],
  mmr_kachin: ['mmr_naypyidaw'],
  mmr_naypyidaw: ['mmr_kachin', 'mmr_yangon'],
  mmr_yangon: ['mmr_naypyidaw'],
};

function buildProvince(raw: RawProvinceInput): ProvinceDef {
  if (raw.isSea) {
    return {
      id: raw.id,
      name: raw.name,
      countryLabel: raw.countryLabel,
      lat: raw.lat,
      lng: raw.lng,
      isSea: true,
      vpValue: 0,
      initialOwner: raw.initialOwner,
      baseIncome: {},
      neighbors: raw.neighbors,
      seaNeighbors: raw.seaNeighbors,
      polygon: raw.polygon ?? [],
    };
  }

  const spec = SPECIALTY_BY_ID[raw.id] ?? 'supplies';
  const f = raw.legacyIncome.funds ?? 14;
  const sup = (raw.legacyIncome.supplies ?? 10) + (spec === 'supplies' ? 8 : 0);
  const cmp = Math.round(f * 0.65) + (spec === 'components' ? 8 : 0);
  const fuel = (raw.legacyIncome.fuel ?? 8) + (spec === 'fuel' ? 8 : 0);
  const elec = Math.round(f * 0.55 + (raw.isCapital ? 6 : 0)) + (spec === 'electronics' ? 9 : 0);
  const rare = (raw.legacyIncome.rare ?? 6) + (spec === 'rare' ? 8 : 0);
  const man = raw.legacyIncome.manpower ?? 10;
  const mon = Math.round(f * 2.4);

  const baseIncome: Partial<Resources> = {
    supplies: sup,
    components: cmp,
    fuel,
    electronics: elec,
    rare,
    manpower: man,
    money: mon,
  };

  return {
    id: raw.id,
    name: raw.name,
    countryLabel: raw.countryLabel,
    lat: raw.lat,
    lng: raw.lng,
    isSea: false,
    isCapital: raw.isCapital,
    isCoastal: raw.isCoastal,
    terrain: TERRAIN_BY_ID[raw.id] ?? 'plains',
    riverCrossings: RIVER_CROSSINGS_BY_ID[raw.id] ?? [],
    vpValue: raw.vpValue,
    population: Math.max(3, Math.round(raw.vpValue * 0.45 + man * 0.1)),
    resourceSpecialty: spec,
    initialOwner: raw.initialOwner,
    baseIncome,
    neighbors: raw.neighbors,
    seaNeighbors: raw.seaNeighbors,
    ...geoPoly(raw.id),
  };
}

// 41 real provinces built strictly from Natural Earth 10m Admin-1 clipped to India-POV Admin-0
// + 6 strategic Indo-Pacific sea zones.
export const PROVINCE_DEFS: ProvinceDef[] = [
  // === INDIA (14 provinces, India point-of-view) ===
  buildProvince({
    id: 'ind_ladakh',
    name: 'Leh',
    countryLabel: 'Ladakh, India',
    lat: 34.4,
    lng: 76.9,
    isSea: false,
    vpValue: 8,
    initialOwner: 'india',
    legacyIncome: { funds: 12, supplies: 8, fuel: 6, manpower: 8, rare: 12 },
    neighbors: ['ind_jk', 'ind_delhi', 'pak_kp', 'afg_kabul', 'chn_xinjiang', 'chn_tibet'],
  }),
  buildProvince({
    id: 'ind_jk',
    name: 'Srinagar',
    countryLabel: 'Jammu & Kashmir, India',
    lat: 33.7,
    lng: 74.9,
    isSea: false,
    vpValue: 8,
    initialOwner: 'india',
    legacyIncome: { funds: 14, supplies: 10, fuel: 6, manpower: 10, rare: 6 },
    neighbors: ['ind_ladakh', 'ind_delhi', 'pak_kp', 'pak_islamabad'],
  }),
  buildProvince({
    id: 'ind_delhi',
    name: 'New Delhi',
    countryLabel: 'North India',
    lat: 29.6,
    lng: 77.2,
    isSea: false,
    isCapital: true,
    vpValue: 18,
    initialOwner: 'india',
    legacyIncome: { funds: 30, supplies: 18, fuel: 12, manpower: 20, rare: 8 },
    neighbors: ['ind_ladakh', 'ind_jk', 'ind_rajasthan', 'ind_up', 'pak_islamabad', 'chn_tibet', 'npl_west'],
  }),
  buildProvince({
    id: 'ind_rajasthan',
    name: 'Jaipur',
    countryLabel: 'Rajasthan, India',
    lat: 26.6,
    lng: 73.8,
    isSea: false,
    vpValue: 8,
    initialOwner: 'india',
    legacyIncome: { funds: 16, supplies: 12, fuel: 10, manpower: 12, rare: 6 },
    neighbors: ['ind_delhi', 'ind_up', 'ind_mp', 'ind_gujarat', 'pak_islamabad', 'pak_sindh'],
  }),
  buildProvince({
    id: 'ind_gujarat',
    name: 'Ahmedabad',
    countryLabel: 'Gujarat, India',
    lat: 22.8,
    lng: 71.8,
    isSea: false,
    isCoastal: true,
    vpValue: 10,
    initialOwner: 'india',
    legacyIncome: { funds: 22, supplies: 12, fuel: 14, manpower: 12, rare: 6 },
    neighbors: ['ind_rajasthan', 'ind_mp', 'ind_west', 'pak_sindh'],
    seaNeighbors: ['sea_arabian'],
  }),
  buildProvince({
    id: 'ind_up',
    name: 'Lucknow',
    countryLabel: 'Uttar Pradesh, India',
    lat: 26.8,
    lng: 80.9,
    isSea: false,
    vpValue: 10,
    initialOwner: 'india',
    legacyIncome: { funds: 20, supplies: 16, fuel: 8, manpower: 22, rare: 4 },
    neighbors: ['ind_delhi', 'ind_rajasthan', 'ind_mp', 'ind_east', 'npl_west', 'npl_kathmandu'],
  }),
  buildProvince({
    id: 'ind_mp',
    name: 'Bhopal',
    countryLabel: 'Central India',
    lat: 23.1,
    lng: 79.4,
    isSea: false,
    vpValue: 8,
    initialOwner: 'india',
    legacyIncome: { funds: 16, supplies: 14, fuel: 8, manpower: 14, rare: 10 },
    neighbors: ['ind_rajasthan', 'ind_gujarat', 'ind_west', 'ind_up', 'ind_east', 'ind_odisha', 'ind_south'],
  }),
  buildProvince({
    id: 'ind_west',
    name: 'Mumbai',
    countryLabel: 'Maharashtra & Goa, India',
    lat: 19.1,
    lng: 75.7,
    isSea: false,
    isCoastal: true,
    vpValue: 12,
    initialOwner: 'india',
    legacyIncome: { funds: 28, supplies: 14, fuel: 12, manpower: 16, rare: 8 },
    neighbors: ['ind_gujarat', 'ind_mp', 'ind_south'],
    seaNeighbors: ['sea_arabian'],
  }),
  buildProvince({
    id: 'ind_east',
    name: 'Kolkata',
    countryLabel: 'East India',
    lat: 24.4,
    lng: 87.1,
    isSea: false,
    isCoastal: true,
    vpValue: 12,
    initialOwner: 'india',
    legacyIncome: { funds: 22, supplies: 16, fuel: 10, manpower: 18, rare: 8 },
    neighbors: ['ind_up', 'ind_mp', 'ind_odisha', 'ind_northeast', 'npl_kathmandu', 'btn_thimphu', 'bgd_dhaka', 'bgd_chittagong', 'chn_tibet'],
    seaNeighbors: ['sea_bengal'],
  }),
  buildProvince({
    id: 'ind_northeast',
    name: 'Guwahati',
    countryLabel: 'Northeast India',
    lat: 26.6,
    lng: 93.4,
    isSea: false,
    vpValue: 10,
    initialOwner: 'india',
    legacyIncome: { funds: 16, supplies: 12, fuel: 10, manpower: 12, rare: 10 },
    neighbors: ['ind_east', 'btn_thimphu', 'bgd_dhaka', 'bgd_chittagong', 'chn_tibet', 'mmr_kachin'],
  }),
  buildProvince({
    id: 'ind_odisha',
    name: 'Bhubaneswar',
    countryLabel: 'Odisha, India',
    lat: 20.3,
    lng: 84.5,
    isSea: false,
    isCoastal: true,
    vpValue: 7,
    initialOwner: 'india',
    legacyIncome: { funds: 14, supplies: 12, fuel: 6, manpower: 10, rare: 12 },
    neighbors: ['ind_mp', 'ind_east', 'ind_south'],
    seaNeighbors: ['sea_bengal'],
  }),
  buildProvince({
    id: 'ind_south',
    name: 'Bengaluru',
    countryLabel: 'Deccan & Andhra, India',
    lat: 15.8,
    lng: 78.6,
    isSea: false,
    isCoastal: true,
    vpValue: 12,
    initialOwner: 'india',
    legacyIncome: { funds: 26, supplies: 14, fuel: 8, manpower: 16, rare: 10 },
    neighbors: ['ind_west', 'ind_mp', 'ind_odisha', 'ind_deep_south'],
    seaNeighbors: ['sea_arabian', 'sea_bengal'],
  }),
  buildProvince({
    id: 'ind_deep_south',
    name: 'Chennai',
    countryLabel: 'Tamil Nadu & Kerala, India',
    lat: 11.4,
    lng: 78.0,
    isSea: false,
    isCoastal: true,
    vpValue: 10,
    initialOwner: 'india',
    legacyIncome: { funds: 22, supplies: 14, fuel: 10, manpower: 14, rare: 8 },
    neighbors: ['ind_south'],
    seaNeighbors: ['sea_arabian', 'sea_bengal', 'sea_indian_south'],
  }),
  buildProvince({
    id: 'ind_andaman',
    name: 'Port Blair',
    countryLabel: 'Andaman & Nicobar, India',
    lat: 12.0,
    lng: 92.8,
    isSea: false,
    isCoastal: true,
    vpValue: 5,
    initialOwner: 'india',
    legacyIncome: { funds: 10, supplies: 6, fuel: 8, manpower: 4, rare: 6 },
    neighbors: [],
    seaNeighbors: ['sea_bengal', 'sea_andaman', 'sea_indian_south'],
  }),

  // === PAKISTAN (4 provinces, India-POV border) ===
  buildProvince({
    id: 'pak_islamabad',
    name: 'Islamabad',
    countryLabel: 'Punjab & Capital, Pakistan',
    lat: 32.1,
    lng: 72.8,
    isSea: false,
    isCapital: true,
    vpValue: 16,
    initialOwner: 'pakistan',
    legacyIncome: { funds: 26, supplies: 16, fuel: 10, manpower: 18, rare: 6 },
    neighbors: ['ind_jk', 'ind_delhi', 'ind_rajasthan', 'pak_kp', 'pak_sindh', 'pak_balochistan'],
  }),
  buildProvince({
    id: 'pak_kp',
    name: 'Peshawar',
    countryLabel: 'Khyber Pakhtunkhwa, Pakistan',
    lat: 34.1,
    lng: 71.6,
    isSea: false,
    vpValue: 8,
    initialOwner: 'pakistan',
    legacyIncome: { funds: 14, supplies: 12, fuel: 8, manpower: 12, rare: 6 },
    neighbors: ['ind_ladakh', 'ind_jk', 'pak_islamabad', 'pak_balochistan', 'afg_kabul'],
  }),
  buildProvince({
    id: 'pak_sindh',
    name: 'Karachi',
    countryLabel: 'Sindh, Pakistan',
    lat: 25.1,
    lng: 68.5,
    isSea: false,
    isCoastal: true,
    vpValue: 10,
    initialOwner: 'pakistan',
    legacyIncome: { funds: 22, supplies: 12, fuel: 14, manpower: 12, rare: 6 },
    neighbors: ['ind_rajasthan', 'ind_gujarat', 'pak_islamabad', 'pak_balochistan'],
    seaNeighbors: ['sea_arabian'],
  }),
  buildProvince({
    id: 'pak_balochistan',
    name: 'Quetta',
    countryLabel: 'Balochistan, Pakistan',
    lat: 28.4,
    lng: 65.8,
    isSea: false,
    isCoastal: true,
    vpValue: 8,
    initialOwner: 'pakistan',
    legacyIncome: { funds: 14, supplies: 10, fuel: 12, manpower: 8, rare: 12 },
    neighbors: ['pak_islamabad', 'pak_kp', 'pak_sindh', 'afg_kandahar'],
    seaNeighbors: ['sea_arabian'],
  }),

  // === CHINA (10 provinces, India-POV border) ===
  buildProvince({
    id: 'chn_xinjiang',
    name: 'Urumqi',
    countryLabel: 'Xinjiang, China',
    lat: 42.1,
    lng: 85.4,
    isSea: false,
    vpValue: 9,
    initialOwner: 'china',
    legacyIncome: { funds: 16, supplies: 10, fuel: 16, manpower: 8, rare: 12 },
    neighbors: ['ind_ladakh', 'afg_kabul', 'chn_tibet', 'chn_qinghai'],
  }),
  buildProvince({
    id: 'chn_tibet',
    name: 'Lhasa',
    countryLabel: 'Tibet (Xizang), China',
    lat: 31.1,
    lng: 89.2,
    isSea: false,
    vpValue: 9,
    initialOwner: 'china',
    legacyIncome: { funds: 14, supplies: 8, fuel: 8, manpower: 6, rare: 14 },
    neighbors: ['ind_ladakh', 'ind_delhi', 'ind_east', 'ind_northeast', 'npl_west', 'npl_kathmandu', 'btn_thimphu', 'chn_xinjiang', 'chn_qinghai', 'chn_sichuan', 'chn_yunnan', 'mmr_kachin'],
  }),
  buildProvince({
    id: 'chn_qinghai',
    name: 'Xining',
    countryLabel: 'Qinghai & Gansu, China',
    lat: 36.2,
    lng: 100.3,
    isSea: false,
    vpValue: 8,
    initialOwner: 'china',
    legacyIncome: { funds: 16, supplies: 12, fuel: 10, manpower: 10, rare: 12 },
    neighbors: ['chn_xinjiang', 'chn_tibet', 'chn_sichuan', 'chn_beijing'],
  }),
  buildProvince({
    id: 'chn_sichuan',
    name: 'Chengdu',
    countryLabel: 'Sichuan & Chongqing, China',
    lat: 30.6,
    lng: 104.0,
    isSea: false,
    vpValue: 11,
    initialOwner: 'china',
    legacyIncome: { funds: 24, supplies: 16, fuel: 10, manpower: 16, rare: 10 },
    neighbors: ['chn_tibet', 'chn_qinghai', 'chn_beijing', 'chn_central', 'chn_yunnan'],
  }),
  buildProvince({
    id: 'chn_yunnan',
    name: 'Kunming',
    countryLabel: 'Yunnan & Guizhou, China',
    lat: 25.5,
    lng: 103.3,
    isSea: false,
    vpValue: 9,
    initialOwner: 'china',
    legacyIncome: { funds: 18, supplies: 14, fuel: 8, manpower: 12, rare: 10 },
    neighbors: ['chn_tibet', 'chn_sichuan', 'chn_central', 'chn_south', 'mmr_kachin'],
  }),
  buildProvince({
    id: 'chn_beijing',
    name: 'Beijing',
    countryLabel: 'North China',
    lat: 40.3,
    lng: 115.6,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 18,
    initialOwner: 'china',
    legacyIncome: { funds: 34, supplies: 18, fuel: 14, manpower: 20, rare: 10 },
    neighbors: ['chn_qinghai', 'chn_sichuan', 'chn_central', 'chn_east', 'chn_northeast'],
    seaNeighbors: ['sea_east_china'],
  }),
  buildProvince({
    id: 'chn_northeast',
    name: 'Shenyang',
    countryLabel: 'Northeast China',
    lat: 45.2,
    lng: 125.6,
    isSea: false,
    isCoastal: true,
    vpValue: 9,
    initialOwner: 'china',
    legacyIncome: { funds: 18, supplies: 14, fuel: 14, manpower: 12, rare: 8 },
    neighbors: ['chn_beijing'],
    seaNeighbors: ['sea_east_china'],
  }),
  buildProvince({
    id: 'chn_central',
    name: 'Wuhan',
    countryLabel: 'Central China',
    lat: 30.6,
    lng: 113.8,
    isSea: false,
    vpValue: 10,
    initialOwner: 'china',
    legacyIncome: { funds: 24, supplies: 18, fuel: 10, manpower: 18, rare: 8 },
    neighbors: ['chn_sichuan', 'chn_yunnan', 'chn_beijing', 'chn_east', 'chn_south'],
  }),
  buildProvince({
    id: 'chn_east',
    name: 'Shanghai',
    countryLabel: 'East China',
    lat: 31.2,
    lng: 120.2,
    isSea: false,
    isCoastal: true,
    vpValue: 14,
    initialOwner: 'china',
    legacyIncome: { funds: 34, supplies: 18, fuel: 12, manpower: 18, rare: 12 },
    neighbors: ['chn_beijing', 'chn_central', 'chn_south'],
    seaNeighbors: ['sea_east_china', 'sea_south_china'],
  }),
  buildProvince({
    id: 'chn_south',
    name: 'Guangzhou',
    countryLabel: 'South China',
    lat: 23.2,
    lng: 112.4,
    isSea: false,
    isCoastal: true,
    vpValue: 12,
    initialOwner: 'china',
    legacyIncome: { funds: 30, supplies: 16, fuel: 12, manpower: 16, rare: 10 },
    neighbors: ['chn_yunnan', 'chn_central', 'chn_east'],
    seaNeighbors: ['sea_south_china', 'sea_andaman'],
  }),

  // === AFGHANISTAN (3 provinces) ===
  buildProvince({
    id: 'afg_kabul',
    name: 'Kabul',
    countryLabel: 'Eastern Afghanistan',
    lat: 34.8,
    lng: 69.2,
    isSea: false,
    isCapital: true,
    vpValue: 14,
    initialOwner: 'afghanistan',
    legacyIncome: { funds: 20, supplies: 14, fuel: 10, manpower: 14, rare: 10 },
    neighbors: ['ind_ladakh', 'pak_kp', 'chn_xinjiang', 'afg_herat', 'afg_kandahar'],
  }),
  buildProvince({
    id: 'afg_herat',
    name: 'Herat',
    countryLabel: 'Western Afghanistan',
    lat: 34.4,
    lng: 63.4,
    isSea: false,
    vpValue: 6,
    initialOwner: 'afghanistan',
    legacyIncome: { funds: 12, supplies: 10, fuel: 8, manpower: 10, rare: 8 },
    neighbors: ['afg_kabul', 'afg_kandahar'],
  }),
  buildProvince({
    id: 'afg_kandahar',
    name: 'Kandahar',
    countryLabel: 'Southern Afghanistan',
    lat: 31.8,
    lng: 65.5,
    isSea: false,
    vpValue: 7,
    initialOwner: 'afghanistan',
    legacyIncome: { funds: 12, supplies: 10, fuel: 8, manpower: 10, rare: 10 },
    neighbors: ['afg_kabul', 'afg_herat', 'pak_balochistan'],
  }),

  // === MYANMAR (3 provinces) ===
  buildProvince({
    id: 'mmr_kachin',
    name: 'Myitkyina',
    countryLabel: 'Northern Myanmar',
    lat: 23.4,
    lng: 96.8,
    isSea: false,
    vpValue: 7,
    initialOwner: 'myanmar',
    legacyIncome: { funds: 14, supplies: 12, fuel: 8, manpower: 10, rare: 12 },
    neighbors: ['ind_northeast', 'chn_tibet', 'chn_yunnan', 'mmr_naypyidaw'],
  }),
  buildProvince({
    id: 'mmr_naypyidaw',
    name: 'Naypyidaw',
    countryLabel: 'Central Myanmar',
    lat: 19.8,
    lng: 95.3,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 14,
    initialOwner: 'myanmar',
    legacyIncome: { funds: 22, supplies: 16, fuel: 10, manpower: 14, rare: 8 },
    neighbors: ['mmr_kachin', 'mmr_yangon', 'bgd_chittagong'],
    seaNeighbors: ['sea_bengal'],
  }),
  buildProvince({
    id: 'mmr_yangon',
    name: 'Yangon',
    countryLabel: 'Lower Myanmar',
    lat: 16.7,
    lng: 96.1,
    isSea: false,
    isCoastal: true,
    vpValue: 8,
    initialOwner: 'myanmar',
    legacyIncome: { funds: 18, supplies: 14, fuel: 10, manpower: 12, rare: 6 },
    neighbors: ['mmr_naypyidaw'],
    seaNeighbors: ['sea_bengal', 'sea_andaman'],
  }),

  // === BANGLADESH (2 provinces) ===
  buildProvince({
    id: 'bgd_dhaka',
    name: 'Dhaka',
    countryLabel: 'Northern Bangladesh',
    lat: 24.4,
    lng: 89.8,
    isSea: false,
    isCapital: true,
    vpValue: 14,
    initialOwner: 'bangladesh',
    legacyIncome: { funds: 24, supplies: 16, fuel: 10, manpower: 20, rare: 6 },
    neighbors: ['ind_east', 'ind_northeast', 'bgd_chittagong'],
  }),
  buildProvince({
    id: 'bgd_chittagong',
    name: 'Chittagong',
    countryLabel: 'Southern Bangladesh',
    lat: 22.5,
    lng: 90.8,
    isSea: false,
    isCoastal: true,
    vpValue: 8,
    initialOwner: 'bangladesh',
    legacyIncome: { funds: 18, supplies: 14, fuel: 10, manpower: 14, rare: 6 },
    neighbors: ['ind_east', 'ind_northeast', 'bgd_dhaka', 'mmr_naypyidaw'],
    seaNeighbors: ['sea_bengal'],
  }),

  // === NEPAL (2 provinces) ===
  buildProvince({
    id: 'npl_west',
    name: 'Pokhara',
    countryLabel: 'Western Nepal',
    lat: 28.8,
    lng: 82.5,
    isSea: false,
    vpValue: 6,
    initialOwner: 'nepal',
    legacyIncome: { funds: 12, supplies: 10, fuel: 6, manpower: 10, rare: 8 },
    neighbors: ['ind_delhi', 'ind_up', 'chn_tibet', 'npl_kathmandu'],
  }),
  buildProvince({
    id: 'npl_kathmandu',
    name: 'Kathmandu',
    countryLabel: 'Eastern Nepal',
    lat: 27.6,
    lng: 85.7,
    isSea: false,
    isCapital: true,
    vpValue: 14,
    initialOwner: 'nepal',
    legacyIncome: { funds: 20, supplies: 14, fuel: 8, manpower: 14, rare: 8 },
    neighbors: ['ind_up', 'ind_east', 'chn_tibet', 'npl_west'],
  }),

  // === BHUTAN (1 province) ===
  buildProvince({
    id: 'btn_thimphu',
    name: 'Thimphu',
    countryLabel: 'Bhutan',
    lat: 27.4,
    lng: 90.4,
    isSea: false,
    isCapital: true,
    vpValue: 12,
    initialOwner: 'bhutan',
    legacyIncome: { funds: 18, supplies: 12, fuel: 8, manpower: 8, rare: 12 },
    neighbors: ['ind_east', 'ind_northeast', 'chn_tibet'],
  }),

  // === SRI LANKA (1 province) ===
  buildProvince({
    id: 'lka_colombo',
    name: 'Colombo',
    countryLabel: 'Sri Lanka',
    lat: 7.9,
    lng: 80.7,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 14,
    initialOwner: 'sri_lanka',
    legacyIncome: { funds: 24, supplies: 14, fuel: 12, manpower: 12, rare: 10 },
    neighbors: [],
    seaNeighbors: ['sea_arabian', 'sea_bengal', 'sea_indian_south'],
  }),

  // === MALDIVES (1 province) ===
  buildProvince({
    id: 'mdv_male',
    name: 'Malé',
    countryLabel: 'Maldives',
    lat: 4.2,
    lng: 73.5,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 10,
    initialOwner: 'maldives',
    legacyIncome: { funds: 20, supplies: 10, fuel: 12, manpower: 6, rare: 10 },
    neighbors: [],
    seaNeighbors: ['sea_arabian', 'sea_indian_south'],
  }),

  // === STRATEGIC SEA ZONES ===
  buildProvince({
    id: 'sea_arabian',
    name: 'Arabian Sea',
    countryLabel: 'Sea Zone',
    lat: 15.5,
    lng: 66.5,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['ind_gujarat', 'ind_west', 'ind_south', 'ind_deep_south', 'pak_sindh', 'pak_balochistan', 'mdv_male', 'lka_colombo', 'sea_indian_south'],
  }),
  buildProvince({
    id: 'sea_bengal',
    name: 'Bay of Bengal',
    countryLabel: 'Sea Zone',
    lat: 14.5,
    lng: 87.5,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['ind_east', 'ind_odisha', 'ind_south', 'ind_deep_south', 'ind_andaman', 'bgd_chittagong', 'mmr_naypyidaw', 'mmr_yangon', 'lka_colombo', 'sea_indian_south', 'sea_andaman'],
  }),
  buildProvince({
    id: 'sea_indian_south',
    name: 'Indian Ocean',
    countryLabel: 'Sea Zone',
    lat: 2.0,
    lng: 81.5,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_arabian', 'sea_bengal', 'sea_andaman', 'mdv_male', 'lka_colombo', 'ind_deep_south', 'ind_andaman'],
  }),
  buildProvince({
    id: 'sea_andaman',
    name: 'Andaman Sea',
    countryLabel: 'Sea Zone',
    lat: 10.5,
    lng: 96.5,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_bengal', 'sea_indian_south', 'sea_south_china', 'ind_andaman', 'mmr_yangon', 'chn_south'],
  }),
  buildProvince({
    id: 'sea_south_china',
    name: 'South China Sea',
    countryLabel: 'Sea Zone',
    lat: 16.5,
    lng: 114.5,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_andaman', 'sea_east_china', 'chn_south', 'chn_east'],
  }),
  buildProvince({
    id: 'sea_east_china',
    name: 'East China Sea',
    countryLabel: 'Sea Zone',
    lat: 30.0,
    lng: 127.0,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_south_china', 'sea_yellow', 'sea_philippine', 'sea_japan', 'chn_east', 'chn_beijing', 'chn_northeast', 'twn_taipei', 'kor_seoul', 'jpn_fukuoka'],
  }),

  // === NEW 22 PROMOTED COUNTRIES (39 real Natural Earth land provinces) ===
  // RUSSIA (5 provinces — Siberian corridor & Pacific Fleet)
  buildProvince({
    id: 'rus_omsk',
    name: 'Omsk',
    countryLabel: 'Western Siberia, Russia',
    lat: 54.9,
    lng: 73.4,
    isSea: false,
    vpValue: 8,
    initialOwner: 'russia',
    legacyIncome: { funds: 18, supplies: 12, fuel: 16, manpower: 10, rare: 8 },
    neighbors: ['rus_novosibirsk', 'kaz_astana', 'kaz_aktobe'],
  }),
  buildProvince({
    id: 'rus_novosibirsk',
    name: 'Novosibirsk',
    countryLabel: 'Central Siberia, Russia',
    lat: 53.5,
    lng: 87.5,
    isSea: false,
    isCapital: true,
    vpValue: 16,
    initialOwner: 'russia',
    legacyIncome: { funds: 28, supplies: 16, fuel: 14, manpower: 16, rare: 12 },
    neighbors: ['rus_omsk', 'rus_irkutsk', 'kaz_astana', 'kaz_almaty', 'chn_xinjiang', 'mng_khovd'],
  }),
  buildProvince({
    id: 'rus_irkutsk',
    name: 'Irkutsk',
    countryLabel: 'Baikal, Russia',
    lat: 52.3,
    lng: 104.3,
    isSea: false,
    vpValue: 9,
    initialOwner: 'russia',
    legacyIncome: { funds: 18, supplies: 12, fuel: 12, manpower: 10, rare: 14 },
    neighbors: ['rus_novosibirsk', 'rus_chita', 'mng_khovd', 'mng_ulaanbaatar'],
  }),
  buildProvince({
    id: 'rus_chita',
    name: 'Chita',
    countryLabel: 'Transbaikal, Russia',
    lat: 51.8,
    lng: 116.5,
    isSea: false,
    vpValue: 8,
    initialOwner: 'russia',
    legacyIncome: { funds: 16, supplies: 12, fuel: 10, manpower: 10, rare: 12 },
    neighbors: ['rus_irkutsk', 'rus_vladivostok', 'mng_ulaanbaatar', 'chn_northeast'],
  }),
  buildProvince({
    id: 'rus_vladivostok',
    name: 'Vladivostok',
    countryLabel: 'Far East, Russia',
    lat: 46.0,
    lng: 134.5,
    isSea: false,
    isCoastal: true,
    vpValue: 11,
    initialOwner: 'russia',
    legacyIncome: { funds: 22, supplies: 14, fuel: 12, manpower: 12, rare: 8 },
    neighbors: ['rus_chita', 'chn_northeast', 'prk_pyongyang'],
    seaNeighbors: ['sea_japan'],
  }),

  // KAZAKHSTAN (3 provinces)
  buildProvince({
    id: 'kaz_aktobe',
    name: 'Aktobe',
    countryLabel: 'Western Kazakhstan',
    lat: 48.8,
    lng: 60.5,
    isSea: false,
    vpValue: 7,
    initialOwner: 'kazakhstan',
    legacyIncome: { funds: 14, supplies: 10, fuel: 16, manpower: 8, rare: 10 },
    neighbors: ['kaz_astana', 'rus_omsk', 'uzb_tashkent', 'tkm_ashgabat'],
  }),
  buildProvince({
    id: 'kaz_astana',
    name: 'Astana',
    countryLabel: 'Northern Kazakhstan',
    lat: 51.2,
    lng: 71.4,
    isSea: false,
    isCapital: true,
    vpValue: 14,
    initialOwner: 'kazakhstan',
    legacyIncome: { funds: 24, supplies: 14, fuel: 14, manpower: 12, rare: 12 },
    neighbors: ['kaz_aktobe', 'kaz_almaty', 'rus_omsk', 'rus_novosibirsk', 'uzb_tashkent'],
  }),
  buildProvince({
    id: 'kaz_almaty',
    name: 'Almaty',
    countryLabel: 'Eastern Kazakhstan',
    lat: 44.2,
    lng: 77.8,
    isSea: false,
    vpValue: 9,
    initialOwner: 'kazakhstan',
    legacyIncome: { funds: 18, supplies: 14, fuel: 10, manpower: 12, rare: 10 },
    neighbors: ['kaz_astana', 'rus_novosibirsk', 'chn_xinjiang', 'kgz_bishkek', 'uzb_tashkent'],
  }),

  // MONGOLIA (2 provinces)
  buildProvince({
    id: 'mng_khovd',
    name: 'Khovd',
    countryLabel: 'Western Mongolia',
    lat: 47.2,
    lng: 93.5,
    isSea: false,
    vpValue: 6,
    initialOwner: 'mongolia',
    legacyIncome: { funds: 12, supplies: 10, fuel: 8, manpower: 8, rare: 12 },
    neighbors: ['mng_ulaanbaatar', 'rus_novosibirsk', 'rus_irkutsk', 'chn_xinjiang', 'chn_qinghai'],
  }),
  buildProvince({
    id: 'mng_ulaanbaatar',
    name: 'Ulaanbaatar',
    countryLabel: 'Central Mongolia',
    lat: 47.9,
    lng: 106.9,
    isSea: false,
    isCapital: true,
    vpValue: 13,
    initialOwner: 'mongolia',
    legacyIncome: { funds: 20, supplies: 12, fuel: 10, manpower: 10, rare: 12 },
    neighbors: ['mng_khovd', 'rus_irkutsk', 'rus_chita', 'chn_beijing', 'chn_northeast'],
  }),

  // CENTRAL ASIA (UZB, TKM, KGZ, TJK)
  buildProvince({
    id: 'uzb_tashkent',
    name: 'Tashkent',
    countryLabel: 'Uzbekistan',
    lat: 41.2,
    lng: 65.5,
    isSea: false,
    isCapital: true,
    vpValue: 13,
    initialOwner: 'uzbekistan',
    legacyIncome: { funds: 20, supplies: 14, fuel: 12, manpower: 14, rare: 10 },
    neighbors: ['kaz_aktobe', 'kaz_astana', 'kaz_almaty', 'tkm_ashgabat', 'kgz_bishkek', 'tjk_dushanbe', 'afg_kabul'],
  }),
  buildProvince({
    id: 'tkm_ashgabat',
    name: 'Ashgabat',
    countryLabel: 'Turkmenistan',
    lat: 38.9,
    lng: 60.2,
    isSea: false,
    isCapital: true,
    vpValue: 12,
    initialOwner: 'turkmenistan',
    legacyIncome: { funds: 18, supplies: 12, fuel: 18, manpower: 10, rare: 8 },
    neighbors: ['kaz_aktobe', 'uzb_tashkent', 'afg_herat', 'irn_mashhad'],
  }),
  buildProvince({
    id: 'kgz_bishkek',
    name: 'Bishkek',
    countryLabel: 'Kyrgyzstan',
    lat: 41.5,
    lng: 74.5,
    isSea: false,
    isCapital: true,
    vpValue: 10,
    initialOwner: 'kyrgyzstan',
    legacyIncome: { funds: 16, supplies: 10, fuel: 8, manpower: 10, rare: 12 },
    neighbors: ['kaz_almaty', 'uzb_tashkent', 'tjk_dushanbe', 'chn_xinjiang'],
  }),
  buildProvince({
    id: 'tjk_dushanbe',
    name: 'Dushanbe',
    countryLabel: 'Tajikistan',
    lat: 38.8,
    lng: 70.5,
    isSea: false,
    isCapital: true,
    vpValue: 10,
    initialOwner: 'tajikistan',
    legacyIncome: { funds: 16, supplies: 10, fuel: 8, manpower: 10, rare: 12 },
    neighbors: ['uzb_tashkent', 'kgz_bishkek', 'chn_xinjiang', 'afg_kabul'],
  }),

  // PERSIAN GULF (IRN, OMN, ARE)
  buildProvince({
    id: 'irn_mashhad',
    name: 'Mashhad',
    countryLabel: 'Khorasan, Iran',
    lat: 34.8,
    lng: 59.4,
    isSea: false,
    isCapital: true,
    vpValue: 14,
    initialOwner: 'iran',
    legacyIncome: { funds: 24, supplies: 14, fuel: 14, manpower: 14, rare: 10 },
    neighbors: ['irn_bandar', 'tkm_ashgabat', 'afg_herat', 'afg_kandahar'],
  }),
  buildProvince({
    id: 'irn_bandar',
    name: 'Bandar Abbas',
    countryLabel: 'Hormozgan, Iran',
    lat: 27.4,
    lng: 59.2,
    isSea: false,
    isCoastal: true,
    vpValue: 9,
    initialOwner: 'iran',
    legacyIncome: { funds: 20, supplies: 12, fuel: 18, manpower: 10, rare: 8 },
    neighbors: ['irn_mashhad', 'afg_kandahar', 'pak_balochistan'],
    seaNeighbors: ['sea_hormuz'],
  }),
  buildProvince({
    id: 'omn_muscat',
    name: 'Muscat',
    countryLabel: 'Oman',
    lat: 22.4,
    lng: 58.2,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 13,
    initialOwner: 'oman',
    legacyIncome: { funds: 24, supplies: 12, fuel: 18, manpower: 10, rare: 8 },
    neighbors: ['are_fujairah'],
    seaNeighbors: ['sea_hormuz', 'sea_arabian'],
  }),
  buildProvince({
    id: 'are_fujairah',
    name: 'Fujairah',
    countryLabel: 'UAE (Gulf of Oman)',
    lat: 25.3,
    lng: 56.2,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 11,
    initialOwner: 'uae',
    legacyIncome: { funds: 26, supplies: 10, fuel: 18, manpower: 8, rare: 8 },
    neighbors: ['omn_muscat'],
    seaNeighbors: ['sea_hormuz'],
  }),

  // EAST ASIA (PRK, KOR, JPN, TWN)
  buildProvince({
    id: 'prk_pyongyang',
    name: 'Pyongyang',
    countryLabel: 'North Korea',
    lat: 39.8,
    lng: 126.7,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 13,
    initialOwner: 'north_korea',
    legacyIncome: { funds: 20, supplies: 14, fuel: 10, manpower: 16, rare: 12 },
    neighbors: ['chn_northeast', 'rus_vladivostok', 'kor_seoul'],
    seaNeighbors: ['sea_yellow', 'sea_japan'],
  }),
  buildProvince({
    id: 'kor_seoul',
    name: 'Seoul',
    countryLabel: 'South Korea',
    lat: 36.5,
    lng: 127.8,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 15,
    initialOwner: 'south_korea',
    legacyIncome: { funds: 30, supplies: 16, fuel: 10, manpower: 16, rare: 10 },
    neighbors: ['prk_pyongyang'],
    seaNeighbors: ['sea_yellow', 'sea_japan', 'sea_east_china'],
  }),
  buildProvince({
    id: 'jpn_fukuoka',
    name: 'Fukuoka',
    countryLabel: 'Kyushu, Japan',
    lat: 32.8,
    lng: 130.8,
    isSea: false,
    isCoastal: true,
    vpValue: 9,
    initialOwner: 'japan',
    legacyIncome: { funds: 22, supplies: 14, fuel: 10, manpower: 12, rare: 8 },
    neighbors: ['jpn_osaka'],
    seaNeighbors: ['sea_east_china', 'sea_japan', 'sea_philippine'],
  }),
  buildProvince({
    id: 'jpn_osaka',
    name: 'Osaka',
    countryLabel: 'Kansai, Japan',
    lat: 34.8,
    lng: 134.5,
    isSea: false,
    isCoastal: true,
    vpValue: 11,
    initialOwner: 'japan',
    legacyIncome: { funds: 26, supplies: 14, fuel: 10, manpower: 14, rare: 8 },
    neighbors: ['jpn_fukuoka', 'jpn_tokyo'],
    seaNeighbors: ['sea_japan', 'sea_philippine'],
  }),
  buildProvince({
    id: 'jpn_tokyo',
    name: 'Tokyo',
    countryLabel: 'Kanto, Japan',
    lat: 36.0,
    lng: 137.4,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 16,
    initialOwner: 'japan',
    legacyIncome: { funds: 34, supplies: 16, fuel: 12, manpower: 18, rare: 10 },
    neighbors: ['jpn_osaka'],
    seaNeighbors: ['sea_japan', 'sea_philippine'],
  }),
  buildProvince({
    id: 'twn_taipei',
    name: 'Taipei',
    countryLabel: 'Taiwan',
    lat: 23.8,
    lng: 121.0,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 13,
    initialOwner: 'taiwan',
    legacyIncome: { funds: 28, supplies: 12, fuel: 8, manpower: 12, rare: 10 },
    neighbors: [],
    seaNeighbors: ['sea_east_china', 'sea_south_china', 'sea_philippine'],
  }),

  // SOUTHEAST ASIA (LAO, VNM, THA, KHM, MYS, BRN, PHL, IDN)
  buildProvince({
    id: 'lao_vientiane',
    name: 'Vientiane',
    countryLabel: 'Laos',
    lat: 19.0,
    lng: 102.8,
    isSea: false,
    isCapital: true,
    vpValue: 11,
    initialOwner: 'laos',
    legacyIncome: { funds: 16, supplies: 14, fuel: 8, manpower: 12, rare: 10 },
    neighbors: ['chn_yunnan', 'mmr_kachin', 'tha_chiangmai', 'tha_bangkok', 'vnm_hanoi', 'vnm_hcmc', 'khm_phnompenh'],
  }),
  buildProvince({
    id: 'vnm_hanoi',
    name: 'Hanoi',
    countryLabel: 'Northern Vietnam',
    lat: 21.0,
    lng: 105.6,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 14,
    initialOwner: 'vietnam',
    legacyIncome: { funds: 24, supplies: 16, fuel: 12, manpower: 16, rare: 8 },
    neighbors: ['chn_yunnan', 'chn_south', 'lao_vientiane', 'vnm_hcmc'],
    seaNeighbors: ['sea_south_china'],
  }),
  buildProvince({
    id: 'vnm_hcmc',
    name: 'Ho Chi Minh',
    countryLabel: 'Southern Vietnam',
    lat: 12.5,
    lng: 107.8,
    isSea: false,
    isCoastal: true,
    vpValue: 10,
    initialOwner: 'vietnam',
    legacyIncome: { funds: 22, supplies: 14, fuel: 12, manpower: 14, rare: 6 },
    neighbors: ['vnm_hanoi', 'lao_vientiane', 'khm_phnompenh'],
    seaNeighbors: ['sea_south_china'],
  }),
  buildProvince({
    id: 'tha_chiangmai',
    name: 'Chiang Mai',
    countryLabel: 'Northern Thailand',
    lat: 17.5,
    lng: 99.5,
    isSea: false,
    vpValue: 8,
    initialOwner: 'thailand',
    legacyIncome: { funds: 18, supplies: 14, fuel: 8, manpower: 12, rare: 8 },
    neighbors: ['mmr_naypyidaw', 'mmr_yangon', 'lao_vientiane', 'tha_bangkok'],
  }),
  buildProvince({
    id: 'tha_bangkok',
    name: 'Bangkok',
    countryLabel: 'Central Thailand',
    lat: 14.2,
    lng: 101.2,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 14,
    initialOwner: 'thailand',
    legacyIncome: { funds: 26, supplies: 16, fuel: 12, manpower: 16, rare: 8 },
    neighbors: ['tha_chiangmai', 'mmr_yangon', 'lao_vientiane', 'khm_phnompenh', 'mys_kl'],
    seaNeighbors: ['sea_andaman', 'sea_south_china'],
  }),
  buildProvince({
    id: 'khm_phnompenh',
    name: 'Phnom Penh',
    countryLabel: 'Cambodia',
    lat: 12.6,
    lng: 105.0,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 11,
    initialOwner: 'cambodia',
    legacyIncome: { funds: 18, supplies: 14, fuel: 8, manpower: 12, rare: 8 },
    neighbors: ['tha_bangkok', 'lao_vientiane', 'vnm_hcmc'],
    seaNeighbors: ['sea_south_china'],
  }),
  buildProvince({
    id: 'mys_kl',
    name: 'Kuala Lumpur',
    countryLabel: 'Peninsular Malaysia',
    lat: 4.2,
    lng: 102.0,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 13,
    initialOwner: 'malaysia',
    legacyIncome: { funds: 26, supplies: 14, fuel: 14, manpower: 14, rare: 8 },
    neighbors: ['tha_bangkok'],
    seaNeighbors: ['sea_andaman', 'sea_malacca', 'sea_south_china'],
  }),
  buildProvince({
    id: 'mys_sarawak',
    name: 'Kuching',
    countryLabel: 'Borneo, Malaysia',
    lat: 2.5,
    lng: 113.5,
    isSea: false,
    isCoastal: true,
    vpValue: 8,
    initialOwner: 'malaysia',
    legacyIncome: { funds: 18, supplies: 12, fuel: 16, manpower: 10, rare: 10 },
    neighbors: ['brn_bsb', 'idn_kalimantan'],
    seaNeighbors: ['sea_south_china', 'sea_java', 'sea_banda'],
  }),
  buildProvince({
    id: 'brn_bsb',
    name: 'Bandar Seri Begawan',
    countryLabel: 'Brunei',
    lat: 4.6,
    lng: 114.6,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 10,
    initialOwner: 'brunei',
    legacyIncome: { funds: 24, supplies: 10, fuel: 20, manpower: 6, rare: 6 },
    neighbors: ['mys_sarawak'],
    seaNeighbors: ['sea_south_china', 'sea_banda'],
  }),
  buildProvince({
    id: 'phl_manila',
    name: 'Manila',
    countryLabel: 'Luzon, Philippines',
    lat: 15.0,
    lng: 121.0,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 14,
    initialOwner: 'philippines',
    legacyIncome: { funds: 26, supplies: 14, fuel: 10, manpower: 16, rare: 8 },
    neighbors: [],
    seaNeighbors: ['sea_south_china', 'sea_philippine'],
  }),
  buildProvince({
    id: 'phl_davao',
    name: 'Davao',
    countryLabel: 'Mindanao, Philippines',
    lat: 7.5,
    lng: 125.0,
    isSea: false,
    isCoastal: true,
    vpValue: 9,
    initialOwner: 'philippines',
    legacyIncome: { funds: 18, supplies: 14, fuel: 10, manpower: 12, rare: 10 },
    neighbors: [],
    seaNeighbors: ['sea_south_china', 'sea_philippine', 'sea_banda'],
  }),
  buildProvince({
    id: 'idn_medan',
    name: 'Medan',
    countryLabel: 'Sumatra, Indonesia',
    lat: 2.2,
    lng: 98.8,
    isSea: false,
    isCoastal: true,
    vpValue: 10,
    initialOwner: 'indonesia',
    legacyIncome: { funds: 20, supplies: 14, fuel: 16, manpower: 14, rare: 8 },
    neighbors: [],
    seaNeighbors: ['sea_andaman', 'sea_malacca', 'sea_indian_south', 'sea_java'],
  }),
  buildProvince({
    id: 'idn_kalimantan',
    name: 'Balikpapan',
    countryLabel: 'Kalimantan, Indonesia',
    lat: 0.2,
    lng: 114.0,
    isSea: false,
    isCapital: true,
    isCoastal: true,
    vpValue: 15,
    initialOwner: 'indonesia',
    legacyIncome: { funds: 28, supplies: 16, fuel: 16, manpower: 18, rare: 12 },
    neighbors: ['mys_sarawak'],
    seaNeighbors: ['sea_south_china', 'sea_java', 'sea_banda'],
  }),
  buildProvince({
    id: 'idn_sulawesi',
    name: 'Makassar',
    countryLabel: 'Sulawesi, Indonesia',
    lat: -1.8,
    lng: 120.2,
    isSea: false,
    isCoastal: true,
    vpValue: 9,
    initialOwner: 'indonesia',
    legacyIncome: { funds: 18, supplies: 14, fuel: 12, manpower: 12, rare: 10 },
    neighbors: [],
    seaNeighbors: ['sea_java', 'sea_banda'],
  }),
  buildProvince({
    id: 'idn_papua',
    name: 'Jayapura',
    countryLabel: 'Papua, Indonesia',
    lat: -2.9,
    lng: 134.5,
    isSea: false,
    isCoastal: true,
    vpValue: 8,
    initialOwner: 'indonesia',
    legacyIncome: { funds: 16, supplies: 12, fuel: 12, manpower: 10, rare: 14 },
    neighbors: [],
    seaNeighbors: ['sea_banda', 'sea_philippine'],
  }),

  // === 7 NEW STRATEGIC SEA ZONES & CHOKEPOINTS (CoN:WW3 maritime network) ===
  buildProvince({
    id: 'sea_hormuz',
    name: 'Strait of Hormuz',
    countryLabel: 'Chokepoint',
    lat: 25.0,
    lng: 58.6,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_arabian', 'irn_bandar', 'omn_muscat', 'are_fujairah', 'pak_balochistan'],
  }),
  buildProvince({
    id: 'sea_malacca',
    name: 'Strait of Malacca',
    countryLabel: 'Chokepoint',
    lat: 2.6,
    lng: 101.0,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_andaman', 'sea_south_china', 'sea_java', 'mys_kl', 'idn_medan'],
  }),
  buildProvince({
    id: 'sea_java',
    name: 'Java Sea',
    countryLabel: 'Sea Zone',
    lat: -2.8,
    lng: 109.5,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_malacca', 'sea_south_china', 'sea_indian_south', 'sea_banda', 'idn_medan', 'idn_kalimantan', 'idn_sulawesi', 'mys_sarawak'],
  }),
  buildProvince({
    id: 'sea_banda',
    name: 'Banda Sea',
    countryLabel: 'Sea Zone',
    lat: 2.2,
    lng: 122.0,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_java', 'sea_south_china', 'sea_philippine', 'idn_kalimantan', 'idn_sulawesi', 'idn_papua', 'mys_sarawak', 'brn_bsb', 'phl_davao'],
  }),
  buildProvince({
    id: 'sea_philippine',
    name: 'Philippine Sea',
    countryLabel: 'Sea Zone',
    lat: 19.0,
    lng: 129.0,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_east_china', 'sea_south_china', 'sea_banda', 'sea_japan', 'twn_taipei', 'phl_manila', 'phl_davao', 'jpn_fukuoka', 'jpn_osaka', 'jpn_tokyo', 'idn_papua'],
  }),
  buildProvince({
    id: 'sea_yellow',
    name: 'Yellow Sea',
    countryLabel: 'Sea Zone',
    lat: 36.2,
    lng: 123.5,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_east_china', 'chn_beijing', 'chn_northeast', 'chn_east', 'prk_pyongyang', 'kor_seoul'],
  }),
  buildProvince({
    id: 'sea_japan',
    name: 'Sea of Japan',
    countryLabel: 'Sea Zone',
    lat: 40.0,
    lng: 134.0,
    isSea: true,
    vpValue: 0,
    initialOwner: 'neutral',
    legacyIncome: {},
    neighbors: [],
    seaNeighbors: ['sea_east_china', 'sea_philippine', 'rus_vladivostok', 'prk_pyongyang', 'kor_seoul', 'jpn_fukuoka', 'jpn_osaka', 'jpn_tokyo'],
  }),
];

attachPromotedCountryPolygons(PROVINCE_DEFS);
normalizeBidirectionalLinks(PROVINCE_DEFS);

export const TOTAL_LAND_VP = PROVINCE_DEFS.reduce(
  (sum, p) => sum + (p.isSea ? 0 : p.vpValue),
  0
);

// Victory threshold = ~40% of total land VP on 32-nation map, rounded to nearest 10
export const VP_TARGET = Math.round((TOTAL_LAND_VP * 0.4) / 10) * 10;

export const PROVINCE_MAP: Record<string, ProvinceDef> = Object.fromEntries(
  PROVINCE_DEFS.map((p) => [p.id, p])
);

export const INTEL_CORPUS: IntelCorpusEntry[] = [
  ...UNIT_LIST.map((def) => ({
    id: `unit-${def.type}`,
    kind: 'unit' as const,
    title: def.name,
    subtitle: `${def.domain.toUpperCase()} · ${def.role}`,
    text: `${def.name} (${def.domain}) HP ${def.maxHp}, ATK ${def.attack}, DEF ${def.defense}, speed ${def.speed}. Cost: ${def.cost.money ?? 0} money. ${def.role}.`,
    refId: def.type,
  })),
  ...TECH_NODES.map((t) => ({
    id: `tech-${t.id}`,
    kind: 'tech' as const,
    title: t.name,
    subtitle: `Research · ${t.branch.toUpperCase()} Day ${t.unlockDay}`,
    text: `${t.name} in ${t.branch} branch (Day ${t.unlockDay}). ${t.description} ${t.unlocksLabel}.`,
    refId: t.id,
  })),
  ...PROVINCE_DEFS.filter((p) => !p.isSea).map((p) => ({
    id: `prov-${p.id}`,
    kind: 'province' as const,
    title: `${p.name} (${p.countryLabel})`,
    subtitle: `${p.vpValue} VP · ${p.isCoastal ? 'Coastal Port' : 'Inland'} · ${(p.resourceSpecialty ?? 'supplies').toUpperCase()}`,
    text: `${p.name} in ${p.countryLabel}. Victory Points: ${p.vpValue}. Resource specialty: ${p.resourceSpecialty}. ${p.isCoastal ? 'Coastal naval staging port with sea lane access.' : 'Inland strategic hub.'} Neighbors: ${p.neighbors.join(', ')}.`,
    refId: p.id,
  })),
  {
    id: 'doc-sea-denial',
    kind: 'doctrine',
    title: 'Indian Ocean Sea Denial',
    subtitle: 'Naval Counter-Strategy',
    text: 'Deploy Attack Submarines and Corvettes in the Arabian Sea, Bay of Bengal, and Andaman Sea to intercept enemy cruisers and carriers.',
    refId: 'submarine',
  },
  {
    id: 'doc-himalayan-defense',
    kind: 'doctrine',
    title: 'High-Altitude Combined Arms',
    subtitle: 'Mountain Frontier Strategy',
    text: 'Anchor Leh, Lhasa, and Srinagar with Bunkers and Mobile Artillery batteries to attrit armored breakthroughs across the Himalayan passes.',
    refId: 'artillery',
  },
  {
    id: 'doc-morale-garrison',
    kind: 'doctrine',
    title: 'Occupational Morale & Insurgency Control',
    subtitle: 'Stability Doctrine',
    text: 'Captured cities drop below 34% morale and risk armed insurgency rebellions if left ungarrisoned. Keep infantry until morale recovers.',
    refId: 'infantry',
  },
  {
    id: 'doc-chokepoints',
    kind: 'doctrine',
    title: 'Malacca & Hormuz Maritime Chokepoints',
    subtitle: 'Global Sea Control',
    text: 'Like Conflict of Nations: WW3, the Strait of Hormuz and Strait of Malacca funnel global naval traffic. Stack Frigates, Cruisers, and submarines there to blockade continents.',
    refId: 'cruiser',
  },
  {
    id: 'doc-siberian-corridor',
    kind: 'doctrine',
    title: 'Trans-Siberian & Steppe Land Corridors',
    subtitle: 'Continental Maneuver',
    text: 'Russia, Kazakhstan, and Mongolia connect northern Asia to China via wide highway/rail corridors. Use mechanized armor and mobile artillery on long steppe fronts.',
    refId: 'tank',
  },
];
