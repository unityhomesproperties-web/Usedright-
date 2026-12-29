import React from 'react';

export type SculptedIconKind =
  | 'truck'
  | 'calendarClock'
  | 'layers'
  | 'package'
  | 'globe'
  | 'clock'
  | 'shieldCheck'
  | 'checkCircle'
  | 'scale'
  | 'mapPin'
  | 'zap';

export type SculptedIconSize = 'xs' | 'sm' | 'md' | 'lg';
export type SculptedIconTone = 'brand' | 'dark' | 'emerald' | 'amber' | 'soft';

interface SculptedIconBadgeProps {
  kind: SculptedIconKind;
  size?: SculptedIconSize;
  tone?: SculptedIconTone;
  className?: string;
  label?: string;
}

const SIZE_CLASSES: Record<SculptedIconSize, string> = {
  xs: 'w-4 h-4 rounded-[5px]',
  sm: 'w-5 h-5 rounded-[6px]',
  md: 'w-7 h-7 rounded-[9px]',
  lg: 'w-9 h-9 rounded-[11px]',
};

const ICON_SCALE: Record<SculptedIconSize, string> = {
  xs: 'w-2.5 h-2.5',
  sm: 'w-3 h-3',
  md: 'w-4 h-4',
  lg: 'w-5 h-5',
};

const TONE_CONTAINER: Record<SculptedIconTone, string> = {
  brand:
    'bg-gradient-to-b from-[#C7B0FF] via-[#A981FF] to-[#7D4EF0] text-white shadow-[0_2px_6px_-1px_rgba(125,78,240,0.42),inset_0_1px_0.5px_rgba(255,255,255,0.58),inset_0_-1.5px_2px_rgba(48,16,47,0.22)] ring-1 ring-[#7D4EF0]/25',
  soft:
    'bg-gradient-to-b from-[#FFFFFF] via-[#F2ECFF] to-[#DFD0FE] text-[#4C2DA1] shadow-[0_2px_5px_-1px_rgba(36,33,43,0.14),inset_0_1px_0.5px_rgba(255,255,255,0.95),inset_0_-1.5px_2px_rgba(169,129,255,0.28)] ring-1 ring-[#D0BCFC]/90',
  dark:
    'bg-gradient-to-b from-[#433E50] via-[#2D2936] to-[#1A1720] text-[#E6DAFF] shadow-[0_2px_6px_-1px_rgba(26,23,32,0.45),inset_0_1px_0.5px_rgba(255,255,255,0.22),inset_0_-1.5px_2px_rgba(0,0,0,0.4)] ring-1 ring-[#24212B]/40',
  emerald:
    'bg-gradient-to-b from-[#4ADE80] via-[#10B981] to-[#047857] text-white shadow-[0_2px_6px_-1px_rgba(4,120,87,0.38),inset_0_1px_0.5px_rgba(255,255,255,0.5),inset_0_-1.5px_2px_rgba(6,78,59,0.28)] ring-1 ring-[#059669]/30',
  amber:
    'bg-gradient-to-b from-[#FCD34D] via-[#F59E0B] to-[#B45309] text-white shadow-[0_2px_6px_-1px_rgba(180,83,9,0.35),inset_0_1px_0.5px_rgba(255,255,255,0.55),inset_0_-1.5px_2px_rgba(120,53,15,0.28)] ring-1 ring-[#D97706]/30',
};

function renderGlyph(kind: SculptedIconKind, glyphClass: string) {
  switch (kind) {
    case 'truck':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <path
            d="M2.5 6.5A2 2 0 0 1 4.5 4.5h9a2 2 0 0 1 2 2v9.5h-13V6.5Z"
            fill="currentColor"
            fillOpacity="0.95"
          />
          <path
            d="M15.5 9h3.1a2 2 0 0 1 1.66.89l1.4 2.1c.22.33.34.72.34 1.11V16h-6.5V9Z"
            fill="currentColor"
            fillOpacity="0.78"
          />
          <path d="M17.2 10.6h1.65l1.05 1.75h-2.7V10.6Z" fill="#24212B" fillOpacity="0.32" />
          <circle cx="7.2" cy="17.2" r="2.6" fill="#24212B" fillOpacity="0.9" />
          <circle cx="7.2" cy="17.2" r="1.15" fill="#FFFFFF" fillOpacity="0.95" />
          <circle cx="17.8" cy="17.2" r="2.6" fill="#24212B" fillOpacity="0.9" />
          <circle cx="17.8" cy="17.2" r="1.15" fill="#FFFFFF" fillOpacity="0.95" />
          <path d="M4.5 6.2h9" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case 'calendarClock':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <rect x="3" y="4.5" width="15" height="14" rx="2.5" fill="currentColor" fillOpacity="0.9" />
          <rect x="3" y="4.5" width="15" height="4.2" rx="2" fill="#24212B" fillOpacity="0.24" />
          <path d="M7.5 2.5v3M13.5 2.5v3" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="16.8" cy="16.5" r="5" fill="#24212B" fillOpacity="0.92" />
          <circle cx="16.8" cy="16.5" r="3.8" fill="#FFFFFF" fillOpacity="0.95" />
          <path d="M16.8 14.3v2.3l1.6 1" stroke="#4C2DA1" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'layers':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <path
            d="M12 3.2 21 8l-9 4.8L3 8l9-4.8Z"
            fill="currentColor"
            fillOpacity="0.98"
          />
          <path
            d="M3 12.2 12 17l9-4.8"
            stroke="currentColor"
            strokeOpacity="0.78"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M3 16.4 12 21.2l9-4.8"
            stroke="currentColor"
            strokeOpacity="0.54"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M7.5 7.4 12 5l4.5 2.4" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case 'package':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <path d="M12 2.6 20.5 7.3 12 12 3.5 7.3 12 2.6Z" fill="currentColor" fillOpacity="0.98" />
          <path d="M3.5 7.3 12 12v9.4l-8.5-4.7V7.3Z" fill="currentColor" fillOpacity="0.76" />
          <path d="M20.5 7.3 12 12v9.4l8.5-4.7V7.3Z" fill="currentColor" fillOpacity="0.58" />
          <path d="m7.7 5 8.5 4.7" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M12 12v9.4" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.3" />
        </svg>
      );
    case 'globe':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.26" />
          <circle cx="12" cy="12" r="8.6" stroke="currentColor" strokeWidth="1.9" />
          <ellipse cx="12" cy="12" rx="4" ry="8.6" stroke="currentColor" strokeWidth="1.7" fill="currentColor" fillOpacity="0.16" />
          <path d="M3.8 9.2h16.4M3.8 14.8h16.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M7.5 6.8a7 7 0 0 1 5.5-2" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case 'clock':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.25" />
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="2.1" />
          <path d="M12 7.2v5l3.6 2.1" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'shieldCheck':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <path
            d="M12 2.4 20 5.8v6.1c0 4.8-3.3 8.3-8 9.7-4.7-1.4-8-4.9-8-9.7V5.8L12 2.4Z"
            fill="currentColor"
            fillOpacity="0.96"
          />
          <path
            d="M12 3.8 18.6 6.6v5.2c0 4-2.6 6.9-6.6 8.2V3.8Z"
            fill="#FFFFFF"
            fillOpacity="0.16"
          />
          <path
            d="m8.3 12.1 2.4 2.4 5-5"
            stroke="#FFFFFF"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'checkCircle':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9.2" fill="currentColor" fillOpacity="0.95" />
          <path
            d="M6.8 6.8a7.4 7.4 0 0 1 8.5-1.3"
            stroke="#FFFFFF"
            strokeOpacity="0.35"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path
            d="m8.2 12.2 2.6 2.6 5.2-5.4"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'scale':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <path d="M12 4.2v15.6M7.5 19.8h9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M5 7.4h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M5.5 7.6 3.2 13a2.8 2.8 0 0 0 4.6 0L5.5 7.6Z" fill="currentColor" fillOpacity="0.88" />
          <path d="M18.5 7.6 16.2 13a2.8 2.8 0 0 0 4.6 0l-2.3-5.4Z" fill="currentColor" fillOpacity="0.68" />
          <circle cx="12" cy="4.8" r="1.8" fill="currentColor" />
        </svg>
      );
    case 'mapPin':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <path
            d="M12 2.3a7.2 7.2 0 0 0-7.2 7.2c0 5.2 7.2 12.2 7.2 12.2s7.2-7 7.2-12.2A7.2 7.2 0 0 0 12 2.3Z"
            fill="currentColor"
            fillOpacity="0.95"
          />
          <circle cx="12" cy="9.5" r="3.1" fill="#FFFFFF" fillOpacity="0.96" />
          <circle cx="12" cy="9.5" r="1.3" fill="#4C2DA1" fillOpacity="0.55" />
          <path d="M8.2 5.4a5.2 5.2 0 0 1 5.6-1.4" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case 'zap':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={glyphClass} aria-hidden="true">
          <path
            d="M13.5 2.3 5 13.2h6.3L10.4 21.7 19 10.6h-6.3l.8-8.3Z"
            fill="currentColor"
            fillOpacity="0.96"
          />
          <path
            d="M13.5 2.3 12.7 10.6H19L10.4 21.7"
            fill="#FFFFFF"
            fillOpacity="0.14"
          />
        </svg>
      );
  }
}

export const SculptedIconBadge: React.FC<SculptedIconBadgeProps> = ({
  kind,
  size = 'sm',
  tone = 'brand',
  className = '',
  label,
}) => {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`inline-flex items-center justify-center shrink-0 select-none ${SIZE_CLASSES[size]} ${TONE_CONTAINER[tone]} ${className}`}
    >
      {renderGlyph(kind, ICON_SCALE[size])}
    </span>
  );
};

export default SculptedIconBadge;
