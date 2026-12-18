import React from 'react';
import { AlertCircle, CheckCircle, Info, AlertTriangle } from 'lucide-react';
import { cn } from '../utils/cn';

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
}

export const Alert: React.FC<AlertProps> = ({
  className,
  variant = 'info',
  title,
  children,
  ...props
}) => {
  const variants = {
    info: {
      bg: 'bg-blue-50/95 border-blue-200/90 text-blue-900 dark:bg-blue-950/50 dark:border-blue-800/70 dark:text-blue-200',
      icon: <Info className="w-5 h-5 text-blue-500 dark:text-blue-400 shrink-0 mt-0.5" />,
    },
    success: {
      bg: 'bg-emerald-50/95 border-emerald-200/90 text-emerald-900 dark:bg-emerald-950/50 dark:border-emerald-800/70 dark:text-emerald-200',
      icon: <CheckCircle className="w-5 h-5 text-emerald-500 dark:text-emerald-400 shrink-0 mt-0.5" />,
    },
    warning: {
      bg: 'bg-amber-50/95 border-amber-200/90 text-amber-900 dark:bg-amber-950/50 dark:border-amber-800/70 dark:text-amber-200',
      icon: <AlertTriangle className="w-5 h-5 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />,
    },
    error: {
      bg: 'bg-rose-50/95 border-rose-200/90 text-rose-900 dark:bg-rose-950/50 dark:border-rose-800/70 dark:text-rose-200',
      icon: <AlertCircle className="w-5 h-5 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />,
    },
  };

  const item = variants[variant];

  return (
    <div
      role={variant === 'error' ? 'alert' : undefined}
      className={cn(
        'p-4 rounded-2xl border flex gap-3 text-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_4px_12px_-4px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]',
        item.bg,
        className
      )}
      {...props}
    >
      {item.icon}
      <div className="min-w-0 flex-1">
        {title && <h4 className="font-semibold mb-1">{title}</h4>}
        <div className="leading-relaxed">{children}</div>
      </div>
    </div>
  );
};
