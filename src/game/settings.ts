import { MapArtStyle } from './types';

const ART_STYLE_KEY = 'iron_meridian_art_style_v1';

export function loadMapArtStyle(): MapArtStyle {
  try {
    if (typeof localStorage === 'undefined') return 'road';
    const raw = localStorage.getItem(ART_STYLE_KEY);
    return raw === 'tactical' ? 'tactical' : 'road';
  } catch {
    return 'road';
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
