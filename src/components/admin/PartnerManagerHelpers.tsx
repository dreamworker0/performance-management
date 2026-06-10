import React from 'react';

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2 border-b border-surface-100 dark:border-surface-800 pb-1">{title}</p>
      {children}
    </div>
  );
}

export function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-surface-500 mb-0.5">{label}</p>
      <div className="text-sm font-medium text-surface-900 dark:text-surface-100">{value}</div>
    </div>
  );
}

export function EditField({ label, children, colSpan }: { label: string; children: React.ReactNode; colSpan?: boolean }) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-1">{label}</p>
      {children}
    </div>
  );
}
