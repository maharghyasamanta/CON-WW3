import React, { useMemo, useState } from 'react';
import { Check, Clock, FlaskConical, Lock, X } from 'lucide-react';
import {
  DOCTRINE_CONFIG,
  MAX_RESEARCH_SLOTS,
  RESOURCE_KEYS,
  RESOURCE_META,
  TECH_BRANCHES,
  TECH_MAP,
  TECH_NODES,
  getDoctrineEarlyTechIds,
  getEffectiveTechUnlockDay,
  getNationTechLevel,
  getTechLevelCost,
  getTechLevelSec,
  getTechMaxLevel,
} from '../game/mapData';
import { canStartResearchNode, formatDuration } from '../game/rules';
import { GameState, MilitaryDoctrine, TechBranch, TechNode } from '../game/types';

interface ResearchModalProps {
  gameState: GameState;
  onClose: () => void;
  onStartResearch: (techId: string) => void;
}

const DAYS = [1, 2, 3, 4, 5, 6, 7];
const COL_WIDTH = 178;
const ROW_HEIGHT = 84;
const TREE_PAD_X = 28;
const TREE_PAD_Y = 16;
const NODE_W = 154;
const NODE_H = 68;

export const ResearchModal: React.FC<ResearchModalProps> = ({
  gameState,
  onClose,
  onStartResearch,
}) => {
  const [activeBranch, setActiveBranch] = useState<TechBranch>('infantry');
  const nation = gameState.nations[gameState.playerFaction];
  const doctrine: MilitaryDoctrine = nation.militaryDoctrine ?? 'european';
  const doctrineDef = DOCTRINE_CONFIG[doctrine];
  const earlyTechSet = useMemo(() => new Set(getDoctrineEarlyTechIds(doctrine)), [doctrine]);

  const branchNodes = useMemo(
    () => TECH_NODES.filter((n) => n.branch === activeBranch),
    [activeBranch]
  );

  const [selectedId, setSelectedId] = useState<string>(branchNodes[0]?.id ?? TECH_NODES[0].id);

  const selectedNode: TechNode = useMemo(() => {
    const found = TECH_MAP[selectedId];
    if (found && found.branch === activeBranch) return found;
    return branchNodes[0] ?? TECH_NODES[0];
  }, [activeBranch, branchNodes, selectedId]);

  const layout = useMemo(() => {
    const lines: string[] = [];
    for (const n of branchNodes) {
      if (!lines.includes(n.lineId)) lines.push(n.lineId);
    }

    const posMap: Record<string, { x: number; y: number; col: number; row: number }> = {};
    const occupied = new Set<string>();

    for (const n of branchNodes) {
      const row = Math.max(0, lines.indexOf(n.lineId));
      const effLv1Day = getEffectiveTechUnlockDay(n.id, 1, doctrine);
      let col = Math.max(0, Math.min(DAYS.length - 1, effLv1Day - 1));
      while (occupied.has(`${col}:${row}`) && col < DAYS.length) {
        col += 1;
      }
      occupied.add(`${col}:${row}`);
      posMap[n.id] = {
        x: TREE_PAD_X + col * COL_WIDTH,
        y: TREE_PAD_Y + row * ROW_HEIGHT,
        col,
        row,
      };
    }

    const canvasW = Math.max(DAYS.length * COL_WIDTH + TREE_PAD_X * 2, 1180);
    const canvasH = Math.max(lines.length * ROW_HEIGHT + TREE_PAD_Y * 2, 340);
    return { posMap, canvasW, canvasH, lines };
  }, [branchNodes, doctrine]);

  const selectedCurLv = getNationTechLevel(nation, selectedNode.id);
  const selectedMaxLv = getTechMaxLevel(selectedNode.id);
  const selectedNextLv = Math.min(selectedMaxLv, selectedCurLv + 1);
  const selectedEffDay = getEffectiveTechUnlockDay(selectedNode.id, selectedNextLv, doctrine);
  const selectedEffCost = getTechLevelCost(selectedNode.id, selectedNextLv);
  const selectedEffSec = getTechLevelSec(selectedNode.id, selectedNextLv);
  const selectedCheck = canStartResearchNode(selectedNode.id, nation, gameState.day);
  const selectedMaxed = selectedCurLv >= selectedMaxLv;
  const selectedSlot = nation.tech.activeSlots.find((s) => s.techId === selectedNode.id);

  const getLockReason = (node: TechNode): string => {
    const curLv = getNationTechLevel(nation, node.id);
    const maxLv = getTechMaxLevel(node.id);
    if (curLv >= maxLv) return `Max Lv.${maxLv} researched`;
    if (nation.tech.activeSlots.some((s) => s.techId === node.id)) return 'Currently researching';
    const nextLv = curLv + 1;
    const effDay = getEffectiveTechUnlockDay(node.id, nextLv, doctrine);
    if (gameState.day < effDay) {
      return `Lv.${nextLv} locked until Day ${effDay} (Current Day ${gameState.day})`;
    }
    if (curLv === 0) {
      const missingReq = node.requires.find((req) => getNationTechLevel(nation, req) <= 0);
      if (missingReq) {
        return `Requires ${TECH_MAP[missingReq]?.name ?? missingReq}`;
      }
    }
    const check = canStartResearchNode(node.id, nation, gameState.day);
    return check.reason ?? `Available for Lv.${nextLv}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Military Research Tree"
        className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar with 2 Active Slots */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/90 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold tracking-tight text-slate-900">
                  Research Tree · Day {gameState.day}
                </h2>
                <span className="rounded-md bg-blue-100 px-2 py-0.5 text-[10.5px] font-bold text-blue-800">
                  {doctrineDef.label}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {nation.tech.unlocked.length}/{TECH_NODES.length} programs · Lv.1–7 tiers · 2 concurrent research slots
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {Array.from({ length: MAX_RESEARCH_SLOTS }).map((_, idx) => {
              const slot = nation.tech.activeSlots[idx];
              const sNode = slot ? TECH_MAP[slot.techId] : null;
              const pct = slot
                ? Math.min(
                    100,
                    Math.round(((slot.totalSec - slot.remainingSec) / Math.max(1, slot.totalSec)) * 100)
                  )
                : 0;
              return (
                <div
                  key={idx}
                  className="flex min-w-[205px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-2xs"
                >
                  <Clock className={`h-4 w-4 shrink-0 ${slot ? 'text-blue-600' : 'text-slate-300'}`} />
                  {slot && sNode ? (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-800">
                        <span className="truncate">
                          {sNode.name} Lv.{slot.targetLevel ?? 1}
                        </span>
                        <span className="font-mono-nums text-blue-600">
                          {formatDuration(slot.remainingSec)}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full bg-blue-600" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400">Research Slot {idx + 1} Free</span>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close research"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 11 Category Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-4 py-2">
          {TECH_BRANCHES.map((br) => {
            const countInBranch = TECH_NODES.filter((t) => t.branch === br.id).length;
            const unlockedInBranch = TECH_NODES.filter(
              (t) => t.branch === br.id && nation.tech.unlocked.includes(t.id)
            ).length;
            const active = activeBranch === br.id;
            return (
              <button
                key={br.id}
                type="button"
                onClick={() => {
                  setActiveBranch(br.id);
                  const first = TECH_NODES.find((t) => t.branch === br.id);
                  if (first) setSelectedId(first.id);
                }}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {br.label}{' '}
                <span className={`ml-0.5 font-mono-nums text-[10px] ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                  {unlockedInBranch}/{countInBranch}
                </span>
              </button>
            );
          })}
        </div>

        {/* Main Split: Day Timeline Canvas + Side Inspector */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Tree Timeline Area */}
          <div className="relative flex-1 overflow-auto bg-[#f8f9fa]">
            {/* Sticky Day Header */}
            <div
              className="sticky top-0 z-10 flex border-b border-slate-200 bg-white/95"
              style={{ width: layout.canvasW, paddingLeft: TREE_PAD_X }}
            >
              {DAYS.map((day) => {
                const isCurrent = gameState.day === day;
                const isPast = gameState.day > day;
                return (
                  <div
                    key={day}
                    style={{ width: COL_WIDTH }}
                    className={`shrink-0 border-r border-slate-200/80 py-2 text-center text-xs font-bold ${
                      isCurrent
                        ? 'bg-blue-50 text-blue-700'
                        : isPast
                          ? 'text-slate-700'
                          : 'text-slate-400'
                    }`}
                  >
                    Day {day} {isCurrent ? '· Now' : ''}
                  </div>
                );
              })}
            </div>

            {/* Tree Grid & Connectors */}
            <div
              className="relative"
              style={{ width: layout.canvasW, height: layout.canvasH }}
            >
              {/* Vertical Day Guides */}
              {DAYS.map((day, idx) => (
                <div
                  key={day}
                  style={{
                    left: TREE_PAD_X + idx * COL_WIDTH,
                    width: COL_WIDTH,
                  }}
                  className={`pointer-events-none absolute top-0 bottom-0 border-r border-slate-200/70 ${
                    gameState.day === day ? 'bg-blue-50/35' : ''
                  }`}
                />
              ))}

              {/* Prerequisite SVG Connector Arrows */}
              <svg
                width={layout.canvasW}
                height={layout.canvasH}
                className="pointer-events-none absolute inset-0"
              >
                <defs>
                  <marker
                    id="tech-arrow-locked"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 8 5 L 0 9 z" fill="#94a3b8" />
                  </marker>
                  <marker
                    id="tech-arrow-done"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 8 5 L 0 9 z" fill="#16a34a" />
                  </marker>
                </defs>

                {branchNodes.map((node) =>
                  node.requires.map((reqId) => {
                    const from = layout.posMap[reqId];
                    const to = layout.posMap[node.id];
                    if (!from || !to) return null;
                    const reqDone = nation.tech.unlocked.includes(reqId);
                    let d: string;
                    if (to.col <= from.col) {
                      const x1 = from.x;
                      const y1 = from.y + NODE_H / 2;
                      const x2 = to.x - 4;
                      const y2 = to.y + NODE_H / 2;
                      const bulge = Math.max(8, x1 - 14);
                      d = `M ${x1} ${y1} C ${bulge} ${y1}, ${bulge} ${y2}, ${x2} ${y2}`;
                    } else {
                      const x1 = from.x + NODE_W;
                      const y1 = from.y + NODE_H / 2;
                      const x2 = to.x - 4;
                      const y2 = to.y + NODE_H / 2;
                      const midX = (x1 + x2) / 2;
                      d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
                    }
                    return (
                      <path
                        key={`${reqId}->${node.id}`}
                        d={d}
                        fill="none"
                        stroke={reqDone ? '#16a34a' : '#94a3b8'}
                        strokeWidth={reqDone ? 2.2 : 1.6}
                        strokeDasharray={reqDone ? undefined : '4 3'}
                        markerEnd={reqDone ? 'url(#tech-arrow-done)' : 'url(#tech-arrow-locked)'}
                      />
                    );
                  })
                )}
              </svg>

              {/* Tech Cards */}
              {branchNodes.map((node) => {
                const pos = layout.posMap[node.id];
                if (!pos) return null;
                const curLv = getNationTechLevel(nation, node.id);
                const maxLv = getTechMaxLevel(node.id);
                const unlocked = curLv > 0;
                const maxed = curLv >= maxLv;
                const nextLv = Math.min(maxLv, curLv + 1);
                const effDay = getEffectiveTechUnlockDay(node.id, nextLv, doctrine);
                const effSec = getTechLevelSec(node.id, nextLv);
                const isEarly = earlyTechSet.has(node.id);
                const slot = nation.tech.activeSlots.find((s) => s.techId === node.id);
                const ready = canStartResearchNode(node.id, nation, gameState.day).ok;
                const isSelected = selectedNode.id === node.id;
                const reason = getLockReason(node);

                return (
                  <button
                    key={node.id}
                    type="button"
                    title={reason}
                    onClick={() => setSelectedId(node.id)}
                    style={{
                      left: pos.x,
                      top: pos.y,
                      width: NODE_W,
                      height: NODE_H,
                    }}
                    className={`group absolute flex flex-col justify-between rounded-xl border px-2.5 py-2 text-left shadow-xs transition cursor-pointer ${
                      maxed
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                        : unlocked
                          ? 'border-emerald-400 bg-emerald-50/70 text-emerald-950'
                          : slot
                            ? 'border-blue-600 bg-blue-50 text-blue-950'
                            : ready
                              ? 'border-slate-300 bg-white text-slate-900 hover:border-blue-500'
                              : 'border-slate-200 bg-slate-100/95 text-slate-500 hover:border-slate-300'
                    } ${isSelected ? 'ring-2 ring-blue-600 ring-offset-1' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <span className="line-clamp-2 text-[10.5px] font-bold leading-tight">
                        {node.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {unlocked ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : slot ? (
                          <Clock className="h-3 w-3 text-blue-600" />
                        ) : !ready ? (
                          <Lock className="h-2.5 w-2.5 text-slate-400" />
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-1 text-[9.5px]">
                      <div className="flex items-center gap-1">
                        <span
                          className={`rounded px-1 py-0.5 font-mono-nums font-bold ${
                            maxed
                              ? 'bg-emerald-600 text-white'
                              : gameState.day >= effDay
                                ? 'bg-slate-200 text-slate-700'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          D{effDay}
                        </span>
                        <span className="rounded bg-slate-900/5 px-1 py-0.5 font-mono-nums font-bold text-slate-700">
                          Lv.{curLv}/{maxLv}
                        </span>
                        {isEarly && (
                          <span className="rounded bg-blue-100 px-1 py-0.5 font-bold text-blue-700">
                            Early
                          </span>
                        )}
                      </div>
                      <span className="font-mono-nums text-[9.5px] text-slate-500">
                        {slot
                          ? formatDuration(slot.remainingSec)
                          : maxed
                            ? 'MAX'
                            : formatDuration(effSec)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Side Inspector */}
          <aside className="flex w-80 shrink-0 flex-col justify-between border-l border-slate-200 bg-white p-5">
            <div className="space-y-4 overflow-y-auto pr-1">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                    {selectedNode.lineName}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono-nums text-[11px] font-bold text-slate-700">
                    Lv.{selectedCurLv}/{selectedMaxLv} · Day {selectedEffDay}
                  </span>
                </div>
                <h3 className="mt-1 text-base font-bold text-slate-900">{selectedNode.name}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {selectedNode.description}
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  Unlocks & Combat Impact
                </div>
                <div className="mt-1 text-xs font-semibold text-emerald-950">
                  {selectedNode.unlocksLabel}
                </div>
              </div>

              {/* Level Unlock Schedule (Lv.1..maxLevel with Doctrine offsets) */}
              {selectedMaxLv > 1 && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <span>Level Schedule ({doctrineDef.shortLabel})</span>
                    {selectedNode.isOfficerTrack && (
                      <span className="text-blue-600">Officer Track</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {Array.from({ length: selectedMaxLv }, (_, idx) => {
                      const lv = idx + 1;
                      const dDay = getEffectiveTechUnlockDay(selectedNode.id, lv, doctrine);
                      const done = selectedCurLv >= lv;
                      const isNext = !done && lv === selectedNextLv;
                      return (
                        <span
                          key={lv}
                          className={`rounded-md px-1.5 py-0.5 font-mono-nums text-[10px] font-bold ${
                            done
                              ? 'bg-emerald-600 text-white'
                              : isNext
                                ? 'border border-blue-500 bg-blue-50 text-blue-700'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          L{lv}:D{dDay}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedNode.requires.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Prerequisites (Lv.1+)
                  </div>
                  <div className="space-y-1">
                    {selectedNode.requires.map((reqId) => {
                      const req = TECH_MAP[reqId];
                      const done = getNationTechLevel(nation, reqId) > 0;
                      return (
                        <div
                          key={reqId}
                          className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs ${
                            done
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-amber-200 bg-amber-50 text-amber-900'
                          }`}
                        >
                          <span>{req?.name ?? reqId}</span>
                          <span className="text-[10px] font-bold">{done ? 'Done' : 'Locked'}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <span>Lv.{selectedNextLv} Cost</span>
                  <span className="font-mono-nums text-slate-700">
                    Time: {formatDuration(selectedEffSec)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {RESOURCE_KEYS.filter((k) => (selectedEffCost[k] ?? 0) > 0).map((key) => {
                    const need = selectedEffCost[key] ?? 0;
                    const have = nation.resources[key] ?? 0;
                    const ok = have >= need;
                    return (
                      <div
                        key={key}
                        className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs ${
                          ok
                            ? 'border-slate-200 bg-slate-50 text-slate-800'
                            : 'border-red-200 bg-red-50 text-red-700'
                        }`}
                      >
                        <span className="font-semibold">{RESOURCE_META[key].short}</span>
                        <span className="font-mono-nums font-bold">{need}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200">
              {selectedMaxed ? (
                <div className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-center text-xs font-bold text-white">
                  Max Level Complete (Lv.{selectedMaxLv})
                </div>
              ) : selectedSlot ? (
                <div className="w-full rounded-xl bg-blue-50 border border-blue-200 px-4 py-2.5 text-center text-xs font-bold text-blue-700">
                  Researching Lv.{selectedSlot.targetLevel ?? 1} · {formatDuration(selectedSlot.remainingSec)} left
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!selectedCheck.ok}
                  onClick={() => onStartResearch(selectedNode.id)}
                  className={`w-full rounded-xl px-4 py-2.5 text-xs font-bold transition ${
                    selectedCheck.ok
                      ? 'bg-blue-600 text-white hover:bg-blue-700 cursor-pointer shadow-sm'
                      : 'bg-slate-100 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {selectedCheck.ok
                    ? `${selectedCurLv === 0 ? 'Start' : 'Upgrade'} Lv.${selectedNextLv} (${formatDuration(selectedEffSec)})`
                    : selectedCheck.reason}
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
