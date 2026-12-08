import React from 'react';
import { cn } from '../utils/cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  noPadding?: boolean;
}

export const Card: React.FC<CardProps> = ({
  className,
  title,
  subtitle,
  action,
  noPadding = false,
  children,
  ...props
}) => {
  return (
    <div
      className={cn('bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden', className)}
      {...props}
    >
      {(title || action) && (
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            {title && <h3 className="text-sm sm:text-base font-semibold text-gray-900">{title}</h3>}
            {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={noPadding ? '' : 'p-4 sm:p-6'}>{children}</div>
    </div>
  );
};
