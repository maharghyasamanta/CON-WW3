import { useEffect, useRef } from 'react';
import { FACTION_DEFS, PROVINCE_DEFS, PROVINCE_MAP, UNIT_DEFS } from '../game/mapData';
import { canUnitEnter, findRoute, isHostile } from '../game/rules';
import { FactionId, GameState, UnitEntity } from '../game/types';

const WORLD_TERRAIN_IMG = '/src/assets/images/world_terrain_base_1797933768396.jpg';

interface TheaterCanvasProps {
  stateRef: React.MutableRefObject<GameState>;
  onSelectProvince: (provinceId: string) => void;
  onSelectUnit: (unitId: string) => void;
  onOrderUnitMove: (unitId: string, targetProvinceId: string) => void;
  onTickVisuals?: () => void;
  focusTarget?: { lat: number; lng: number; seq: number } | null;
}

const BASE_W = 1600;
const BASE_H = 860;

function project(lat: number, lng: number): { x: number; y: number } {
  // Equirectangular projection calibrated to match generated world_terrain_base
  const x = ((lng + 180) / 360) * BASE_W;
  const y = ((90 - lat) / 180) * BASE_H;
  return { x, y };
}

function drawFlagMini(ctx: CanvasRenderingContext2D, x: number, y: number, factionId: FactionId) {
  const def = FACTION_DEFS[factionId];
  ctx.save();
  ctx.translate(x, y);
  // flagpole
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -13);
  ctx.stroke();
  // flag cloth
  ctx.fillStyle = def.color;
  ctx.fillRect(0.5, -13, 12, 8);
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 0.6;
  ctx.strokeRect(0.5, -13, 12, 8);
  if (factionId === 'usa') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0.5, -11, 12, 1.5);
    ctx.fillRect(0.5, -8, 12, 1.5);
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0.5, -13, 5.5, 4.5);
  } else if (factionId === 'crimson') {
    ctx.fillStyle = '#fecaca';
    ctx.fillRect(4.5, -10.5, 4, 3);
  } else if (factionId === 'eurasia') {
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.moveTo(6.5, -11.5);
    ctx.lineTo(9, -7);
    ctx.lineTo(4, -7);
    ctx.closePath();
    ctx.fill();
  } else if (factionId === 'pacific') {
    ctx.fillStyle = '#ccfbf1';
    ctx.beginPath();
    ctx.arc(6.5, -9, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawUnitIcon(
  ctx: CanvasRenderingContext2D,
  unit: UnitEntity,
  isSelected: boolean,
  time: number,
  offsetX = 0,
  offsetY = 0
) {
  const pos = project(unit.lat, unit.lng);
  const fDef = FACTION_DEFS[unit.owner];

  ctx.save();
  ctx.translate(pos.x + offsetX, pos.y + offsetY);

  // Subtle selection or radar halo
  if (isSelected) {
    const pulse = 1 + Math.sin(time * 6) * 0.08;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 17 * pulse, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Naval wake behind moving cruisers/subs
  if ((unit.type === 'cruiser' || unit.type === 'submarine') && unit.toProvinceId) {
    ctx.save();
    ctx.rotate(unit.heading);
    ctx.strokeStyle = 'rgba(224,242,254,0.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-10, -2);
    ctx.lineTo(-26, -7);
    ctx.moveTo(-10, 2);
    ctx.lineTo(-26, 7);
    ctx.stroke();
    ctx.restore();
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath();
  ctx.ellipse(0, unit.type === 'bomber' ? 10 : 5, 11, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Silhouette rotated to heading
  ctx.save();
  ctx.rotate(unit.heading);
  const fillMain = unit.hitFlash > 0.15 ? '#ffffff' : fDef.color;

  if (unit.type === 'tank') {
    // Tracked hull + turret + cannon barrel
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-10, -6.5, 20, 13);
    ctx.fillStyle = fillMain;
    ctx.fillRect(-8.5, -5, 17, 10);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-4, -3.5, 8, 7);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.lineTo(13, 0);
    ctx.stroke();
  } else if (unit.type === 'infantry') {
    // Armored squad chevron badge
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = fillMain;
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-3.5, -3.5);
    ctx.lineTo(3.5, 3.5);
    ctx.moveTo(3.5, -3.5);
    ctx.lineTo(-3.5, 3.5);
    ctx.stroke();
  } else if (unit.type === 'bomber') {
    // Iconic B-2 flying wing silhouette
    ctx.fillStyle = unit.hitFlash > 0.15 ? '#ffffff' : '#1f2937';
    ctx.strokeStyle = fDef.borderColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(-5, -13);
    ctx.lineTo(-10, -10);
    ctx.lineTo(-4, -3);
    ctx.lineTo(-7, 0);
    ctx.lineTo(-4, 3);
    ctx.lineTo(-10, 10);
    ctx.lineTo(-5, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (unit.type === 'cruiser') {
    // Modern missile cruiser hull
    ctx.fillStyle = unit.hitFlash > 0.15 ? '#ffffff' : '#cbd5e1';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(6, -4.5);
    ctx.lineTo(-13, -4);
    ctx.lineTo(-13, 4);
    ctx.lineTo(6, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = fillMain;
    ctx.fillRect(-5, -2.5, 9, 5);
  } else if (unit.type === 'submarine') {
    // Sleek dark submarine hull
    ctx.fillStyle = unit.hitFlash > 0.15 ? '#ffffff' : '#0f172a';
    ctx.strokeStyle = fDef.borderColor;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-2, -1.6, 4, 3.2);
  }
  ctx.restore();

  // Mini Nation Flag above unit
  drawFlagMini(ctx, 8, -5, unit.owner);

  // Health bar + Vet chevrons
  const hpPct = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
  ctx.fillStyle = 'rgba(15,23,42,0.85)';
  ctx.fillRect(-11, 10, 22, 3.5);
  ctx.fillStyle = hpPct > 0.5 ? '#22c55e' : hpPct > 0.25 ? '#f59e0b' : '#ef4444';
  ctx.fillRect(-10.5, 10.5, 21 * hpPct, 2.5);

  if (unit.vetRank > 0) {
    ctx.fillStyle = '#facc15';
    for (let i = 0; i < unit.vetRank; i++) {
      ctx.fillRect(-9 + i * 5, -13, 3.5, 2.5);
    }
  }

  ctx.restore();
}

export function TheaterCanvas({
  stateRef,
  onSelectProvince,
  onSelectUnit,
  onOrderUnitMove,
  onTickVisuals,
  focusTarget,
}: TheaterCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const camRef = useRef({
    x: 0, // offset in BASE coords
    y: 0,
    zoom: 1,
  });
  const dragRef = useRef({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    camStartX: 0,
    camStartY: 0,
  });
  const hoverProvinceRef = useRef<string | null>(null);
  const keysRef = useRef<Set<string>>(new Set());

  const callbacksRef = useRef({ onSelectProvince, onSelectUnit, onOrderUnitMove, onTickVisuals });
  callbacksRef.current = { onSelectProvince, onSelectUnit, onOrderUnitMove, onTickVisuals };

  // Handle focus jumps from UI (e.g. clicking an alert or semantic search result)
  useEffect(() => {
    if (!focusTarget) return;
    const p = project(focusTarget.lat, focusTarget.lng);
    camRef.current.x = p.x - BASE_W / 2;
    camRef.current.y = p.y - BASE_H / 2;
    camRef.current.zoom = Math.max(camRef.current.zoom, 1.45);
  }, [focusTarget]);

  useEffect(() => {
    const img = new Image();
    img.src = WORLD_TERRAIN_IMG;
    img.onload = () => {
      imgRef.current = img;
    };

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const getFitScale = (w: number, h: number) => {
      // Fit full globe width cleanly so western/eastern theaters (Anchorage, Pacific) are never clipped
      return Math.min(w / BASE_W, h / BASE_H) * 1.02;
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
      // Check units first (player units prioritized)
      let hitUnit: UnitEntity | null = null;
      let bestUDist = 22;
      for (const u of st.units) {
        const p = project(u.lat, u.lng);
        const offsetY = !u.toProvinceId && !PROVINCE_MAP[u.provinceId]?.isSea ? -14 : 0;
        const d = Math.hypot(wx - p.x, wy - (p.y + offsetY));
        const bias = u.owner === st.playerFaction ? -4 : 0;
        if (d + bias < bestUDist) {
          bestUDist = d + bias;
          hitUnit = u;
        }
      }
      // Check provinces
      let hitProv: string | null = null;
      let bestPDist = 52;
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
        camRef.current.y = Math.max(-BASE_H * 0.35, Math.min(BASE_H * 0.35, dragRef.current.camStartY - dy / scale));
      } else {
        const { hitProv } = hitTest(e.clientX, e.clientY);
        hoverProvinceRef.current = hitProv;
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

        // Right-click OR clicking a destination with a friendly unit selected issues move/attack
        if (e.button === 2 && selectedUnit && selectedUnit.owner === st.playerFaction && hitProv) {
          callbacksRef.current.onOrderUnitMove(selectedUnit.id, hitProv);
          return;
        }

        if (selectedUnit && selectedUnit.owner === st.playerFaction && hitProv) {
          const clickingSameUnit = hitUnit && hitUnit.id === selectedUnit.id;
          const clickingAnotherFriendlyUnit =
            hitUnit && hitUnit.owner === st.playerFaction && hitUnit.id !== selectedUnit.id;
          if (!clickingSameUnit && !clickingAnotherFriendlyUnit) {
            const pDef = PROVINCE_MAP[hitProv];
            const domain = UNIT_DEFS[selectedUnit.type].domain;
            if (pDef && canUnitEnter(domain, pDef) && hitProv !== selectedUnit.provinceId) {
              callbacksRef.current.onOrderUnitMove(selectedUnit.id, hitProv);
              return;
            }
          }
        }

        if (hitUnit) {
          callbacksRef.current.onSelectUnit(hitUnit.id);
        } else if (hitProv) {
          callbacksRef.current.onSelectProvince(hitProv);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      camRef.current.zoom = Math.max(0.95, Math.min(3.2, camRef.current.zoom * factor));
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keysRef.current.add(e.key.toLowerCase());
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

    const render = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const t = now / 1000;

      // Keyboard camera pan
      const panSpeed = 380 / camRef.current.zoom;
      if (keysRef.current.has('w') || keysRef.current.has('arrowup')) camRef.current.y -= panSpeed * dt;
      if (keysRef.current.has('s') || keysRef.current.has('arrowdown')) camRef.current.y += panSpeed * dt;
      if (keysRef.current.has('a') || keysRef.current.has('arrowleft')) camRef.current.x -= panSpeed * dt;
      if (keysRef.current.has('d') || keysRef.current.has('arrowright')) camRef.current.x += panSpeed * dt;
      camRef.current.x = Math.max(-BASE_W * 0.42, Math.min(BASE_W * 0.42, camRef.current.x));
      camRef.current.y = Math.max(-BASE_H * 0.35, Math.min(BASE_H * 0.35, camRef.current.y));

      callbacksRef.current.onTickVisuals?.();

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vw = canvas.width / dpr;
      const vh = canvas.height / dpr;
      const st = stateRef.current;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep ocean backdrop matching polar borders seamlessly
      ctx.fillStyle = '#0c2136';
      ctx.fillRect(0, 0, vw, vh);

      const fitScale = getFitScale(vw, vh);
      const scale = fitScale * camRef.current.zoom;

      // Trauma camera shake
      const shakeMag = st.trauma * st.trauma * 9;
      const shakeX = (Math.random() - 0.5) * 2 * shakeMag;
      const shakeY = (Math.random() - 0.5) * 2 * shakeMag;

      ctx.translate(vw / 2 + shakeX, vh / 2 + shakeY);
      ctx.scale(scale, scale);
      ctx.translate(-BASE_W / 2 - camRef.current.x, -BASE_H / 2 - camRef.current.y);

      // 1. Cached Satellite Relief World Terrain Image + grid
      if (imgRef.current) {
        if (!bgCanvasRef.current) {
          const off = document.createElement('canvas');
          off.width = BASE_W;
          off.height = BASE_H;
          const octx = off.getContext('2d');
          if (octx) {
            octx.drawImage(imgRef.current, 0, 0, BASE_W, BASE_H);
            octx.fillStyle = 'rgba(14, 42, 68, 0.14)';
            octx.fillRect(0, 0, BASE_W, BASE_H);
            octx.strokeStyle = 'rgba(186, 230, 253, 0.08)';
            octx.lineWidth = 0.8;
            octx.beginPath();
            for (let gx = 0; gx <= BASE_W; gx += 160) {
              octx.moveTo(gx, 0);
              octx.lineTo(gx, BASE_H);
            }
            for (let gy = 0; gy <= BASE_H; gy += 120) {
              octx.moveTo(0, gy);
              octx.lineTo(BASE_W, gy);
            }
            octx.stroke();

            // Feather top & bottom map edges smoothly into ocean backdrop #0c2136
            const topFade = octx.createLinearGradient(0, 0, 0, 44);
            topFade.addColorStop(0, '#0c2136');
            topFade.addColorStop(1, 'rgba(12, 33, 54, 0)');
            octx.fillStyle = topFade;
            octx.fillRect(0, 0, BASE_W, 44);

            const botFade = octx.createLinearGradient(0, BASE_H - 58, 0, BASE_H);
            botFade.addColorStop(0, 'rgba(12, 33, 54, 0)');
            botFade.addColorStop(1, '#0c2136');
            octx.fillStyle = botFade;
            octx.fillRect(0, BASE_H - 58, BASE_W, 58);
          }
          bgCanvasRef.current = off;
        }
        ctx.drawImage(bgCanvasRef.current, 0, 0, BASE_W, BASE_H);
      } else {
        ctx.fillStyle = '#1d4c70';
        ctx.fillRect(0, 0, BASE_W, BASE_H);
      }

      // 2. Smooth territory washes (rounded quadratic tactical sectors colored by owning nation)
      for (const def of PROVINCE_DEFS) {
        if (def.isSea || def.polygon.length < 3) continue;
        const pState = st.provinces[def.id];
        if (!pState) continue;
        const fDef = FACTION_DEFS[pState.owner];
        const pts = def.polygon.map(([lat, lng]) => project(lat, lng));
        const n = pts.length;
        ctx.beginPath();
        const firstMidX = (pts[n - 1].x + pts[0].x) / 2;
        const firstMidY = (pts[n - 1].y + pts[0].y) / 2;
        ctx.moveTo(firstMidX, firstMidY);
        for (let i = 0; i < n; i++) {
          const next = pts[(i + 1) % n];
          const midX = (pts[i].x + next.x) / 2;
          const midY = (pts[i].y + next.y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        ctx.closePath();

        const isSelected = st.selectedProvinceId === def.id;
        const isHovered = hoverProvinceRef.current === def.id;
        ctx.save();
        ctx.globalAlpha = isSelected ? 0.92 : isHovered ? 0.85 : pState.owner === 'neutral' ? 0.55 : 0.78;
        ctx.fillStyle = fDef.territoryFill;
        ctx.fill();
        ctx.restore();

        ctx.lineWidth = isSelected ? 2.2 : isHovered ? 1.6 : 1;
        ctx.strokeStyle = isSelected ? '#ffffff' : isHovered ? '#bae6fd' : fDef.borderColor;
        ctx.stroke();
      }

      // 3. Batched land roads & naval sea lanes (single stroke call per layer)
      ctx.save();
      ctx.lineCap = 'round';
      const drawnEdges = new Set<string>();
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.24)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      for (const def of PROVINCE_DEFS) {
        const from = project(def.lat, def.lng);
        for (const nid of def.neighbors) {
          const key = def.id < nid ? `${def.id}|${nid}` : `${nid}|${def.id}`;
          if (drawnEdges.has(key)) continue;
          drawnEdges.add(key);
          const nDef = PROVINCE_MAP[nid];
          if (!nDef || Math.abs(def.lng - nDef.lng) > 180) continue;
          const to = project(nDef.lat, nDef.lng);
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
        }
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 0.9;
      ctx.setLineDash([2, 6]);
      ctx.beginPath();
      for (const def of PROVINCE_DEFS) {
        const from = project(def.lat, def.lng);
        for (const sid of def.seaNeighbors ?? []) {
          const key = def.id < sid ? `s:${def.id}|${sid}` : `s:${sid}|${def.id}`;
          if (drawnEdges.has(key)) continue;
          drawnEdges.add(key);
          const sDef = PROVINCE_MAP[sid];
          if (!sDef || Math.abs(def.lng - sDef.lng) > 180) continue;
          const to = project(sDef.lat, sDef.lng);
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
        }
      }
      ctx.stroke();
      ctx.restore();

      // 4. Preview route if player unit is selected and hovering valid province
      const selectedUnit = st.selectedUnitId ? st.units.find((u) => u.id === st.selectedUnitId) : null;
      if (selectedUnit && selectedUnit.owner === st.playerFaction && hoverProvinceRef.current) {
        const hoverId = hoverProvinceRef.current;
        const domain = UNIT_DEFS[selectedUnit.type].domain;
        const route = findRoute(selectedUnit.toProvinceId ?? selectedUnit.provinceId, hoverId, domain);
        if (route && route.length > 0) {
          ctx.save();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2.6;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          const start = project(selectedUnit.lat, selectedUnit.lng);
          ctx.moveTo(start.x, start.y);
          for (const rid of route) {
            const rp = PROVINCE_MAP[rid];
            if (!rp) continue;
            const pt = project(rp.lat, rp.lng);
            ctx.lineTo(pt.x, pt.y);
          }
          ctx.stroke();
          ctx.restore();
        }
      }

      // Active unit movement arrows
      for (const u of st.units) {
        if (!u.toProvinceId) continue;
        const pFrom = project(u.lat, u.lng);
        const targetDef = PROVINCE_MAP[u.toProvinceId];
        if (!targetDef || Math.abs(u.lng - targetDef.lng) > 180) continue;
        const pTo = project(targetDef.lat, targetDef.lng);
        const friendly = u.owner === st.playerFaction;
        const enemy = isHostile(st, st.playerFaction, u.owner);
        ctx.save();
        ctx.strokeStyle = friendly ? 'rgba(56,189,248,0.65)' : enemy ? 'rgba(248,113,113,0.65)' : 'rgba(251,191,36,0.45)';
        ctx.lineWidth = friendly ? 2 : 1.4;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(pFrom.x, pFrom.y);
        ctx.lineTo(pTo.x, pTo.y);
        ctx.stroke();
        ctx.restore();
      }

      // 5. Province nodes, labels, capital emblems, attack/capture rings
      for (const def of PROVINCE_DEFS) {
        const pt = project(def.lat, def.lng);
        const pState = st.provinces[def.id];
        if (!pState) continue;
        const fDef = FACTION_DEFS[pState.owner];
        const isSelected = st.selectedProvinceId === def.id;
        const isHovered = hoverProvinceRef.current === def.id;

        if (def.isSea) {
          // Sea zone radar buoy label
          ctx.save();
          ctx.strokeStyle = isSelected || isHovered ? '#7dd3fc' : 'rgba(125,211,252,0.42)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, isSelected ? 15 : 10, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(186,230,253,0.72)';
          ctx.font = '600 9.5px "DM Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(def.name.toUpperCase(), pt.x, pt.y + 21);
          ctx.restore();
          continue;
        }

        // Under-attack pulsing red tactical ring
        if (pState.underAttackTimer > 0) {
          const r = 14 + ((t * 28) % 20);
          const alpha = Math.max(0, 1 - (r - 14) / 20);
          ctx.strokeStyle = `rgba(239, 68, 68, ${alpha})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Capture progress ring
        if (pState.captureProgress > 0 && pState.capturingBy) {
          ctx.strokeStyle = FACTION_DEFS[pState.capturingBy].accentColor;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 16, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pState.captureProgress) / 100);
          ctx.stroke();
        }

        // City dot
        const r = def.isCapital ? 6.5 : 4.5;
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r + 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isSelected ? '#ffffff' : fDef.borderColor;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.fill();

        if (def.isCapital) {
          ctx.strokeStyle = fDef.color;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r + 5, 0, Math.PI * 2);
          ctx.stroke();
        }

        // City label with crisp dark halo slightly below dot (never colliding with offset unit icons)
        ctx.font = def.isCapital ? '700 11.5px "Barlow Condensed", sans-serif' : '600 10px "DM Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = 'rgba(7, 18, 30, 0.94)';
        ctx.strokeText(def.name, pt.x, pt.y + (def.isCapital ? 20 : 17));
        ctx.fillStyle = def.isCapital ? '#f8fafc' : '#e2e8f0';
        ctx.fillText(def.name, pt.x, pt.y + (def.isCapital ? 20 : 17));
      }

      // 6. Visual Effects: Sonar rings, Missiles, Shells, Explosions, Smoke, Capture waves
      for (const fx of st.effects) {
        const p = project(fx.lat, fx.lng);
        const pct = Math.min(1, fx.age / fx.life);
        if (fx.kind === 'sonar' || fx.kind === 'capture') {
          ctx.strokeStyle = fx.color;
          ctx.globalAlpha = 1 - pct;
          ctx.lineWidth = fx.kind === 'capture' ? 3 : 1.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4 + fx.radius * pct, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        } else if (fx.kind === 'explosion') {
          ctx.globalAlpha = 1 - pct;
          ctx.fillStyle = pct < 0.3 ? '#fef08a' : '#f97316';
          ctx.beginPath();
          ctx.arc(p.x, p.y, fx.radius * (0.4 + pct * 0.8), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        } else if (fx.kind === 'smoke') {
          ctx.globalAlpha = (1 - pct) * 0.55;
          ctx.fillStyle = fx.color;
          ctx.beginPath();
          ctx.arc(p.x + pct * 6, p.y - pct * 14, fx.radius * (0.7 + pct * 0.9), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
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
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 7. Render units (sea -> land -> air ordering), offset stationary units above city labels & fan stacked forces
      const stackMap = new Map<string, UnitEntity[]>();
      for (const unit of st.units) {
        if (!unit.toProvinceId && !PROVINCE_MAP[unit.provinceId]?.isSea) {
          const arr = stackMap.get(unit.provinceId) ?? [];
          arr.push(unit);
          stackMap.set(unit.provinceId, arr);
        }
      }

      const unitOffsets = new Map<string, { ox: number; oy: number }>();
      stackMap.forEach((group) => {
        const spacing = 22;
        const startX = -((group.length - 1) * spacing) / 2;
        group.forEach((u, idx) => {
          unitOffsets.set(u.id, { ox: startX + idx * spacing, oy: -18 });
        });
      });

      const sortedUnits = [...st.units].sort((a, b) => {
        const order = { sea: 0, land: 1, air: 2 };
        return order[UNIT_DEFS[a.type].domain] - order[UNIT_DEFS[b.type].domain];
      });
      for (const unit of sortedUnits) {
        const off = unitOffsets.get(unit.id);
        drawUnitIcon(ctx, unit, unit.id === st.selectedUnitId, t, off?.ox ?? 0, off?.oy ?? 0);
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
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
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#0e2840]">
      <canvas
        ref={canvasRef}
        data-testid="theater-canvas"
        aria-label="Global Tactical Warfare Theater Map"
        className="block h-full w-full cursor-grab active:cursor-grabbing"
      />
    </div>
  );
}
