import React from 'react';
import { Award, Play, RotateCcw, Settings, Trophy } from 'lucide-react';
import { getBotStrategy } from '../game/ai';
import { getFactionDef } from '../game/mapData';
import { CampaignStats, GameState } from '../game/types';
import { NationFlag } from './NationFlag';

interface GameModalsProps {
  gameState: GameState;
  onResume: () => void;
  onRestart: () => void;
  onOpenSettings: () => void;
}

export const GameModals: React.FC<GameModalsProps> = ({
  gameState,
  onResume,
  onRestart,
  onOpenSettings,
}) => {
  if (gameState.phase === 'paused') {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-950">Simulation Paused</h2>
            <p className="text-xs text-slate-500">
              {getFactionDef(gameState.playerFaction).name} · Day {gameState.day}{' '}
              {String(gameState.hour).padStart(2, '0')}:00 HRS · Seed {gameState.rngSeed}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={onResume}
              className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
            >
              <Play className="h-4 w-4" />
              Resume Simulation
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Settings className="h-4 w-4" />
              Theater Settings (Map Art)
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Return to Theater Setup
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (gameState.phase === 'gameover' && gameState.endSnapshot) {
    const snap: CampaignStats = gameState.endSnapshot;
    const isSpectator = snap.outcome === 'spectator_end';
    const isVictory = snap.outcome === 'victory';

    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4">
        <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                isVictory || isSpectator
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-red-100 text-red-700'
              }`}
            >
              {isVictory || isSpectator ? (
                <Trophy className="h-6 w-6" />
              ) : (
                <Award className="h-6 w-6" />
              )}
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-950">
                {isSpectator
                  ? `Arena Complete · ${getFactionDef(snap.winnerFactionId ?? gameState.playerFaction).name} Wins`
                  : isVictory
                    ? 'Theater Victory Achieved'
                    : 'National Command Lost'}
              </h2>
              <p className="text-xs text-slate-500">
                {snap.daysElapsed} days elapsed · {snap.victoryPoints}/{snap.vpTarget} VP ·{' '}
                {snap.provincesHeld} provinces held
              </p>
            </div>
          </div>

          {snap.spectatorStandings && snap.spectatorStandings.length > 0 && (
            <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Nation</th>
                    <th className="px-3 py-2">Bot Leader</th>
                    <th className="px-3 py-2 text-right">VP</th>
                    <th className="px-3 py-2 text-right">Provs</th>
                    <th className="px-3 py-2 text-right">Kills</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {snap.spectatorStandings.map((row, idx) => (
                    <tr key={row.factionId}>
                      <td className="px-3 py-2 font-mono-nums font-bold text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2 font-semibold text-slate-900">
                          <NationFlag factionId={row.factionId} size="xs" />
                          <span>{row.factionName}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {getBotStrategy(row.botId).name}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-nums font-bold text-slate-900">
                        {row.vp}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-nums text-slate-600">
                        {row.provinces}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-nums text-emerald-700">
                        {row.destroyed}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onRestart}
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              New Campaign / Match
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
