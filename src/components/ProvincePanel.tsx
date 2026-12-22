import { Crosshair, Shield, X } from 'lucide-react';
import {
  BUILDING_DEFS,
  FACTION_DEFS,
  PROVINCE_MAP,
  UNIT_DEFS,
  UNIT_LIST,
} from '../game/mapData';
import {
  canAfford,
  canRecruitUnit,
  getBuildingCost,
  getNeighborsForDomain,
} from '../game/rules';
import { BuildingType, GameState, UnitType } from '../game/types';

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
  onClose: () => void;
}

export function ProvincePanel({
  gameState,
  onRecruit,
  onBuild,
  onSelectUnit,
  onOrderMove,
  onClose,
}: ProvincePanelProps) {
  const selectedUnit = gameState.selectedUnitId
    ? gameState.units.find((u) => u.id === gameState.selectedUnitId)
    : null;
  const provId = selectedUnit?.provinceId ?? gameState.selectedProvinceId;
  if (!provId) return null;

  const def = PROVINCE_MAP[provId];
  const pState = gameState.provinces[provId];
  if (!def || !pState) return null;

  const fDef = FACTION_DEFS[pState.owner];
  const playerNation = gameState.nations[gameState.playerFaction];
  const isOwned = pState.owner === gameState.playerFaction;
  const unitsHere = gameState.units.filter((u) => u.provinceId === provId);
  const neighbors = selectedUnit
    ? getNeighborsForDomain(
        selectedUnit.toProvinceId ?? selectedUnit.provinceId,
        UNIT_DEFS[selectedUnit.type].domain
      )
    : [];

  return (
    <aside
      aria-label={selectedUnit ? 'Selected Unit Command' : 'Selected Province Command'}
      className="pointer-events-auto fixed bottom-14 left-2.5 z-20 w-[calc(100vw-20px)] max-w-[300px] max-h-[46vh] overflow-y-auto theater-scroll rounded-lg border border-sky-200/30 p-3 shadow-2xl sm:bottom-2.5 sm:max-h-[58vh]"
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
            <span>{selectedUnit ? FACTION_DEFS[selectedUnit.owner].name : def.countryLabel}</span>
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
              <div className="mt-1 flex items-center gap-3 font-mono-nums text-[11px] text-slate-300">
                <span>
                  HP {Math.max(0, Math.round(selectedUnit.hp))}/{selectedUnit.maxHp}
                </span>
                <span>ATK {UNIT_DEFS[selectedUnit.type].attack}</span>
                <span>DEF {UNIT_DEFS[selectedUnit.type].defense}</span>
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

      {/* Stationed Units */}
      {unitsHere.length > 0 && !selectedUnit && (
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
                  style={{ backgroundColor: FACTION_DEFS[u.owner].color }}
                />
                <span>{UNIT_DEFS[u.type].shortName}</span>
                <span className="font-mono-nums text-[10px] text-slate-400">
                  {Math.round(u.hp)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Recruit & Build (only for player-owned land provinces) */}
      {isOwned && !def.isSea && !selectedUnit && (
        <div className="mt-3 space-y-3">
          {/* Active Queue */}
          {pState.productionQueue.length > 0 && (
            <div className="rounded border border-sky-400/30 bg-sky-950/35 px-2.5 py-2 text-[11px]">
              <div className="font-semibold text-sky-200">Production Queue</div>
              {pState.productionQueue.map((item) => {
                const label =
                  item.kind === 'unit' && item.unitType
                    ? UNIT_DEFS[item.unitType].name
                    : item.buildingType
                      ? BUILDING_DEFS[item.buildingType].name
                      : 'Item';
                return (
                  <div key={item.id} className="mt-1 flex items-center justify-between text-slate-200">
                    <span className="truncate">{label}</span>
                    <span className="font-mono-nums text-sky-300">
                      {Math.ceil(item.remainingSec)}s
                    </span>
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
                return (
                  <button
                    key={uType}
                    type="button"
                    disabled={!check.ok}
                    onClick={() => onRecruit(def.id, uType)}
                    className={`flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      check.ok
                        ? 'border-slate-600/70 bg-slate-800/80 text-white hover:border-sky-400 hover:bg-sky-500/15 cursor-pointer'
                        : 'border-slate-800 bg-slate-900/50 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold leading-tight">{uDef.name}</div>
                      <div className="truncate text-[10px] text-slate-400">
                        {check.ok ? uDef.role : check.reason}
                      </div>
                    </div>
                    <span className="font-mono-nums ml-2 shrink-0 text-[11px] text-emerald-300">
                      ${uDef.cost.funds}
                    </span>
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
              {(['industry', 'airbase', 'navalbase', 'fort'] as BuildingType[]).map((bType) => {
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
        </div>
      )}
    </aside>
  );
}
