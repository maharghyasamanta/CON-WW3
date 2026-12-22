import React, { useMemo, useState } from 'react';
import {
  Crosshair,
  Flame,
  Navigation,
  Scissors,
  Shield,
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
  isHostile,
} from '../game/rules';
import { GameState, LoadoutId, UnitEntity } from '../game/types';
import { NationFlag } from './NationFlag';

interface ArmyBarProps {
  gameState: GameState;
  unit: UnitEntity;
  onClose: () => void;
  onIssueMove: (unitId: string, targetProvinceId: string) => void;
  onIssueAttack: (unitId: string, targetProvinceId: string) => void;
  onSplitArmy: (unitId: string) => void;
  onSetLoadout: (unitId: string, loadout: LoadoutId) => void;
  onToggleBoost: (unitId: string) => void;
  onFocusProvince: (provinceId: string) => void;
}

const LOADOUT_LIST = Object.values(LOADOUT_DEFS);

export const ArmyBar: React.FC<ArmyBarProps> = ({
  gameState,
  unit,
  onClose,
  onIssueMove,
  onIssueAttack,
  onSplitArmy,
  onSetLoadout,
  onToggleBoost,
  onFocusProvince,
}) => {
  const [moveTargetId, setMoveTargetId] = useState<string>('');
  const def = UNIT_DEFS[unit.type];
  const nation = gameState.nations[unit.owner];
  const fDef = getFactionDef(unit.owner);
  const stats = getArmyCombatStats(unit, nation, gameState);
  const isPlayerUnit = unit.owner === gameState.playerFaction;

  const currentProv = PROVINCE_MAP[unit.provinceId];
  const destProv = unit.toProvinceId
    ? PROVINCE_MAP[unit.path[unit.path.length - 1] ?? unit.toProvinceId]
    : null;
  const etaSec = estimateRouteEtaSec(unit, nation);

  const reachableNeighbors = useMemo(() => {
    const ids = getNeighborsForDomain(unit.toProvinceId ?? unit.provinceId, def.domain);
    return ids
      .map((id) => ({ id, pDef: PROVINCE_MAP[id], pState: gameState.provinces[id] }))
      .filter((x) => Boolean(x.pDef && x.pState));
  }, [def.domain, gameState.provinces, unit.provinceId, unit.toProvinceId]);

  const attackTargets = useMemo(() => {
    return reachableNeighbors.filter(({ id, pState }) => {
      if (!pState) return false;
      const hostileProv =
        pState.owner !== unit.owner &&
        (pState.owner === 'neutral' || isHostile(gameState, unit.owner, pState.owner));
      const enemyPresent = gameState.units.some(
        (u) => u.hp > 0 && u.provinceId === id && isHostile(gameState, unit.owner, u.owner)
      );
      return hostileProv || enemyPresent;
    });
  }, [gameState, reachableNeighbors, unit.owner]);

  const hpPct = Math.max(0, Math.min(100, Math.round((unit.hp / Math.max(1, unit.maxHp)) * 100)));
  const canSplit =
    isPlayerUnit &&
    !unit.toProvinceId &&
    (unit.size >= 2 || unit.hp >= Math.max(40, Math.round(def.maxHp * 0.45)));
  const localPState = gameState.provinces[unit.provinceId];
  const terrainLabel = currentProv && !currentProv.isSea
    ? TERRAIN_MODIFIERS[currentProv.terrain ?? 'plains'].label
    : 'Sea Zone';
  const healPerDay = getProvinceHealingPerDay(gameState, localPState, unit.owner, def.domain);
  const aaReloadSec = Math.ceil(unit.aaCooldownSec ?? 0);

  return (
    <div
      role="region"
      aria-label="Selected Army Controls"
      className="fixed bottom-12 left-4 z-20 w-[440px] max-w-[92vw] rounded-2xl border border-slate-200 bg-white/95 p-4 text-slate-900 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <NationFlag factionId={unit.owner} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-sm font-bold text-slate-900">{unit.name}</h3>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-nums text-[10px] font-bold text-slate-700">
                x{unit.size}
              </span>
              {unit.vetRank > 0 && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono-nums text-[10px] font-bold text-amber-800">
                  ★{unit.vetRank}
                </span>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-500">
          <span>
            Terrain: <strong className="text-slate-700">{terrainLabel}</strong>
          </span>
          <div className="flex items-center gap-2">
            {healPerDay > 0 && (
              <span className="font-mono-nums font-semibold text-emerald-700">
                Heal +{Math.round(healPerDay * 10) / 10} HP/d
              </span>
            )}
            {aaReloadSec > 0 && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono-nums font-bold text-amber-800">
                AA Reload {aaReloadSec}s
              </span>
            )}
          </div>
        </div>
      </div>
            <div className="text-[11px] text-slate-500">
              {fDef.shortName} · {def.name} @{' '}
              <button
                type="button"
                onClick={() => onFocusProvince(unit.provinceId)}
                className="font-semibold text-blue-600 hover:underline cursor-pointer"
              >
                {currentProv?.name ?? unit.provinceId}
              </button>
              {destProv && (
                <span className="font-mono-nums text-emerald-700">
                  {' '}
                  → {destProv.name} (ETA {formatDuration(etaSec)})
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close army bar"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-500 hover:bg-slate-100 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* HP + Combat Stats */}
      <div className="mt-3 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-600">Combat Strength</span>
          <span className="font-mono-nums font-bold text-slate-800">
            {Math.ceil(unit.hp)} / {unit.maxHp} HP ({hpPct}%)
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full transition-all ${
              hpPct > 60 ? 'bg-emerald-500' : hpPct > 30 ? 'bg-amber-500' : 'bg-red-500'
            }`}
            style={{ width: `${hpPct}%` }}
          />
        </div>

        <div className="grid grid-cols-4 gap-1.5 pt-1 text-center">
          <div className="rounded-xl border border-slate-200 bg-slate-50 py-1.5">
            <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-slate-500">
              <Sword className="h-3 w-3 text-red-500" /> ATK
            </div>
            <div className="font-mono-nums text-xs font-bold text-slate-900">{stats.attack}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 py-1.5">
            <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-slate-500">
              <Shield className="h-3 w-3 text-blue-600" /> DEF
            </div>
            <div className="font-mono-nums text-xs font-bold text-slate-900">{stats.defense}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 py-1.5">
            <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-slate-500">
              <Zap className="h-3 w-3 text-amber-500" /> SPD
            </div>
            <div className="font-mono-nums text-xs font-bold text-slate-900">{stats.speed}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 py-1.5">
            <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-slate-500">
              EFF
            </div>
            <div className="font-mono-nums text-xs font-bold text-emerald-700">
              {stats.efficiencyPct}%
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-[10px] font-medium text-slate-600">
          <span>
            Terrain: <strong className="text-slate-800">{terrainLabel}</strong>
          </span>
          {healPerDay > 0 ? (
            <span className="font-mono-nums font-semibold text-emerald-700">
              Heal +{healPerDay} HP/d
            </span>
          ) : (
            <span className="text-slate-400">No field healing</span>
          )}
          {aaReloadSec > 0 && (
            <span className="font-mono-nums font-semibold text-amber-700">
              AA Reload {aaReloadSec}s
            </span>
          )}
        </div>
      </div>

      {/* Tactical Actions */}
      {isPlayerUnit ? (
        <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
          {/* Move + Boost + Split Row */}
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Move destination"
              value={moveTargetId}
              onChange={(e) => setMoveTargetId(e.target.value)}
              className="min-w-[140px] flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
            >
              <option value="">Move to sector...</option>
              {reachableNeighbors.map(({ id, pDef, pState }) => (
                <option key={id} value={id}>
                  {pDef?.name} ({getFactionDef(pState?.owner ?? 'neutral').shortName})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!moveTargetId}
              onClick={() => {
                if (moveTargetId) onIssueMove(unit.id, moveTargetId);
              }}
              className="whitespace-nowrap inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer"
            >
              <Navigation className="h-3.5 w-3.5" />
              Move
            </button>

            <button
              type="button"
              onClick={() => onToggleBoost(unit.id)}
              title="Forced March: +35% speed (consumes fuel faster)"
              className={`whitespace-nowrap inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                unit.boostActive
                  ? 'border-amber-500 bg-amber-500 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              {unit.boostActive ? 'Boost ON' : 'Boost'}
            </button>

            <button
              type="button"
              disabled={!canSplit}
              onClick={() => onSplitArmy(unit.id)}
              title={canSplit ? 'Split into two detachments' : 'Stop moving & maintain strength to split'}
              className="whitespace-nowrap inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
            >
              <Scissors className="h-3.5 w-3.5" />
              Split
            </button>
          </div>

          {/* Loadout & Direct Attack */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500">Loadout:</span>
              <select
                aria-label="Army loadout"
                value={unit.loadout ?? 'standard'}
                onChange={(e) => onSetLoadout(unit.id, e.target.value as LoadoutId)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 outline-none focus:border-blue-500"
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
            </div>

            {attackTargets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {attackTargets.slice(0, 2).map(({ id, pDef }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onIssueAttack(unit.id, id)}
                    className="whitespace-nowrap inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                  >
                    <Crosshair className="h-3 w-3" />
                    Attack {pDef?.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-400">
            Right-click any reachable province on the map to plot an instant movement route.
          </p>
        </div>
      ) : (
        <div className="mt-3 border-t border-slate-200 pt-2 text-[11px] text-slate-500">
          {gameState.gameMode === 'spectator'
            ? `AI-commanded regiment (${fDef.shortName}) — switch focus nation top-left to issue manual orders`
            : 'Hostile/Neutral formation intelligence'}
        </div>
      )}
    </div>
  );
};
