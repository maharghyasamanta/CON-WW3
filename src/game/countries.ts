import { DiplomaticStatus, FactionDef, FactionId } from './types';

export const NEUTRAL_FACTION_ID: FactionId = 'neutral';
export const DEFAULT_PLAYER_FACTION: FactionId = 'india';

// Data-driven country registry for South & East Asian theater.
// capitalId values point to existing Stage 2 stand-in provinces; Stage 3 replaces them with Natural Earth provinces.
export const COUNTRY_LIST: FactionDef[] = [
  {
    id: 'india',
    name: 'India',
    shortName: 'IND',
    iso3: 'IND',
    color: '#2563eb',
    territoryFill: 'rgba(37, 99, 235, 0.48)',
    borderColor: '#93c5fd',
    accentColor: '#3b82f6',
    flagCode: 'IN',
    flagStyle: {
      layout: 'horizontal',
      bands: ['#f97316', '#f8fafc', '#16a34a'],
      emblem: 'dot',
      emblemColor: '#1d4ed8',
    },
    capitalId: 'ind_delhi',
    doctrine: 'expansionist',
    militaryDoctrine: 'western',
    defaultRival: 'pakistan',
    initialForceTier: 'major',
    description: 'Regional powerhouse balancing land armor, air superiority, and Indian Ocean sea lanes.',
  },
  {
    id: 'pakistan',
    name: 'Pakistan',
    shortName: 'PAK',
    iso3: 'PAK',
    color: '#15803d',
    territoryFill: 'rgba(21, 128, 61, 0.48)',
    borderColor: '#86efac',
    accentColor: '#22c55e',
    flagCode: 'PK',
    flagStyle: {
      layout: 'solid',
      bands: ['#14532d'],
      emblem: 'bar-left',
      emblemColor: '#f8fafc',
    },
    capitalId: 'pak_islamabad',
    doctrine: 'fortified',
    militaryDoctrine: 'eastern',
    defaultRival: 'india',
    initialForceTier: 'major',
    description: 'Disciplined armored and artillery force guarding western corridors and Arabian Sea ports.',
  },
  {
    id: 'bangladesh',
    name: 'Bangladesh',
    shortName: 'BGD',
    iso3: 'BGD',
    color: '#0d9488',
    territoryFill: 'rgba(13, 148, 136, 0.48)',
    borderColor: '#5eead4',
    accentColor: '#14b8a6',
    flagCode: 'BD',
    flagStyle: {
      layout: 'solid',
      bands: ['#065f46'],
      emblem: 'dot',
      emblemColor: '#dc2626',
    },
    capitalId: 'bgd_dhaka',
    doctrine: 'naval',
    militaryDoctrine: 'european',
    defaultRival: 'myanmar',
    initialForceTier: 'regional',
    description: 'Riverine and delta power securing Bay of Bengal approaches with agile coastal defenses.',
  },
  {
    id: 'nepal',
    name: 'Nepal',
    shortName: 'NPL',
    iso3: 'NPL',
    color: '#b91c1c',
    territoryFill: 'rgba(185, 28, 28, 0.48)',
    borderColor: '#fca5a5',
    accentColor: '#ef4444',
    flagCode: 'NP',
    flagStyle: {
      layout: 'solid',
      bands: ['#991b1b'],
      emblem: 'diamond',
      emblemColor: '#f8fafc',
    },
    capitalId: 'npl_kathmandu',
    doctrine: 'fortified',
    militaryDoctrine: 'european',
    defaultRival: 'china',
    initialForceTier: 'regional',
    description: 'Himalayan buffer nation specializing in resilient mountain infantry and fortifications.',
  },
  {
    id: 'bhutan',
    name: 'Bhutan',
    shortName: 'BTN',
    iso3: 'BTN',
    color: '#d97706',
    territoryFill: 'rgba(217, 119, 6, 0.48)',
    borderColor: '#fcd34d',
    accentColor: '#f59e0b',
    flagCode: 'BT',
    flagStyle: {
      layout: 'horizontal',
      bands: ['#eab308', '#ea580c'],
      emblem: 'diamond',
      emblemColor: '#f8fafc',
    },
    capitalId: 'btn_thimphu',
    doctrine: 'fortified',
    militaryDoctrine: 'european',
    defaultRival: 'china',
    initialForceTier: 'island',
    description: 'Fortified eastern Himalayan bastion relying on diplomacy and entrenched highland defense.',
  },
  {
    id: 'sri_lanka',
    name: 'Sri Lanka',
    shortName: 'LKA',
    iso3: 'LKA',
    color: '#7c3aed',
    territoryFill: 'rgba(124, 58, 237, 0.48)',
    borderColor: '#c4b5fd',
    accentColor: '#8b5cf6',
    flagCode: 'LK',
    flagStyle: {
      layout: 'vertical',
      bands: ['#15803d', '#ea580c', '#881337'],
      emblem: 'none',
    },
    capitalId: 'lka_colombo',
    doctrine: 'naval',
    militaryDoctrine: 'european',
    defaultRival: 'india',
    initialForceTier: 'island',
    description: 'Strategic island hub controlling Indian Ocean maritime transit lanes and naval staging.',
  },
  {
    id: 'maldives',
    name: 'Maldives',
    shortName: 'MDV',
    iso3: 'MDV',
    color: '#0891b2',
    territoryFill: 'rgba(8, 145, 178, 0.48)',
    borderColor: '#67e8f9',
    accentColor: '#06b6d4',
    flagCode: 'MV',
    flagStyle: {
      layout: 'solid',
      bands: ['#b91c1c'],
      emblem: 'crescent',
      emblemColor: '#f8fafc',
    },
    capitalId: 'mdv_male',
    doctrine: 'naval',
    militaryDoctrine: 'western',
    defaultRival: 'sri_lanka',
    initialForceTier: 'island',
    description: 'Archipelago sentinel projecting sonar patrols and maritime reconnaissance across deep waters.',
  },
  {
    id: 'afghanistan',
    name: 'Afghanistan',
    shortName: 'AFG',
    iso3: 'AFG',
    color: '#92400e',
    territoryFill: 'rgba(146, 64, 14, 0.48)',
    borderColor: '#fdba74',
    accentColor: '#ea580c',
    flagCode: 'AF',
    flagStyle: {
      layout: 'vertical',
      bands: ['#111827', '#b91c1c', '#15803d'],
      emblem: 'none',
    },
    capitalId: 'afg_kabul',
    doctrine: 'fortified',
    militaryDoctrine: 'eastern',
    defaultRival: 'pakistan',
    initialForceTier: 'regional',
    description: 'Rugged highland crossroads suited to attrition warfare, artillery ambushes, and border defense.',
  },
  {
    id: 'china',
    name: 'China',
    shortName: 'CHN',
    iso3: 'CHN',
    color: '#dc2626',
    territoryFill: 'rgba(220, 38, 38, 0.48)',
    borderColor: '#fca5a5',
    accentColor: '#ef4444',
    flagCode: 'CN',
    flagStyle: {
      layout: 'solid',
      bands: ['#b91c1c'],
      emblem: 'dot',
      emblemColor: '#facc15',
    },
    capitalId: 'chn_beijing',
    doctrine: 'expansionist',
    militaryDoctrine: 'eastern',
    defaultRival: 'india',
    initialForceTier: 'major',
    description: 'Industrial superpower fielding large mechanized formations, missile artillery, and blue-water fleets.',
  },
  {
    id: 'myanmar',
    name: 'Myanmar',
    shortName: 'MMR',
    iso3: 'MMR',
    color: '#ca8a04',
    territoryFill: 'rgba(202, 138, 4, 0.48)',
    borderColor: '#fde047',
    accentColor: '#eab308',
    flagCode: 'MM',
    flagStyle: {
      layout: 'horizontal',
      bands: ['#eab308', '#16a34a', '#dc2626'],
      emblem: 'diamond',
      emblemColor: '#f8fafc',
    },
    capitalId: 'mmr_naypyidaw',
    doctrine: 'fortified',
    militaryDoctrine: 'eastern',
    defaultRival: 'bangladesh',
    initialForceTier: 'regional',
    description: 'Eastern gateway linking South and Southeast Asia across mountainous frontiers and Andaman coasts.',
  },
];

export const NEUTRAL_FACTION_DEF: FactionDef = {
  id: NEUTRAL_FACTION_ID,
  name: 'Non-Aligned States',
  shortName: 'NEU',
  color: '#64748b',
  territoryFill: 'rgba(100, 116, 139, 0.25)',
  borderColor: 'rgba(203, 213, 225, 0.45)',
  accentColor: '#cbd5e1',
  flagCode: '--',
  flagStyle: {
    layout: 'solid',
    bands: ['#64748b'],
    emblem: 'none',
  },
  capitalId: '',
  description: 'Independent territories and unaligned sea zones.',
};

export const FACTION_DEFS: Record<FactionId, FactionDef> = {
  ...Object.fromEntries(COUNTRY_LIST.map((c) => [c.id, c])),
  [NEUTRAL_FACTION_ID]: NEUTRAL_FACTION_DEF,
};

export const PLAYABLE_FACTIONS: FactionId[] = COUNTRY_LIST.map((c) => c.id);

export const ALL_FACTION_IDS: FactionId[] = [...PLAYABLE_FACTIONS, NEUTRAL_FACTION_ID];

export interface InitialRelationSpec {
  a: FactionId;
  b: FactionId;
  relation: number;
  status: DiplomaticStatus;
}

export const INITIAL_RELATIONS: InitialRelationSpec[] = [
  { a: 'india', b: 'pakistan', relation: -75, status: 'war' },
  { a: 'india', b: 'china', relation: -45, status: 'peace' },
  { a: 'pakistan', b: 'china', relation: 45, status: 'pact' },
  { a: 'pakistan', b: 'afghanistan', relation: -35, status: 'peace' },
  { a: 'india', b: 'bhutan', relation: 55, status: 'pact' },
  { a: 'india', b: 'nepal', relation: 25, status: 'peace' },
  { a: 'india', b: 'bangladesh', relation: 20, status: 'peace' },
  { a: 'india', b: 'maldives', relation: 15, status: 'peace' },
  { a: 'bangladesh', b: 'myanmar', relation: -25, status: 'peace' },
  { a: 'china', b: 'myanmar', relation: 20, status: 'peace' },
  { a: 'sri_lanka', b: 'china', relation: 10, status: 'peace' },
];

export function getFactionDef(id: FactionId): FactionDef {
  return FACTION_DEFS[id] ?? NEUTRAL_FACTION_DEF;
}

export function isPlayableFaction(id: FactionId): boolean {
  return id !== NEUTRAL_FACTION_ID && Boolean(FACTION_DEFS[id]);
}
