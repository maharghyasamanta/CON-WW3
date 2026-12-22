import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  Flag,
  Hammer,
  Navigation,
  Rocket,
  Shield,
  Users,
  X,
} from 'lucide-react';
import {
  BUILDING_DEFS,
  BUILDING_LIST,
  INSURGENCY_MORALE_THRESHOLD,
  MISSILE_DEFS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  RESOURCE_KEYS,
  RESOURCE_META,
  TECH_MAP,
  TERRAIN_MODIFIERS,
  UNIT_DEFS,
  UNIT_LIST,
  getFactionDef,
} from '../game/mapData';
import {
  canAfford,
  canRecruitUnit,
  formatDuration,
  getAirfieldRangeDeg,
  getBuildingCost,
  getProvinceDistanceHops,
  getProvinceHealingPerDay,
  getProvinceIncomePerHour,
  getTeamUpRemainingSec,
  hasAirfield,
  isIslandProvince,
  isTeamUpActive,
} from '../game/rules';
import { BuildingType, GameState, MissileKind, UnitType } from '../game/types';

interface ProvincePanelProps {
  gameState: GameState;
  provinceId: string | null;
  selectedUnitIds?: string[];
  onClose: () => void;
  onRecruit: (provinceId: string, unitType: UnitType) => void;
  onBuild: (provinceId: string, buildingType: BuildingType) => void;
  onSelectUnit: (unitId: string, opts?: { additive?: boolean; selectStack?: boolean }) => void;
  onSelectStack?: (unitIds: string[]) => void;
  onStackMove: (sourceProvinceId: string, targetProvinceId: string) => void;
  onSetRallyPoint: (provinceId: string, rallyProvinceId: string | null) => void;
  onLaunchMissile: (
    fromProvId: string,
    targetProvId: string,
    kind: MissileKind
  ) => void;
}

const MISSILE_KINDS: MissileKind[] = [
  'conventional',
  'ballistic',
  'cruise',
  'chemical',
  'nuclear',
  'icbm',
];

export const ProvincePanel: React.FC<ProvincePanelProps> = ({
  gameState,
  provinceId,
  selectedUnitIds = [],
  onClose,
  onRecruit,
  onBuild,
  onSelectUnit,
  onSelectStack,
  onStackMove,
  onSetRallyPoint,
  onLaunchMissile,
}) => {
  const [stackTarget, setStackTarget] = useState('');
  const [missileKind, setMissileKind] = useState<MissileKind>('conventional');
  const [missileTarget, setMissileTarget] = useState('');
  const [unitFilter, setUnitFilter] = useState<'all' | 'land' | 'air' | 'sea'>('all');

  const pDef = provinceId ? PROVINCE_MAP[provinceId] : null;
  const pState = provinceId ? gameState.provinces[provinceId] : null;

  const ownerDef = pState ? getFactionDef(pState.owner) : null;
  const playerNation = gameState.nations[gameState.playerFaction];
  const isOwned = Boolean(pState && pState.owner === gameState.playerFaction);

  const unitsHere = useMemo(() => {
    if (!provinceId) return [];
    return gameState.units.filter((u) => u.hp > 0 && u.provinceId === provinceId);
  }, [gameState.units, provinceId]);

  const friendlyStationary = useMemo(
    () => unitsHere.filter((u) => u.owner === gameState.playerFaction && !u.toProvinceId),
    [gameState.playerFaction, unitsHere]
  );

  const hasSsbnHere = useMemo(
    () =>
      unitsHere.some(
        (u) => u.owner === gameState.playerFaction && u.type === 'ssbn'
      ),
    [gameState.playerFaction, unitsHere]
  );

  if (!pDef || !pState || !ownerDef) return null;

  const inc = getProvinceIncomePerHour(
    pDef,
    pState,
    gameState.nations[pState.owner],
    gameState
  );
  const siloLvl = pState.buildings.silo ?? 0;
  const morale = Math.round(pState.hp);
  const insurgencyRisk = morale < INSURGENCY_MORALE_THRESHOLD && !pDef.isSea;
  const terrainDef = TERRAIN_MODIFIERS[pDef.terrain ?? 'plains'];
  const healPerDay = getProvinceHealingPerDay(gameState, pState, gameState.playerFaction, 'land');
  const aaReloadSec = Math.ceil(pState.aaCooldownSec ?? 0);

  const selectedMissileDef = MISSILE_DEFS[missileKind];
  const missileTargets =
    isOwned || hasSsbnHere
      ? PROVINCE_DEFS.filter((t) => {
          if (t.isSea || t.id === pDef.id) return false;
          const dist = getProvinceDistanceHops(pDef.id, t.id);
          return dist <= selectedMissileDef.rangeHops;
        })
      : [];

  const filteredUnits = UNIT_LIST.filter(
    (u) => unitFilter === 'all' || u.domain === unitFilter
  );

  return (
    <aside
      aria-label="Province Command Panel"
      className="fixed right-4 top-20 bottom-20 z-20 flex w-[360px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/95 text-slate-900 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-start justify-between border-b border-slate-200 bg-slate-50/90 px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="h-3 w-3 rounded-full border border-slate-300"
              style={{ backgroundColor: ownerDef.color }}
            />
            <h2 className="text-sm font-bold text-slate-900">
              {pDef.name} ({pDef.vpValue})
            </h2>
            {pDef.isCapital && (
              <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-700">
                Capital
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {ownerDef.name} ·{' '}
            {pDef.isSea
              ? 'Sea Zone'
              : `${pDef.isCoastal ? 'Coastal City' : 'Inland'} · ${terrainDef.label}`}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close province panel"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {/* Morale, Terrain & Capture Status */}
        {!pDef.isSea && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">Province Morale</span>
              <span
                className={`font-mono-nums font-bold ${
                  insurgencyRisk ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                {morale}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full transition-all ${
                  morale >= 60 ? 'bg-emerald-500' : morale >= 34 ? 'bg-amber-500' : 'bg-red-500'
                }`}
                style={{ width: `${morale}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span
                title={terrainDef.summary}
                className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-semibold text-slate-700"
              >
                {terrainDef.label} ({Math.round(terrainDef.landSpeedMult * 100)}% spd
                {terrainDef.defenseBonus > 0 ? ` · +${Math.round(terrainDef.defenseBonus * 100)}% def` : ''})
              </span>
              {(pDef.riverCrossings?.length ?? 0) > 0 && (
                <span className="rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-700">
                  River Crossings
                </span>
              )}
              {healPerDay > 0 && (
                <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono-nums font-semibold text-emerald-700">
                  Heal +{Math.round(healPerDay * 10) / 10} HP/d
                </span>
              )}
              {aaReloadSec > 0 && (
                <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono-nums font-semibold text-amber-800">
                  AA Reload {aaReloadSec}s
                </span>
              )}
              {isIslandProvince(pDef.id) && (
                <span
                  className={`rounded-md border px-1.5 py-0.5 font-semibold ${
                    hasAirfield(gameState, pDef.id)
                      ? 'border-sky-200 bg-sky-50 text-sky-700'
                      : 'border-amber-300 bg-amber-50 text-amber-800'
                  }`}
                >
                  {hasAirfield(gameState, pDef.id)
                    ? `✈ Airlift Range ${getAirfieldRangeDeg(pState.buildings.airbase ?? 0)}°`
                    : '✈ Island · Build Airfield for troop airlift'}
                </span>
              )}
            </div>

            {insurgencyRisk && (
              <div className="flex items-center gap-1.5 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Morale below {INSURGENCY_MORALE_THRESHOLD}% — garrison troops to prevent rebellion!
              </div>
            )}

            <div className="flex flex-wrap gap-1 pt-1">
              {RESOURCE_KEYS.filter((k) => inc[k] >= 0.3).map((k) => (
                <span
                  key={k}
                  className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono-nums text-[10px] font-semibold text-slate-700"
                >
                  {RESOURCE_META[k].short} +{Math.round(inc[k] * 10) / 10}/h
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Garrison & March Stack */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Users className="h-3.5 w-3.5" /> Stationed Forces ({unitsHere.length})
            </span>
            {friendlyStationary.length >= 2 && onSelectStack && (
              <button
                type="button"
                onClick={() => onSelectStack(friendlyStationary.map((u) => u.id))}
                className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                Select All ({friendlyStationary.length})
              </button>
            )}
          </div>
          {unitsHere.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-3 py-2 text-[11px] text-slate-400">
              No formations currently inside sector.
            </div>
          ) : (
            <div className="space-y-1">
              {unitsHere.map((u) => {
                const uOwner = getFactionDef(u.owner);
                const isSelected =
                  gameState.selectedUnitId === u.id || selectedUnitIds.includes(u.id);
                const canToggle = u.owner === gameState.playerFaction;
                return (
                  <div
                    key={u.id}
                    className={`flex w-full items-center gap-1 rounded-xl border px-2 py-1.5 transition ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50'
                        : 'border-slate-200 bg-white hover:border-blue-300'
                    }`}
                  >
                    {canToggle && (
                      <button
                        type="button"
                        aria-label={`${isSelected ? 'Deselect' : 'Add'} ${u.name}`}
                        aria-pressed={isSelected}
                        onClick={() => onSelectUnit(u.id, { additive: true })}
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold cursor-pointer ${
                          isSelected
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 bg-white text-slate-400 hover:border-blue-400 hover:text-blue-600'
                        }`}
                      >
                        {isSelected ? '✓' : '+'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) =>
                        onSelectUnit(u.id, {
                          additive: e.shiftKey || e.ctrlKey || e.metaKey,
                        })
                      }
                      className="flex flex-1 min-w-0 items-center justify-between text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: uOwner.color }}
                          />
                          <span className="truncate font-semibold text-slate-900">{u.name}</span>
                          <span className="font-mono-nums text-[10px] font-bold text-slate-500">
                            x{u.size}
                          </span>
                        </div>
                      </div>
                      <span className="font-mono-nums text-[11px] font-semibold text-slate-600 pl-2">
                        {Math.ceil(u.hp)} HP
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {isOwned && friendlyStationary.length >= 1 && (
            <div className="flex items-center gap-1.5 pt-1">
              <select
                value={stackTarget}
                onChange={(e) => setStackTarget(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
              >
                <option value="">March stack to...</option>
                {PROVINCE_DEFS.filter((p) => !p.isSea && p.id !== pDef.id).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!stackTarget}
                onClick={() => stackTarget && onStackMove(pDef.id, stackTarget)}
                className="whitespace-nowrap inline-flex items-center gap-1 rounded-xl bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer"
              >
                <Navigation className="h-3.5 w-3.5" />
                March All
              </button>
            </div>
          )}
        </div>

        {/* Production Queue */}
        {pState.productionQueue.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Active Queue ({pState.productionQueue.length})
            </div>
            {pState.productionQueue.map((item) => {
              const label =
                item.kind === 'building' && item.buildingType
                  ? BUILDING_DEFS[item.buildingType].name
                  : item.unitType
                    ? UNIT_DEFS[item.unitType].name
                    : 'Production';
              const pct = Math.min(
                100,
                Math.round(((item.totalSec - item.remainingSec) / Math.max(1, item.totalSec)) * 100)
              );
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span className="text-slate-800">{label}</span>
                    <span className="font-mono-nums text-blue-600">
                      {formatDuration(item.remainingSec)}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full bg-blue-600" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Recruit Forces */}
        {isOwned && !pDef.isSea && (
          <div className="space-y-2 border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Mobilize Units
              </span>
              <div className="flex gap-1">
                {(['all', 'land', 'air', 'sea'] as const).map((dom) => (
                  <button
                    key={dom}
                    type="button"
                    onClick={() => setUnitFilter(dom)}
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer ${
                      unitFilter === dom
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {dom}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-1.5 max-h-56 overflow-y-auto pr-1">
              {filteredUnits.map((uDef) => {
                const chk = canRecruitUnit(uDef.type, pState, playerNation);
                return (
                  <button
                    key={uDef.type}
                    type="button"
                    disabled={!chk.ok}
                    onClick={() => onRecruit(pDef.id, uDef.type)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left hover:border-blue-400 disabled:bg-slate-50 disabled:opacity-60 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{uDef.name}</div>
                      <div className="truncate font-mono-nums text-[10px] text-slate-500">
                        {chk.ok
                          ? `$${uDef.cost.money ?? 0} · ${uDef.cost.supplies ?? 0}S · ${uDef.cost.components ?? 0}C · ${uDef.cost.manpower ?? 0}M`
                          : chk.reason}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono-nums text-[11px] font-bold text-blue-600">
                      {formatDuration(uDef.buildSec)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Infrastructure */}
        {isOwned && !pDef.isSea && (
          <div className="space-y-2 border-t border-slate-200 pt-3">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Hammer className="h-3.5 w-3.5" /> Infrastructure
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {BUILDING_LIST.map((bType) => {
                const bDef = BUILDING_DEFS[bType];
                const lvl = pState.buildings[bType] ?? 0;
                const maxOut = lvl >= bDef.maxLevel;
                const invalidSea = bType === 'navalbase' && !pDef.isCoastal;
                const queued = pState.productionQueue.some(
                  (q) => q.kind === 'building' && q.buildingType === bType
                );
                const cost = getBuildingCost(bType, lvl);
                const affordable = canAfford(playerNation.resources, cost);
                const disabled = maxOut || invalidSea || queued || !affordable;
                return (
                  <button
                    key={bType}
                    type="button"
                    disabled={disabled}
                    onClick={() => onBuild(pDef.id, bType)}
                    title={bDef.summary}
                    className="flex flex-col items-start rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left hover:border-blue-400 disabled:bg-slate-50 disabled:opacity-55 cursor-pointer"
                  >
                    <div className="flex w-full items-center justify-between font-semibold text-slate-900">
                      <span className="truncate">{bDef.short}</span>
                      <span className="font-mono-nums text-[10px] text-emerald-700">
                        Lv.{lvl}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate w-full font-mono-nums text-[10px] text-slate-500">
                      {invalidSea
                        ? 'Coastal only'
                        : queued
                          ? 'Building...'
                          : maxOut
                            ? 'Max level'
                            : `$${cost.money} · ${cost.supplies}S`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Rally Point */}
        {isOwned && !pDef.isSea && (
          <div className="space-y-1.5 border-t border-slate-200 pt-3">
            <label
              htmlFor="prov-rally"
              className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500"
            >
              <Flag className="h-3.5 w-3.5" /> Auto-Rally Point
            </label>
            <select
              id="prov-rally"
              value={pState.rallyProvinceId ?? ''}
              onChange={(e) => onSetRallyPoint(pDef.id, e.target.value || null)}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
            >
              <option value="">Station newly produced units here</option>
              {PROVINCE_DEFS.filter((p) => !p.isSea && p.id !== pDef.id).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Strategic Missiles */}
        {(isOwned && siloLvl >= 1) || hasSsbnHere ? (
          <div className="space-y-2 border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <span className="flex items-center gap-1.5">
                <Rocket className="h-3.5 w-3.5 text-red-600" /> Strategic Missiles
              </span>
              <span className="font-mono-nums text-slate-700">
                {hasSsbnHere ? 'SSBN Launch' : `Silo Lv.${siloLvl}`}
              </span>
            </div>

            <select
              value={missileKind}
              onChange={(e) => {
                setMissileKind(e.target.value as MissileKind);
                setMissileTarget('');
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
            >
              {MISSILE_KINDS.map((k) => {
                const mDef = MISSILE_DEFS[k];
                const techLocked = Boolean(
                  mDef.requiresTech && !playerNation.tech.unlocked.includes(mDef.requiresTech)
                );
                const siloOk =
                  (hasSsbnHere && Boolean(mDef.allowSubmarineLaunch)) || siloLvl >= mDef.minSiloLevel;
                return (
                  <option key={k} value={k} disabled={techLocked || !siloOk}>
                    {mDef.name} ({mDef.rangeHops} hops)
                    {techLocked
                      ? ` — Needs ${TECH_MAP[mDef.requiresTech!]?.name}`
                      : !siloOk
                        ? ` — Needs Silo Lv.${mDef.minSiloLevel}`
                        : ''}
                  </option>
                );
              })}
            </select>

            <div className="flex items-center gap-1.5">
              <select
                value={missileTarget}
                onChange={(e) => setMissileTarget(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
              >
                <option value="">Select strike target...</option>
                {missileTargets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({getFactionDef(gameState.provinces[t.id]?.owner ?? 'neutral').shortName})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={
                  isTeamUpActive(gameState) ||
                  !missileTarget ||
                  !canAfford(playerNation.resources, selectedMissileDef.cost) ||
                  Boolean(
                    selectedMissileDef.requiresTech &&
                      !playerNation.tech.unlocked.includes(selectedMissileDef.requiresTech)
                  )
                }
                title={
                  isTeamUpActive(gameState)
                    ? `Missiles locked during Team-Up Truce (${getTeamUpRemainingSec(gameState)}s left)`
                    : undefined
                }
                onClick={() => missileTarget && onLaunchMissile(pDef.id, missileTarget, missileKind)}
                className="whitespace-nowrap inline-flex items-center gap-1 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer"
              >
                <Crosshair className="h-3.5 w-3.5" />
                {isTeamUpActive(gameState) ? 'Truce' : 'Launch'}
              </button>
            </div>
            <div className="font-mono-nums text-[10px] text-slate-500">
              {isTeamUpActive(gameState)
                ? `Team-Up Truce (${getTeamUpRemainingSec(gameState)}s left) — missile strikes locked.`
                : `Cost: $${selectedMissileDef.cost.money ?? 0} · ${selectedMissileDef.cost.supplies ?? 0}S · ${selectedMissileDef.cost.electronics ?? 0}E · ${selectedMissileDef.cost.rare ?? 0}R`}
            </div>
          </div>
        ) : null}

        {!isOwned && !pDef.isSea && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500 flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span>
              Controlled by {ownerDef.name}. Capture with Infantry or Mechanized regiments.
            </span>
          </div>
        )}
      </div>
    </aside>
  );
};
