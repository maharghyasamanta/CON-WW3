import React, { useMemo, useState } from 'react';
import {
  Building2,
  Coins,
  Flag,
  Hammer,
  Settings,
  Star,
  Users,
  X,
} from 'lucide-react';
import {
  BUILDING_DEFS,
  BUILDING_LIST,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  RESOURCE_META,
  TERRAIN_MODIFIERS,
  UNIT_LIST,
  getFactionDef,
} from '../game/mapData';
import {
  canAfford,
  canRecruitUnit,
  formatDuration,
  getBuildingCost,
  getProvinceHealingPerDay,
  getProvinceIncomePerHour,
} from '../game/rules';
import { BuildingType, GameState, TradeableResourceKey, UnitType } from '../game/types';

interface AdminModalProps {
  gameState: GameState;
  onClose: () => void;
  onFocusProvince: (provinceId: string) => void;
  onStartBuilding: (provinceId: string, buildingType: BuildingType) => void;
  onStartRecruiting: (provinceId: string, unitType: UnitType) => void;
  onSetRallyPoint: (provinceId: string, rallyProvinceId: string | null) => void;
}

export const AdminModal: React.FC<AdminModalProps> = ({
  gameState,
  onClose,
  onFocusProvince,
  onStartBuilding,
  onStartRecruiting,
  onSetRallyPoint,
}) => {
  const [tab, setTab] = useState<'cities' | 'queue'>('cities');
  const [expandedRow, setExpandedRow] = useState<{
    provinceId: string;
    mode: 'build' | 'produce' | 'rally';
  } | null>(null);

  const nation = gameState.nations[gameState.playerFaction];
  const factionDef = getFactionDef(gameState.playerFaction);

  const ownedProvinces = useMemo(() => {
    return PROVINCE_DEFS.filter(
      (def) => !def.isSea && gameState.provinces[def.id]?.owner === gameState.playerFaction
    ).sort((a, b) => {
      const aCap = a.isCapital ? 1 : 0;
      const bCap = b.isCapital ? 1 : 0;
      return bCap - aCap || b.vpValue - a.vpValue || a.name.localeCompare(b.name);
    });
  }, [gameState.playerFaction, gameState.provinces]);

  const queueEntries = useMemo(() => {
    const entries: Array<{
      provinceId: string;
      provinceName: string;
      itemId: string;
      label: string;
      kind: 'building' | 'unit';
      remainingSec: number;
      totalSec: number;
      pct: number;
    }> = [];
    for (const def of ownedProvinces) {
      const pState = gameState.provinces[def.id];
      if (!pState) continue;
      for (const item of pState.productionQueue) {
        const label =
          item.kind === 'building' && item.buildingType
            ? BUILDING_DEFS[item.buildingType].name
            : item.unitType
              ? UNIT_LIST.find((u) => u.type === item.unitType)?.name ?? item.unitType
              : 'Production';
        const pct = Math.min(
          100,
          Math.max(0, Math.round(((item.totalSec - item.remainingSec) / Math.max(1, item.totalSec)) * 100))
        );
        entries.push({
          provinceId: def.id,
          provinceName: def.name,
          itemId: item.id,
          label,
          kind: item.kind,
          remainingSec: item.remainingSec,
          totalSec: item.totalSec,
          pct,
        });
      }
    }
    return entries;
  }, [gameState.provinces, ownedProvinces]);

  const toggleRowAction = (provinceId: string, mode: 'build' | 'produce' | 'rally') => {
    if (expandedRow?.provinceId === provinceId && expandedRow.mode === mode) {
      setExpandedRow(null);
    } else {
      setExpandedRow({ provinceId, mode });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="National Administration"
        className="flex max-h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/90 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-slate-900">
                Administration · {factionDef.name}
              </h2>
              <p className="text-xs text-slate-500">
                {ownedProvinces.length} territories · {queueEntries.length} active queue orders
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => setTab('cities')}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  tab === 'cities'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                City List ({ownedProvinces.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('queue')}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  tab === 'queue'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Build Queue ({queueEntries.length})
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close administration"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'cities' ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5 text-center" title="Victory Points">
                      <span className="inline-flex items-center gap-1">
                        <Star className="h-3.5 w-3.5 text-amber-500" /> VP
                      </span>
                    </th>
                    <th className="px-3 py-2.5 text-center" title="Population">
                      Pop
                    </th>
                    <th className="px-3 py-2.5">Primary Output</th>
                    <th className="px-3 py-2.5">Money</th>
                    <th className="px-3 py-2.5">Manpower</th>
                    <th className="px-3 py-2.5">City / Province</th>
                    <th className="px-3 py-2.5">Buildings</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {ownedProvinces.map((def) => {
                    const pState = gameState.provinces[def.id];
                    if (!pState) return null;
                    const inc = getProvinceIncomePerHour(def, pState, nation, gameState);
                    const specialty: TradeableResourceKey = def.resourceSpecialty ?? 'supplies';
                    const specMeta = RESOURCE_META[specialty];
                    const specInc = inc[specialty];
                    const pop = def.population ?? Math.max(2, def.vpValue);
                    const builtList = BUILDING_LIST.filter((b) => (pState.buildings[b] ?? 0) > 0);
                    const isExpanded = expandedRow?.provinceId === def.id;

                    return (
                      <React.Fragment key={def.id}>
                        <tr className="hover:bg-slate-50/80 transition">
                          <td className="px-3 py-2.5 text-center font-mono-nums font-bold text-slate-800">
                            {def.vpValue}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono-nums font-semibold text-slate-600">
                            {pop}M
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span
                              className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono-nums font-semibold"
                              style={{ backgroundColor: specMeta.bg, color: specMeta.color }}
                            >
                              {specMeta.short} +{Math.round(specInc * 10) / 10}/h
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono-nums font-semibold text-emerald-700 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <Coins className="h-3.5 w-3.5" />+{Math.round(inc.money)}/h
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono-nums font-semibold text-blue-700 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <Users className="h-3.5 w-3.5" />+{Math.round(inc.manpower * 10) / 10}/h
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                onFocusProvince(def.id);
                                onClose();
                              }}
                              className="text-left font-semibold text-slate-900 hover:text-blue-600 cursor-pointer"
                            >
                              <span className={def.isCapital ? 'underline decoration-blue-500 underline-offset-2' : ''}>
                                {def.name}
                              </span>
                            </button>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                              <span>Morale {Math.round(pState.hp)}%</span>
                              <span>· {TERRAIN_MODIFIERS[def.terrain ?? 'plains'].label}</span>
                              <span>
                                · +{Math.round(getProvinceHealingPerDay(gameState, pState, gameState.playerFaction, 'land'))} HP/d
                              </span>
                              {pState.rallyProvinceId && (
                                <span className="font-semibold text-blue-600">
                                  · Rally → {PROVINCE_MAP[pState.rallyProvinceId]?.name}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1.5">
                              {builtList.length === 0 ? (
                                <span className="text-[11px] text-slate-400">None built</span>
                              ) : (
                                builtList.map((b) => (
                                  <span
                                    key={b}
                                    title={`${BUILDING_DEFS[b].name} Lv.${pState.buildings[b]}`}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700"
                                  >
                                    <span>{BUILDING_DEFS[b].short}</span>
                                    <span className="rounded bg-emerald-600 px-1 text-[9px] font-bold text-white">
                                      {pState.buildings[b]}
                                    </span>
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => toggleRowAction(def.id, 'build')}
                                title="Construct infrastructure"
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                                  isExpanded && expandedRow?.mode === 'build'
                                    ? 'border-blue-600 bg-blue-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <Hammer className="h-3 w-3" />
                                Build
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleRowAction(def.id, 'produce')}
                                title="Mobilize units"
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                                  isExpanded && expandedRow?.mode === 'produce'
                                    ? 'border-blue-600 bg-blue-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <Settings className="h-3 w-3" />
                                Produce
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleRowAction(def.id, 'rally')}
                                title="Set automatic rally point"
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                                  isExpanded && expandedRow?.mode === 'rally'
                                    ? 'border-blue-600 bg-blue-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <Flag className="h-3 w-3" />
                                Rally
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded && expandedRow && (
                          <tr className="bg-blue-50/45">
                            <td colSpan={8} className="px-4 py-3">
                              {expandedRow.mode === 'build' && (
                                <div className="space-y-2">
                                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                                    Construct Infrastructure in {def.name}
                                  </div>
                                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    {BUILDING_LIST.map((bType) => {
                                      const bDef = BUILDING_DEFS[bType];
                                      const lvl = pState.buildings[bType] ?? 0;
                                      const maxOut = lvl >= bDef.maxLevel;
                                      const invalidSea = bType === 'navalbase' && !def.isCoastal;
                                      const queued = pState.productionQueue.some(
                                        (q) => q.kind === 'building' && q.buildingType === bType
                                      );
                                      const cost = getBuildingCost(bType, lvl);
                                      const affordable = canAfford(nation.resources, cost);
                                      const disabled = maxOut || invalidSea || queued || !affordable;
                                      return (
                                        <button
                                          key={bType}
                                          type="button"
                                          disabled={disabled}
                                          onClick={() => onStartBuilding(def.id, bType)}
                                          className="flex flex-col items-start rounded-lg border border-slate-200 bg-white p-2 text-left hover:border-blue-400 disabled:opacity-45 cursor-pointer"
                                        >
                                          <div className="flex w-full items-center justify-between font-semibold text-slate-800">
                                            <span>{bDef.short}</span>
                                            <span className="font-mono-nums text-[10px] text-slate-500">
                                              Lv.{lvl}/{bDef.maxLevel}
                                            </span>
                                          </div>
                                          <div className="mt-1 font-mono-nums text-[10px] text-slate-500">
                                            {invalidSea
                                              ? 'Coastal only'
                                              : queued
                                                ? 'In queue'
                                                : maxOut
                                                  ? 'Max level'
                                                  : `$${cost.money} · ${cost.supplies}S · ${cost.components}C`}
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              {expandedRow.mode === 'produce' && (
                                <div className="space-y-2">
                                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                                    Mobilize Regiments from {def.name}
                                  </div>
                                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    {UNIT_LIST.filter((u) => {
                                      const chk = canRecruitUnit(u.type, pState, nation);
                                      return chk.ok || !u.requiresTech;
                                    }).map((uDef) => {
                                      const chk = canRecruitUnit(uDef.type, pState, nation);
                                      return (
                                        <button
                                          key={uDef.type}
                                          type="button"
                                          disabled={!chk.ok}
                                          title={chk.reason ?? uDef.role}
                                          onClick={() => onStartRecruiting(def.id, uDef.type)}
                                          className="flex flex-col items-start rounded-lg border border-slate-200 bg-white p-2 text-left hover:border-blue-400 disabled:opacity-45 cursor-pointer"
                                        >
                                          <div className="flex w-full items-center justify-between font-semibold text-slate-800">
                                            <span>{uDef.shortName}</span>
                                            <span className="font-mono-nums text-[10px] text-blue-600">
                                              {formatDuration(uDef.buildSec)}
                                            </span>
                                          </div>
                                          <div className="mt-0.5 truncate w-full font-mono-nums text-[10px] text-slate-500">
                                            {chk.ok
                                              ? `$${uDef.cost.money ?? 0} · ${uDef.cost.supplies ?? 0}S · ${uDef.cost.manpower ?? 0}M`
                                              : chk.reason}
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              {expandedRow.mode === 'rally' && (
                                <div className="flex flex-wrap items-center gap-3">
                                  <span className="text-xs font-semibold text-slate-700">
                                    Auto-Rally newly produced units from {def.name} to:
                                  </span>
                                  <select
                                    value={pState.rallyProvinceId ?? ''}
                                    onChange={(e) =>
                                      onSetRallyPoint(def.id, e.target.value ? e.target.value : null)
                                    }
                                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
                                  >
                                    <option value="">None (Station at {def.name})</option>
                                    {PROVINCE_DEFS.filter((p) => !p.isSea && p.id !== def.id).map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name} ({getFactionDef(gameState.provinces[p.id]?.owner ?? 'neutral').shortName})
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-2.5">
              {queueEntries.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center text-sm text-slate-500">
                  No active construction or mobilization orders across your territories.
                </div>
              ) : (
                queueEntries.map((q) => (
                  <div
                    key={q.itemId}
                    className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            q.kind === 'building'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {q.kind}
                        </span>
                        <span className="font-semibold text-slate-900">{q.label}</span>
                        <button
                          type="button"
                          onClick={() => {
                            onFocusProvince(q.provinceId);
                            onClose();
                          }}
                          className="text-xs font-medium text-blue-600 hover:underline cursor-pointer"
                        >
                          @ {q.provinceName}
                        </button>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-blue-600 transition-all"
                          style={{ width: `${q.pct}%` }}
                        />
                      </div>
                    </div>
                    <div className="text-right font-mono-nums">
                      <div className="text-xs font-bold text-slate-800">{q.pct}%</div>
                      <div className="text-[11px] text-slate-500">
                        ETA {formatDuration(q.remainingSec)}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
