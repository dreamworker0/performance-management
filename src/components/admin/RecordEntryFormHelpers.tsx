/**
 * RecordEntryFormHelpers — RecordEntry 폼 공용 프레젠테이션 헬퍼.
 * 현재는 모두 컴포넌트 export라 react-refresh 비활성화 불필요.
 * non-component export(상수·유틸 등) 추가 시 react-refresh 비활성화 주석을 맨 위에 추가.
 */

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">
        {title}
      </p>
      {children}
    </div>
  );
}

export function EditField({
  label,
  children,
  colSpan,
}: {
  label: string;
  children: React.ReactNode;
  colSpan?: boolean;
}) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-1">{label}</p>
      {children}
    </div>
  );
}
