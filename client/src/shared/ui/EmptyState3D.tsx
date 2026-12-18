import React from 'react';
import { cn } from '../utils/cn';

export type EmptyStateVariant = 'documents' | 'inbox' | 'workflow' | 'search';

export interface EmptyState3DProps {
  variant?: EmptyStateVariant;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

const IsometricIllustration: React.FC<{ variant: EmptyStateVariant }> = ({ variant }) => {
  const accent =
    variant === 'inbox'
      ? '#10b981'
      : variant === 'workflow'
      ? '#0ea5e9'
      : variant === 'search'
      ? '#f59e0b'
      : '#6366f1';

  return (
    <svg
      viewBox="0 0 160 120"
      className="w-36 h-28 mx-auto select-none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`iso-top-${variant}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#e2e8f0" stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id={`iso-accent-${variant}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity="0.9" />
          <stop offset="100%" stopColor={accent} stopOpacity="0.55" />
        </linearGradient>
      </defs>

      {/* Soft ground shadow */}
      <ellipse cx="80" cy="100" rx="52" ry="12" fill="currentColor" className="text-slate-300/50 dark:text-slate-800/80" />

      {/* Isometric base platform */}
      <path d="M80 42 L128 66 L80 90 L32 66 Z" fill={`url(#iso-top-${variant})`} stroke="#cbd5e1" strokeWidth="1.2" />
      <path d="M32 66 L80 90 L80 98 L32 74 Z" fill="#cbd5e1" opacity="0.7" />
      <path d="M128 66 L80 90 L80 98 L128 74 Z" fill="#94a3b8" opacity="0.65" />

      {/* Floating 3D accent prism */}
      <g transform="translate(0, -10)">
        <path d="M80 24 L106 37 L80 50 L54 37 Z" fill={`url(#iso-accent-${variant})`} />
        <path d="M54 37 L80 50 L80 68 L54 55 Z" fill={accent} opacity="0.75" />
        <path d="M106 37 L80 50 L80 68 L106 55 Z" fill={accent} opacity="0.55" />
      </g>

      {/* Orbiting subtle particles */}
      <circle cx="34" cy="36" r="4" fill={accent} opacity="0.35" />
      <circle cx="128" cy="34" r="3" fill={accent} opacity="0.45" />
      <circle cx="136" cy="52" r="2" fill={accent} opacity="0.3" />
    </svg>
  );
};

export const EmptyState3D: React.FC<EmptyState3DProps> = ({
  variant = 'documents',
  title,
  description,
  action,
  className,
}) => {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center py-10 px-4 rounded-2xl border border-dashed border-slate-300/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/40',
        className
      )}
    >
      <IsometricIllustration variant={variant} />
      <h3 className="mt-2 font-heading text-base font-semibold text-slate-900 dark:text-slate-100">
        {title}
      </h3>
      {description && (
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};
