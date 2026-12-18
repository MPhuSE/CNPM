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
  indigo: 'from-blue-600 to-blue-700 text-white border-blue-800/40',
  blue: 'from-sky-600 to-sky-700 text-white border-sky-800/40',
  emerald: 'from-emerald-600 to-emerald-700 text-white border-emerald-800/40',
  amber: 'from-amber-500 to-amber-600 text-white border-amber-700/40',
  rose: 'from-rose-600 to-rose-700 text-white border-rose-800/40',
  cyan: 'from-teal-600 to-teal-700 text-white border-teal-800/40',
  violet: 'from-slate-600 to-slate-700 text-white border-slate-800/40',
  slate: 'from-zinc-700 to-zinc-800 text-zinc-200 border-zinc-900/60',
};

const SIZES = {
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-10 h-10 rounded-xl',
  lg: 'w-12 h-12 rounded-xl',
  xl: 'w-14 h-14 rounded-2xl',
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
        'inline-flex items-center justify-center bg-gradient-to-b border shrink-0 select-none',
        'shadow-[inset_0_1px_0_rgba(255,255,255,0.28),inset_0_-1px_1px_rgba(0,0,0,0.18),0_2px_5px_-1px_rgba(15,23,42,0.22)]',
        TONES[tone],
        SIZES[size],
        className
      )}
    >
      <span className="flex items-center justify-center drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)]">
        {icon}
      </span>
    </div>
  );
};
