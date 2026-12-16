import React from 'react';
import { cn } from '../utils/cn';

export type SquircleTone =
  | 'indigo'
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'cyan'
  | 'violet'
  | 'slate';

export interface SquircleIcon3DProps {
  icon: React.ReactNode;
  tone?: SquircleTone;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const TONES: Record<SquircleTone, string> = {
  indigo:
    'from-indigo-500 via-indigo-600 to-indigo-700 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_8px_18px_-6px_rgba(79,70,229,0.55)] ring-indigo-400/30',
  blue:
    'from-sky-500 via-blue-600 to-blue-700 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_8px_18px_-6px_rgba(37,99,235,0.55)] ring-sky-400/30',
  emerald:
    'from-emerald-400 via-emerald-500 to-teal-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_8px_18px_-6px_rgba(16,185,129,0.5)] ring-emerald-300/35',
  amber:
    'from-amber-400 via-amber-500 to-orange-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_8px_18px_-6px_rgba(245,158,11,0.5)] ring-amber-300/40',
  rose:
    'from-rose-500 via-rose-600 to-red-700 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_8px_18px_-6px_rgba(225,29,72,0.5)] ring-rose-400/30',
  cyan:
    'from-cyan-400 via-cyan-500 to-sky-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_8px_18px_-6px_rgba(6,182,212,0.5)] ring-cyan-300/35',
  violet:
    'from-violet-500 via-purple-600 to-indigo-700 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_8px_18px_-6px_rgba(139,92,246,0.5)] ring-violet-400/30',
  slate:
    'from-slate-600 via-slate-700 to-slate-800 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_18px_-6px_rgba(15,23,42,0.45)] ring-slate-400/25',
};

const SIZES = {
  sm: 'w-8 h-8 rounded-[10px]',
  md: 'w-10 h-10 rounded-[13px]',
  lg: 'w-12 h-12 rounded-[15px]',
  xl: 'w-14 h-14 rounded-[18px]',
};

export const SquircleIcon3D: React.FC<SquircleIcon3DProps> = ({
  icon,
  tone = 'indigo',
  size = 'md',
  className,
}) => {
  return (
    <div
      className={cn(
        'relative inline-flex items-center justify-center bg-gradient-to-br ring-1 shrink-0 select-none overflow-hidden',
        TONES[tone],
        SIZES[size],
        className
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-1 top-0.5 h-1/3 rounded-full bg-gradient-to-b from-white/35 to-transparent"
      />
      <span className="relative z-10 flex items-center justify-center">{icon}</span>
    </div>
  );
};
