import { MapArtStyle } from './types';

const ART_STYLE_KEY = 'iron_meridian_art_style_v2';

export function loadMapArtStyle(): MapArtStyle {
  try {
    if (typeof localStorage === 'undefined') return 'tactical';
    const raw = localStorage.getItem(ART_STYLE_KEY);
    return raw === 'road' ? 'road' : 'tactical';
  } catch {
    return 'tactical';
  }
}

export function saveMapArtStyle(style: MapArtStyle): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ART_STYLE_KEY, style);
  } catch {
    // ignore storage errors
  }
}
