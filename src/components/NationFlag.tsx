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

export const NationFlag: React.FC<NationFlagProps> = ({
  factionId,
  size = 'sm',
  className = '',
}) => {
  const def = getFactionDef(factionId);
  const style = def.flagStyle ?? {
    layout: 'solid',
    bands: [def.color],
    emblem: 'none',
  };
  const { w, h } = SIZE_MAP[size];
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

      {style.emblem === 'bar-left' && (
        <rect x={0} y={0} width={9.5} height={24} fill={style.emblemColor ?? '#ffffff'} />
      )}

      {style.emblem === 'dot' && (
        <circle cx={18} cy={12} r={4.2} fill={style.emblemColor ?? '#1d4ed8'} />
      )}

      {style.emblem === 'diamond' && (
        <polygon
          points="18,6 24,12 18,18 12,12"
          fill={style.emblemColor ?? '#fbbf24'}
        />
      )}

      {style.emblem === 'crescent' && (
        <g fill={style.emblemColor ?? '#ffffff'}>
          <circle cx={19.5} cy={12} r={5} />
          <circle cx={21.2} cy={12} r={4} fill={bands[bands.length - 1]} />
        </g>
      )}
    </svg>
  );
};
