import React from 'react';
import { cn } from '../utils/cn';

export const Table: React.FC<React.TableHTMLAttributes<HTMLTableElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <div className="w-full overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-700/70">
      <table
        className={cn(
          'w-full divide-y divide-slate-200/80 dark:divide-slate-700/70 text-sm text-left',
          className
        )}
        {...props}
      >
        {children}
      </table>
    </div>
  );
};

export const TableHead: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <thead
      className={cn(
        'bg-slate-50/95 text-xs font-semibold text-slate-500 uppercase tracking-wider dark:bg-slate-800/80 dark:text-slate-400',
        className
      )}
      {...props}
    >
      {children}
    </thead>
  );
};

export const TableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <tbody
      className={cn(
        'bg-white/95 divide-y divide-slate-200/70 dark:bg-slate-900/70 dark:divide-slate-800',
        className
      )}
      {...props}
    >
      {children}
    </tbody>
  );
};

export const TableRow: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <tr
      className={cn(
        'hover:bg-indigo-50/45 dark:hover:bg-indigo-950/30 transition-colors',
        className
      )}
      {...props}
    >
      {children}
    </tr>
  );
};

export const TableCell: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <td
      className={cn('px-4 py-3 text-slate-700 dark:text-slate-200 text-sm align-middle', className)}
      {...props}
    >
      {children}
    </td>
  );
};

export const TableHeaderCell: React.FC<React.ThHTMLAttributes<HTMLTableCellElement>> = ({
  className,
  children,
  ...props
}) => {
  return (
    <th
      className={cn(
        'px-4 py-3 font-semibold text-slate-600 dark:text-slate-300 text-xs uppercase tracking-wider',
        className
      )}
      {...props}
    >
      {children}
    </th>
  );
};
