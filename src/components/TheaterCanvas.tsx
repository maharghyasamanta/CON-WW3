import { useEffect, useRef, useState } from 'react';
import { LocateFixed, Minus, Plus } from 'lucide-react';
import { computeVisibleProvinces } from '../game/ai';
import {
  ALL_COUNTRY_OUTLINES,
  CONTEXT_ONLY_OUTLINES,
  GEO_DATA,
  MAP_BOUNDS,
  NEUTRAL_FACTION_ID,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  RESOURCE_META,
  UNIT_DEFS,
  getFactionDef,
} from '../game/mapData';
import {
  canUnitEnter,
  estimateRouteEtaSec,
  findRoute,
  formatDuration,
  getRangedTargetProvinces,
  isAirliftEdge,
  isHostile,
} from '../game/rules';
import { FactionId, GameState, MapArtStyle, UnitEntity } from '../game/types';
import worldTerrainUrl from '../assets/images/world_terrain_base_1797933768396.jpg';

interface TheaterCanvasProps {
  stateRef: React.MutableRefObject<GameState>;
  artStyle?: MapArtStyle;
  commandMode?: 'default' | 'move' | 'attack' | 'waypoint' | 'patrol';
  selectedUnitIds?: string[];
  onSelectProvince: (provinceId: string) => void;
  onSelectUnit: (unitId: string, opts?: { additive?: boolean; selectStack?: boolean }) => void;
  onOrderUnitMove: (unitId: string, targetProvinceId: string) => void;
  onOrderUnitAttack?: (unitId: string, targetProvinceId: string) => void;
  onAppendWaypoint?: (unitId: string, targetProvinceId: string) => void;
  onClearCommandMode?: () => void;
  onTickVisuals?: () => void;
  focusTarget?: { lat: number; lng: number; seq: number } | null;
  hasRightPanel?: boolean;
}

const COS_MID_LAT = Math.cos(((MAP_BOUNDS.minLat + MAP_BOUNDS.maxLat) / 2) * (Math.PI / 180));
const LNG_SPAN = (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng) * COS_MID_LAT;
const LAT_SPAN = MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat;
const BASE_W = 1480;
const BASE_H = Math.round((BASE_W * LAT_SPAN) / LNG_SPAN);

function project(lat: number, lng: number): { x: number; y: number } {
  const x = ((lng - MAP_BOUNDS.minLng) / (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng)) * BASE_W;
  const y = ((MAP_BOUNDS.maxLat - lat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) * BASE_H;
  return { x, y };
}

function traceRing(ctx: CanvasRenderingContext2D | Path2D, ring: Array<[number, number]>) {
  if (ring.length < 3) return;
  const p0 = project(ring[0][0], ring[0][1]);
  ctx.moveTo(p0.x, p0.y);
  for (let i = 1; i < ring.length; i++) {
    const pi = project(ring[i][0], ring[i][1]);
    ctx.lineTo(pi.x, pi.y);
  }
  ctx.closePath();
}

interface RiverCrossing {
  x: number;
  y: number;
  angle: number;
}

interface GeoPathCache {
  provinces: Map<string, Path2D>;
  landforms: Array<{ kind: 'mountain' | 'desert' | 'plateau' | 'forest'; path: Path2D }>;
  lakes: Path2D;
  majorRivers: Path2D;
  minorRivers: Path2D;
  countries: Array<{ id: string; path: Path2D }>;
  roads: Path2D;
  seaLanes: Path2D;
  riverCrossings: RiverCrossing[];
}

function segmentIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): { x: number; y: number } | null {
  const denom = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / denom;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / denom;
  if (t >= 0.08 && t <= 0.92 && u >= 0 && u <= 1) {
    return { x: ax + t * (bx - ax), y: ay + t * (by - ay) };
  }
  return null;
}

let cachedGeoPaths: GeoPathCache | null = null;

function getGeoPathCache(): GeoPathCache {
  if (cachedGeoPaths) return cachedGeoPaths;

  const provinces = new Map<string, Path2D>();
  for (const def of PROVINCE_DEFS) {
    if (def.isSea) continue;
    const rings = def.polygons ?? (def.polygon.length >= 3 ? [def.polygon] : []);
    if (rings.length === 0) continue;
    const p = new Path2D();
    for (const ring of rings) traceRing(p, ring);
    provinces.set(def.id, p);
  }

  const landforms: GeoPathCache['landforms'] = [];
  for (const lf of GEO_DATA.landforms ?? []) {
    const p = new Path2D();
    for (const ring of lf.rings) traceRing(p, ring);
    landforms.push({ kind: lf.kind, path: p });
  }

  const lakes = new Path2D();
  for (const lake of GEO_DATA.lakes ?? []) {
    for (const ring of lake.rings) traceRing(lakes, ring);
  }

  const majorRiverSegs: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const majorRivers = new Path2D();
  const minorRivers = new Path2D();
  for (const river of GEO_DATA.rivers ?? []) {
    const isMajor = river.rank <= 3;
    const target = isMajor ? majorRivers : minorRivers;
    for (const line of river.lines) {
      if (line.length < 2) continue;
      let prev = project(line[0][0], line[0][1]);
      target.moveTo(prev.x, prev.y);
      for (let i = 1; i < line.length; i++) {
        const pi = project(line[i][0], line[i][1]);
        target.lineTo(pi.x, pi.y);
        if (isMajor) {
          majorRiverSegs.push({ x1: prev.x, y1: prev.y, x2: pi.x, y2: pi.y });
        }
        prev = pi;
      }
    }
  }

  const countries = ALL_COUNTRY_OUTLINES.map((c) => {
    const p = new Path2D();
    for (const ring of c.rings) traceRing(p, ring);
    return { id: c.id, path: p };
  });

  const roads = new Path2D();
  const seaLanes = new Path2D();
  const riverCrossings: RiverCrossing[] = [];
  const seen = new Set<string>();
  for (const def of PROVINCE_DEFS) {
    const from = project(def.lat, def.lng);
    for (const nid of def.neighbors) {
      const key = def.id < nid ? `${def.id}|${nid}` : `${nid}|${def.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const nDef = PROVINCE_MAP[nid];
      if (!nDef) continue;
      const to = project(nDef.lat, nDef.lng);
      roads.moveTo(from.x, from.y);
      roads.lineTo(to.x, to.y);

      if (!def.isSea && !nDef.isSea) {
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        for (const rseg of majorRiverSegs) {
          const hit = segmentIntersect(from.x, from.y, to.x, to.y, rseg.x1, rseg.y1, rseg.x2, rseg.y2);
          if (hit && !riverCrossings.some((c) => Math.hypot(c.x - hit.x, c.y - hit.y) < 12)) {
            riverCrossings.push({ x: hit.x, y: hit.y, angle });
          }
        }
      }
    }
    for (const sid of def.seaNeighbors ?? []) {
      const key = def.id < sid ? `s:${def.id}|${sid}` : `s:${sid}|${def.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const sDef = PROVINCE_MAP[sid];
      if (!sDef) continue;
      const to = project(sDef.lat, sDef.lng);
      seaLanes.moveTo(from.x, from.y);
      seaLanes.lineTo(to.x, to.y);
    }
  }

  cachedGeoPaths = {
    provinces,
    landforms,
    lakes,
    majorRivers,
    minorRivers,
    countries,
    roads,
    seaLanes,
    riverCrossings,
  };
  return cachedGeoPaths;
}

function blendHex(hexA: string, hexB: string, ratioB: number): string {
  const parse = (h: string) => {
    const clean = h.replace('#', '');
    if (clean.length !== 6) return [241, 243, 244];
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  };
  const [ar, ag, ab] = parse(hexA);
  const [br, bg, bb] = parse(hexB);
  const r = Math.round(ar * (1 - ratioB) + br * ratioB);
  const g = Math.round(ag * (1 - ratioB) + bg * ratioB);
  const b = Math.round(ab * (1 - ratioB) + bb * ratioB);
  return `rgb(${r}, ${g}, ${b})`;
}

function drawFlagMini(ctx: CanvasRenderingContext2D, x: number, y: number, factionId: FactionId) {
  const def = getFactionDef(factionId);
  ctx.save();
  ctx.translate(x, y);

  const w = 15;
  const h = 10;

  if (factionId === 'nepal') {
    ctx.fillStyle = '#DC143C';
    ctx.strokeStyle = '#003893';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(1, 0.5);
    ctx.lineTo(10, 5);
    ctx.lineTo(5, 5);
    ctx.lineTo(11.5, 9.5);
    ctx.lineTo(1, 9.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(3.8, 3.6, 1.0, 0, Math.PI * 2);
    ctx.arc(3.8, 7.3, 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.fillStyle = def.color;
  ctx.fillRect(0, 0, w, h);

  switch (factionId) {
    case 'india':
      ctx.fillStyle = '#FF9933'; ctx.fillRect(0, 0, w, h / 3);
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, h / 3, w, h / 3);
      ctx.fillStyle = '#138808'; ctx.fillRect(0, (h * 2) / 3, w, h / 3);
      ctx.strokeStyle = '#000080'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.arc(w / 2, h / 2, 1.3, 0, Math.PI * 2); ctx.stroke();
      break;
    case 'pakistan':
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, 3.8, h);
      ctx.fillStyle = '#01411C'; ctx.fillRect(3.8, 0, w - 3.8, h);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(9.4, 5, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#01411C';
      ctx.beginPath(); ctx.arc(10.2, 4.5, 1.9, 0, Math.PI * 2); ctx.fill();
      break;
    case 'bangladesh':
      ctx.fillStyle = '#006A4E'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#F42A41';
      ctx.beginPath(); ctx.arc(6.6, 5, 2.5, 0, Math.PI * 2); ctx.fill();
      break;
    case 'china':
      ctx.fillStyle = '#EE1C25'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#FFFF00';
      ctx.beginPath(); ctx.arc(3.0, 3.0, 1.35, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(5.2, 1.3, 0.8, 0.8); ctx.fillRect(6.1, 2.5, 0.8, 0.8);
      ctx.fillRect(6.0, 3.9, 0.8, 0.8); ctx.fillRect(5.1, 5.0, 0.8, 0.8);
      break;
    case 'japan':
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#BC002D';
      ctx.beginPath(); ctx.arc(w / 2, h / 2, 2.8, 0, Math.PI * 2); ctx.fill();
      break;
    case 'south_korea':
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#CD2E3A';
      ctx.beginPath(); ctx.arc(w / 2, h / 2, 2.2, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#0047A0';
      ctx.beginPath(); ctx.arc(w / 2, h / 2, 2.2, 0, Math.PI); ctx.fill();
      break;
    case 'north_korea':
      ctx.fillStyle = '#024FA2'; ctx.fillRect(0, 0, w, 1.8); ctx.fillRect(0, h - 1.8, w, 1.8);
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 1.8, w, 0.6); ctx.fillRect(0, h - 2.4, w, 0.6);
      ctx.fillStyle = '#ED1C27'; ctx.fillRect(0, 2.4, w, h - 4.8);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(5.2, h / 2, 2.0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ED1C27';
      ctx.beginPath(); ctx.arc(5.2, h / 2, 1.0, 0, Math.PI * 2); ctx.fill();
      break;
    case 'taiwan':
      ctx.fillStyle = '#FE0000'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#000095'; ctx.fillRect(0, 0, 7.5, 5);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(3.75, 2.5, 1.6, 0, Math.PI * 2); ctx.fill();
      break;
    case 'bhutan':
      ctx.fillStyle = '#FFCC33'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#FF4E12';
      ctx.beginPath(); ctx.moveTo(w, 0); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(4.5, 7.5); ctx.lineTo(10.5, 2.5); ctx.stroke();
      break;
    case 'sri_lanka':
      ctx.fillStyle = '#FFBE29'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#00534E'; ctx.fillRect(0.8, 0.8, 2.1, h - 1.6);
      ctx.fillStyle = '#EB7400'; ctx.fillRect(2.9, 0.8, 2.1, h - 1.6);
      ctx.fillStyle = '#8D153A'; ctx.fillRect(5.6, 0.8, w - 6.4, h - 1.6);
      ctx.fillStyle = '#FFBE29'; ctx.fillRect(8.4, 3.6, 3.2, 2.8);
      break;
    case 'maldives':
      ctx.fillStyle = '#D21034'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#007E3A'; ctx.fillRect(2.5, 2.4, w - 5, h - 4.8);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(8.0, h / 2, 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#007E3A';
      ctx.beginPath(); ctx.arc(8.6, h / 2, 1.4, 0, Math.PI * 2); ctx.fill();
      break;
    case 'philippines':
      ctx.fillStyle = '#0038A8'; ctx.fillRect(0, 0, w, h / 2);
      ctx.fillStyle = '#CE1126'; ctx.fillRect(0, h / 2, w, h / 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(7, h / 2); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#FCD116';
      ctx.beginPath(); ctx.arc(2.5, h / 2, 1.2, 0, Math.PI * 2); ctx.fill();
      break;
    case 'malaysia':
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#CC0001' : '#FFFFFF';
        ctx.fillRect(0, (h / 7) * i, w, h / 7 + 0.2);
      }
      ctx.fillStyle = '#010066'; ctx.fillRect(0, 0, 7.6, h * 0.56);
      ctx.fillStyle = '#FFCC00';
      ctx.beginPath(); ctx.arc(3.0, 2.8, 1.4, 0, Math.PI * 2); ctx.fill();
      break;
    case 'indonesia':
      ctx.fillStyle = '#CE1126'; ctx.fillRect(0, 0, w, h / 2);
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, h / 2, w, h / 2);
      break;
    case 'vietnam':
      ctx.fillStyle = '#DA251D'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#FFFF00';
      ctx.beginPath(); ctx.arc(w / 2, h / 2, 2.2, 0, Math.PI * 2); ctx.fill();
      break;
    case 'kazakhstan':
      ctx.fillStyle = '#00AFCA'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#FEC50C'; ctx.fillRect(1, 1, 1, h - 2);
      ctx.beginPath(); ctx.arc(8.2, h / 2 - 0.3, 2.0, 0, Math.PI * 2); ctx.fill();
      break;
    default: {
      const style = def.flagStyle;
      if (style && style.bands.length > 0) {
        if (style.layout === 'horizontal') {
          const bandH = h / style.bands.length;
          style.bands.forEach((col, i) => {
            ctx.fillStyle = col;
            ctx.fillRect(0, i * bandH, w, bandH + 0.25);
          });
        } else if (style.layout === 'vertical') {
          const bandW = w / style.bands.length;
          style.bands.forEach((col, i) => {
            ctx.fillStyle = col;
            ctx.fillRect(i * bandW, 0, bandW + 0.25, h);
          });
        } else {
          ctx.fillStyle = style.bands[0];
          ctx.fillRect(0, 0, w, h);
        }
        if (style.emblem === 'dot') {
          ctx.fillStyle = style.emblemColor ?? '#ffffff';
          ctx.beginPath(); ctx.arc(w / 2, h / 2, 1.8, 0, Math.PI * 2); ctx.fill();
        } else if (style.emblem === 'bar-left') {
          ctx.fillStyle = style.emblemColor ?? '#ff0000';
          ctx.fillRect(0, 0, 3.8, h);
        } else if (style.emblem === 'crescent') {
          ctx.fillStyle = style.emblemColor ?? '#ffffff';
          ctx.beginPath(); ctx.arc(w / 2, h / 2, 2.0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = style.bands[0];
          ctx.beginPath(); ctx.arc(w / 2 + 0.8, h / 2, 1.7, 0, Math.PI * 2); ctx.fill();
        }
      }
      break;
    }
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 0.65;
  ctx.strokeRect(0, 0, w, h);
  ctx.restore();
}

function drawAerialCityGrid(ctx: CanvasRenderingContext2D, x: number, y: number, isCapital: boolean, seedVal: number) {
  ctx.save();
  ctx.translate(x, y);
  const angle = ((seedVal % 7) - 3) * 0.14;
  ctx.rotate(angle);

  const rx = isCapital ? 21 : 14;
  const ry = isCapital ? 15 : 10.5;

  // Soft sunlit urban footprint halo (matches CoN:WW3 city texture)
  const rad = ctx.createRadialGradient(0, 0, 2, 0, 0, rx * 1.15);
  rad.addColorStop(0, 'rgba(232, 224, 198, 0.56)');
  rad.addColorStop(0.55, 'rgba(196, 188, 162, 0.28)');
  rad.addColorStop(1, 'rgba(196, 188, 162, 0)');
  ctx.fillStyle = rad;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx * 1.2, ry * 1.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Organic city block footprints
  const step = isCapital ? 4.4 : 4.0;
  for (let gx = -rx * 0.78; gx <= rx * 0.72; gx += step) {
    for (let gy = -ry * 0.72; gy <= ry * 0.68; gy += step) {
      const distNorm = Math.hypot(gx / rx, gy / ry);
      if (distNorm > 0.88) continue;
      const hash = Math.abs(Math.sin(gx * 12.9898 + gy * 78.233 + seedVal) * 43758.5453) % 1;
      if (hash < 0.22 && distNorm > 0.4) continue;
      const bw = step * (0.58 + (hash * 0.2));
      const bh = step * (0.54 + ((1 - hash) * 0.2));
      ctx.fillStyle = distNorm < 0.4 ? 'rgba(238, 232, 212, 0.72)' : 'rgba(182, 176, 154, 0.48)';
      ctx.fillRect(gx - bw / 2, gy - bh / 2, bw, bh);
      ctx.strokeStyle = 'rgba(58, 56, 48, 0.42)';
      ctx.lineWidth = 0.4;
      ctx.strokeRect(gx - bw / 2, gy - bh / 2, bw, bh);
    }
  }

  // Faint main arterial streets
  ctx.strokeStyle = 'rgba(248, 245, 232, 0.52)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(-rx * 0.9, 0);
  ctx.lineTo(rx * 0.9, 0);
  ctx.moveTo(0, -ry * 0.9);
  ctx.lineTo(0, ry * 0.9);
  ctx.stroke();

  ctx.restore();
}

function drawTacticalUnitMiniature(
  ctx: CanvasRenderingContext2D,
  unit: UnitEntity,
  isSelected: boolean,
  isPlayer: boolean,
  isHostileUnit: boolean,
  time: number,
  offsetX = 0,
  offsetY = 0,
  stackRegiments = 1,
  stackHpPct?: number
) {
  const pos = project(unit.lat, unit.lng);
  const def = UNIT_DEFS[unit.type];
  ctx.save();
  ctx.translate(pos.x + offsetX, pos.y + offsetY);

  // Ground drop shadow
  ctx.fillStyle = 'rgba(5, 12, 22, 0.46)';
  ctx.beginPath();
  ctx.ellipse(-2, 7.5, def.domain === 'sea' ? 14 : 11, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isSelected) {
    const pulse = 1 + Math.sin(time * 5.5) * 0.08;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(0, 6, 17 * pulse, 7 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Draw shaded 3D-style miniature figure left/above badge
  ctx.save();
  ctx.translate(-7, 2);
  if (unit.hitFlash > 0.15) {
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 10;
  }

  if (def.domain === 'sea') {
    if (unit.type === 'submarine' || unit.type === 'ssbn') {
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(0, 2, 11, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-2, -3.5, 4.5, 4);
      ctx.strokeRect(-2, -3.5, 4.5, 4);
    } else {
      // Shaded warship hull + bridge superstructure
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-12, 1);
      ctx.lineTo(13, 0.5);
      ctx.lineTo(9.5, 5.2);
      ctx.lineTo(-10, 5.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-4, -3.8, 7.5, 4.8);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-1.5, -6.2, 3.0, 2.5);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(4, -0.5);
      ctx.lineTo(9.5, -2.5);
      ctx.stroke();
    }
  } else if (def.domain === 'air') {
    // Sleek shaded aircraft hovering slightly above shadow
    ctx.translate(0, -6);
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.85;
    if (unit.type === 'gunship' || unit.type === 'attack_heli') {
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.5, 3.0, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-10, -0.8, 5, 1.8);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-9, -4.5);
      ctx.lineTo(9, -4.5);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(10, -1);
      ctx.lineTo(-6, -7.5);
      ctx.lineTo(-2.5, -0.5);
      ctx.lineTo(-6, 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(10, -1);
      ctx.lineTo(-2.5, -0.5);
      ctx.lineTo(-6, -7.5);
      ctx.closePath();
      ctx.fill();
    }
  } else if (
    unit.type === 'tank' ||
    unit.type === 'tank_destroyer' ||
    unit.type === 'artillery' ||
    unit.type === 'towed_artillery' ||
    unit.type === 'sam' ||
    unit.type === 'mobile_aa' ||
    unit.type === 'theater_defense'
  ) {
    // Shaded armored MBT / artillery vehicle
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(-9.5, 1.5, 17, 5, 2.2);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(-9.5, 2);
    ctx.lineTo(-6.5, -2.2);
    ctx.lineTo(5.5, -2.2);
    ctx.lineTo(8.5, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Turret + elevated barrel
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-3.8, -5.2, 6.8, 3.4);
    ctx.strokeRect(-3.8, -5.2, 6.8, 3.4);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(2.5, -3.5);
    if (unit.type === 'artillery' || unit.type === 'towed_artillery' || unit.type === 'sam' || unit.type === 'mobile_aa' || unit.type === 'theater_defense') {
      ctx.lineTo(10.5, -9.2);
    } else {
      ctx.lineTo(11.0, -3.5);
    }
    ctx.stroke();
  } else {
    // Iconic CoN:WW3 Infantry miniature + wheeled armored APC behind!
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-1.5, 3);
    ctx.lineTo(1.0, -0.5);
    ctx.lineTo(8.5, -0.5);
    ctx.lineTo(9.8, 4.5);
    ctx.lineTo(-0.5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(1.5, 5.2, 1.5, 0, Math.PI * 2);
    ctx.arc(4.8, 5.2, 1.5, 0, Math.PI * 2);
    ctx.arc(7.8, 5.2, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Standing soldier silhouette on left
    ctx.fillStyle = '#2d4a5a';
    ctx.fillRect(-6.5, -7.5, 4.2, 8.2);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-6.6, 0.2, 1.8, 5.0);
    ctx.fillRect(-4.0, 0.2, 1.8, 5.0);
    ctx.fillStyle = '#cbd5e1'; // shoulder / highlight
    ctx.fillRect(-6.4, -7.5, 4.0, 2.0);
    // Helmet
    ctx.fillStyle = '#47687a';
    ctx.beginPath();
    ctx.arc(-4.4, -9.8, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    // Rifle
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-5.0, -4.2);
    ctx.lineTo(2.4, -5.8);
    ctx.stroke();
  }
  ctx.restore();

  // Floating Flag + Angled Emerald/Crimson/Steel Stack Badge (exact match to CoN:WW3!)
  const bx = 5;
  const by = -7;
  drawFlagMini(ctx, bx + 2, by - 9.5, unit.owner);

  const badgeBg = isHostileUnit ? '#b91c1c' : isPlayer ? '#2e7d32' : '#0369a1';
  const badgeW = stackRegiments >= 10 ? 25 : 21;
  const badgeH = 12;

  ctx.save();
  ctx.fillStyle = badgeBg;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.roundRect(bx, by + 1, badgeW, badgeH, 2);
  ctx.fill();
  ctx.stroke();

  // Small diamond emblem icon left of count
  ctx.save();
  ctx.translate(bx + 5.8, by + 7);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(-2.4, -2.4, 4.8, 4.8);
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 8.5px "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${stackRegiments}`, bx + badgeW - 6.8, by + 7.2);

  // Subtle HP strip along bottom edge of badge
  const hpPct = stackHpPct ?? Math.max(0, Math.min(1, unit.hp / Math.max(1, unit.maxHp)));
  ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
  ctx.fillRect(bx, by + badgeH + 1.5, badgeW, 2.0);
  ctx.fillStyle = hpPct > 0.55 ? '#4ade80' : hpPct > 0.28 ? '#fbbf24' : '#f87171';
  ctx.fillRect(bx, by + badgeH + 1.5, badgeW * hpPct, 2.0);
  ctx.restore();

  ctx.restore();
}

function drawUnitGlyph(ctx: CanvasRenderingContext2D, unit: UnitEntity) {
  const def = UNIT_DEFS[unit.type];
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (unit.type === 'tank') {
    ctx.fillRect(-5.5, -2.5, 9, 5);
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(7, 0);
    ctx.stroke();
  } else if (unit.type === 'tank_destroyer') {
    ctx.beginPath();
    ctx.moveTo(-5.5, 3);
    ctx.lineTo(-3, -2.5);
    ctx.lineTo(3, -2.5);
    ctx.lineTo(5, 3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(1, -1);
    ctx.lineTo(7, -1);
    ctx.stroke();
  } else if (unit.type === 'artillery' || unit.type === 'towed_artillery') {
    ctx.fillRect(-5, -2, 6, 4.5);
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.lineTo(6.5, -4.5);
    ctx.stroke();
  } else if (unit.type === 'sam' || unit.type === 'mobile_aa' || unit.type === 'theater_defense') {
    ctx.beginPath();
    ctx.moveTo(-4, 3);
    ctx.lineTo(2, -4);
    ctx.moveTo(0, 3);
    ctx.lineTo(5.5, -3.5);
    ctx.stroke();
  } else if (unit.type === 'radar') {
    ctx.beginPath();
    ctx.arc(0, 2, 4.5, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.lineTo(3, -3.5);
    ctx.stroke();
  } else if (unit.type === 'gunship' || unit.type === 'attack_heli') {
    ctx.beginPath();
    ctx.moveTo(-6, -3);
    ctx.lineTo(6, -3);
    ctx.moveTo(0, -3);
    ctx.lineTo(0, 2);
    ctx.stroke();
    ctx.fillRect(-4, 0.5, 7, 3);
  } else if (unit.type === 'strike_fighter') {
    ctx.beginPath();
    ctx.moveTo(6.8, 0);
    ctx.lineTo(-4.5, -5.5);
    ctx.lineTo(-2, 0);
    ctx.lineTo(-4.5, 5.5);
    ctx.closePath();
    ctx.fill();
  } else if (def.domain === 'air') {
    ctx.beginPath();
    ctx.moveTo(6.5, 0);
    ctx.lineTo(-4.5, -5);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
  } else if (unit.type === 'submarine' || unit.type === 'ssbn') {
    ctx.beginPath();
    ctx.ellipse(0, 1, 6, 2.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-1.5, -2.8, 3, 2.2);
  } else if (unit.type === 'frigate' || unit.type === 'destroyer' || def.domain === 'sea') {
    ctx.beginPath();
    ctx.moveTo(6.5, 1);
    ctx.lineTo(-6, 1);
    ctx.lineTo(-4.5, 4);
    ctx.lineTo(4.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-2.5, -2.5, 4, 3);
  } else if (unit.type === 'mechanized' || unit.type === 'recon') {
    ctx.strokeRect(-5, -3.5, 10, 7);
    ctx.beginPath();
    ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (unit.type === 'naval_infantry') {
    ctx.beginPath();
    ctx.moveTo(-4, -3.5);
    ctx.lineTo(4, 3.5);
    ctx.moveTo(4, -3.5);
    ctx.lineTo(-4, 3.5);
    ctx.moveTo(-4.5, 4.5);
    ctx.lineTo(4.5, 4.5);
    ctx.stroke();
  } else {
    // Infantry / Special Forces crossed ribbon
    ctx.beginPath();
    ctx.moveTo(-4, -3.5);
    ctx.lineTo(4, 3.5);
    ctx.moveTo(4, -3.5);
    ctx.lineTo(-4, 3.5);
    ctx.stroke();
  }
}

function drawPinMarker(
  ctx: CanvasRenderingContext2D,
  unit: UnitEntity,
  isSelected: boolean,
  time: number,
  offsetX = 0,
  offsetY = 0,
  stackRegiments = 1,
  stackHpPct?: number
) {
  const pos = project(unit.lat, unit.lng);
  const fDef = getFactionDef(unit.owner);

  ctx.save();
  ctx.translate(pos.x + offsetX, pos.y + offsetY);

  // Subtle ground shadow under pin
  ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
  ctx.beginPath();
  ctx.ellipse(0, 7, 10, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isSelected) {
    const pulse = 1 + Math.sin(time * 6) * 0.08;
    ctx.strokeStyle = '#1a73e8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, -6, 17 * pulse, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Pin pointer stem
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = fDef.color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-4, 0);
  ctx.lineTo(0, 7);
  ctx.lineTo(4, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // White card pill container with country color badge & regiment count
  const pillW = stackRegiments > 1 ? 34 : 24;
  const pillH = 19;
  const left = -pillW / 2;
  const top = -19;

  ctx.fillStyle = unit.hitFlash > 0.15 ? '#fee2e2' : '#ffffff';
  ctx.strokeStyle = isSelected ? '#1a73e8' : fDef.color;
  ctx.lineWidth = isSelected ? 2.0 : 1.5;
  ctx.beginPath();
  ctx.roundRect(left, top, pillW, pillH, 5);
  ctx.fill();
  ctx.stroke();

  // Colored emblem square inside left of pill
  ctx.fillStyle = fDef.color;
  ctx.beginPath();
  ctx.roundRect(left + 2, top + 2, 16, pillH - 4, 3);
  ctx.fill();

  ctx.save();
  ctx.translate(left + 10, top + pillH / 2);
  drawUnitGlyph(ctx, unit);
  ctx.restore();

  if (stackRegiments > 1) {
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 9.5px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${stackRegiments}`, left + 25.5, top + pillH / 2 + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  // Mini country flag perched top-right of pin
  drawFlagMini(ctx, pillW / 2 - 4, top - 4, unit.owner);

  // Health bar across bottom edge of pin card
  const hpPct = stackHpPct ?? Math.max(0, Math.min(1, unit.hp / Math.max(1, unit.maxHp)));
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(left + 2, top + pillH - 3.5, pillW - 4, 2.2);
  ctx.fillStyle = hpPct > 0.55 ? '#16a34a' : hpPct > 0.28 ? '#d97706' : '#dc2626';
  ctx.fillRect(left + 2, top + pillH - 3.5, (pillW - 4) * hpPct, 2.2);

  if (unit.boostActive) {
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.arc(left + 1, top + 1, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (unit.loadout !== 'standard') {
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.arc(left + 1, top + 1, 2.7, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawEtaBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  hostile: boolean,
  dark = false
) {
  ctx.save();
  ctx.font = '600 9.5px "Inter", sans-serif';
  const w = Math.max(40, ctx.measureText(label).width + 14);
  const h = 18;

  ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)';
  ctx.strokeStyle = hostile ? '#ef4444' : dark ? '#38bdf8' : '#1a73e8';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 9);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = hostile ? (dark ? '#fca5a5' : '#b91c1c') : dark ? '#e0f2fe' : '#1e40af';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 0.5);
  ctx.restore();
}

function drawUnitTooltip(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  vw: number,
  rightMargin: number,
  unit: UnitEntity,
  stackUnits: UnitEntity[],
  nationEtaSec: number | null,
  dark: boolean
) {
  const fDef = getFactionDef(unit.owner);
  const isStack = stackUnits.length > 1;
  const totalSize = stackUnits.reduce((s, u) => s + (u.size ?? 1), 0);
  const totalHp = stackUnits.reduce((s, u) => s + Math.ceil(u.hp), 0);
  const totalMax = stackUnits.reduce((s, u) => s + u.maxHp, 0);
  const title = isStack
    ? `${stackUnits.length} units stacked (${fDef.shortName}) x${totalSize}`
    : `${unit.name} (${fDef.shortName}) x${unit.size}`;
  const hpText = `${totalHp}/${totalMax} HP`;
  const sub =
    nationEtaSec !== null
      ? `Est. Arrival: ${formatDuration(nationEtaSec)} · ${hpText}`
      : isStack
        ? `Click to select stack · ${hpText}`
        : `${UNIT_DEFS[unit.type].shortName} · ${hpText}`;

  ctx.save();
  ctx.font = '700 11px "Inter", sans-serif';
  const w1 = ctx.measureText(title).width;
  ctx.font = '500 10px "Inter", sans-serif';
  const w2 = ctx.measureText(sub).width;
  const w = Math.max(w1, w2) + 20;
  const h = 38;
  const maxRight = Math.max(w + 16, vw - rightMargin - 12);
  const bx = Math.max(12, Math.min(maxRight - w, sx - w / 2));
  const by = Math.max(12, sy - h - 30);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.98)';
  ctx.strokeStyle = fDef.color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 8);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.stroke();

  ctx.font = '700 11px "Inter", sans-serif';
  ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(title, bx + 10, by + 6);

  ctx.font = '500 10px "Inter", sans-serif';
  ctx.fillStyle = nationEtaSec !== null ? (dark ? '#7dd3fc' : '#1d4ed8') : dark ? '#cbd5e1' : '#475569';
  ctx.fillText(sub, bx + 10, by + 21);
  ctx.restore();
}

export function TheaterCanvas({
  stateRef,
  artStyle = 'road',
  commandMode = 'default',
  selectedUnitIds = [],
  onSelectProvince,
  onSelectUnit,
  onOrderUnitMove,
  onOrderUnitAttack,
  onAppendWaypoint,
  onClearCommandMode,
  onTickVisuals,
  focusTarget,
  hasRightPanel = false,
}: TheaterCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const terrainImgRef = useRef<HTMLImageElement | null>(null);
  const artStyleRef = useRef<MapArtStyle>(artStyle);
  artStyleRef.current = artStyle;
  const commandModeRef = useRef(commandMode);
  commandModeRef.current = commandMode;
  const selectedIdsRef = useRef<string[]>(selectedUnitIds);
  selectedIdsRef.current = selectedUnitIds;
  const hasRightPanelRef = useRef(hasRightPanel);
  hasRightPanelRef.current = hasRightPanel;
  const invalidateCachesRef = useRef<() => void>(() => {});
  const camRef = useRef({
    x: 0,
    y: 0,
    zoom: 1,
  });
  const [zoomDisplay, setZoomDisplay] = useState(100);
  const dragRef = useRef({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    camStartX: 0,
    camStartY: 0,
  });
  const hoverProvinceRef = useRef<string | null>(null);
  const hoverUnitIdRef = useRef<string | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const requestDrawRef = useRef<() => void>(() => {});

  const callbacksRef = useRef({
    onSelectProvince,
    onSelectUnit,
    onOrderUnitMove,
    onOrderUnitAttack,
    onAppendWaypoint,
    onClearCommandMode,
    onTickVisuals,
  });
  callbacksRef.current = {
    onSelectProvince,
    onSelectUnit,
    onOrderUnitMove,
    onOrderUnitAttack,
    onAppendWaypoint,
    onClearCommandMode,
    onTickVisuals,
  };

  useEffect(() => {
    const img = new Image();
    img.src = worldTerrainUrl;
    img.onload = () => {
      terrainImgRef.current = img;
      invalidateCachesRef.current();
      requestDrawRef.current();
    };
  }, []);

  useEffect(() => {
    invalidateCachesRef.current();
    requestDrawRef.current();
  }, [artStyle]);

  useEffect(() => {
    requestDrawRef.current();
  });

  useEffect(() => {
    if (!focusTarget) return;
    const p = project(focusTarget.lat, focusTarget.lng);
    camRef.current.x = p.x - BASE_W / 2;
    camRef.current.y = p.y - BASE_H / 2;
    camRef.current.zoom = Math.max(camRef.current.zoom, 1.55);
    setZoomDisplay(Math.round(camRef.current.zoom * 100));
    requestDrawRef.current();
  }, [focusTarget]);

  const adjustZoom = (factor: number) => {
    camRef.current.zoom = Math.max(0.9, Math.min(4.0, camRef.current.zoom * factor));
    setZoomDisplay(Math.round(camRef.current.zoom * 100));
    requestDrawRef.current();
  };

  const resetCamera = () => {
    camRef.current.x = 0;
    camRef.current.y = 0;
    camRef.current.zoom = 1;
    setZoomDisplay(100);
    requestDrawRef.current();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      requestDrawRef.current();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const getFitScale = (w: number, h: number) => {
      return Math.min(w / BASE_W, h / BASE_H) * 0.98;
    };

    const screenToWorld = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const fitScale = getFitScale(rect.width, rect.height);
      const scale = fitScale * camRef.current.zoom;
      const wx = (sx - rect.width / 2) / scale + BASE_W / 2 + camRef.current.x;
      const wy = (sy - rect.height / 2) / scale + BASE_H / 2 + camRef.current.y;
      return { wx, wy, scale };
    };

    const hitTest = (clientX: number, clientY: number) => {
      const { wx, wy } = screenToWorld(clientX, clientY);
      const st = stateRef.current;
      const visibleIds =
        st.gameMode === 'spectator'
          ? null
          : computeVisibleProvinces(st, st.playerFaction);

      const provFactions = new Map<string, FactionId[]>();
      for (const u of st.units) {
        if (visibleIds && u.owner !== st.playerFaction && !visibleIds.has(u.provinceId)) continue;
        const pDef = PROVINCE_MAP[u.provinceId];
        if (!u.toProvinceId && pDef && !pDef.isSea) {
          const arr = provFactions.get(u.provinceId) ?? [];
          if (!arr.includes(u.owner)) arr.push(u.owner);
          provFactions.set(u.provinceId, arr);
        }
      }

      let hitUnit: UnitEntity | null = null;
      let bestUDist = 24;
      for (const u of st.units) {
        if (visibleIds && u.owner !== st.playerFaction && !visibleIds.has(u.provinceId)) continue;
        const provDef = PROVINCE_MAP[u.provinceId];
        const isStationaryLand = !u.toProvinceId && provDef && !provDef.isSea;
        let ax: number;
        let ay: number;
        if (isStationaryLand) {
          const anchor = project(provDef.lat, provDef.lng);
          const factions = provFactions.get(u.provinceId) ?? [u.owner];
          const idx = Math.max(0, factions.indexOf(u.owner));
          const spacing = 34;
          const startX = -((factions.length - 1) * spacing) / 2;
          ax = anchor.x + startX + idx * spacing;
          ay = anchor.y - 22;
        } else {
          const anchor = project(u.lat, u.lng);
          ax = anchor.x;
          ay = anchor.y - 6;
        }
        const d = Math.hypot(wx - ax, wy - ay);
        const bias = u.owner === st.playerFaction ? -4 : 0;
        if (d + bias < bestUDist) {
          bestUDist = d + bias;
          hitUnit = u;
        }
      }

      let hitProv: string | null = null;
      let bestPDist = 46;
      for (const def of PROVINCE_DEFS) {
        const p = project(def.lat, def.lng);
        const d = Math.hypot(wx - p.x, wy - p.y);
        if (d < bestPDist) {
          bestPDist = d;
          hitProv = def.id;
        }
      }
      return { hitUnit, hitProv };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 2) return;
      dragRef.current = {
        dragging: true,
        moved: false,
        startX: e.clientX,
        startY: e.clientY,
        camStartX: camRef.current.x,
        camStartY: camRef.current.y,
      };
      canvas.setPointerCapture(e.pointerId);
      requestDrawRef.current();
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (dragRef.current.dragging) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        if (Math.hypot(dx, dy) > 5) dragRef.current.moved = true;
        const fitScale = getFitScale(rect.width, rect.height);
        const scale = fitScale * camRef.current.zoom;
        camRef.current.x = Math.max(-BASE_W * 0.42, Math.min(BASE_W * 0.42, dragRef.current.camStartX - dx / scale));
        camRef.current.y = Math.max(-BASE_H * 0.4, Math.min(BASE_H * 0.4, dragRef.current.camStartY - dy / scale));
        requestDrawRef.current();
      } else {
        const { hitUnit, hitProv } = hitTest(e.clientX, e.clientY);
        const nextUnitId = hitUnit ? hitUnit.id : null;
        if (hoverProvinceRef.current !== hitProv || hoverUnitIdRef.current !== nextUnitId) {
          hoverProvinceRef.current = hitProv;
          hoverUnitIdRef.current = nextUnitId;
          requestDrawRef.current();
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragRef.current.dragging) return;
      const wasMoved = dragRef.current.moved;
      dragRef.current.dragging = false;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (!wasMoved) {
        const { hitUnit, hitProv } = hitTest(e.clientX, e.clientY);
        const st = stateRef.current;
        const selectedUnit = st.selectedUnitId ? st.units.find((u) => u.id === st.selectedUnitId) : null;
        const mode = commandModeRef.current;

        if (e.button === 2 && selectedUnit && selectedUnit.owner === st.playerFaction && hitProv) {
          if (mode === 'waypoint' && callbacksRef.current.onAppendWaypoint) {
            callbacksRef.current.onAppendWaypoint(selectedUnit.id, hitProv);
          } else {
            callbacksRef.current.onOrderUnitMove(selectedUnit.id, hitProv);
          }
          requestDrawRef.current();
          return;
        }

        if (selectedUnit && selectedUnit.owner === st.playerFaction && hitProv) {
          if (mode === 'waypoint' && callbacksRef.current.onAppendWaypoint) {
            const pDef = PROVINCE_MAP[hitProv];
            const domain = UNIT_DEFS[selectedUnit.type].domain;
            if (pDef && canUnitEnter(domain, pDef)) {
              callbacksRef.current.onAppendWaypoint(selectedUnit.id, hitProv);
              requestDrawRef.current();
              return;
            }
          }
          if (mode === 'attack' && callbacksRef.current.onOrderUnitAttack) {
            callbacksRef.current.onOrderUnitAttack(selectedUnit.id, hitProv);
            callbacksRef.current.onClearCommandMode?.();
            requestDrawRef.current();
            return;
          }
          if (mode === 'move' || mode === 'patrol') {
            const pDef = PROVINCE_MAP[hitProv];
            const domain = UNIT_DEFS[selectedUnit.type].domain;
            if (pDef && canUnitEnter(domain, pDef)) {
              callbacksRef.current.onOrderUnitMove(selectedUnit.id, hitProv);
              callbacksRef.current.onClearCommandMode?.();
              requestDrawRef.current();
              return;
            }
          }

          const clickingSameUnit = hitUnit && (hitUnit.id === selectedUnit.id || selectedIdsRef.current.includes(hitUnit.id));
          const clickingAnotherFriendlyUnit =
            hitUnit && hitUnit.owner === st.playerFaction && !clickingSameUnit;
          const additiveMod = e.shiftKey || e.ctrlKey || e.metaKey;
          if (additiveMod && hitUnit && hitUnit.owner === st.playerFaction) {
            callbacksRef.current.onSelectUnit(hitUnit.id, { additive: true });
            requestDrawRef.current();
            return;
          }
          if (!clickingSameUnit && !clickingAnotherFriendlyUnit) {
            const pDef = PROVINCE_MAP[hitProv];
            const domain = UNIT_DEFS[selectedUnit.type].domain;
            if (pDef && canUnitEnter(domain, pDef) && hitProv !== selectedUnit.provinceId) {
              callbacksRef.current.onOrderUnitMove(selectedUnit.id, hitProv);
              requestDrawRef.current();
              return;
            }
          }
        }

        if (hitUnit) {
          const additiveMod = e.shiftKey || e.ctrlKey || e.metaKey;
          const isStatFriendly =
            hitUnit.owner === st.playerFaction &&
            !hitUnit.toProvinceId &&
            !PROVINCE_MAP[hitUnit.provinceId]?.isSea;
          callbacksRef.current.onSelectUnit(hitUnit.id, {
            additive: additiveMod,
            selectStack: !additiveMod && isStatFriendly,
          });
        } else if (hitProv) {
          callbacksRef.current.onSelectProvince(hitProv);
        }
      }
      requestDrawRef.current();
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      camRef.current.zoom = Math.max(0.9, Math.min(4.0, camRef.current.zoom * factor));
      setZoomDisplay(Math.round(camRef.current.zoom * 100));
      requestDrawRef.current();
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keysRef.current.add(e.key.toLowerCase());
      requestDrawRef.current();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    const onBlur = () => keysRef.current.clear();

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    let rafId = 0;
    let lastTs = performance.now();
    let lastDrawTs = 0;

    const buildBackgroundLayer = (tactical: boolean) => {
      const off = document.createElement('canvas');
      off.width = BASE_W;
      off.height = BASE_H;
      const octx = off.getContext('2d');
      if (!octx) return off;

      if (tactical) {
        // Real photorealistic satellite terrain & ocean bathymetry cropped to MAP_BOUNDS
        const satImg = terrainImgRef.current;
        if (satImg && satImg.complete && satImg.naturalWidth > 0) {
          const sx = ((MAP_BOUNDS.minLng + 180) / 360) * satImg.naturalWidth;
          const sw = ((MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng) / 360) * satImg.naturalWidth;
          const sy = ((90 - MAP_BOUNDS.maxLat) / 180) * satImg.naturalHeight;
          const sh = ((MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat) / 180) * satImg.naturalHeight;
          octx.imageSmoothingEnabled = true;
          octx.imageSmoothingQuality = 'high';
          octx.drawImage(satImg, sx, sy, sw, sh, 0, 0, BASE_W, BASE_H);

          // Moody slate-ocean grade matching CoN:WW3 satellite palette
          octx.fillStyle = 'rgba(12, 26, 44, 0.24)';
          octx.fillRect(0, 0, BASE_W, BASE_H);
        } else {
          octx.fillStyle = '#183049';
          octx.fillRect(0, 0, BASE_W, BASE_H);
        }

        // Subtle tactical latitude/longitude graticule
        octx.strokeStyle = 'rgba(186, 230, 253, 0.05)';
        octx.lineWidth = 0.65;
        for (let gx = 0; gx < BASE_W; gx += 74) {
          octx.beginPath();
          octx.moveTo(gx, 0);
          octx.lineTo(gx, BASE_H);
          octx.stroke();
        }
        for (let gy = 0; gy < BASE_H; gy += 74) {
          octx.beginPath();
          octx.moveTo(0, gy);
          octx.lineTo(BASE_W, gy);
          octx.stroke();
        }

        // Surrounding context nations dimmed cleanly into dark slate fog
        octx.fillStyle = 'rgba(16, 24, 34, 0.56)';
        octx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
        octx.lineWidth = 0.85;
        for (const ctxCountry of CONTEXT_ONLY_OUTLINES) {
          octx.beginPath();
          for (const ring of ctxCountry.rings) {
            traceRing(octx, ring);
          }
          octx.fill();
          octx.stroke();
        }

        // Soft cinematic edge vignette
        const vig = octx.createRadialGradient(
          BASE_W / 2, BASE_H / 2, BASE_W * 0.28,
          BASE_W / 2, BASE_H / 2, BASE_W * 0.72
        );
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, 'rgba(6, 12, 22, 0.42)');
        octx.fillStyle = vig;
        octx.fillRect(0, 0, BASE_W, BASE_H);

        octx.fillStyle = 'rgba(203, 213, 225, 0.62)';
        octx.font = '500 9.5px "Inter", sans-serif';
        octx.fillText('Satellite relief & Natural Earth 10m (India POV)', 14, BASE_H - 12);
        return off;
      }

      // Light road-map ocean water (#aad3df)
      octx.fillStyle = '#aad3df';
      octx.fillRect(0, 0, BASE_W, BASE_H);

      // Subtle context countries in pale neutral road-map tone
      octx.fillStyle = '#e8eaed';
      octx.strokeStyle = '#d2d6dc';
      octx.lineWidth = 0.85;
      for (const ctxCountry of CONTEXT_ONLY_OUTLINES) {
        octx.beginPath();
        for (const ring of ctxCountry.rings) {
          traceRing(octx, ring);
        }
        octx.fill();
        octx.stroke();
      }

      // Faint Natural Earth attribution label at bottom-left ocean corner
      octx.fillStyle = '#5f6368';
      octx.font = '500 9.5px "Inter", sans-serif';
      octx.fillText('Map geometry: Natural Earth 10m (India POV)', 14, BASE_H - 12);

      return off;
    };

    const buildDetailLayer = (withMinorRivers: boolean, tactical: boolean) => {
      const scaleFactor = 2;
      const off = document.createElement('canvas');
      off.width = BASE_W * scaleFactor;
      off.height = BASE_H * scaleFactor;
      const octx = off.getContext('2d');
      if (!octx) return off;

      octx.scale(scaleFactor, scaleFactor);
      const geoPaths = getGeoPathCache();

      // Natural Earth Landforms (subtle glaze in Satellite Tactical mode so real photo relief shines through!)
      if (geoPaths.landforms.length > 0) {
        for (const lf of geoPaths.landforms) {
          if (tactical) {
            if (lf.kind === 'forest') octx.fillStyle = 'rgba(46, 82, 42, 0.14)';
            else if (lf.kind === 'desert') octx.fillStyle = 'rgba(186, 158, 108, 0.14)';
            else if (lf.kind === 'mountain') octx.fillStyle = 'rgba(72, 66, 60, 0.18)';
            else octx.fillStyle = 'rgba(120, 118, 92, 0.10)';
          } else {
            if (lf.kind === 'forest') octx.fillStyle = 'rgba(187, 226, 179, 0.56)';
            else if (lf.kind === 'desert') octx.fillStyle = 'rgba(246, 232, 198, 0.5)';
            else if (lf.kind === 'mountain') octx.fillStyle = 'rgba(218, 224, 230, 0.45)';
            else octx.fillStyle = 'rgba(235, 228, 214, 0.38)';
          }
          octx.fill(lf.path);
        }
      }

      // Lakes & Rivers
      octx.fillStyle = tactical ? '#142d46' : '#aad3df';
      octx.strokeStyle = tactical ? '#6b94bd' : '#89bcd0';
      octx.lineWidth = tactical ? 1.0 : 0.8;
      octx.fill(geoPaths.lakes);
      octx.stroke(geoPaths.lakes);

      octx.strokeStyle = tactical ? '#10273d' : '#7cb5e8';
      octx.lineCap = 'round';
      octx.lineJoin = 'round';
      octx.lineWidth = tactical ? 2.4 : 1.5;
      octx.stroke(geoPaths.majorRivers);
      if (tactical) {
        octx.strokeStyle = 'rgba(125, 179, 224, 0.55)';
        octx.lineWidth = 0.9;
        octx.stroke(geoPaths.majorRivers);
      }
      if (withMinorRivers) {
        octx.strokeStyle = tactical ? 'rgba(17, 45, 72, 0.82)' : '#7cb5e8';
        octx.lineWidth = tactical ? 1.15 : 0.95;
        octx.stroke(geoPaths.minorRivers);
      }

      // Crisp International Borders from official Natural Earth India-POV outlines
      octx.save();
      octx.lineJoin = 'round';
      octx.lineCap = 'round';
      if (tactical) {
        octx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
        octx.lineWidth = 3.2;
        for (const c of geoPaths.countries) octx.stroke(c.path);
        octx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        octx.lineWidth = 1.65;
        for (const c of geoPaths.countries) octx.stroke(c.path);
      } else {
        octx.globalAlpha = 0.72;
        octx.lineWidth = 1.65;
        for (const c of geoPaths.countries) {
          octx.strokeStyle = getFactionDef(c.id).color;
          octx.stroke(c.path);
        }
      }
      octx.restore();

      // Road Network & Sea Lanes
      octx.lineCap = 'round';
      if (tactical) {
        octx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        octx.lineWidth = 1.15;
        octx.stroke(geoPaths.roads);

        octx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
        octx.lineWidth = 0.9;
        octx.setLineDash([4, 5]);
        octx.stroke(geoPaths.seaLanes);
        octx.setLineDash([]);

        // Tactical river-crossing bridge notches
        for (const rc of geoPaths.riverCrossings) {
          octx.save();
          octx.translate(rc.x, rc.y);
          octx.rotate(rc.angle);
          octx.fillStyle = '#0f172a';
          octx.fillRect(-3.8, -2.6, 7.6, 5.2);
          octx.strokeStyle = '#ffffff';
          octx.lineWidth = 1.1;
          octx.beginPath();
          octx.moveTo(-4, -2.2);
          octx.lineTo(4, -2.2);
          octx.moveTo(-4, 2.2);
          octx.lineTo(4, 2.2);
          octx.stroke();
          octx.restore();
        }
      } else {
        octx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
        octx.lineWidth = 2.0;
        octx.stroke(geoPaths.roads);

        octx.strokeStyle = 'rgba(148, 163, 184, 0.52)';
        octx.lineWidth = 0.9;
        octx.stroke(geoPaths.roads);

        octx.strokeStyle = 'rgba(59, 130, 246, 0.3)';
        octx.lineWidth = 1.0;
        octx.setLineDash([4, 5]);
        octx.stroke(geoPaths.seaLanes);
        octx.setLineDash([]);

        // Road-view bridge notches at major river crossings
        for (const rc of geoPaths.riverCrossings) {
          octx.save();
          octx.translate(rc.x, rc.y);
          octx.rotate(rc.angle);
          octx.fillStyle = '#ffffff';
          octx.fillRect(-3.6, -2.4, 7.2, 4.8);
          octx.strokeStyle = '#64748b';
          octx.lineWidth = 0.9;
          octx.beginPath();
          octx.moveTo(-3.8, -2.1);
          octx.lineTo(3.8, -2.1);
          octx.moveTo(-3.8, 2.1);
          octx.lineTo(3.8, 2.1);
          octx.stroke();
          octx.restore();
        }
      }

      return off;
    };

    let detailBaseCanvas: HTMLCanvasElement | null = null;
    let detailZoomedCanvas: HTMLCanvasElement | null = null;
    let forceRedraw = true;

    invalidateCachesRef.current = () => {
      bgCanvasRef.current = null;
      detailBaseCanvas = null;
      detailZoomedCanvas = null;
      forceRedraw = true;
    };

    const scheduleDraw = () => {
      forceRedraw = true;
      if (!rafId) {
        rafId = requestAnimationFrame(render);
      }
    };
    requestDrawRef.current = scheduleDraw;

    const render = (now: number) => {
      rafId = 0;
      const st = stateRef.current;
      const isAnimating =
        (st.phase === 'playing' && st.speed > 0) ||
        st.effects.length > 0 ||
        st.trauma > 0.01 ||
        dragRef.current.dragging ||
        keysRef.current.size > 0;

      if (isAnimating && !forceRedraw && now - lastDrawTs < 48) {
        rafId = requestAnimationFrame(render);
        return;
      }
      forceRedraw = false;

      lastDrawTs = now;
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const t = now / 1000;

      const panSpeed = 380 / camRef.current.zoom;
      if (keysRef.current.has('w') || keysRef.current.has('arrowup')) camRef.current.y -= panSpeed * dt;
      if (keysRef.current.has('s') || keysRef.current.has('arrowdown')) camRef.current.y += panSpeed * dt;
      if (keysRef.current.has('a') || keysRef.current.has('arrowleft')) camRef.current.x -= panSpeed * dt;
      if (keysRef.current.has('d') || keysRef.current.has('arrowright')) camRef.current.x += panSpeed * dt;
      camRef.current.x = Math.max(-BASE_W * 0.42, Math.min(BASE_W * 0.42, camRef.current.x));
      camRef.current.y = Math.max(-BASE_H * 0.4, Math.min(BASE_H * 0.4, camRef.current.y));

      callbacksRef.current.onTickVisuals?.();

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vw = canvas.width / dpr;
      const vh = canvas.height / dpr;
      const visibleIds =
        st.gameMode === 'spectator'
          ? null
          : computeVisibleProvinces(st, st.playerFaction);

      ctx.save();
      ctx.scale(dpr, dpr);

      const tactical = artStyleRef.current === 'tactical';
      ctx.fillStyle = tactical ? '#2d4c6b' : '#aad3df';
      ctx.fillRect(0, 0, vw, vh);

      const fitScale = getFitScale(vw, vh);
      const zoom = camRef.current.zoom;
      const scale = fitScale * zoom;

      const shakeMag = st.trauma * st.trauma * 7;
      const shakeX = Math.sin(t * 73) * shakeMag;
      const shakeY = Math.cos(t * 91) * shakeMag;

      ctx.translate(vw / 2 + shakeX, vh / 2 + shakeY);
      ctx.scale(scale, scale);
      ctx.translate(-BASE_W / 2 - camRef.current.x, -BASE_H / 2 - camRef.current.y);

      // 1. Ocean & Surrounding Context Land
      if (!bgCanvasRef.current) {
        bgCanvasRef.current = buildBackgroundLayer(tactical);
      }
      ctx.drawImage(bgCanvasRef.current, 0, 0, BASE_W, BASE_H);

      const geoPaths = getGeoPathCache();

      // 2. Province Polygons — translucent sunlit relief (Player/Visible) vs deep dark slate fog-of-war (CoN:WW3 look!)
      for (const def of PROVINCE_DEFS) {
        if (def.isSea) continue;
        const path = geoPaths.provinces.get(def.id);
        if (!path) continue;
        const pState = st.provinces[def.id];
        if (!pState) continue;
        const fDef = getFactionDef(pState.owner);

        const isSelected = st.selectedProvinceId === def.id;
        const isHovered = hoverProvinceRef.current === def.id;
        const isFogged = visibleIds !== null && !visibleIds.has(def.id);
        const isPlayerOwned = pState.owner === st.playerFaction;

        if (tactical) {
          if (isFogged) {
            // Dramatic dark cool navy-charcoal fog-of-war over satellite ridges
            ctx.fillStyle = 'rgba(12, 22, 34, 0.62)';
            ctx.fill(path);
          } else if (isPlayerOwned) {
            // Warm sunlit highlights let real satellite relief shine vibrantly!
            ctx.fillStyle = isSelected
              ? 'rgba(255, 248, 220, 0.24)'
              : isHovered
                ? 'rgba(255, 248, 220, 0.18)'
                : 'rgba(248, 236, 200, 0.11)';
            ctx.fill(path);
          } else if (pState.owner !== NEUTRAL_FACTION_ID) {
            ctx.fillStyle = fDef.color;
            ctx.globalAlpha = isSelected ? 0.26 : isHovered ? 0.2 : 0.12;
            ctx.fill(path);
            ctx.globalAlpha = 1;
          }

          ctx.lineWidth = isSelected ? 2.2 : isHovered ? 1.4 : isPlayerOwned ? 0.95 : 0.65;
          ctx.strokeStyle = isSelected
            ? '#38bdf8'
            : isHovered
              ? 'rgba(248, 250, 252, 0.9)'
              : isPlayerOwned
                ? 'rgba(255, 255, 255, 0.45)'
                : 'rgba(203, 213, 225, 0.22)';
          ctx.stroke(path);
        } else {
          const baseBlend =
            pState.owner === NEUTRAL_FACTION_ID
              ? '#edeef0'
              : blendHex('#f4f5f6', fDef.color, isSelected ? 0.34 : isHovered ? 0.27 : 0.2);
          ctx.fillStyle = baseBlend;
          ctx.fill(path);
          if (isFogged) {
            ctx.fillStyle = 'rgba(203, 213, 225, 0.45)';
            ctx.fill(path);
          }
          ctx.lineWidth = isSelected ? 2.1 : isHovered ? 1.35 : 0.7;
          ctx.strokeStyle = isSelected ? '#1a73e8' : isHovered ? '#475569' : '#9aa0a6';
          ctx.stroke(path);
        }
      }

      // 3-5. Pre-rendered Natural Earth Landforms, Lakes, Rivers, Borders & Roads
      if (zoom >= 1.08) {
        if (!detailZoomedCanvas) detailZoomedCanvas = buildDetailLayer(true, tactical);
        ctx.drawImage(detailZoomedCanvas, 0, 0, BASE_W, BASE_H);
      } else {
        if (!detailBaseCanvas) detailBaseCanvas = buildDetailLayer(false, tactical);
        ctx.drawImage(detailBaseCanvas, 0, 0, BASE_W, BASE_H);
      }

      // Glowing crisp white homeland border around the player's nation (exact CoN:WW3 pop!)
      if (tactical) {
        const playerOutline = geoPaths.countries.find((c) => c.id === st.playerFaction);
        if (playerOutline) {
          ctx.save();
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
          ctx.lineWidth = 4.6;
          ctx.stroke(playerOutline.path);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.9;
          ctx.stroke(playerOutline.path);
          ctx.restore();
        }
      }

      // 6. Selected Unit Air Range/Patrol Rings, Ranged Targets & Multi-Hop Waypoint Preview
      const selectedUnit = st.selectedUnitId ? st.units.find((u) => u.id === st.selectedUnitId) : null;
      const activeMode = commandModeRef.current;

      if (selectedUnit && selectedUnit.owner === st.playerFaction) {
        const selDomain = UNIT_DEFS[selectedUnit.type].domain;
        const originPt = project(selectedUnit.lat, selectedUnit.lng);

        // Air Unit Operational Range / Patrol Ring (matches video 00:24-00:35)
        if (selDomain === 'air') {
          const opRadius =
            selectedUnit.type === 'awacs' || selectedUnit.type === 'uav' || selectedUnit.type === 'stealth_fighter'
              ? 210
              : selectedUnit.type === 'bomber'
                ? 240
                : 155;
          ctx.save();
          ctx.fillStyle = tactical ? 'rgba(226, 232, 240, 0.06)' : 'rgba(26, 115, 232, 0.05)';
          ctx.strokeStyle = tactical ? 'rgba(241, 245, 249, 0.62)' : 'rgba(26, 115, 232, 0.55)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(originPt.x, originPt.y, opRadius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.strokeStyle = tactical ? 'rgba(241, 245, 249, 0.25)' : 'rgba(26, 115, 232, 0.22)';
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.arc(originPt.x, originPt.y, opRadius * 0.58, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        const rangeTargets = getRangedTargetProvinces(selectedUnit);
        if (rangeTargets.length > 0 && !selectedUnit.toProvinceId) {
          ctx.save();
          for (const tid of rangeTargets) {
            const tDef = PROVINCE_MAP[tid];
            if (!tDef) continue;
            const tp = project(tDef.lat, tDef.lng);
            const hasEnemy =
              (visibleIds === null || visibleIds.has(tid)) &&
              st.units.some(
                (u) => u.provinceId === tid && isHostile(st, selectedUnit.owner, u.owner)
              );
            ctx.strokeStyle = hasEnemy ? 'rgba(220, 38, 38, 0.8)' : 'rgba(217, 119, 6, 0.3)';
            ctx.lineWidth = hasEnemy ? 2.0 : 1.0;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(originPt.x, originPt.y);
            ctx.quadraticCurveTo((originPt.x + tp.x) / 2, (originPt.y + tp.y) / 2 - 14, tp.x, tp.y);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // Route preview line + Air Patrol destination ring + Est. Arrival bubble
      if (selectedUnit && selectedUnit.owner === st.playerFaction && hoverProvinceRef.current) {
        const hoverId = hoverProvinceRef.current;
        const domain = UNIT_DEFS[selectedUnit.type].domain;
        const isWaypointMode = activeMode === 'waypoint';
        const anchorId = isWaypointMode
          ? selectedUnit.path.length > 0
            ? selectedUnit.path[selectedUnit.path.length - 1]
            : (selectedUnit.toProvinceId ?? selectedUnit.provinceId)
          : (selectedUnit.toProvinceId ?? selectedUnit.provinceId);
        const route = findRoute(anchorId, hoverId, domain, st);
        if (route && route.length > 0) {
          const targetOwner = st.provinces[hoverId]?.owner;
          const hostileMove =
            activeMode === 'attack' ||
            Boolean(targetOwner && isHostile(st, selectedUnit.owner, targetOwner));
          const anchorDef = PROVINCE_MAP[anchorId];
          const start =
            isWaypointMode && anchorDef
              ? project(anchorDef.lat, anchorDef.lng)
              : project(selectedUnit.lat, selectedUnit.lng);

          let hasAirlift = false;
          ctx.save();
          ctx.strokeStyle = hostileMove
            ? '#ef4444'
            : activeMode === 'waypoint'
              ? '#06b6d4'
              : activeMode === 'patrol'
                ? '#10b981'
                : tactical
                  ? '#f8fafc'
                  : '#1a73e8';
          ctx.lineWidth = 2.8;
          ctx.setLineDash([7, 5]);
          ctx.lineDashOffset = -(t * 28);
          let prevId = anchorId;
          let prevPt = start;
          let lastPt = start;
          for (const rid of route) {
            const rp = PROVINCE_MAP[rid];
            if (!rp) continue;
            const pt = project(rp.lat, rp.lng);
            const airliftLeg = domain === 'land' && isAirliftEdge(prevId, rid);
            if (airliftLeg) {
              hasAirlift = true;
              const mx = (prevPt.x + pt.x) / 2;
              const my = (prevPt.y + pt.y) / 2 - Math.min(48, Math.max(18, Math.hypot(pt.x - prevPt.x, pt.y - prevPt.y) * 0.2));
              ctx.save();
              ctx.strokeStyle = hostileMove ? '#f97316' : '#0ea5e9';
              ctx.lineWidth = 2.6;
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(prevPt.x, prevPt.y);
              ctx.quadraticCurveTo(mx, my, pt.x, pt.y);
              ctx.stroke();
              ctx.setLineDash([]);
              const badgeX = 0.25 * prevPt.x + 0.5 * mx + 0.25 * pt.x;
              const badgeY = 0.25 * prevPt.y + 0.5 * my + 0.25 * pt.y;
              ctx.fillStyle = hostileMove ? '#ea580c' : '#0284c7';
              ctx.beginPath();
              ctx.arc(badgeX, badgeY, 7.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#ffffff';
              ctx.font = '700 8.5px "Inter", sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('✈', badgeX, badgeY + 0.5);
              ctx.restore();
            } else {
              ctx.beginPath();
              ctx.moveTo(prevPt.x, prevPt.y);
              ctx.lineTo(pt.x, pt.y);
              ctx.stroke();
            }
            prevId = rid;
            prevPt = pt;
            lastPt = pt;
          }
          ctx.setLineDash([]);

          // Preview patrol circle around hovered province for air units
          if (domain === 'air' && (activeMode === 'patrol' || activeMode === 'move')) {
            ctx.strokeStyle = activeMode === 'patrol' ? 'rgba(16, 185, 129, 0.78)' : 'rgba(248, 250, 252, 0.65)';
            ctx.fillStyle = activeMode === 'patrol' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(255, 255, 255, 0.08)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(lastPt.x, lastPt.y, 44, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          // Destination target dot
          ctx.fillStyle = hostileMove ? '#ef4444' : activeMode === 'waypoint' ? '#06b6d4' : hasAirlift ? '#0ea5e9' : '#38bdf8';
          ctx.beginPath();
          ctx.arc(lastPt.x, lastPt.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          const simulatedUnit = isWaypointMode
            ? {
                ...selectedUnit,
                toProvinceId: selectedUnit.toProvinceId ?? route[0],
                path: selectedUnit.toProvinceId ? [...selectedUnit.path, ...route] : route.slice(1),
              }
            : {
                ...selectedUnit,
                toProvinceId: route[0],
                path: route.slice(1),
                moveProgress: 0,
              };
          const etaSec = estimateRouteEtaSec(simulatedUnit, st.nations[selectedUnit.owner]);
          const prefix = hasAirlift
            ? '✈ AIRLIFT · '
            : activeMode === 'waypoint'
              ? 'WP Est. '
              : 'Est. Arrival: ';
          drawEtaBubble(
            ctx,
            (start.x + lastPt.x) / 2,
            (start.y + lastPt.y) / 2 - 12,
            `${prefix}${formatDuration(etaSec)}`,
            hostileMove,
            tactical
          );
        }
      }

      // Active unit movement lines including full multi-hop waypoint chain
      for (const u of st.units) {
        if (!u.toProvinceId) continue;
        if (visibleIds && u.owner !== st.playerFaction && !visibleIds.has(u.provinceId)) continue;
        const pFrom = project(u.lat, u.lng);
        const legs = [u.toProvinceId, ...u.path];
        const friendly = u.owner === st.playerFaction;
        const enemy = isHostile(st, st.playerFaction, u.owner);
        const finalTargetOwner = st.provinces[legs[legs.length - 1]]?.owner;
        const hostileAttack = Boolean(finalTargetOwner && isHostile(st, u.owner, finalTargetOwner));

        ctx.save();
        ctx.strokeStyle = hostileAttack
          ? 'rgba(239, 68, 68, 0.85)'
          : friendly
            ? tactical
              ? 'rgba(248, 250, 252, 0.88)'
              : 'rgba(26, 115, 232, 0.82)'
            : enemy
              ? 'rgba(220, 38, 38, 0.65)'
              : 'rgba(148, 163, 184, 0.55)';
        const isSelLine =
          u.id === st.selectedUnitId || selectedIdsRef.current.includes(u.id);
        const uDomain = UNIT_DEFS[u.type].domain;
        ctx.lineWidth = isSelLine ? 2.8 : friendly ? 2.2 : 1.5;
        ctx.setLineDash([6, 4]);
        let prevLegId = u.fromProvinceId ?? u.provinceId;
        let prevLegPt = pFrom;
        let hasAirliftActive = false;
        const pts: Array<{ x: number; y: number }> = [];
        for (const lid of legs) {
          const ld = PROVINCE_MAP[lid];
          if (!ld) continue;
          const pt = project(ld.lat, ld.lng);
          const airliftLeg = uDomain === 'land' && isAirliftEdge(prevLegId, lid);
          if (airliftLeg) {
            hasAirliftActive = true;
            const mx = (prevLegPt.x + pt.x) / 2;
            const my = (prevLegPt.y + pt.y) / 2 - Math.min(44, Math.max(16, Math.hypot(pt.x - prevLegPt.x, pt.y - prevLegPt.y) * 0.18));
            ctx.save();
            ctx.strokeStyle = hostileAttack ? 'rgba(249, 115, 22, 0.92)' : 'rgba(14, 165, 233, 0.92)';
            ctx.lineWidth = isSelLine ? 2.6 : 2.0;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(prevLegPt.x, prevLegPt.y);
            ctx.quadraticCurveTo(mx, my, pt.x, pt.y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          } else {
            ctx.beginPath();
            ctx.moveTo(prevLegPt.x, prevLegPt.y);
            ctx.lineTo(pt.x, pt.y);
            ctx.stroke();
          }
          prevLegId = lid;
          prevLegPt = pt;
          pts.push(pt);
        }
        ctx.setLineDash([]);

        // Draw numbered waypoint nodes for selected or multi-hop friendly units
        if ((isSelLine || (friendly && legs.length > 1)) && pts.length > 0) {
          pts.forEach((pt, idx) => {
            ctx.fillStyle = idx === pts.length - 1 ? (hostileAttack ? '#ef4444' : '#06b6d4') : '#ffffff';
            ctx.strokeStyle = tactical ? '#0f172a' : '#1e3a8a';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, idx === pts.length - 1 ? 5 : 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            if (legs.length > 1) {
              ctx.font = '700 7px "Inter", sans-serif';
              ctx.fillStyle = idx === pts.length - 1 ? '#ffffff' : '#0f172a';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(`${idx + 1}`, pt.x, pt.y + 0.5);
            }
          });
        }
        ctx.restore();

        if (pts.length > 0 && (isSelLine || (friendly && zoom >= 1.18))) {
          const remSec = Math.max(1, estimateRouteEtaSec(u, st.nations[u.owner]));
          drawEtaBubble(
            ctx,
            (pFrom.x + pts[0].x) / 2,
            (pFrom.y + pts[0].y) / 2 - 10,
            hasAirliftActive ? `✈ ${formatDuration(remSec)}` : formatDuration(remSec),
            hostileAttack,
            tactical
          );
        }
      }

      // 7. Province Cities, Name(VP) Road Labels, Resource & Port Markers
      for (const def of PROVINCE_DEFS) {
        const pt = project(def.lat, def.lng);
        const pState = st.provinces[def.id];
        if (!pState) continue;
        const fDef = getFactionDef(pState.owner);
        const isSelected = st.selectedProvinceId === def.id;
        const isHovered = hoverProvinceRef.current === def.id;

        if (def.isSea) {
          const isChokepoint = def.countryLabel === 'Chokepoint';
          ctx.save();
          if (isChokepoint) {
            const r = isSelected ? 12 : isHovered ? 10 : 8.5;
            ctx.translate(pt.x, pt.y);
            ctx.fillStyle = tactical
              ? isSelected || isHovered
                ? 'rgba(251, 191, 36, 0.32)'
                : 'rgba(245, 158, 11, 0.18)'
              : isSelected || isHovered
                ? 'rgba(217, 119, 6, 0.28)'
                : 'rgba(217, 119, 6, 0.14)';
            ctx.strokeStyle = tactical
              ? isSelected || isHovered
                ? '#fbbf24'
                : 'rgba(251, 191, 36, 0.85)'
              : isSelected || isHovered
                ? '#b45309'
                : 'rgba(180, 83, 9, 0.72)';
            ctx.lineWidth = isSelected ? 2 : 1.4;
            ctx.beginPath();
            ctx.moveTo(0, -r);
            ctx.lineTo(r, 0);
            ctx.lineTo(0, r);
            ctx.lineTo(-r, 0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = tactical ? '#fde68a' : '#92400e';
            ctx.font = '700 8.5px "Inter", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(def.name.toUpperCase(), 0, r + 10);
            ctx.font = '600 7px "Inter", sans-serif';
            ctx.fillStyle = tactical ? 'rgba(253, 230, 138, 0.72)' : 'rgba(146, 64, 14, 0.72)';
            ctx.fillText('CHOKEPOINT', 0, r + 18);
          } else {
            ctx.strokeStyle = tactical
              ? isSelected || isHovered
                ? '#38bdf8'
                : 'rgba(186, 230, 253, 0.4)'
              : isSelected || isHovered
                ? '#1a73e8'
                : 'rgba(59, 130, 246, 0.42)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, isSelected ? 14 : 9, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = tactical ? 'rgba(186, 230, 253, 0.8)' : '#336785';
            ctx.font = '600 9.5px "Inter", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(def.name.toUpperCase(), pt.x, pt.y + 20);
          }
          ctx.restore();
          continue;
        }

        // Aerial city street-grid cluster (matches CoN:WW3 satellite cities!)
        if (tactical && (def.isCapital || def.vpValue >= 7 || zoom >= 1.12 || isSelected)) {
          drawAerialCityGrid(ctx, pt.x, pt.y, Boolean(def.isCapital), def.lat * 10 + def.lng);
        }

        if (pState.underAttackTimer > 0) {
          const r = 13 + ((t * 28) % 18);
          const alpha = Math.max(0, 1 - (r - 13) / 18);
          ctx.strokeStyle = `rgba(220, 38, 38, ${alpha})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (pState.captureProgress > 0 && pState.capturingBy) {
          ctx.strokeStyle = getFactionDef(pState.capturingBy).color;
          ctx.lineWidth = 3.0;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 15, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pState.captureProgress) / 100);
          ctx.stroke();
        }

        if (pState.productionQueue.length > 0 && pState.owner === st.playerFaction) {
          const item = pState.productionQueue[0];
          const frac = Math.max(0, Math.min(1, 1 - item.remainingSec / Math.max(1, item.totalSec)));
          ctx.strokeStyle = tactical ? '#38bdf8' : '#1a73e8';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
          ctx.stroke();
        }

        // City dot / Capital star marker
        const r = def.isCapital ? 6.0 : 4.2;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r + 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isSelected ? (tactical ? '#38bdf8' : '#1a73e8') : fDef.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.fill();

        if (def.isCapital) {
          ctx.strokeStyle = tactical ? '#ffffff' : fDef.color;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r + 4.0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.0, 0, Math.PI * 2);
          ctx.fill();
        }

        // City label: Name(VP)
        const showLabel = def.isCapital || def.vpValue >= 8 || zoom >= 1.05 || isSelected || isHovered;
        if (showLabel) {
          const cityLabel = `${def.name}(${def.vpValue})`;
          ctx.font = def.isCapital ? '700 10.5px "Inter", sans-serif' : '600 9.5px "Inter", sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = tactical ? 3.5 : 3.2;
          ctx.strokeStyle = tactical ? 'rgba(9, 14, 22, 0.92)' : 'rgba(255, 255, 255, 0.94)';
          ctx.strokeText(cityLabel, pt.x, pt.y + (def.isCapital ? 19 : 15));
          ctx.fillStyle = tactical
            ? isSelected
              ? '#7dd3fc'
              : '#f8fafc'
            : isSelected
              ? '#1a73e8'
              : def.isCapital
                ? '#111827'
                : '#374151';
          ctx.fillText(cityLabel, pt.x, pt.y + (def.isCapital ? 19 : 15));
        }

        // Resource specialty + Port + Building markers when zoomed or visible
        if ((!visibleIds || visibleIds.has(def.id)) && (zoom >= 1.15 || isSelected || def.isCapital)) {
          const spec = def.resourceSpecialty ?? 'supplies';
          const specMeta = RESOURCE_META[spec];
          const badges: Array<{ txt: string; fg: string; bg: string }> = [];
          badges.push({
            txt: specMeta.short,
            fg: tactical ? '#ffffff' : specMeta.color,
            bg: tactical ? specMeta.color : '#ffffff',
          });
          if (def.isCoastal) {
            badges.push({
              txt: '⚓',
              fg: tactical ? '#ffffff' : '#0369a1',
              bg: tactical ? '#0c4a6e' : '#e0f2fe',
            });
          }
          if ((pState.buildings.airbase ?? 0) > 0) {
            badges.push({
              txt: `✈${pState.buildings.airbase}`,
              fg: tactical ? '#ffffff' : '#1d4ed8',
              bg: tactical ? '#1e40af' : '#eff6ff',
            });
          }
          if ((pState.buildings.antiair ?? 0) > 0) {
            badges.push({
              txt: `AA${pState.buildings.antiair}`,
              fg: tactical ? '#ffffff' : '#0369a1',
              bg: tactical ? '#0369a1' : '#e0f2fe',
            });
          }
          if ((pState.buildings.silo ?? 0) > 0) {
            badges.push({
              txt: `S${pState.buildings.silo}`,
              fg: tactical ? '#ffffff' : '#b45309',
              bg: tactical ? '#92400e' : '#fef3c7',
            });
          }
          if ((pState.buildings.hospital ?? 0) > 0) {
            badges.push({
              txt: `+H${pState.buildings.hospital}`,
              fg: tactical ? '#ffffff' : '#047857',
              bg: tactical ? '#065f46' : '#d1fae5',
            });
          }
          if ((st.officers ?? []).some((o) => o.provinceId === def.id && (o.owner === st.playerFaction || visibleIds === null || visibleIds.has(def.id)))) {
            badges.push({
              txt: '★',
              fg: tactical ? '#fef08a' : '#b45309',
              bg: tactical ? '#78350f' : '#fef3c7',
            });
          }

          if (badges.length > 0) {
            ctx.font = '700 7.5px "Inter", sans-serif';
            const labelY = pt.y + (def.isCapital ? 28 : 24);
            if (tactical) {
              // Sharp beveled 45° steel-framed diamond badges (CoN:WW3 style!)
              const step = 15;
              let curX = pt.x - ((badges.length - 1) * step) / 2;
              badges.forEach((b) => {
                ctx.save();
                ctx.translate(curX, labelY - 1);
                ctx.fillStyle = 'rgba(6, 12, 22, 0.52)';
                ctx.beginPath();
                ctx.moveTo(0, -7.2);
                ctx.lineTo(8.2, 1.0);
                ctx.lineTo(0, 9.2);
                ctx.lineTo(-8.2, 1.0);
                ctx.closePath();
                ctx.fill();

                ctx.rotate(Math.PI / 4);
                ctx.fillStyle = b.bg;
                ctx.strokeStyle = 'rgba(241, 245, 249, 0.92)';
                ctx.lineWidth = 1.05;
                ctx.fillRect(-6.0, -6.0, 12.0, 12.0);
                ctx.strokeRect(-6.0, -6.0, 12.0, 12.0);
                ctx.restore();

                ctx.fillStyle = b.fg;
                ctx.font = '800 7.2px "Inter", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(b.txt.slice(0, 3), curX, labelY - 0.5);
                ctx.textBaseline = 'alphabetic';
                curX += step;
              });
            } else {
              let totalW = 0;
              const widths = badges.map((b) => {
                const w = ctx.measureText(b.txt).width + 6;
                totalW += w + 2;
                return w;
              });
              let curX = pt.x - totalW / 2;
              badges.forEach((b, idx) => {
                const bw = widths[idx];
                ctx.fillStyle = b.bg;
                ctx.strokeStyle = 'rgba(148, 163, 184, 0.7)';
                ctx.lineWidth = 0.6;
                ctx.beginPath();
                ctx.roundRect(curX, labelY - 7, bw, 10, 2.5);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = b.fg;
                ctx.textAlign = 'center';
                ctx.fillText(b.txt, curX + bw / 2, labelY + 0.5);
                curX += bw + 2;
              });
            }
          }
        }
      }

      // 8. Visual Effects
      for (const fx of st.effects) {
        const p = project(fx.lat, fx.lng);
        const pct = Math.min(1, fx.age / fx.life);
        ctx.save();
        if (fx.kind === 'sonar' || fx.kind === 'capture') {
          ctx.strokeStyle = fx.color;
          ctx.globalAlpha = 1 - pct;
          ctx.lineWidth = fx.kind === 'capture' ? 3 : 1.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4 + fx.radius * pct, 0, Math.PI * 2);
          ctx.stroke();
        } else if (fx.kind === 'explosion') {
          ctx.globalAlpha = 1 - pct;
          ctx.fillStyle = pct < 0.3 ? '#fef08a' : '#ea580c';
          ctx.beginPath();
          ctx.arc(p.x, p.y, fx.radius * (0.4 + pct * 0.8), 0, Math.PI * 2);
          ctx.fill();
        } else if (fx.kind === 'nuke') {
          ctx.globalAlpha = 1 - pct;
          ctx.fillStyle = pct < 0.25 ? '#ffffff' : pct < 0.55 ? '#fde047' : '#ea580c';
          ctx.beginPath();
          ctx.arc(p.x, p.y, fx.radius * (0.25 + pct * 0.75), 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ca8a04';
          ctx.lineWidth = 3.2 * (1 - pct);
          ctx.beginPath();
          ctx.arc(p.x, p.y, fx.radius * (0.5 + pct * 1.15), 0, Math.PI * 2);
          ctx.stroke();
        } else if (fx.kind === 'intercept') {
          ctx.globalAlpha = 1 - pct;
          ctx.strokeStyle = '#1a73e8';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4 + fx.radius * pct, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (fx.kind === 'smoke') {
          ctx.globalAlpha = (1 - pct) * 0.5;
          ctx.fillStyle = fx.color;
          ctx.beginPath();
          ctx.arc(p.x + pct * 6, p.y - pct * 14, fx.radius * (0.7 + pct * 0.9), 0, Math.PI * 2);
          ctx.fill();
        } else if ((fx.kind === 'shell' || fx.kind === 'missile') && fx.targetLat !== undefined && fx.targetLng !== undefined) {
          const tp = project(fx.targetLat, fx.targetLng);
          const cx = p.x + (tp.x - p.x) * pct;
          const cy = p.y + (tp.y - p.y) * pct - Math.sin(pct * Math.PI) * (fx.kind === 'missile' ? 16 : 5);
          ctx.strokeStyle = fx.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(p.x + (tp.x - p.x) * Math.max(0, pct - 0.25), p.y + (tp.y - p.y) * Math.max(0, pct - 0.25));
          ctx.lineTo(cx, cy);
          ctx.stroke();
          ctx.fillStyle = '#ea580c';
          ctx.beginPath();
          ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 9. Pin-Style Army Stack Markers
      const movingUnits: UnitEntity[] = [];
      const provinceFactionGroups = new Map<string, Map<FactionId, UnitEntity[]>>();

      for (const unit of st.units) {
        if (visibleIds && unit.owner !== st.playerFaction && !visibleIds.has(unit.provinceId)) continue;
        if (unit.toProvinceId || PROVINCE_MAP[unit.provinceId]?.isSea) {
          movingUnits.push(unit);
        } else {
          let fMap = provinceFactionGroups.get(unit.provinceId);
          if (!fMap) {
            fMap = new Map<FactionId, UnitEntity[]>();
            provinceFactionGroups.set(unit.provinceId, fMap);
          }
          const arr = fMap.get(unit.owner) ?? [];
          arr.push(unit);
          fMap.set(unit.owner, arr);
        }
      }

      const priorityOrder: Record<string, number> = {
        carrier: 8,
        theater_defense: 7.5,
        stealth_fighter: 7.2,
        destroyer: 6.5,
        tank: 6,
        cruiser: 5.5,
        frigate: 5.2,
        artillery: 5,
        towed_artillery: 4.8,
        tank_destroyer: 4.8,
        attack_heli: 5,
        strike_fighter: 4.9,
        sam: 4.5,
        mobile_aa: 4.4,
        bomber: 4,
        submarine: 4,
        fighter: 3.5,
        mechanized: 2.5,
        naval_infantry: 2.2,
        infantry: 1,
      };

      provinceFactionGroups.forEach((fMap, provId) => {
        const provDef = PROVINCE_MAP[provId];
        if (!provDef) return;
        const fEntries = Array.from(fMap.entries());
        const spacing = 34;
        const startX = -((fEntries.length - 1) * spacing) / 2;
        fEntries.forEach(([, group], idx) => {
          const selectedInGroup = group.find(
            (u) => u.id === st.selectedUnitId || selectedIdsRef.current.includes(u.id)
          );
          const rep =
            selectedInGroup ??
            [...group].sort((a, b) => (priorityOrder[b.type] ?? 0) - (priorityOrder[a.type] ?? 0))[0];
          const totalHp = group.reduce((sum, u) => sum + u.hp, 0);
          const totalMax = group.reduce((sum, u) => sum + u.maxHp, 0);
          const totalSize = group.reduce((sum, u) => sum + (u.size ?? 1), 0);
          const repProj = project(rep.lat, rep.lng);
          const provProj = project(provDef.lat, provDef.lng);
          const ox = provProj.x - repProj.x + startX + idx * spacing;
          const oy = provProj.y - repProj.y - 16;
          const hpPct = totalMax > 0 ? Math.max(0, Math.min(1, totalHp / totalMax)) : 1;
          if (tactical) {
            drawTacticalUnitMiniature(
              ctx,
              rep,
              Boolean(selectedInGroup),
              rep.owner === st.playerFaction,
              isHostile(st, st.playerFaction, rep.owner),
              t,
              ox,
              oy,
              totalSize,
              hpPct
            );
          } else {
            drawPinMarker(
              ctx,
              rep,
              Boolean(selectedInGroup),
              t,
              ox,
              oy,
              totalSize,
              hpPct
            );
          }
        });
      });

      const sortedMoving = [...movingUnits].sort((a, b) => {
        const order = { sea: 0, land: 1, air: 2 };
        return order[UNIT_DEFS[a.type].domain] - order[UNIT_DEFS[b.type].domain];
      });
      for (const unit of sortedMoving) {
        const isSel =
          unit.id === st.selectedUnitId || selectedIdsRef.current.includes(unit.id);
        if (tactical) {
          drawTacticalUnitMiniature(
            ctx,
            unit,
            isSel,
            unit.owner === st.playerFaction,
            isHostile(st, st.playerFaction, unit.owner),
            t,
            0,
            0,
            unit.size ?? 1
          );
        } else {
          drawPinMarker(ctx, unit, isSel, t, 0, 0, unit.size ?? 1);
        }
      }

      // Restore to crisp screen CSS pixel coordinates before drawing tooltip (prevents right-edge clipping!)
      ctx.restore();

      if (hoverUnitIdRef.current) {
        const hUnit = st.units.find((u) => u.id === hoverUnitIdRef.current && u.hp > 0);
        if (hUnit && (!visibleIds || hUnit.owner === st.playerFaction || visibleIds.has(hUnit.provinceId))) {
          const hProv = PROVINCE_MAP[hUnit.provinceId];
          const isStatLand = !hUnit.toProvinceId && hProv && !hProv.isSea;
          const pt = isStatLand ? project(hProv.lat, hProv.lng) : project(hUnit.lat, hUnit.lng);
          const stackUnits = isStatLand
            ? st.units.filter(
                (u) =>
                  u.hp > 0 &&
                  u.owner === hUnit.owner &&
                  u.provinceId === hUnit.provinceId &&
                  !u.toProvinceId
              )
            : [hUnit];
          const sx = (pt.x - BASE_W / 2 - camRef.current.x) * scale + vw / 2 + shakeX;
          const sy = (pt.y - (isStatLand ? 16 : 0) - BASE_H / 2 - camRef.current.y) * scale + vh / 2 + shakeY;
          const eta = hUnit.toProvinceId
            ? estimateRouteEtaSec(hUnit, st.nations[hUnit.owner])
            : null;
          const rightMargin = hasRightPanelRef.current ? 378 : 0;
          ctx.save();
          ctx.scale(dpr, dpr);
          drawUnitTooltip(ctx, sx, sy, vw, rightMargin, hUnit, stackUnits, eta, tactical);
          ctx.restore();
        }
      }
      if (isAnimating) {
        rafId = requestAnimationFrame(render);
      }
    };

    rafId = requestAnimationFrame(render);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      requestDrawRef.current = () => {};
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [stateRef]);

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden ${
        artStyle === 'tactical' ? 'bg-[#2d4c6b]' : 'bg-[#aad3df]'
      }`}
    >
      <canvas
        ref={canvasRef}
        data-testid="theater-canvas"
        data-art-style={artStyle}
        aria-label={`South and East Asia ${
          artStyle === 'tactical' ? 'Military Tactical' : 'Road-View'
        } Theater Map (India Point of View)`}
        className="block h-full w-full cursor-grab active:cursor-grabbing"
      />

      {/* Bottom-Right Google-Maps-Style Zoom Controls */}
      <div
        className={`fixed bottom-4 z-20 flex flex-col items-center gap-1.5 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-lg transition-all ${
          hasRightPanel ? 'right-[372px]' : 'right-4'
        }`}
      >
        <button
          type="button"
          onClick={() => adjustZoom(1.22)}
          title="Zoom In"
          aria-label="Zoom In"
          className="flex h-8 w-8 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
        </button>
        <span className="tabular-nums text-[10px] font-semibold text-slate-500">
          {zoomDisplay}%
        </span>
        <button
          type="button"
          onClick={() => adjustZoom(0.82)}
          title="Zoom Out"
          aria-label="Zoom Out"
          className="flex h-8 w-8 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 cursor-pointer"
        >
          <Minus className="h-4 w-4" />
        </button>
        <div className="my-0.5 h-px w-6 bg-slate-200" />
        <button
          type="button"
          onClick={resetCamera}
          title="Fit Theater"
          aria-label="Fit Theater"
          className="flex h-8 w-8 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 cursor-pointer"
        >
          <LocateFixed className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
