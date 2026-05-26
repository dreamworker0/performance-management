import React from 'react';

interface EmptyDetailPanelProps {
  title?: string;
  description: string;
  type?: 'client' | 'employee' | 'partner' | 'category' | 'default';
}

export default function EmptyDetailPanel({ title, description, type = 'default' }: EmptyDetailPanelProps) {
  // type에 따라 알맞은 SVG 아이콘을 렌더링합니다.
  const renderIcon = () => {
    switch (type) {
      case 'client':
        // 이용자 아이콘 (User)
        return (
          <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
          </svg>
        );
      case 'employee':
        // 직원 아이콘 (Briefcase/Job)
        return (
          <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
          </svg>
        );
      case 'partner':
        // 단체/기관 아이콘 (Office Building)
        return (
          <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
          </svg>
        );
      case 'category':
        // 사업/세목/트리 폴더 아이콘
        return (
          <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
          </svg>
        );
      default:
        // 기본 정보/알림 아이콘
        return (
          <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        );
    }
  };

  return (
    <div className="border border-dashed border-surface-300 dark:border-surface-700 rounded-lg p-8 text-center min-h-[400px] flex flex-col items-center justify-center bg-transparent">
      <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
        {renderIcon()}
      </div>
      {title && (
        <p className="text-sm font-medium text-surface-700 dark:text-surface-300">
          {title}
        </p>
      )}
      <p className="text-xs text-surface-500 mt-1 whitespace-pre-line leading-relaxed">
        {description}
      </p>
    </div>
  );
}
