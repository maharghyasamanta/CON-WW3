import { APIProvider, AdvancedMarker, Map as GoogleMap } from '@vis.gl/react-google-maps';
import { computeVisibleProvinces } from '../game/ai';
import { PROVINCE_DEFS, getFactionDef } from '../game/mapData';
import { GameState } from '../game/types';

interface GoogleTheaterMapProps {
  gameState: GameState;
  onSelectProvince: (provinceId: string) => void;
  onSelectUnit: (unitId: string) => void;
}

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

export function GoogleTheaterMap({
  gameState,
  onSelectProvince,
  onSelectUnit,
}: GoogleTheaterMapProps) {
  if (!MAPS_API_KEY) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0e2840] p-6 text-center text-sm text-slate-300">
        <div className="max-w-md rounded-lg border border-sky-400/30 bg-slate-900/90 p-5">
          <p className="font-display text-lg font-semibold text-white">Satellite Map Unavailable</p>
          <p className="mt-2 text-xs text-slate-300">
            Configure <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span> to load live Google Maps satellite imagery, or switch back to Tactical Theater mode.
          </p>
        </div>
      </div>
    );
  }

  const visibleIds =
    gameState.gameMode === 'spectator'
      ? null
      : computeVisibleProvinces(gameState, gameState.playerFaction);

  return (
    <div className="h-full w-full" data-testid="google-theater-map">
      <APIProvider apiKey={MAPS_API_KEY} language="en" region="IN">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={{ lat: 24.5, lng: 88.5 }}
          defaultZoom={4}
          mapTypeId="hybrid"
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          className="h-full w-full"
        >
          {PROVINCE_DEFS.filter((p) => !p.isSea).map((prov) => {
            const pState = gameState.provinces[prov.id];
            if (!pState) return null;
            const isVisible = visibleIds === null || visibleIds.has(prov.id);
            const fDef = getFactionDef(pState.owner);
            const isSelected = gameState.selectedProvinceId === prov.id;
            const unitsHere = isVisible
              ? gameState.units.filter((u) => u.provinceId === prov.id)
              : [];
            return (
              <AdvancedMarker
                key={prov.id}
                position={{ lat: prov.lat, lng: prov.lng }}
                title={`${prov.name} (${fDef.name})`}
                onClick={() => onSelectProvince(prov.id)}
              >
                <div
                  className="flex flex-col items-center cursor-pointer"
                  style={{
                    transform: isSelected ? 'scale(1.16)' : 'scale(1)',
                    opacity: isVisible ? 1 : 0.65,
                  }}
                >
                  <div
                    className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold text-white shadow-md whitespace-nowrap"
                    style={{
                      backgroundColor: 'rgba(11, 24, 36, 0.88)',
                      borderColor: isSelected ? '#ffffff' : fDef.borderColor,
                    }}
                  >
                    <span
                      className="inline-block h-2 w-2 rounded-sm"
                      style={{ backgroundColor: fDef.color }}
                    />
                    <span>{prov.name}</span>
                    {unitsHere.length > 0 && (
                      <span
                        className="ml-0.5 rounded px-1 font-mono text-[9px] text-slate-950"
                        style={{ backgroundColor: fDef.borderColor }}
                      >
                        {unitsHere.length}
                      </span>
                    )}
                  </div>
                </div>
              </AdvancedMarker>
            );
          })}

          {gameState.units
            .filter(
              (u) =>
                (visibleIds === null || u.owner === gameState.playerFaction || visibleIds.has(u.provinceId)) &&
                (u.toProvinceId !== null || PROVINCE_DEFS.find((p) => p.id === u.provinceId)?.isSea)
            )
            .map((unit) => {
              const fDef = getFactionDef(unit.owner);
              return (
                <AdvancedMarker
                  key={unit.id}
                  position={{ lat: unit.lat, lng: unit.lng }}
                  title={`${fDef.shortName} ${unit.type}`}
                  onClick={() => onSelectUnit(unit.id)}
                >
                  <div
                    className="h-3.5 w-3.5 rounded-full border-2 border-white shadow"
                    style={{ backgroundColor: fDef.color }}
                  />
                </AdvancedMarker>
              );
            })}
        </GoogleMap>
      </APIProvider>
    </div>
  );
}
