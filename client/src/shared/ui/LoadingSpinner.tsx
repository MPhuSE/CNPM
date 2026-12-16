import React from 'react';
import { cn } from '../utils/cn';

export interface LoadingSpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  label?: string;
}

export const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  size = 'md',
  className,
  label = 'Đang tải...',
}) => {
  const sizes = {
    sm: 'w-5 h-5 border-2',
    md: 'w-9 h-9 border-[3px]',
    lg: 'w-12 h-12 border-4',
  };

  return (
    <div className={cn('flex flex-col items-center justify-center p-6 gap-3', className)}>
      <div className="relative flex items-center justify-center">
        <div
          className={cn(
            'rounded-full border-indigo-200/80 border-t-indigo-600 dark:border-indigo-900 dark:border-t-indigo-400 animate-spin shadow-[0_4px_14px_rgba(79,70,229,0.2)]',
            sizes[size]
          )}
        />
      </div>
      {label && (
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</span>
      )}
    </div>
  );
};
