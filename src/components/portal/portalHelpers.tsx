import React from 'react';
import { DAYS_OF_WEEK } from '../../types';

export function getDayOrderIndex(day: string): number {
  const idx = (DAYS_OF_WEEK as readonly string[]).indexOf(day);
  return idx >= 0 ? idx : 99;
}

export function renderHonorTierEmblem(tier?: string) {
  if (tier === 'ماسي') {
    return (
      <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
        <polygon
          points="18,3 31,13 18,33 5,13"
          fill="#0D6E52"
          fillOpacity="0.14"
          stroke="#0D6E52"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M5 13H31M12 13L18 3L24 13M18 33L12 13M18 33L24 13" stroke="#0D6E52" strokeWidth="1.4" />
      </svg>
    );
  }
  if (tier === 'ذهبي') {
    return (
      <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
        <circle cx="18" cy="15" r="10" fill="#B8860B" fillOpacity="0.15" stroke="#B8860B" strokeWidth="2" />
        <path d="M13 24L10 33L18 29L26 33L23 24" fill="none" stroke="#B8860B" strokeWidth="1.8" strokeLinejoin="round" />
        <polygon points="18,9 19.8,13 24,13.5 20.9,16.3 21.7,20.5 18,18.4 14.3,20.5 15.1,16.3 12,13.5 16.2,13" fill="#B8860B" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
      <circle cx="18" cy="18" r="11" fill="#64748B" fillOpacity="0.12" stroke="#64748B" strokeWidth="1.8" />
      <polygon points="18,10 20.2,14.8 25.5,15.5 21.6,19 22.6,24.2 18,21.6 13.4,24.2 14.4,19 10.5,15.5 15.8,14.8" fill="#64748B" />
    </svg>
  );
}
