import { useState } from 'react';
import { Award, Crosshair, EyeOff, Flame, Shield, X } from 'lucide-react';
import { computeVisibleProvinces } from '../game/ai';
import {
  BUILDING_DEFS,
  BUILDING_LIST,
  MISSILE_DEFS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  UNIT_DEFS,
  UNIT_LIST,
  getFactionDef,
} from '../game/mapData';
import { getOfficerBonusValue, getOfficerDef } from '../game/officers';
import {
  canAfford,
  canRecruitUnit,
  formatDuration,
  getBuildingCost,
  getNeighborsForDomain,
  getProvinceDistanceHops,
} from '../game/rules';
import { BuildingType, GameState, MissileKind, UnitType } from '../game/types';

const UNIT_ART: Partial<Record<UnitType, string>> = {
  tank: '/src/assets/images/unit_armor_emblem_1797933769189.jpg',
  cruiser: '/src/assets/images/unit_naval_emblem_1797933768795.jpg',
  bomber: '/src/assets/images/unit_stealth_emblem_1797933770153.jpg',
};

interface ProvincePanelProps {
  gameState: GameState;
  onRecruit: (provinceId: string, unitType: UnitType) => void;
  onBuild: (provinceId: string, buildingType: BuildingType) => void;
  onSelectUnit: (unitId: string) => void;
  onOrderMove: (unitId: string, targetProvinceId: string) => void;
  onOrderStackMove: (sourceProvinceId: string, targetProvinceId: string) => void;
  onLaunchMissile: (fromProvId: string, targetProvId: string, kind: MissileKind) => void;
  onClose: () => void;
}

export function ProvincePanel({
  gameState,
  onRecruit,
  onBuild,
  onSelectUnit,
  onOrderMove,
  onOrderStackMove,
  onLaunchMissile,
  onClose,
}: ProvincePanelProps) {
  const [missileTarget, setMissileTarget] = useState<string>('');
  const isSpectator = gameState.gameMode === 'spectator';

  const selectedUnit = gameState.selectedUnitId
    ? gameState.units.find((u) => u.id === gameState.selectedUnitId)
    : null;
  const provId = selectedUnit?.provinceId ?? gameState.selectedProvinceId;
  if (!provId) return null;

  const def = PROVINCE_MAP[provId];
  const pState = gameState.provinces[provId];
  if (!def || !pState) return null;

  const visibleIds = isSpectator
    ? null
    : computeVisibleProvinces(gameState, gameState.playerFaction);
  const isVisible = visibleIds === null || visibleIds.has(provId);

  const fDef = getFactionDef(pState.owner);
  const playerNation = gameState.nations[gameState.playerFaction];
  const isOwned = !isSpectator && pState.owner === gameState.playerFaction;
  const unitsHere = isVisible
    ? gameState.units.filter((u) => u.provinceId === provId)
    : [];
  const officersHere = (gameState.officers ?? []).filter(
    (o) => o.provinceId === provId && (isVisible || o.owner === gameState.playerFaction)
  );
  const friendlyStationaryHere = unitsHere.filter(
    (u) => !isSpectator && u.owner === gameState.playerFaction && !u.toProvinceId
  );
  const siloLvl = pState.buildings.silo ?? 0;
  const hasNuclearTech = playerNation.tech.unlocked.includes('nuclear_1');
  const moralePct = pState.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((pState.hp / pState.maxHp) * 100))) : 100;
  const validMissileTargets =
    isOwned && siloLvl >= 1
      ? PROVINCE_DEFS.filter(
          (p) =>
            !p.isSea &&
            p.id !== provId &&
            gameState.provinces[p.id]?.owner !== gameState.playerFaction &&
            getProvinceDistanceHops(provId, p.id) <=
              (siloLvl >= 2 && hasNuclearTech ? MISSILE_DEFS.nuclear.rangeHops : MISSILE_DEFS.conventional.rangeHops)
        )
      : [];
  const effectiveMissileTarget =
    validMissileTargets.some((p) => p.id === missileTarget)
      ? missileTarget
      : validMissileTargets[0]?.id ?? '';
  const neighbors = selectedUnit
    ? getNeighborsForDomain(
        selectedUnit.toProvinceId ?? selectedUnit.provinceId,
        UNIT_DEFS[selectedUnit.type].domain
      )
    : [];
  const stackNeighbors =
    !selectedUnit && friendlyStationaryHere.length > 1
      ? getNeighborsForDomain(provId, 'land').slice(0, 5)
      : [];

  return (
    <aside
      aria-label={selectedUnit ? 'Selected Unit Command' : 'Selected Province Command'}
      className="pointer-events-auto fixed bottom-14 left-2.5 z-20 w-[calc(100vw-20px)] max-w-[272px] max-h-[42vh] overflow-y-auto theater-scroll rounded-lg border border-sky-200/30 p-3 shadow-2xl sm:bottom-2.5 sm:max-h-[44vh]"
      style={{ backgroundColor: 'rgba(11, 24, 36, 0.94)' }}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-700/70 pb-2">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm border border-white/50"
              style={{ backgroundColor: fDef.color }}
            />
            <h2 className="font-display text-lg font-bold leading-none tracking-wide text-white">
              {selectedUnit ? UNIT_DEFS[selectedUnit.type].name : def.name}
            </h2>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-300">
            <span>{selectedUnit ? getFactionDef(selectedUnit.owner).name : def.countryLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{def.isSea ? 'Sea Zone' : `${def.vpValue} VP`}</span>
            {def.isCoastal && !def.isSea && (
              <>
                <span aria-hidden="true">·</span>
                <span>Port</span>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          aria-label="Close command panel"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-slate-700/60 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Selected Unit Details & Quick Deploy Buttons */}
      {selectedUnit && (
        <div className="mt-2.5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            {UNIT_ART[selectedUnit.type] && (
              <img
                src={UNIT_ART[selectedUnit.type]}
                alt={UNIT_DEFS[selectedUnit.type].name}
                referrerPolicy="no-referrer"
                className="h-14 w-14 shrink-0 rounded border border-slate-600/60 object-cover"
              />
            )}
            <div className="min-w-0 flex-1 text-xs">
              <div className="font-semibold text-sky-200">{UNIT_DEFS[selectedUnit.type].role}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono-nums text-[11px] text-slate-300">
                <span>
                  HP {Math.max(0, Math.round(selectedUnit.hp))}/{selectedUnit.maxHp}
                </span>
                <span>ATK {UNIT_DEFS[selectedUnit.type].attack}</span>
                <span>DEF {UNIT_DEFS[selectedUnit.type].defense}</span>
                {UNIT_DEFS[selectedUnit.type].range ? (
                  <span className="text-amber-300">RNG {UNIT_DEFS[selectedUnit.type].range}</span>
                ) : null}
              </div>
              {selectedUnit.toProvinceId && (
                <div className="mt-1 text-[11px] text-amber-300">
                  En route to {PROVINCE_MAP[selectedUnit.toProvinceId]?.name}
                </div>
              )}
            </div>
          </div>

          {selectedUnit.owner === gameState.playerFaction && neighbors.length > 0 && (
            <div>
              <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-300">
                <Crosshair className="h-3 w-3 text-sky-400" />
                Deploy / Attack Adjacent
              </div>
              <div className="flex flex-wrap gap-1">
                {neighbors.slice(0, 6).map((nid) => {
                  const nd = PROVINCE_MAP[nid];
                  const ns = gameState.provinces[nid];
                  if (!nd || !ns) return null;
                  return (
                    <button
                      key={nid}
                      type="button"
                      onClick={() => onOrderMove(selectedUnit.id, nid)}
                      className="rounded border border-slate-600/70 bg-slate-800/85 px-2 py-1 text-[11px] font-medium text-slate-100 hover:border-sky-400 hover:bg-sky-500/20 cursor-pointer whitespace-nowrap"
                    >
                      {nd.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Morale Bar & Assigned Officers */}
      {!def.isSea && !selectedUnit && (
        <div className="mt-2 space-y-1.5">
          {isVisible ? (
            <div className="flex items-center gap-2 text-[10px]">
              <span className="text-slate-400">Morale</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-800">
                <div
                  className={`h-full ${moralePct >= 70 ? 'bg-emerald-400' : moralePct >= 40 ? 'bg-amber-400' : 'bg-red-500'}`}
                  style={{ width: `${moralePct}%` }}
                />
              </div>
              <span className="font-mono-nums font-semibold text-slate-200">{moralePct}%</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 rounded border border-slate-700/80 bg-slate-900/65 px-2 py-1.5 text-[11px] text-slate-400">
              <EyeOff className="h-3.5 w-3.5 shrink-0" />
              <span>Out of recon range — move units closer to observe.</span>
            </div>
          )}

          {officersHere.length > 0 && (
            <div className="space-y-1">
              {officersHere.map((off) => {
                const oDef = getOfficerDef(off.id);
                if (!oDef) return null;
                return (
                  <div
                    key={off.id}
                    className="flex items-center justify-between rounded border border-amber-400/35 bg-amber-950/25 px-2 py-1 text-[10px]"
                  >
                    <div className="flex items-center gap-1.5 text-amber-200 font-semibold">
                      <Award className="h-3 w-3" />
                      <span>{oDef.callsign}</span>
                      <span className="font-mono-nums text-amber-300">Lv.{off.level}</span>
                    </div>
                    <span className="font-mono-nums text-emerald-300">
                      +{Math.round(getOfficerBonusValue(off) * 100)}% {oDef.bonusKind}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Stationed Units */}
      {isVisible && unitsHere.length > 0 && !selectedUnit && (
        <div className="mt-2.5">
          <div className="mb-1 text-[11px] font-semibold text-slate-300">
            Units in Sector ({unitsHere.length})
          </div>
          <div className="flex flex-wrap gap-1">
            {unitsHere.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => onSelectUnit(u.id)}
                className="flex items-center gap-1.5 rounded border border-slate-600/70 bg-slate-800/80 px-2 py-1 text-[11px] text-slate-100 hover:border-sky-400 cursor-pointer"
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: getFactionDef(u.owner).color }}
                />
                <span>{UNIT_DEFS[u.type].shortName}</span>
                <span className="font-mono-nums text-[10px] text-slate-400">
                  {Math.round(u.hp)}
                </span>
              </button>
            ))}
          </div>
          {stackNeighbors.length > 0 && (
            <div className="mt-2">
              <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-sky-300">
                <Crosshair className="h-3 w-3" />
                March Stack ({friendlyStationaryHere.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {stackNeighbors.map((nid) => {
                  const nd = PROVINCE_MAP[nid];
                  if (!nd) return null;
                  return (
                    <button
                      key={nid}
                      type="button"
                      onClick={() => onOrderStackMove(provId, nid)}
                      className="rounded border border-sky-400/40 bg-sky-950/40 px-2 py-0.5 text-[10px] font-medium text-sky-100 hover:border-sky-300 hover:bg-sky-500/25 cursor-pointer whitespace-nowrap"
                    >
                      {nd.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Recruit & Build (only for player-owned land provinces) */}
      {isOwned && !def.isSea && !selectedUnit && (
        <div className="mt-3 space-y-3">
          {/* Active Queue */}
          {pState.productionQueue.length > 0 && (
            <div className="rounded border border-sky-400/30 bg-sky-950/35 px-2.5 py-2 text-[11px]">
              <div className="font-semibold text-sky-200">Production Queue</div>
              {pState.productionQueue.map((item, idx) => {
                const label =
                  item.kind === 'unit' && item.unitType
                    ? UNIT_DEFS[item.unitType].name
                    : item.buildingType
                      ? BUILDING_DEFS[item.buildingType].name
                      : 'Item';
                const pct =
                  idx === 0
                    ? Math.min(
                        100,
                        Math.round((1 - item.remainingSec / Math.max(1, item.totalSec)) * 100)
                      )
                    : 0;
                return (
                  <div key={item.id} className="mt-1">
                    <div className="flex items-center justify-between text-slate-200">
                      <span className="truncate">{label}</span>
                      <span className="font-mono-nums text-sky-300">
                        {formatDuration(item.remainingSec)}
                      </span>
                    </div>
                    {idx === 0 && (
                      <div className="mt-1 h-1 w-full overflow-hidden rounded bg-slate-800">
                        <div className="h-full bg-sky-400" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Recruit Units */}
          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-slate-300">Recruit Forces</div>
            <div className="space-y-1">
              {UNIT_LIST.map((uType) => {
                const uDef = UNIT_DEFS[uType];
                const check = canRecruitUnit(uType, pState, playerNation);
                const costParts: Array<{ txt: string; short: boolean }> = [];
                if (uDef.cost.funds)
                  costParts.push({
                    txt: `$${uDef.cost.funds}`,
                    short: playerNation.resources.funds < uDef.cost.funds,
                  });
                if (uDef.cost.supplies)
                  costParts.push({
                    txt: `${uDef.cost.supplies}S`,
                    short: playerNation.resources.supplies < uDef.cost.supplies,
                  });
                if (uDef.cost.fuel)
                  costParts.push({
                    txt: `${uDef.cost.fuel}F`,
                    short: playerNation.resources.fuel < uDef.cost.fuel,
                  });
                if (uDef.cost.rare)
                  costParts.push({
                    txt: `${uDef.cost.rare}R`,
                    short: playerNation.resources.rare < uDef.cost.rare,
                  });
                if (uDef.cost.manpower)
                  costParts.push({
                    txt: `${uDef.cost.manpower}M`,
                    short: playerNation.resources.manpower < uDef.cost.manpower,
                  });

                return (
                  <button
                    key={uType}
                    type="button"
                    disabled={!check.ok}
                    onClick={() => onRecruit(def.id, uType)}
                    className={`w-full rounded border px-2 py-1.5 text-left text-xs transition-colors ${
                      check.ok
                        ? 'border-slate-600/70 bg-slate-800/80 text-white hover:border-sky-400 hover:bg-sky-500/15 cursor-pointer'
                        : 'border-slate-800 bg-slate-900/50 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold leading-tight">{uDef.name}</span>
                      {uDef.range ? (
                        <span className="shrink-0 font-mono-nums text-[9px] text-amber-300">
                          RNG {uDef.range}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-slate-400">
                      {check.ok ? uDef.role : check.reason}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-1.5 font-mono-nums text-[9px]">
                      {costParts.map((c, idx) => (
                        <span
                          key={idx}
                          className={c.short ? 'text-red-400' : 'text-emerald-300/90'}
                        >
                          {c.txt}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Infrastructure Upgrades */}
          <div>
            <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-300">
              <Shield className="h-3 w-3 text-amber-400" />
              Infrastructure
            </div>
            <div className="grid grid-cols-2 gap-1">
              {BUILDING_LIST.map((bType) => {
                const bDef = BUILDING_DEFS[bType];
                const lvl = pState.buildings[bType] ?? 0;
                const cost = getBuildingCost(bType, lvl);
                const invalidSea = bType === 'navalbase' && !def.isCoastal;
                const maxed = lvl >= bDef.maxLevel;
                const affordable = canAfford(playerNation.resources, cost);
                const disabled = invalidSea || maxed || !affordable;
                return (
                  <button
                    key={bType}
                    type="button"
                    disabled={disabled}
                    onClick={() => onBuild(def.id, bType)}
                    className={`rounded border px-2 py-1.5 text-left text-[11px] transition-colors ${
                      !disabled
                        ? 'border-slate-600/70 bg-slate-800/80 text-slate-100 hover:border-amber-400 cursor-pointer'
                        : 'border-slate-800 bg-slate-900/50 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{bDef.short}</span>
                      <span className="font-mono-nums text-[10px]">L{lvl}</span>
                    </div>
                    <div className="font-mono-nums text-[10px] text-slate-400">
                      {invalidSea ? 'Coastal only' : maxed ? 'Maxed' : `$${cost.funds}`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Strategic Missile Launch Controls */}
          {siloLvl >= 1 && validMissileTargets.length > 0 && (
            <div className="rounded border border-amber-400/35 bg-amber-950/20 p-2 space-y-1.5">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-amber-200">
                <Flame className="h-3 w-3 text-amber-400" />
                Missile Silo Lv.{siloLvl}
              </div>
              <select
                aria-label="Missile target province"
                value={effectiveMissileTarget}
                onChange={(e) => setMissileTarget(e.target.value)}
                className="w-full rounded border border-slate-600 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 outline-none focus:border-amber-400"
              >
                {validMissileTargets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({getProvinceDistanceHops(provId, t.id)}h)
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  disabled={!canAfford(playerNation.resources, MISSILE_DEFS.conventional.cost)}
                  onClick={() => onLaunchMissile(provId, effectiveMissileTarget, 'conventional')}
                  className="rounded border border-orange-400/50 bg-orange-600/80 px-2 py-1 text-[10px] font-bold text-white hover:bg-orange-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:border-slate-700 cursor-pointer"
                >
                  Ballistic (${MISSILE_DEFS.conventional.cost.funds})
                </button>
                <button
                  type="button"
                  disabled={
                    siloLvl < 2 ||
                    !hasNuclearTech ||
                    !canAfford(playerNation.resources, MISSILE_DEFS.nuclear.cost)
                  }
                  onClick={() => onLaunchMissile(provId, effectiveMissileTarget, 'nuclear')}
                  className="rounded border border-yellow-300/60 bg-amber-500 px-2 py-1 text-[10px] font-bold text-slate-950 hover:bg-yellow-400 disabled:bg-slate-800 disabled:text-slate-500 disabled:border-slate-700 cursor-pointer"
                >
                  {siloLvl < 2
                    ? 'Nuke (L2 Silo)'
                    : !hasNuclearTech
                      ? 'Nuke (Tech)'
                      : `Nuclear ($${MISSILE_DEFS.nuclear.cost.funds})`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
