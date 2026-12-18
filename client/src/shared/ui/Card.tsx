import React from 'react';
import { cn } from '../utils/cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  noPadding?: boolean;
  interactive?: boolean;
}

export const Card: React.FC<CardProps> = ({
  className,
  title,
  subtitle,
  action,
  icon,
  noPadding = false,
  interactive = false,
  children,
  ...props
}) => {
  return (
    <div
      className={cn(
        'rounded-2xl overflow-hidden',
        interactive ? 'surface-3d-interactive' : 'surface-3d',
        className
      )}
      {...props}
    >
      {(title || action || icon) && (
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200/70 dark:border-slate-700/60 bg-white/50 dark:bg-slate-900/30 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {icon && <div className="shrink-0">{icon}</div>}
            <div className="min-w-0">
              {title && (
                <h3 className="font-heading text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
              )}
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={cn('flex-1 flex flex-col', noPadding ? '' : 'p-4 sm:p-6')}>{children}</div>
    </div>
  );
};
