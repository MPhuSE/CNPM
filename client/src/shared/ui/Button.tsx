import React from 'react';
import { cn } from '../utils/cn';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', isLoading, disabled, children, ...props }, ref) => {
    const base =
      'inline-flex items-center justify-center font-semibold transition-all duration-150 rounded-xl select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 active:translate-y-[1px] disabled:opacity-50 disabled:pointer-events-none disabled:active:translate-y-0';

    const variants = {
      primary:
        'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white border border-indigo-600/80 shadow-btn-3d-primary hover:from-indigo-500 hover:to-indigo-700 hover:brightness-105 active:shadow-sm focus-visible:ring-indigo-500 dark:from-indigo-500 dark:to-indigo-600 dark:border-indigo-400/30',
      secondary:
        'bg-gradient-to-b from-slate-50 to-slate-100 text-slate-700 border border-slate-200/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(15,23,42,0.06)] hover:from-slate-100 hover:to-slate-200/90 focus-visible:ring-slate-400 dark:from-slate-800 dark:to-slate-800/90 dark:text-slate-200 dark:border-slate-700 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_2px_4px_rgba(0,0,0,0.3)] dark:hover:from-slate-700 dark:hover:to-slate-800',
      danger:
        'bg-gradient-to-b from-rose-500 to-rose-600 text-white border border-rose-600/80 shadow-btn-3d-danger hover:from-rose-500 hover:to-rose-700 active:shadow-sm focus-visible:ring-rose-500 dark:border-rose-400/30',
      outline:
        'bg-white/95 text-slate-700 border border-slate-300/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(15,23,42,0.05)] hover:bg-slate-50 hover:border-slate-400/80 focus-visible:ring-indigo-500 dark:bg-slate-900/80 dark:text-slate-200 dark:border-slate-700 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] dark:hover:bg-slate-800 dark:hover:border-slate-600',
      ghost:
        'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 focus-visible:ring-slate-300 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white',
    };

    const sizes = {
      sm: 'px-3 py-1.5 text-xs',
      md: 'px-4 py-2 text-sm',
      lg: 'px-5 py-2.5 text-base',
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(base, variants[variant], sizes[size], className)}
        {...props}
      >
        {isLoading && (
          <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-current" fill="none" viewBox="0 0 24 24" aria-hidden="true">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
        )}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';
