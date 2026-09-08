/* eslint-disable react-refresh/only-export-components */
/**
 * ClientDetailHelpers — 이용자 상세 패널에서 사용하는 헬퍼 컴포넌트들
 * ClientManager에서 분리
 */
import type { ClientDetail } from '../../types/client';

/** 섹션 래퍼 */
export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      {(title || action) && (
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">{title}</p>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

/** 읽기 전용 정보 행 */
export function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-surface-500 mb-0.5">{label}</p>
      <div className="text-sm text-surface-900 dark:text-surface-100">{value}</div>
    </div>
  );
}

/** 편집 모드 필드 래퍼 */
export function EditField({
  label,
  children,
  colSpan,
  required,
}: {
  label: string;
  children: React.ReactNode;
  colSpan?: boolean;
  /** 필수 표시(*). 별표는 label 텍스트 밖에 둔다 — 안에 넣으면 접근 이름이 "생년월일 *"이 된다. */
  required?: boolean;
}) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-1">
        {label}
        {required && (
          <span aria-hidden="true" title="필수 항목" className="text-danger-500"> *</span>
        )}
      </p>
      {children}
    </div>
  );
}

/** ISO 날짜 문자열을 한국어 포맷으로 변환 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
}

/** 상태 변경 이력 표시 */
export function StatusHistory({ detail }: { detail: ClientDetail }) {
  const changes = detail.statusChanges ?? [];
  if (changes.length === 0) return null;

  return (
    <div className="mt-3 pt-3 border-t border-surface-200 dark:border-surface-700">
      <p className="text-xs font-medium text-surface-500 mb-1.5">상태 변경 이력</p>
      <ul className="text-xs space-y-1.5">
        {changes.map((c) => {
          const isClose = c.action === 'close';
          return (
            <li key={c.id} className="flex gap-2">
              <span className={`shrink-0 ${isClose ? 'text-surface-400' : 'text-green-500'}`}>●</span>
              <div className="flex-1">
                <span className="text-surface-700 dark:text-surface-300 font-medium">
                  {isClose ? '종결' : '재활성화'}
                </span>
                {c.user && (
                  <span className="text-surface-600 dark:text-surface-400"> · {c.user.name}</span>
                )}
                <span className="text-surface-500"> · {formatDateTime(c.createdAt)}</span>
                {isClose && c.reason && (
                  <p className="text-surface-500 mt-0.5">사유: {c.reason}</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
