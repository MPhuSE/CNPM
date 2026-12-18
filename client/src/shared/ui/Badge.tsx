import React from 'react';
import { cn } from '../utils/cn';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  color?: 'gray' | 'blue' | 'emerald' | 'amber' | 'orange' | 'rose' | 'indigo' | 'violet' | 'cyan' | 'slate';
  size?: 'sm' | 'md';
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  className,
  color = 'gray',
  size = 'md',
  dot = false,
  children,
  ...props
}) => {
  const colors = {
    gray: 'bg-gray-100/90 text-gray-700 border-gray-200/90 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    blue: 'bg-blue-50/95 text-blue-700 border-blue-200/90 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70',
    emerald: 'bg-emerald-50/95 text-emerald-700 border-emerald-200/90 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
    amber: 'bg-amber-50/95 text-amber-700 border-amber-200/90 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
    orange: 'bg-orange-50/95 text-orange-700 border-orange-200/90 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800/70',
    rose: 'bg-rose-50/95 text-rose-700 border-rose-200/90 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70',
    indigo: 'bg-indigo-50/95 text-indigo-700 border-indigo-200/90 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70',
    violet: 'bg-violet-50/95 text-violet-700 border-violet-200/90 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800/70',
    cyan: 'bg-cyan-50/95 text-cyan-700 border-cyan-200/90 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800/70',
    slate: 'bg-slate-100/90 text-slate-700 border-slate-200/90 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  };

  const dotColors = {
    gray: 'bg-gray-500 dark:bg-slate-400',
    blue: 'bg-blue-500 dark:bg-blue-400',
    emerald: 'bg-emerald-500 dark:bg-emerald-400',
    amber: 'bg-amber-500 dark:bg-amber-400',
    orange: 'bg-orange-500 dark:bg-orange-400',
    rose: 'bg-rose-500 dark:bg-rose-400',
    indigo: 'bg-indigo-500 dark:bg-indigo-400',
    violet: 'bg-violet-500 dark:bg-violet-400',
    cyan: 'bg-cyan-500 dark:bg-cyan-400',
    slate: 'bg-slate-500 dark:bg-slate-400',
  };

  const sizes = {
    sm: 'px-2 py-0.5 text-xs',
    md: 'px-2.5 py-1 text-xs font-medium',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border font-medium whitespace-nowrap select-none shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
        colors[color],
        sizes[size],
        className
      )}
      {...props}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotColors[color])} aria-hidden="true" />}
      {children}
    </span>
  );
};
