import { OfficerDef, OfficerInstance } from './types';

export const OFFICER_MAX_LEVEL = 5;

export const OFFICER_DEFS: OfficerDef[] = [
  {
    id: 'iron_bastion',
    name: 'Capt. Arjun Rao',
    callsign: 'Iron Bastion',
    bonusKind: 'defense',
    bonusPerLevel: 0.12,
    costMoney: 520,
    costRare: 25,
    description: '+12% defense mitigation per level for armies stationed in his sector.',
  },
  {
    id: 'thunderhead',
    name: 'Col. Mira Sen',
    callsign: 'Thunderhead',
    bonusKind: 'attack',
    bonusPerLevel: 0.1,
    costMoney: 560,
    costRare: 30,
    description: '+10% ground & combined attack damage per level from her sector.',
  },
  {
    id: 'silent_current',
    name: 'Cmdr. Vikram Nair',
    callsign: 'Silent Current',
    bonusKind: 'naval',
    bonusPerLevel: 0.12,
    costMoney: 540,
    costRare: 30,
    description: '+12% naval strike power per level for fleets under his watch.',
  },
  {
    id: 'skywarden',
    name: 'Wing Cmdr. Tariq Haleem',
    callsign: 'Skywarden',
    bonusKind: 'air',
    bonusPerLevel: 0.12,
    costMoney: 540,
    costRare: 35,
    description: '+12% air combat & anti-air interception efficiency per level.',
  },
  {
    id: 'logistics_arc',
    name: 'Maj. Mei Lin Zhou',
    callsign: 'Logistics Arc',
    bonusKind: 'economy',
    bonusPerLevel: 0.15,
    costMoney: 480,
    costRare: 20,
    description: '+15% resource & industrial output per level in her assigned province.',
  },
  {
    id: 'long_bow',
    name: 'Col. Rohan Kulkarni',
    callsign: 'Long Bow',
    bonusKind: 'range',
    bonusPerLevel: 0.12,
    costMoney: 580,
    costRare: 35,
    description: '+12% artillery & strategic missile strike damage per level.',
  },
];

export const OFFICER_MAP: Record<string, OfficerDef> = Object.fromEntries(
  OFFICER_DEFS.map((o) => [o.id, o])
);

export function getOfficerDef(id: string): OfficerDef | undefined {
  return OFFICER_MAP[id];
}

export function getOfficerXpForNextLevel(level: number): number {
  return level * 100;
}

export function getOfficerBonusValue(officer: OfficerInstance): number {
  const def = getOfficerDef(officer.id);
  if (!def) return 0;
  return def.bonusPerLevel * Math.max(1, Math.min(OFFICER_MAX_LEVEL, officer.level));
}

export function awardOfficerXp(officer: OfficerInstance, amount: number): boolean {
  if (officer.level >= OFFICER_MAX_LEVEL || amount <= 0) return false;
  officer.xp += amount;
  let leveled = false;
  while (officer.level < OFFICER_MAX_LEVEL && officer.xp >= getOfficerXpForNextLevel(officer.level)) {
    officer.xp -= getOfficerXpForNextLevel(officer.level);
    officer.level += 1;
    leveled = true;
  }
  if (officer.level >= OFFICER_MAX_LEVEL) {
    officer.xp = 0;
  }
  return leveled;
}
