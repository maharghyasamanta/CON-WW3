import React from 'react';
import { Check, Map, Shield, Volume2, VolumeX, X } from 'lucide-react';
import { MapArtStyle } from '../game/types';

interface SettingsModalProps {
  artStyle: MapArtStyle;
  muted: boolean;
  onChangeArtStyle: (style: MapArtStyle) => void;
  onToggleMute: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  artStyle,
  muted,
  onChangeArtStyle,
  onToggleMute,
  onClose,
}) => {
  const isTactical = artStyle === 'tactical';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Theater Settings"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-2xl border p-6 shadow-2xl space-y-5 ${
          isTactical
            ? 'border-slate-700 bg-slate-900 text-slate-100'
            : 'border-slate-200 bg-white text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Theater Settings</h2>
            <p className={`text-xs ${isTactical ? 'text-slate-400' : 'text-slate-500'}`}>
              Switch cartographic art style and simulation audio preferences.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className={`flex h-8 w-8 items-center justify-center rounded-full cursor-pointer ${
              isTactical
                ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Map Art Design Switcher */}
        <div className="space-y-2.5">
          <div
            className={`text-xs font-semibold ${
              isTactical ? 'text-slate-300' : 'text-slate-700'
            }`}
          >
            Map Art Design
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Road Map View */}
            <button
              type="button"
              onClick={() => onChangeArtStyle('road')}
              aria-pressed={artStyle === 'road'}
              className={`flex flex-col gap-2.5 rounded-xl border p-3.5 text-left transition cursor-pointer ${
                artStyle === 'road'
                  ? 'border-blue-600 ring-2 ring-blue-600/25 ' +
                    (isTactical ? 'bg-slate-800' : 'bg-blue-50/70')
                  : isTactical
                    ? 'border-slate-700 bg-slate-800/50 hover:border-slate-600'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="relative h-16 w-full overflow-hidden rounded-lg border border-slate-300/70 bg-[#aad3df]">
                <div className="absolute right-0 top-0 h-full w-3/5 rounded-bl-3xl bg-[#f1f3f4] border-l border-slate-300" />
                <div className="absolute right-3 top-3 h-6 w-8 rounded-full bg-[#cfe6cb]" />
                <div className="absolute right-5 top-8 h-2.5 w-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
                <div className="absolute left-2 bottom-1.5 text-[9px] font-bold text-[#336785]">
                  SEA
                </div>
              </div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Map className="h-3.5 w-3.5 text-blue-500" />
                    <span>Road Map View</span>
                  </div>
                  <p
                    className={`mt-0.5 text-[11px] leading-snug ${
                      isTactical ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    Clean neutral land, soft sea water, and crisp vector road borders.
                  </p>
                </div>
                {artStyle === 'road' && (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </div>
            </button>

            {/* Military Tactical View */}
            <button
              type="button"
              onClick={() => onChangeArtStyle('tactical')}
              aria-pressed={artStyle === 'tactical'}
              className={`flex flex-col gap-2.5 rounded-xl border p-3.5 text-left transition cursor-pointer ${
                artStyle === 'tactical'
                  ? 'border-emerald-500 ring-2 ring-emerald-500/30 ' +
                    (isTactical ? 'bg-slate-800' : 'bg-emerald-50/70')
                  : isTactical
                    ? 'border-slate-700 bg-slate-800/50 hover:border-slate-600'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="relative h-16 w-full overflow-hidden rounded-lg border border-slate-500 bg-gradient-to-br from-[#0e2036] via-[#1c3e5e] to-[#0a192c]">
                <div className="absolute left-0 top-0 h-full w-[54%] rounded-br-2xl bg-gradient-to-br from-[#d7ccb0] via-[#8d8a69] to-[#63604a] border-r-2 border-white shadow-[2px_0_10px_rgba(255,255,255,0.65)]" />
                <div className="absolute right-0 top-0 h-full w-[46%] bg-gradient-to-br from-[#232f3d]/80 to-[#111924]/90" />
                <div className="absolute left-5 top-6 h-3 w-3 rotate-45 bg-amber-600 border border-white/90 shadow" />
                <div className="absolute left-11 top-3 h-2.5 w-2.5 rotate-45 bg-sky-700 border border-white/90 shadow" />
                <div className="absolute right-2 bottom-1.5 text-[9px] font-bold text-slate-300/80">
                  SAT
                </div>
              </div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Shield className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Satellite Tactical View</span>
                  </div>
                  <p
                    className={`mt-0.5 text-[11px] leading-snug ${
                      isTactical ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    Satellite terrain relief, dark fog-of-war, glowing borders, street grids & diamonds.
                  </p>
                </div>
                {artStyle === 'tactical' && (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </div>
            </button>
          </div>
        </div>

        {/* Audio Toggle */}
        <div
          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${
            isTactical
              ? 'border-slate-700 bg-slate-800/70'
              : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {muted ? (
              <VolumeX className="h-4 w-4 text-slate-400" />
            ) : (
              <Volume2 className="h-4 w-4 text-blue-500" />
            )}
            <div>
              <div className="text-xs font-semibold">Synthesized Tactical Audio</div>
              <div className={`text-[11px] ${isTactical ? 'text-slate-400' : 'text-slate-500'}`}>
                Combat strikes, capture chimes, sonar pings & alerts [M]
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleMute}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              muted
                ? isTactical
                  ? 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                  : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                : 'bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            {muted ? 'Muted' : 'Active'}
          </button>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
