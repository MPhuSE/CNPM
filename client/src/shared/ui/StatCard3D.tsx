import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../utils/cn';
import { SquircleIcon3D, SquircleTone } from './SquircleIcon3D';

export interface StatCard3DProps {
  title: string;
  value: number | string;
  subtitle?: string;
  icon: React.ReactNode;
  tone?: SquircleTone;
  active?: boolean;
  onClick?: () => void;
  actionHint?: React.ReactNode;
  className?: string;
}

export const StatCard3D: React.FC<StatCard3DProps> = ({
  title,
  value,
  subtitle,
  icon,
  tone = 'indigo',
  active = false,
  onClick,
  actionHint,
  className,
}) => {
  const interactive = Boolean(onClick);
  const Component = interactive ? motion.button : motion.div;

  return (
    <Component
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      whileHover={interactive ? { y: -3 } : { y: -2 }}
      whileTap={interactive ? { y: 0, scale: 0.99 } : undefined}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        'w-full text-left rounded-2xl p-4 sm:p-5 surface-3d transition-colors relative overflow-hidden',
        interactive &&
          'cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
        active &&
          'ring-2 ring-indigo-500/80 border-indigo-400/70 dark:ring-indigo-400/70',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
            {title}
          </p>
          <h3 className="mt-2 font-heading text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
            {value}
          </h3>
          {subtitle && (
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
              {subtitle}
            </p>
          )}
        </div>
        <SquircleIcon3D icon={icon} tone={tone} size="lg" />
      </div>
      {actionHint && (
        <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between text-xs font-medium text-indigo-600 dark:text-indigo-400">
          {actionHint}
        </div>
      )}
    </Component>
  );
};
