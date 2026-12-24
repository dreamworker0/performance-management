import { useState } from 'react';
import { dateInFiscalYear } from '../../lib/dateUtils';
import { datePasteHandler } from '../../lib/datePaste';
import type { CategoryNode } from '../../types/category';
import type { RecordType } from '../../types/performance';
import { RECORD_TYPE_LABEL, RECORD_TYPE_DESC } from '../../types/performance';
import {
  Section,
  EditField,
  IndividualForm,
  AttendanceForm,
  AggregateForm,
  PartnerForm,
  StaffForm,
} from './RecordEntryForms';

// 실적 입력 모달 내 유형 선택용 (RecordType만)
const TYPES: RecordType[] = ['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF'];

// ── 입력 패널 (모달 내부) ────────────────────────────────────────
export function RecordEntryPanel({
  category,
  onSaved,
}: {
  category: CategoryNode;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [date, setDate] = useState(() => dateInFiscalYear(category.fiscalYear));
  const [session, setSession] = useState(1);
  const [recordType, setRecordType] = useState<RecordType>('INDIVIDUAL');

  return (
    <div className="p-4 space-y-5">
      {/* 사업 헤더 */}
      <div className="flex flex-col items-center text-center">
        <div className="w-16 h-16 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-2xl">
          📋
        </div>
        <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
          {category.name}
        </p>
        <p className="text-xs text-surface-500 mt-0.5 break-all">{category.path}</p>
      </div>

      {/* 입력 옵션 */}
      <Section title="입력 옵션">
        <div className="grid grid-cols-2 gap-3">
          <EditField label="날짜">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              onPaste={datePasteHandler(setDate)}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
          <EditField label="회차">
            <input
              type="number"
              min={1}
              value={session}
              onChange={(e) => setSession(Math.max(1, Number(e.target.value)))}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      {/* 실적 유형 */}
      <Section title="실적 유형">
        <div className="grid grid-cols-2 gap-2">
          {TYPES.map((t) => {
            const active = recordType === t;
            return (
              <button
                key={t}
                onClick={() => setRecordType(t)}
                className={`p-2 text-xs rounded border text-left ${
                  active
                    ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300'
                    : 'border-surface-300 dark:border-surface-600 hover:border-primary-300 text-surface-700 dark:text-surface-300'
                }`}
              >
                <div className="font-semibold">{RECORD_TYPE_LABEL[t]}</div>
                <div className="text-[10px] text-surface-500 mt-0.5 leading-tight">
                  {RECORD_TYPE_DESC[t]}
                </div>
              </button>
            );
          })}
        </div>
      </Section>

      {/* 입력 폼 */}
      <Section title={`${RECORD_TYPE_LABEL[recordType]} 입력`}>
        {recordType === 'INDIVIDUAL' && (
          <IndividualForm categoryId={category.id} categoryIsPaid={category.isPaid} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'ATTENDANCE' && (
          <AttendanceForm categoryId={category.id} categoryIsPaid={category.isPaid} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'AGGREGATE' && (
          <AggregateForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'PARTNER' && (
          <PartnerForm categoryId={category.id} categoryIsPaid={category.isPaid} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'STAFF' && (
          <StaffForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
      </Section>
    </div>
  );
}
