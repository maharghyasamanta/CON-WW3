import React from 'react';
import { getFactionDef } from '../game/mapData';
import { FactionId } from '../game/types';

interface NationFlagProps {
  factionId: FactionId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: { w: 18, h: 12 },
  sm: { w: 24, h: 16 },
  md: { w: 32, h: 22 },
  lg: { w: 42, h: 28 },
};

function starPath(cx: number, cy: number, outerR: number, innerR: number, points = 5, rotDeg = -90): string {
  const pts: string[] = [];
  const step = Math.PI / points;
  const start = (rotDeg * Math.PI) / 180;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = start + i * step;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  return pts.join(' ');
}

function renderAccurateFlag(id: FactionId): React.ReactNode | null {
  switch (id) {
    case 'india':
      return (
        <>
          <rect x="0" y="0" width="36" height="8" fill="#FF9933" />
          <rect x="0" y="8" width="36" height="8" fill="#FFFFFF" />
          <rect x="0" y="16" width="36" height="8" fill="#138808" />
          <circle cx="18" cy="12" r="3.1" fill="none" stroke="#000080" strokeWidth="0.65" />
          <circle cx="18" cy="12" r="0.6" fill="#000080" />
          {Array.from({ length: 12 }).map((_, i) => {
            const a = (i * Math.PI) / 6;
            return (
              <line
                key={i}
                x1={18 + Math.cos(a) * 0.5}
                y1={12 + Math.sin(a) * 0.5}
                x2={18 + Math.cos(a) * 3.0}
                y2={12 + Math.sin(a) * 3.0}
                stroke="#000080"
                strokeWidth="0.32"
              />
            );
          })}
        </>
      );

    case 'pakistan':
      return (
        <>
          <rect x="0" y="0" width="9" height="24" fill="#FFFFFF" />
          <rect x="9" y="0" width="27" height="24" fill="#01411C" />
          <circle cx="22" cy="12" r="5.6" fill="#FFFFFF" />
          <circle cx="23.9" cy="10.8" r="4.9" fill="#01411C" />
          <polygon points={starPath(25.2, 9.2, 2.0, 0.8, 5, -75)} fill="#FFFFFF" />
        </>
      );

    case 'bangladesh':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#006A4E" />
          <circle cx="16.2" cy="12" r="6.2" fill="#F42A41" />
        </>
      );

    case 'nepal':
      return (
        <>
          {/* Iconic double-pennant non-rectangular flag */}
          <path
            d="M4,1.2 L23,11.6 L11.5,11.6 L26,22.8 L4,22.8 Z"
            fill="#DC143C"
            stroke="#003893"
            strokeWidth="1.9"
            strokeLinejoin="miter"
          />
          {/* Upper moon */}
          <circle cx="10.3" cy="8.2" r="2.6" fill="#FFFFFF" />
          <circle cx="10.3" cy="7.2" r="2.35" fill="#DC143C" />
          <polygon points={starPath(10.3, 8.9, 1.35, 0.65, 8, -90)} fill="#FFFFFF" />
          {/* Lower 12-point sun */}
          <polygon points={starPath(10.6, 17.6, 3.0, 1.7, 12, -90)} fill="#FFFFFF" />
        </>
      );

    case 'bhutan':
      return (
        <>
          <polygon points="0,0 36,0 0,24" fill="#FFCC33" />
          <polygon points="36,0 36,24 0,24" fill="#FF4E12" />
          {/* Stylized white Druk dragon along diagonal */}
          <path
            d="M11.5,17.2 C13.2,14.5 14.8,14.2 17.0,12.8 C19.1,11.4 20.5,10.0 23.8,7.4 C24.6,6.8 25.4,7.6 24.4,8.6 C22.5,10.6 21.8,12.4 19.6,13.8 C17.4,15.2 15.2,16.4 12.6,18.2 Z"
            fill="#FFFFFF"
            stroke="#CBD5E1"
            strokeWidth="0.35"
          />
          <circle cx="13.5" cy="14.2" r="0.9" fill="#FFFFFF" />
          <circle cx="17.3" cy="11.2" r="0.9" fill="#FFFFFF" />
          <circle cx="20.4" cy="9.0" r="0.9" fill="#FFFFFF" />
          <circle cx="23.4" cy="11.2" r="0.8" fill="#FFFFFF" />
          <circle cx="16.4" cy="16.0" r="0.8" fill="#FFFFFF" />
        </>
      );

    case 'sri_lanka':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#FFBE29" />
          <rect x="1.5" y="1.5" width="4.8" height="21" fill="#00534E" />
          <rect x="6.3" y="1.5" width="4.8" height="21" fill="#EB7400" />
          <rect x="12.6" y="1.5" width="21.9" height="21" fill="#8D153A" />
          {/* Four corner Bo leaves */}
          <circle cx="14.4" cy="3.3" r="0.95" fill="#FFBE29" />
          <circle cx="32.7" cy="3.3" r="0.95" fill="#FFBE29" />
          <circle cx="14.4" cy="20.7" r="0.95" fill="#FFBE29" />
          <circle cx="32.7" cy="20.7" r="0.95" fill="#FFBE29" />
          {/* Stylized golden lion silhouette + sword */}
          <line x1="18.2" y1="7.2" x2="18.2" y2="12.6" stroke="#FFBE29" strokeWidth="1.05" />
          <path
            d="M18.2,11.0 C19.8,9.8 22.8,9.8 24.4,11.2 C25.6,12.2 26.8,10.8 27.6,11.8 C28.2,12.6 27.6,15.6 26.2,16.6 L24.6,16.6 L24.2,14.5 L21.0,14.5 L20.4,16.6 L18.8,16.6 L19.4,13.6 Z"
            fill="#FFBE29"
          />
          <circle cx="20.2" cy="8.7" r="1.45" fill="#FFBE29" />
        </>
      );

    case 'maldives':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#D21034" />
          <rect x="6" y="6" width="24" height="12" fill="#007E3A" />
          <circle cx="19" cy="12" r="3.9" fill="#FFFFFF" />
          <circle cx="20.4" cy="12" r="3.45" fill="#007E3A" />
        </>
      );

    case 'afghanistan':
      return (
        <>
          <rect x="0" y="0" width="12" height="24" fill="#000000" />
          <rect x="12" y="0" width="12" height="24" fill="#BF0000" />
          <rect x="24" y="0" width="12" height="24" fill="#009900" />
          <circle cx="18" cy="12" r="4.1" fill="none" stroke="#FFFFFF" strokeWidth="0.7" />
          <path d="M16.2,13.8 L16.2,10.8 C16.2,9.8 19.8,9.8 19.8,10.8 L19.8,13.8 Z" fill="#FFFFFF" />
          <line x1="15.0" y1="14.5" x2="21.0" y2="14.5" stroke="#FFFFFF" strokeWidth="0.6" />
        </>
      );

    case 'china':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#EE1C25" />
          <polygon points={starPath(6.2, 6.2, 3.2, 1.25)} fill="#FFFF00" />
          <polygon points={starPath(11.8, 2.8, 1.15, 0.45, 5, -65)} fill="#FFFF00" />
          <polygon points={starPath(14.0, 5.2, 1.15, 0.45, 5, -45)} fill="#FFFF00" />
          <polygon points={starPath(14.0, 8.6, 1.15, 0.45, 5, -25)} fill="#FFFF00" />
          <polygon points={starPath(11.8, 11.0, 1.15, 0.45, 5, -65)} fill="#FFFF00" />
        </>
      );

    case 'myanmar':
      return (
        <>
          <rect x="0" y="0" width="36" height="8" fill="#FECB00" />
          <rect x="0" y="8" width="36" height="8" fill="#34B233" />
          <rect x="0" y="16" width="36" height="8" fill="#EA2839" />
          <polygon points={starPath(18, 12.6, 7.6, 2.95)} fill="#FFFFFF" />
        </>
      );

    case 'russia':
      return (
        <>
          <rect x="0" y="0" width="36" height="8" fill="#FFFFFF" />
          <rect x="0" y="8" width="36" height="8" fill="#0039A6" />
          <rect x="0" y="16" width="36" height="8" fill="#D52B1E" />
        </>
      );

    case 'kazakhstan':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#00AFCA" />
          {/* Ornamental hoist strip */}
          <rect x="1.8" y="2" width="1.6" height="20" fill="#FEC50C" opacity="0.9" />
          <path d="M1.2,4 L4.0,4 M1.2,8 L4.0,8 M1.2,12 L4.0,12 M1.2,16 L4.0,16 M1.2,20 L4.0,20" stroke="#00AFCA" strokeWidth="0.9" />
          {/* Sun + rays */}
          <polygon points={starPath(19.5, 10.6, 5.2, 3.2, 16, -90)} fill="#FEC50C" />
          <circle cx="19.5" cy="10.6" r="2.9" fill="#FEC50C" />
          {/* Steppe eagle wings */}
          <path
            d="M12.2,14.8 C15.0,16.8 17.5,16.2 19.5,15.6 C21.5,16.2 24.0,16.8 26.8,14.8 C24.8,18.0 21.8,18.5 19.5,17.4 C17.2,18.5 14.2,18.0 12.2,14.8 Z"
            fill="#FEC50C"
          />
        </>
      );

    case 'mongolia':
      return (
        <>
          <rect x="0" y="0" width="12" height="24" fill="#DA2032" />
          <rect x="12" y="0" width="12" height="24" fill="#0066B3" />
          <rect x="24" y="0" width="12" height="24" fill="#DA2032" />
          {/* Soyombo emblem on left red band */}
          <g fill="#FFD900">
            <circle cx="6" cy="5.6" r="1.2" />
            <circle cx="6" cy="8.2" r="1.4" />
            <polygon points="4.3,10.2 7.7,10.2 6,11.8" />
            <rect x="4.2" y="12.2" width="3.6" height="0.8" />
            <rect x="3.1" y="9.8" width="0.85" height="9.2" />
            <rect x="8.05" y="9.8" width="0.85" height="9.2" />
            <circle cx="6" cy="14.7" r="1.5" />
            <rect x="4.2" y="16.8" width="3.6" height="0.8" />
            <polygon points="4.3,18.0 7.7,18.0 6,19.4" />
          </g>
        </>
      );

    case 'uzbekistan':
      return (
        <>
          <rect x="0" y="0" width="36" height="7.6" fill="#0099B5" />
          <rect x="0" y="7.6" width="36" height="0.8" fill="#CE1126" />
          <rect x="0" y="8.4" width="36" height="7.2" fill="#FFFFFF" />
          <rect x="0" y="15.6" width="36" height="0.8" fill="#CE1126" />
          <rect x="0" y="16.4" width="36" height="7.6" fill="#1EB53A" />
          <circle cx="5.4" cy="3.8" r="2.4" fill="#FFFFFF" />
          <circle cx="6.2" cy="3.8" r="2.0" fill="#0099B5" />
          {/* 12 stars in 3 rows (3, 4, 5) */}
          {[
            [11.5, 2.0], [13.5, 2.0], [15.5, 2.0],
            [9.5, 3.8], [11.5, 3.8], [13.5, 3.8], [15.5, 3.8],
            [7.5, 5.6], [9.5, 5.6], [11.5, 5.6], [13.5, 5.6], [15.5, 5.6],
          ].map(([cx, cy], idx) => (
            <circle key={idx} cx={cx} cy={cy} r="0.55" fill="#FFFFFF" />
          ))}
        </>
      );

    case 'turkmenistan':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#00843D" />
          <rect x="4.5" y="0" width="5.2" height="24" fill="#D22630" />
          {/* Stylized carpet gül medallions */}
          {[3, 7.5, 12, 16.5, 21].map((cy, idx) => (
            <polygon
              key={idx}
              points={`7.1,${cy - 1.5} 8.9,${cy} 7.1,${cy + 1.5} 5.3,${cy}`}
              fill="#F5F5F5"
            />
          ))}
          {/* White crescent + 5 stars */}
          <circle cx="17.2" cy="6.6" r="3.4" fill="#FFFFFF" />
          <circle cx="16.2" cy="6.0" r="2.9" fill="#00843D" />
          {[[13.0, 4.0], [14.6, 5.8], [12.5, 6.9], [14.2, 8.6], [16.0, 8.9]].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="0.7" fill="#FFFFFF" />
          ))}
        </>
      );

    case 'kyrgyzstan':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#E8112D" />
          <polygon points={starPath(18, 12, 7.6, 4.9, 16, -90)} fill="#FFEF00" />
          <circle cx="18" cy="12" r="4.4" fill="#E8112D" />
          <circle cx="18" cy="12" r="3.6" fill="none" stroke="#FFEF00" strokeWidth="0.7" />
          <path d="M15.4,10.0 Q18,12 20.6,14.0 M20.6,10.0 Q18,12 15.4,14.0" stroke="#FFEF00" strokeWidth="0.75" fill="none" />
          <path d="M14.7,11.6 Q18,13.5 21.3,11.6" stroke="#FFEF00" strokeWidth="0.65" fill="none" />
        </>
      );

    case 'tajikistan':
      return (
        <>
          <rect x="0" y="0" width="36" height="6.8" fill="#CC0000" />
          <rect x="0" y="6.8" width="36" height="10.4" fill="#FFFFFF" />
          <rect x="0" y="17.2" width="36" height="6.8" fill="#006600" />
          {/* Golden crown + 7-star arc */}
          <path d="M15.2,14.8 L15.6,12.2 L16.8,13.2 L18,11.5 L19.2,13.2 L20.4,12.2 L20.8,14.8 Z" fill="#F8C300" />
          {[
            [14.2, 11.4], [15.1, 9.9], [16.5, 9.1], [18, 8.8], [19.5, 9.1], [20.9, 9.9], [21.8, 11.4],
          ].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="0.58" fill="#F8C300" />
          ))}
        </>
      );

    case 'iran':
      return (
        <>
          <rect x="0" y="0" width="36" height="8" fill="#239F40" />
          <rect x="0" y="8" width="36" height="8" fill="#FFFFFF" />
          <rect x="0" y="16" width="36" height="8" fill="#DA0000" />
          {/* Subtle Kufic border bands */}
          <line x1="0" y1="8" x2="36" y2="8" stroke="#FFFFFF" strokeWidth="0.9" strokeDasharray="1.5 1" />
          <line x1="0" y1="16" x2="36" y2="16" stroke="#FFFFFF" strokeWidth="0.9" strokeDasharray="1.5 1" />
          {/* Stylized red national emblem */}
          <g fill="none" stroke="#DA0000" strokeWidth="0.85">
            <line x1="18" y1="9.2" x2="18" y2="14.9" />
            <path d="M15.6,10.2 C14.6,12.0 15.2,14.2 17.5,14.5" />
            <path d="M20.4,10.2 C21.4,12.0 20.8,14.2 18.5,14.5" />
          </g>
        </>
      );

    case 'oman':
      return (
        <>
          <rect x="0" y="0" width="11" height="24" fill="#DB161B" />
          <rect x="11" y="0" width="25" height="8" fill="#FFFFFF" />
          <rect x="11" y="8" width="25" height="8" fill="#DB161B" />
          <rect x="11" y="16" width="25" height="8" fill="#008000" />
          {/* White khanjar emblem */}
          <g stroke="#FFFFFF" strokeWidth="0.8" fill="none">
            <line x1="3.4" y1="3.2" x2="7.6" y2="7.4" />
            <line x1="7.6" y1="3.2" x2="3.4" y2="7.4" />
            <line x1="5.5" y1="2.8" x2="5.5" y2="7.6" />
          </g>
        </>
      );

    case 'uae':
      return (
        <>
          <rect x="0" y="0" width="9" height="24" fill="#FF0000" />
          <rect x="9" y="0" width="27" height="8" fill="#00732F" />
          <rect x="9" y="8" width="27" height="8" fill="#FFFFFF" />
          <rect x="9" y="16" width="27" height="8" fill="#000000" />
        </>
      );

    case 'north_korea':
      return (
        <>
          <rect x="0" y="0" width="36" height="4" fill="#024FA2" />
          <rect x="0" y="4" width="36" height="1.2" fill="#FFFFFF" />
          <rect x="0" y="5.2" width="36" height="13.6" fill="#ED1C27" />
          <rect x="0" y="18.8" width="36" height="1.2" fill="#FFFFFF" />
          <rect x="0" y="20" width="36" height="4" fill="#024FA2" />
          <circle cx="12" cy="12" r="5.0" fill="#FFFFFF" />
          <polygon points={starPath(12, 12, 4.4, 1.75)} fill="#ED1C27" />
        </>
      );

    case 'south_korea':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#FFFFFF" />
          {/* Taegeuk (red top, blue bottom) */}
          <path d="M13,12 A5,5 0 0,1 23,12 A2.5,2.5 0 0,1 18,12 A2.5,2.5 0 0,0 13,12 Z" fill="#CD2E3A" />
          <path d="M13,12 A5,5 0 0,0 23,12 A2.5,2.5 0 0,1 18,12 A2.5,2.5 0 0,0 13,12 Z" fill="#0047A0" />
          {/* 4 Black Trigrams */}
          <g stroke="#000000" strokeWidth="1.05">
            {/* Upper-left (Geon: 3 solid) */}
            <g transform="translate(8.4 5.6) rotate(-55)">
              <line x1="-2.8" y1="-1.8" x2="2.8" y2="-1.8" />
              <line x1="-2.8" y1="0" x2="2.8" y2="0" />
              <line x1="-2.8" y1="1.8" x2="2.8" y2="1.8" />
            </g>
            {/* Lower-right (Gon: 3 broken) */}
            <g transform="translate(27.6 18.4) rotate(-55)">
              <line x1="-2.8" y1="-1.8" x2="-0.4" y2="-1.8" /><line x1="0.4" y1="-1.8" x2="2.8" y2="-1.8" />
              <line x1="-2.8" y1="0" x2="-0.4" y2="0" /><line x1="0.4" y1="0" x2="2.8" y2="0" />
              <line x1="-2.8" y1="1.8" x2="-0.4" y2="1.8" /><line x1="0.4" y1="1.8" x2="2.8" y2="1.8" />
            </g>
            {/* Upper-right (Gam) */}
            <g transform="translate(27.6 5.6) rotate(55)">
              <line x1="-2.8" y1="-1.8" x2="-0.4" y2="-1.8" /><line x1="0.4" y1="-1.8" x2="2.8" y2="-1.8" />
              <line x1="-2.8" y1="0" x2="2.8" y2="0" />
              <line x1="-2.8" y1="1.8" x2="-0.4" y2="1.8" /><line x1="0.4" y1="1.8" x2="2.8" y2="1.8" />
            </g>
            {/* Lower-left (Ri) */}
            <g transform="translate(8.4 18.4) rotate(55)">
              <line x1="-2.8" y1="-1.8" x2="2.8" y2="-1.8" />
              <line x1="-2.8" y1="0" x2="-0.4" y2="0" /><line x1="0.4" y1="0" x2="2.8" y2="0" />
              <line x1="-2.8" y1="1.8" x2="2.8" y2="1.8" />
            </g>
          </g>
        </>
      );

    case 'japan':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#FFFFFF" />
          <circle cx="18" cy="12" r="6.8" fill="#BC002D" />
        </>
      );

    case 'taiwan':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#FE0000" />
          <rect x="0" y="0" width="18" height="12" fill="#000095" />
          <polygon points={starPath(9, 6, 4.1, 2.0, 12, -90)} fill="#FFFFFF" />
          <circle cx="9" cy="6" r="2.2" fill="#000095" />
          <circle cx="9" cy="6" r="1.75" fill="#FFFFFF" />
        </>
      );

    case 'laos':
      return (
        <>
          <rect x="0" y="0" width="36" height="6" fill="#CE1126" />
          <rect x="0" y="6" width="36" height="12" fill="#002868" />
          <rect x="0" y="18" width="36" height="6" fill="#CE1126" />
          <circle cx="18" cy="12" r="4.8" fill="#FFFFFF" />
        </>
      );

    case 'vietnam':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#DA251D" />
          <polygon points={starPath(18, 12.2, 7.2, 2.75)} fill="#FFFF00" />
        </>
      );

    case 'thailand':
      return (
        <>
          <rect x="0" y="0" width="36" height="4" fill="#A51931" />
          <rect x="0" y="4" width="36" height="4" fill="#FFFFFF" />
          <rect x="0" y="8" width="36" height="8" fill="#2D2A4A" />
          <rect x="0" y="16" width="36" height="4" fill="#FFFFFF" />
          <rect x="0" y="20" width="36" height="4" fill="#A51931" />
        </>
      );

    case 'cambodia':
      return (
        <>
          <rect x="0" y="0" width="36" height="6" fill="#032EA1" />
          <rect x="0" y="6" width="36" height="12" fill="#E00025" />
          <rect x="0" y="18" width="36" height="6" fill="#032EA1" />
          {/* Angkor Wat white silhouette */}
          <path
            d="M11.6,16.2 L11.6,14.2 L13.0,14.2 L13.0,12.2 L14.4,10.6 L15.8,12.2 L15.8,13.0 L16.8,11.6 L18,8.4 L19.2,11.6 L20.2,13.0 L20.2,12.2 L21.6,10.6 L23.0,12.2 L23.0,14.2 L24.4,14.2 L24.4,16.2 Z"
            fill="#FFFFFF"
          />
        </>
      );

    case 'malaysia':
      return (
        <>
          {Array.from({ length: 14 }).map((_, i) => (
            <rect
              key={i}
              x="0"
              y={(24 / 14) * i}
              width="36"
              height={24 / 14 + 0.25}
              fill={i % 2 === 0 ? '#CC0001' : '#FFFFFF'}
            />
          ))}
          <rect x="0" y="0" width="18" height={24 * (8 / 14)} fill="#010066" />
          <circle cx="6.6" cy="6.85" r="4.1" fill="#FFCC00" />
          <circle cx="7.9" cy="6.85" r="3.45" fill="#010066" />
          <polygon points={starPath(11.4, 6.85, 3.0, 1.35, 14, -90)} fill="#FFCC00" />
        </>
      );

    case 'brunei':
      return (
        <>
          <rect x="0" y="0" width="36" height="24" fill="#F7E017" />
          <polygon points="0,3.2 36,15.6 36,19.4 0,7.0" fill="#FFFFFF" />
          <polygon points="0,7.0 36,19.4 36,23.2 0,10.8" fill="#000000" />
          {/* Red royal crest */}
          <path
            d="M14.2,12.8 C14.2,15.8 21.8,15.8 21.8,12.8 C20.4,14.4 15.6,14.4 14.2,12.8 Z"
            fill="#CF1126"
          />
          <rect x="17.3" y="8.2" width="1.4" height="6.0" fill="#CF1126" />
          <line x1="15.0" y1="8.5" x2="21.0" y2="8.5" stroke="#CF1126" strokeWidth="1.0" />
          <path d="M12.2,11.6 L14.4,12.6 M23.8,11.6 L21.6,12.6" stroke="#CF1126" strokeWidth="1.1" />
        </>
      );

    case 'philippines':
      return (
        <>
          <rect x="0" y="0" width="36" height="12" fill="#0038A8" />
          <rect x="0" y="12" width="36" height="12" fill="#CE1126" />
          <polygon points="0,0 17.5,12 0,24" fill="#FFFFFF" />
          <polygon points={starPath(6.0, 12, 3.6, 1.85, 8, -90)} fill="#FCD116" />
          <circle cx="6.0" cy="12" r="1.8" fill="#FCD116" />
          <polygon points={starPath(2.0, 3.8, 1.15, 0.48)} fill="#FCD116" />
          <polygon points={starPath(2.0, 20.2, 1.15, 0.48)} fill="#FCD116" />
          <polygon points={starPath(13.6, 12, 1.15, 0.48)} fill="#FCD116" />
        </>
      );

    case 'indonesia':
      return (
        <>
          <rect x="0" y="0" width="36" height="12" fill="#CE1126" />
          <rect x="0" y="12" width="36" height="12" fill="#FFFFFF" />
        </>
      );

    default:
      return null;
  }
}

export const NationFlag: React.FC<NationFlagProps> = ({
  factionId,
  size = 'sm',
  className = '',
}) => {
  const def = getFactionDef(factionId);
  const { w, h } = SIZE_MAP[size];
  const accurate = renderAccurateFlag(factionId);

  if (accurate) {
    const isNepal = factionId === 'nepal';
    return (
      <svg
        width={w}
        height={h}
        viewBox="0 0 36 24"
        className={`shrink-0 ${
          isNepal ? '' : 'rounded-[3px] border border-slate-300/90 shadow-xs'
        } ${className}`}
        aria-label={`${def.name} flag`}
      >
        {accurate}
      </svg>
    );
  }

  const style = def.flagStyle ?? {
    layout: 'solid',
    bands: [def.color],
    emblem: 'none',
  };
  const bands = style.bands.length > 0 ? style.bands : [def.color];

  return (
    <svg
      width={w}
      height={h}
      viewBox="0 0 36 24"
      className={`shrink-0 rounded-[3px] border border-slate-300/90 shadow-xs ${className}`}
      aria-label={`${def.name} flag`}
    >
      {style.layout === 'horizontal' &&
        bands.map((col, idx) => (
          <rect
            key={idx}
            x={0}
            y={(24 / bands.length) * idx}
            width={36}
            height={24 / bands.length + 0.3}
            fill={col}
          />
        ))}
      {style.layout === 'vertical' &&
        bands.map((col, idx) => (
          <rect
            key={idx}
            x={(36 / bands.length) * idx}
            y={0}
            width={36 / bands.length + 0.3}
            height={24}
            fill={col}
          />
        ))}
      {style.layout === 'solid' && <rect x={0} y={0} width={36} height={24} fill={bands[0]} />}
    </svg>
  );
};
