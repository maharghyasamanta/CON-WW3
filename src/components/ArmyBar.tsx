import React, { useMemo, useState } from 'react';
import {
  Anchor,
  Crosshair,
  Flame,
  Layers,
  Navigation,
  Plane,
  Radar,
  Route,
  Scissors,
  Shield,
  Square,
  Sword,
  X,
  Zap,
} from 'lucide-react';
import {
  LOADOUT_DEFS,
  PROVINCE_MAP,
  TECH_MAP,
  TERRAIN_MODIFIERS,
  UNIT_DEFS,
  getFactionDef,
} from '../game/mapData';
import {
  estimateRouteEtaSec,
  formatDuration,
  getArmyCombatStats,
  getNeighborsForDomain,
  getProvinceHealingPerDay,
  getTeamUpRemainingSec,
  hasAirfield,
  isAirliftEdge,
  isHostile,
  isIslandProvince,
  isTeamUpActive,
} from '../game/rules';
import { GameState, LoadoutId, MapArtStyle, UnitEntity } from '../game/types';
import { NationFlag } from './NationFlag';

export type ArmyCommandMode = 'default' | 'move' | 'attack' | 'waypoint' | 'patrol';

interface ArmyBarProps {
  gameState: GameState;
  units: UnitEntity[];
  artStyle?: MapArtStyle;
  hasRightPanel?: boolean;
  commandMode: ArmyCommandMode;
  onChangeCommandMode: (mode: ArmyCommandMode) => void;
  onClose: () => void;
  onRemoveFromSelection: (unitId: string) => void;
  onIsolateUnit: (unitId: string) => void;
  onSelectStack: (unitIds: string[]) => void;
  onIssueMove: (unitIds: string[], targetProvinceId: string) => void;
  onIssueAttack: (unitIds: string[], targetProvinceId: string) => void;
  onStopUnits: (unitIds: string[]) => void;
  onSplitArmy: (unitId: string) => void;
  onSetLoadout: (unitIds: string[], loadout: LoadoutId) => void;
  onToggleBoost: (unitIds: string[]) => void;
  onFocusProvince: (provinceId: string) => void;
}

const LOADOUT_LIST = Object.values(LOADOUT_DEFS);

export const ArmyBar: React.FC<ArmyBarProps> = ({
  gameState,
  units,
  artStyle = 'road',
  hasRightPanel = false,
  commandMode,
  onChangeCommandMode,
  onClose,
  onRemoveFromSelection,
  onIsolateUnit,
  onSelectStack,
  onIssueMove,
  onIssueAttack,
  onStopUnits,
  onSplitArmy,
  onSetLoadout,
  onToggleBoost,
  onFocusProvince,
}) => {
  const [moveTargetId, setMoveTargetId] = useState<string>('');
  const primary = units[0];
  const isGroup = units.length > 1;
  const tactical = artStyle === 'tactical';

  const unitIds = useMemo(() => units.map((u) => u.id), [units]);
  const ownerId = primary.owner;
  const isPlayerUnit = units.every((u) => u.owner === gameState.playerFaction);
  const nation = gameState.nations[ownerId];
  const fDef = getFactionDef(ownerId);
  const primaryDef = UNIT_DEFS[primary.type];
  const allAir = units.every((u) => UNIT_DEFS[u.type].domain === 'air');
  const allSea = units.every((u) => UNIT_DEFS[u.type].domain === 'sea');
  const sameProvince = units.every((u) => u.provinceId === primary.provinceId);
  const truceActive = isTeamUpActive(gameState);
  const truceSec = getTeamUpRemainingSec(gameState);

  const combined = useMemo(() => {
    let atk = 0;
    let defVal = 0;
    let minSpd = Infinity;
    let effSum = 0;
    let hp = 0;
    let maxHp = 0;
    let totalSize = 0;
    let anyBoost = false;
    let anyMoving = false;
    let maxAaReload = 0;

    for (const u of units) {
      const s = getArmyCombatStats(u, gameState.nations[u.owner], gameState);
      atk += s.attack;
      defVal += s.defense;
      minSpd = Math.min(minSpd, s.speed);
      effSum += s.efficiencyPct;
      hp += u.hp;
      maxHp += u.maxHp;
      totalSize += u.size ?? 1;
      if (u.boostActive) anyBoost = true;
      if (u.toProvinceId || u.path.length > 0) anyMoving = true;
      maxAaReload = Math.max(maxAaReload, Math.ceil(u.aaCooldownSec ?? 0));
    }

    return {
      attack: Math.round(atk),
      defense: Math.round(defVal),
      speed: minSpd === Infinity ? 0 : Math.round(minSpd * 100) / 100,
      efficiencyPct: Math.round(effSum / Math.max(1, units.length)),
      hp: Math.ceil(hp),
      maxHp: Math.max(1, maxHp),
      totalSize,
      anyBoost,
      anyMoving,
      maxAaReload,
    };
  }, [gameState, units]);

  const hpPct = Math.max(0, Math.min(100, Math.round((combined.hp / combined.maxHp) * 100)));

  const currentProv = PROVINCE_MAP[primary.provinceId];
  const totalLegs = (primary.toProvinceId ? 1 : 0) + primary.path.length;
  const destId =
    primary.path.length > 0 ? primary.path[primary.path.length - 1] : primary.toProvinceId;
  const destProv = destId ? PROVINCE_MAP[destId] : null;
  const etaSec = isGroup
    ? Math.max(...units.map((u) => estimateRouteEtaSec(u, gameState.nations[u.owner])))
    : estimateRouteEtaSec(primary, nation);

  const reachableNeighbors = useMemo(() => {
    const startId = primary.toProvinceId ?? primary.provinceId;
    const ids = getNeighborsForDomain(startId, primaryDef.domain, gameState);
    return ids
      .map((id) => ({
        id,
        pDef: PROVINCE_MAP[id],
        pState: gameState.provinces[id],
        isAirlift: primaryDef.domain === 'land' && isAirliftEdge(startId, id),
      }))
      .filter((x) => Boolean(x.pDef && x.pState));
  }, [gameState, primary.provinceId, primary.toProvinceId, primaryDef.domain]);

  const onIsland = primaryDef.domain === 'land' && isIslandProvince(primary.provinceId);
  const islandHasAirfield = onIsland && hasAirfield(gameState, primary.provinceId);

  const attackTargets = useMemo(() => {
    return reachableNeighbors.filter(({ id, pState }) => {
      if (!pState) return false;
      const hostileProv =
        pState.owner !== ownerId &&
        (pState.owner === 'neutral' || isHostile(gameState, ownerId, pState.owner));
      const enemyPresent = gameState.units.some(
        (u) => u.hp > 0 && u.provinceId === id && isHostile(gameState, ownerId, u.owner)
      );
      return hostileProv || enemyPresent;
    });
  }, [gameState, ownerId, reachableNeighbors]);

  const sameProvFriendly = useMemo(() => {
    return gameState.units.filter(
      (u) =>
        u.hp > 0 &&
        u.owner === ownerId &&
        u.provinceId === primary.provinceId &&
        !u.toProvinceId === !primary.toProvinceId
    );
  }, [gameState.units, ownerId, primary.provinceId, primary.toProvinceId]);

  const canSelectFullStack =
    isPlayerUnit && sameProvince && sameProvFriendly.length > units.length;

  const canSplit =
    !isGroup &&
    isPlayerUnit &&
    !primary.toProvinceId &&
    (primary.size >= 2 || primary.hp >= Math.max(40, Math.round(primaryDef.maxHp * 0.45)));

  const localPState = gameState.provinces[primary.provinceId];
  const terrainLabel =
    currentProv && !currentProv.isSea
      ? TERRAIN_MODIFIERS[currentProv.terrain ?? 'plains'].label
      : 'Sea Zone';
  const healPerDay = getProvinceHealingPerDay(gameState, localPState, ownerId, primaryDef.domain);

  const cmdHint =
    commandMode === 'move'
      ? `Click any province to move ${isGroup ? `all ${units.length} units` : 'unit'} there.`
      : commandMode === 'attack'
        ? `Click an enemy sector for ${isGroup ? `all ${units.length} units` : 'unit'} to attack.`
        : commandMode === 'waypoint'
          ? 'Click provinces in sequence to chain waypoints onto selected units.'
          : commandMode === 'patrol'
            ? 'Click an air corridor to deploy patrol ring & intercept.'
            : null;

  const DomainIcon = allAir ? Plane : allSea ? Anchor : isGroup ? Layers : Shield;

  return (
    <div
      role="region"
      aria-label="Selected Army Controls"
      className={`fixed bottom-12 z-20 flex flex-col items-center max-w-[94vw] transition-all ${
        hasRightPanel ? 'left-[max(16px,calc((100vw-376px)/2-295px))]' : 'left-1/2 -translate-x-1/2'
      } w-[590px]`}
    >
      {/* Floating Command Action Strip */}
      {isPlayerUnit && (
        <div className="mb-1.5 flex flex-wrap items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => onChangeCommandMode(commandMode === 'move' ? 'default' : 'move')}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold shadow-md transition cursor-pointer ${
              commandMode === 'move'
                ? 'border-blue-400 bg-blue-600 text-white ring-2 ring-blue-300/60'
                : tactical
                  ? 'border-slate-500/80 bg-slate-800/95 text-slate-100 hover:bg-slate-700'
                  : 'border-slate-200 bg-white/95 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Navigation className="h-3.5 w-3.5" />
            Move
          </button>

          <button
            type="button"
            disabled={truceActive}
            title={truceActive ? `Attacks locked during Team-Up Truce (${truceSec}s left)` : undefined}
            onClick={() => onChangeCommandMode(commandMode === 'attack' ? 'default' : 'attack')}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold shadow-md transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
              commandMode === 'attack' && !truceActive
                ? 'border-red-400 bg-red-600 text-white ring-2 ring-red-300/60'
                : tactical
                  ? 'border-slate-500/80 bg-slate-800/95 text-red-300 hover:bg-slate-700'
                  : 'border-slate-200 bg-white/95 text-red-700 hover:bg-red-50'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            {truceActive ? `Truce ${truceSec}s` : 'Attack'}
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeCommandMode(commandMode === 'waypoint' ? 'default' : 'waypoint')
            }
            title="Chain multiple province destinations onto selected units"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold shadow-md transition cursor-pointer ${
              commandMode === 'waypoint'
                ? 'border-cyan-400 bg-cyan-600 text-white ring-2 ring-cyan-300/60'
                : tactical
                  ? 'border-slate-500/80 bg-slate-800/95 text-cyan-200 hover:bg-slate-700'
                  : 'border-slate-200 bg-white/95 text-sky-700 hover:bg-sky-50'
            }`}
          >
            <Route className="h-3.5 w-3.5" />
            Waypoint
          </button>

          {allAir && (
            <button
              type="button"
              onClick={() => onChangeCommandMode(commandMode === 'patrol' ? 'default' : 'patrol')}
              title="Project radar patrol ring and fly to corridor"
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold shadow-md transition cursor-pointer ${
                commandMode === 'patrol'
                  ? 'border-emerald-400 bg-emerald-600 text-white ring-2 ring-emerald-300/60'
                  : tactical
                    ? 'border-slate-500/80 bg-slate-800/95 text-emerald-300 hover:bg-slate-700'
                    : 'border-slate-200 bg-white/95 text-emerald-700 hover:bg-emerald-50'
              }`}
            >
              <Radar className="h-3.5 w-3.5" />
              Patrol
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleBoost(unitIds)}
            title="Forced March: +35% speed (consumes fuel faster)"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold shadow-md transition cursor-pointer ${
              combined.anyBoost
                ? 'border-amber-400 bg-amber-500 text-white'
                : tactical
                  ? 'border-slate-500/80 bg-slate-800/95 text-amber-200 hover:bg-slate-700'
                  : 'border-slate-200 bg-white/95 text-amber-700 hover:bg-amber-50'
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            {combined.anyBoost ? 'Boost ON' : 'Boost'}
          </button>

          <button
            type="button"
            disabled={!canSplit}
            onClick={() => onSplitArmy(primary.id)}
            title={
              isGroup
                ? 'Select a single unit to split'
                : canSplit
                  ? 'Split into two detachments'
                  : 'Stop moving & maintain strength to split'
            }
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold shadow-md transition disabled:opacity-40 cursor-pointer ${
              tactical
                ? 'border-slate-500/80 bg-slate-800/95 text-slate-100 hover:bg-slate-700'
                : 'border-slate-200 bg-white/95 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Scissors className="h-3.5 w-3.5" />
            Split
          </button>

          <button
            type="button"
            disabled={!combined.anyMoving}
            onClick={() => {
              onStopUnits(unitIds);
              onChangeCommandMode('default');
            }}
            title="Halt movement and clear queued waypoints"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold shadow-md transition disabled:opacity-45 cursor-pointer ${
              tactical
                ? 'border-slate-500/80 bg-slate-800/95 text-slate-200 hover:bg-slate-700'
                : 'border-slate-200 bg-white/95 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Square className="h-3 w-3 fill-current" />
            Stop
          </button>
        </div>
      )}

      {/* Command Mode Prompt Banner */}
      {cmdHint && (
        <div
          className={`mb-1.5 rounded-full px-3 py-0.5 text-[10.5px] font-semibold shadow ${
            commandMode === 'attack'
              ? 'bg-red-600 text-white'
              : commandMode === 'waypoint'
                ? 'bg-cyan-700 text-white'
                : commandMode === 'patrol'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-blue-600 text-white'
          }`}
        >
          {cmdHint} · ESC to cancel
        </div>
      )}

      {/* Main Horizontal Command Card */}
      <div
        className={`w-full overflow-hidden rounded-xl border shadow-2xl ${
          tactical
            ? 'border-slate-500/70 bg-slate-900/95 text-slate-100'
            : 'border-slate-200 bg-white/95 text-slate-900'
        }`}
      >
        {/* Title Strip */}
        <div
          className={`flex items-center justify-between gap-2 border-b px-3 py-1.5 ${
            tactical ? 'border-slate-700/80 bg-slate-800/90' : 'border-slate-200 bg-slate-50/90'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <NationFlag factionId={ownerId} size="sm" />
            <h3 className="truncate text-[13px] font-bold">
              {isGroup ? `Combined Task Force (${units.length} units)` : primary.name}
            </h3>
            <span
              className={`rounded px-1.5 py-0.5 font-mono-nums text-[10px] font-bold ${
                tactical ? 'bg-slate-700 text-sky-200' : 'bg-slate-200/80 text-slate-700'
              }`}
            >
              x{combined.totalSize}
            </span>
            {!isGroup && primary.vetRank > 0 && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono-nums text-[10px] font-bold text-amber-500">
                ★{primary.vetRank}
              </span>
            )}
            <span
              className={`hidden sm:inline truncate text-[11px] ${
                tactical ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              {isGroup
                ? `${fDef.shortName} · ${sameProvince ? currentProv?.name ?? primary.provinceId : 'Multi-sector'}`
                : `${fDef.shortName} · ${primaryDef.name}`}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canSelectFullStack && (
              <button
                type="button"
                onClick={() => onSelectStack(sameProvFriendly.map((u) => u.id))}
                className="rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-blue-700 cursor-pointer"
              >
                Select Stack ({sameProvFriendly.length})
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close army bar"
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border cursor-pointer ${
                tactical
                  ? 'border-slate-600 text-slate-300 hover:bg-slate-700'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-100'
              }`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Multi-Unit Composition Strip (when 2+ units selected) */}
        {isGroup && (
          <div
            className={`flex flex-wrap items-center gap-1 border-b px-2.5 py-1.5 ${
              tactical ? 'border-slate-700/70 bg-slate-900/70' : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            {units.map((u) => (
              <div
                key={u.id}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                  tactical
                    ? 'border-slate-600 bg-slate-800 text-slate-100'
                    : 'border-slate-300 bg-white text-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onIsolateUnit(u.id)}
                  title="Select only this unit"
                  className="hover:underline cursor-pointer"
                >
                  {UNIT_DEFS[u.type].shortName} x{u.size} ({Math.ceil(u.hp)})
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveFromSelection(u.id)}
                  aria-label={`Remove ${u.name} from selection`}
                  className="opacity-65 hover:opacity-100 cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* 3-Column Body */}
        <div className="grid grid-cols-[124px_1fr_195px] gap-2.5 p-2.5 max-sm:grid-cols-1">
          {/* Column 1: Unit Emblem Card + HP Bar */}
          <div className="flex flex-col justify-between gap-1.5">
            <div
              className="relative flex h-[62px] flex-col items-center justify-center rounded-lg border overflow-hidden"
              style={{
                borderColor: fDef.color,
                background: tactical
                  ? `linear-gradient(135deg, ${fDef.color}33, #0f172a)`
                  : `linear-gradient(135deg, ${fDef.color}22, #f8fafc)`,
              }}
            >
              <DomainIcon
                className="h-7 w-7"
                style={{ color: tactical ? '#e2e8f0' : fDef.color }}
              />
              <span
                className={`mt-0.5 text-[9.5px] font-bold uppercase tracking-wider ${
                  tactical ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {isGroup ? `${units.length} UNITS` : primaryDef.shortName}
              </span>
              {!isGroup && sameProvFriendly.length > 1 && (
                <span
                  className="absolute right-1 top-1 rounded px-1 font-mono-nums text-[9px] font-bold text-white"
                  style={{ backgroundColor: fDef.color }}
                >
                  {sameProvFriendly.length} stack
                </span>
              )}
            </div>

            <div>
              <div className="mb-0.5 flex items-center justify-between text-[9.5px] font-semibold">
                <span className={tactical ? 'text-slate-400' : 'text-slate-500'}>
                  {isGroup ? 'Total HP' : 'HP'}
                </span>
                <span className="font-mono-nums">
                  {combined.hp}/{combined.maxHp}
                </span>
              </div>
              <div
                className={`h-1.5 w-full overflow-hidden rounded-full ${
                  tactical ? 'bg-slate-700' : 'bg-slate-200'
                }`}
              >
                <div
                  className={`h-full transition-all ${
                    hpPct > 60 ? 'bg-emerald-500' : hpPct > 30 ? 'bg-amber-500' : 'bg-red-500'
                  }`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Column 2: 4-Stat Grid + Terrain/Healing Chips + Dispatch */}
          <div className="flex flex-col justify-between gap-1.5 min-w-0">
            <div className="grid grid-cols-4 gap-1 text-center">
              <div
                className={`rounded-lg border py-1 ${
                  tactical ? 'border-slate-700 bg-slate-800/80' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-center gap-0.5 text-[9px] font-semibold text-red-400">
                  <Sword className="h-2.5 w-2.5" /> ATK
                </div>
                <div className="font-mono-nums text-xs font-bold">{combined.attack}</div>
              </div>
              <div
                className={`rounded-lg border py-1 ${
                  tactical ? 'border-slate-700 bg-slate-800/80' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-center gap-0.5 text-[9px] font-semibold text-sky-400">
                  <Shield className="h-2.5 w-2.5" /> DEF
                </div>
                <div className="font-mono-nums text-xs font-bold">{combined.defense}</div>
              </div>
              <div
                className={`rounded-lg border py-1 ${
                  tactical ? 'border-slate-700 bg-slate-800/80' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-center gap-0.5 text-[9px] font-semibold text-amber-400">
                  <Zap className="h-2.5 w-2.5" /> SPD
                </div>
                <div className="font-mono-nums text-xs font-bold">{combined.speed}</div>
              </div>
              <div
                className={`rounded-lg border py-1 ${
                  tactical ? 'border-slate-700 bg-slate-800/80' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="text-[9px] font-semibold text-emerald-400">EFF</div>
                <div className="font-mono-nums text-xs font-bold text-emerald-500">
                  {combined.efficiencyPct}%
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[9.5px] font-medium">
              <span
                className={`rounded border px-1.5 py-0.5 ${
                  tactical
                    ? 'border-slate-700 bg-slate-800 text-slate-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                {sameProvince ? (
                  <>
                    Terrain: <strong>{terrainLabel}</strong>
                  </>
                ) : (
                  'Shift+Click pins to add/remove'
                )}
              </span>
              {sameProvince && healPerDay > 0 && (
                <span className="rounded border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 font-mono-nums font-semibold text-emerald-500">
                  Heal +{Math.round(healPerDay * 10) / 10} HP/d
                </span>
              )}
              {combined.maxAaReload > 0 && (
                <span className="rounded border border-amber-500/40 bg-amber-500/20 px-1.5 py-0.5 font-mono-nums font-bold text-amber-400">
                  AA Reload {combined.maxAaReload}s
                </span>
              )}
              {onIsland && (
                <span
                  className={`rounded border px-1.5 py-0.5 font-semibold ${
                    islandHasAirfield
                      ? 'border-sky-400/50 bg-sky-500/15 text-sky-600'
                      : 'border-amber-400/60 bg-amber-500/15 text-amber-700'
                  }`}
                >
                  {islandHasAirfield ? '✈ Airlift Ready' : '✈ Build Airfield to leave island'}
                </span>
              )}
            </div>

            {isPlayerUnit && (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Move destination"
                  value={moveTargetId}
                  onChange={(e) => setMoveTargetId(e.target.value)}
                  className={`min-w-0 flex-1 rounded-md border px-2 py-1 text-[10.5px] outline-none ${
                    tactical
                      ? 'border-slate-600 bg-slate-800 text-slate-100 focus:border-sky-400'
                      : 'border-slate-300 bg-white text-slate-800 focus:border-blue-500'
                  }`}
                >
                  <option value="">
                    {isGroup ? `Dispatch all ${units.length} to...` : 'Dispatch to...'}
                  </option>
                  {reachableNeighbors.map(({ id, pDef, pState, isAirlift }) => (
                    <option key={id} value={id}>
                      {isAirlift ? '✈ ' : ''}
                      {pDef?.name} ({getFactionDef(pState?.owner ?? 'neutral').shortName})
                      {isAirlift ? ' [Airlift]' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!moveTargetId}
                  onClick={() => moveTargetId && onIssueMove(unitIds, moveTargetId)}
                  className="rounded-md bg-blue-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer"
                >
                  Go
                </button>
              </div>
            )}
          </div>

          {/* Column 3: Activity Status / Route ETA / Loadout */}
          <div
            className={`flex flex-col justify-between gap-1 rounded-lg border p-2 text-[10.5px] ${
              tactical ? 'border-slate-700 bg-slate-800/75' : 'border-slate-200 bg-slate-50/90'
            }`}
          >
            <div>
              <div
                className={`text-[9px] font-bold uppercase tracking-wider ${
                  tactical ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                Activity
              </div>
              {combined.anyMoving && destProv ? (
                <div className="mt-0.5 space-y-0.5">
                  <div className="font-semibold text-sky-400 truncate">
                    → {destProv.name}
                    {totalLegs > 1 ? ` (${totalLegs} legs)` : ''}
                  </div>
                  <div className="font-mono-nums text-[10px] text-emerald-500">
                    Est. Arrival: {formatDuration(etaSec)}
                  </div>
                </div>
              ) : (
                <div className="mt-0.5">
                  Holding at{' '}
                  <button
                    type="button"
                    onClick={() => onFocusProvince(primary.provinceId)}
                    className="font-semibold text-sky-400 hover:underline cursor-pointer"
                  >
                    {currentProv?.name ?? primary.provinceId}
                  </button>
                </div>
              )}
            </div>

            {isPlayerUnit ? (
              <div className="flex flex-col gap-1">
                <select
                  aria-label="Army loadout"
                  value={primary.loadout ?? 'standard'}
                  onChange={(e) => onSetLoadout(unitIds, e.target.value as LoadoutId)}
                  className={`w-full rounded border px-1.5 py-0.5 text-[10px] font-medium outline-none ${
                    tactical
                      ? 'border-slate-600 bg-slate-900 text-slate-200'
                      : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  {LOADOUT_LIST.map((ld) => {
                    const locked = Boolean(
                      ld.requiresTech && !nation.tech.unlocked.includes(ld.requiresTech)
                    );
                    return (
                      <option key={ld.id} value={ld.id} disabled={locked}>
                        {ld.shortName}
                        {locked
                          ? ` (Needs ${TECH_MAP[ld.requiresTech!]?.name ?? ld.requiresTech})`
                          : ''}
                      </option>
                    );
                  })}
                </select>

                {attackTargets.length > 0 && !truceActive && (
                  <button
                    type="button"
                    onClick={() => onIssueAttack(unitIds, attackTargets[0].id)}
                    className="w-full truncate rounded bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-red-700 cursor-pointer"
                  >
                    {isGroup ? `Attack (${units.length}) → ` : 'Attack '}
                    {attackTargets[0].pDef?.name}
                  </button>
                )}
              </div>
            ) : (
              <div className={`text-[9.5px] ${tactical ? 'text-slate-400' : 'text-slate-500'}`}>
                {gameState.gameMode === 'spectator'
                  ? 'AI unit — switch focus top-left to override'
                  : 'Foreign regiment intel'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
