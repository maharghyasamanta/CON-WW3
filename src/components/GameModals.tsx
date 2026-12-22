import { Play, RotateCcw, Trophy } from 'lucide-react';
import { CampaignStats, GamePhase } from '../game/types';

interface GameModalsProps {
  phase: GamePhase;
  endSnapshot: CampaignStats | null;
  onResume: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
}

export function GameModals({
  phase,
  endSnapshot,
  onResume,
  onRestart,
  onReturnTitle,
}: GameModalsProps) {
  if (phase === 'paused') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Game Paused"
        className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4"
      >
        <div
          className="w-full max-w-sm rounded-xl border border-sky-200/30 p-6 text-center shadow-2xl"
          style={{ backgroundColor: 'rgba(13, 28, 42, 0.97)' }}
        >
          <h2 className="font-display text-3xl font-bold tracking-wider text-white">Paused</h2>
          <p className="mt-1 text-xs text-slate-300">
            Campaign simulation is held. All orders are saved automatically.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={onResume}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-sky-500 px-4 py-2.5 font-display text-base font-bold tracking-wide text-slate-950 hover:bg-sky-400 cursor-pointer"
            >
              <Play className="h-4 w-4 fill-current" />
              Resume Campaign
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-500/60 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restart Campaign
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="w-full rounded-md px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
            >
              Return to Title
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'gameover' && endSnapshot) {
    if (endSnapshot.outcome === 'spectator_end') {
      const standings = endSnapshot.spectatorStandings ?? [];
      return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Spectator Match Results"
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4"
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-amber-300/50 p-6 text-center shadow-2xl"
            style={{ backgroundColor: 'rgba(13, 28, 42, 0.98)' }}
          >
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-950/60 border border-amber-400/40">
              <Trophy className="h-6 w-6 text-amber-300" />
            </div>
            <h2 className="font-display text-3xl font-bold tracking-wider text-white">
              Spectator Results
            </h2>
            <p className="mt-1 text-xs text-amber-200">
              Winner: <span className="font-bold text-white">{endSnapshot.factionName}</span>{' '}
              ({(endSnapshot.winnerBotId ?? 'standard').toUpperCase()}) · Day {endSnapshot.daysElapsed}
            </p>

            <div className="mt-4 max-h-[300px] overflow-y-auto theater-scroll rounded-lg border border-slate-700/80 bg-slate-900/75">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-slate-700/80 text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-2 py-2">Country</th>
                    <th className="px-2 py-2">Bot</th>
                    <th className="px-2 py-2 text-right">VP</th>
                    <th className="px-2 py-2 text-right">Prov</th>
                    <th className="px-2 py-2 text-right">K/L</th>
                    <th className="px-3 py-2 text-right">Nukes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {standings.map((row, idx) => (
                    <tr
                      key={row.factionId}
                      className={idx === 0 ? 'bg-amber-950/30 font-semibold' : ''}
                    >
                      <td className="px-3 py-1.5 font-mono-nums text-slate-400">{idx + 1}</td>
                      <td className="px-2 py-1.5 text-white">{row.factionName}</td>
                      <td className="px-2 py-1.5 font-mono-nums text-[10px] uppercase text-sky-300">
                        {row.botId}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono-nums font-bold text-amber-300">
                        {row.vp}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono-nums text-slate-200">
                        {row.provinces}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono-nums text-slate-300">
                        {row.destroyed}/{row.lost}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono-nums text-yellow-300">
                        {row.nukes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                data-start="true"
                onClick={onRestart}
                className="flex items-center justify-center gap-2 rounded-md bg-amber-400 px-5 py-2.5 font-display text-base font-bold tracking-wide text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                Run Again
              </button>
              <button
                type="button"
                onClick={onReturnTitle}
                className="rounded-md border border-slate-600 bg-slate-800 px-5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 hover:text-white cursor-pointer"
              >
                Return to Title
              </button>
            </div>
          </div>
        </div>
      );
    }

    const isVictory = endSnapshot.outcome === 'victory';
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isVictory ? 'Victory' : 'Defeat'}
        className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-4"
      >
        <div
          className="w-full max-w-md rounded-xl border p-6 text-center shadow-2xl"
          style={{
            backgroundColor: 'rgba(13, 28, 42, 0.97)',
            borderColor: isVictory ? 'rgba(250, 204, 21, 0.55)' : 'rgba(248, 113, 113, 0.55)',
          }}
        >
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-slate-800">
            <Trophy className={`h-6 w-6 ${isVictory ? 'text-amber-300' : 'text-red-400'}`} />
          </div>
          <h2 className="font-display text-4xl font-bold tracking-wider text-white">
            {isVictory ? 'Global Victory' : 'Command Lost'}
          </h2>
          <p className="mt-1 text-xs text-slate-300">
            {endSnapshot.commanderName} · {endSnapshot.factionName}
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2 rounded-lg border border-slate-700/80 bg-slate-900/70 p-3 tabular-nums">
            <div>
              <div className="text-[10px] text-slate-400">Victory Pts</div>
              <div className="font-mono-nums text-lg font-bold text-amber-300">
                {endSnapshot.victoryPoints}/{endSnapshot.vpTarget}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Days</div>
              <div className="font-mono-nums text-lg font-bold text-white">
                {endSnapshot.daysElapsed}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Destroyed</div>
              <div className="font-mono-nums text-lg font-bold text-sky-300">
                {endSnapshot.unitsDestroyed}
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-sky-500 px-4 py-2.5 font-display text-base font-bold tracking-wide text-slate-950 hover:bg-sky-400 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Play Again
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="w-full rounded-md px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
            >
              Return to Title
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
