import { useState } from 'react';
import type { PerformanceRecord } from '../../types/performance';
import { RECORD_TYPE_LABEL } from '../../types/performance';
import { GENDER_LABEL, computeAge } from '../../types/client';

const TYPE_EMOJI: Record<string, string> = {
  INDIVIDUAL: '👤',
  ATTENDANCE: '✅',
  AGGREGATE: '📊',
  PARTNER: '🏢',
  STAFF: '👥',
};

const TYPE_BG: Record<string, string> = {
  INDIVIDUAL: 'bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300',
  ATTENDANCE: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300',
  AGGREGATE: 'bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300',
  PARTNER: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',
  STAFF: 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300',
};

export default function RecordDetailPanel({
  record,
  onClose,
  onDelete,
}: {
  record: PerformanceRecord;
  onClose: () => void;
  onDelete: (id: string) => void;
}) {
  const [showCategoryPath, setShowCategoryPath] = useState(false);
  const subjectName =
    record.client?.name ?? record.partner?.name ?? record.participant?.name ?? null;
  const subjectSub =
    record.client?.clientNumber ?? (record.recordType === 'AGGREGATE' ? '집계 실적' : null);

  const gender = record.client?.profile?.gender ?? null;
  const age =
    record.client?.profile?.birthDate ? computeAge(record.client.profile.birthDate) : null;

  const aggregateTotal =
    (record.freeMaleCount ?? 0) +
    (record.freeFemaleCount ?? 0) +
    (record.paidMaleCount ?? 0) +
    (record.paidFemaleCount ?? 0);

  return (
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">실적 정보</p>
        <button
          onClick={onClose}
          className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-xl leading-none"
          title="닫기"
        >
          ×
        </button>
      </div>

      <div className="p-4 space-y-5 max-h-[calc(100vh_-_180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        {/* 프로필 헤더 */}
        <div className="flex flex-col items-center text-center">
          <div className={`w-20 h-20 rounded-full flex items-center justify-center text-2xl ${TYPE_BG[record.recordType] ?? 'bg-surface-200 dark:bg-surface-700'}`}>
            {TYPE_EMOJI[record.recordType] ?? '📄'}
          </div>
          <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
            {subjectName ?? RECORD_TYPE_LABEL[record.recordType]}
          </p>
          {subjectSub && (
            <p className="font-mono text-xs text-surface-500 mt-0.5">{subjectSub}</p>
          )}
          <span className="mt-2 text-[11px] px-2 py-0.5 rounded-full bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300">
            {RECORD_TYPE_LABEL[record.recordType]}
          </span>
        </div>

        {/* 기본 정보 */}
        <Section title="기본 정보">
          <div className="grid grid-cols-2 gap-3">
            <InfoRow label="날짜" value={record.date.slice(0, 10)} />
            <InfoRow label="회차" value={`${record.session}회차`} />
            <InfoRow
              label="사업"
              value={
                <div className="space-y-1">
                  <div>{record.category?.name ?? '-'}</div>
                  {record.category?.path && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowCategoryPath((v) => !v)}
                        className="text-[11px] text-surface-500 hover:text-surface-700 dark:hover:text-surface-300 inline-flex items-center gap-0.5"
                      >
                        <span>사업 경로 {showCategoryPath ? '숨기기' : '보기'}</span>
                        <svg
                          className={`w-3 h-3 transition-transform ${showCategoryPath ? 'rotate-180' : ''}`}
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                      </button>
                      {showCategoryPath && (
                        <div className="text-xs text-surface-500 break-all">{record.category.path}</div>
                      )}
                    </>
                  )}
                </div>
              }
              colSpan
            />
          </div>
        </Section>

        {/* 유형별 세부 */}
        {(record.recordType === 'INDIVIDUAL' || record.recordType === 'ATTENDANCE') && (
          <Section title="이용자 정보">
            <div className="grid grid-cols-2 gap-3">
              <InfoRow label="성별" value={gender ? GENDER_LABEL[gender as keyof typeof GENDER_LABEL] : '-'} />
              <InfoRow label="나이" value={age != null ? `${age}세` : '-'} />
              <InfoRow
                label="유료/무료"
                value={
                  record.isPaid === null
                    ? '해당 없음'
                    : record.isPaid
                      ? '유료'
                      : '무료'
                }
              />
            </div>
          </Section>
        )}

        {record.recordType === 'PARTNER' && (
          <Section title="단체 정보">
            <div className="grid grid-cols-2 gap-3">
              <InfoRow label="참여 인원수" value={`${record.headCount ?? 0}명`} />
              <InfoRow
                label="유료/무료"
                value={
                  record.isPaid === null
                    ? '해당 없음'
                    : record.isPaid
                      ? '유료'
                      : '무료'
                }
              />
            </div>
          </Section>
        )}

        {record.recordType === 'AGGREGATE' && (
          <Section title="집계 인원">
            <div className="grid grid-cols-2 gap-3">
              <InfoRow label="무료(남)" value={`${record.freeMaleCount ?? 0}명`} />
              <InfoRow label="무료(여)" value={`${record.freeFemaleCount ?? 0}명`} />
              <InfoRow label="유료(남)" value={`${record.paidMaleCount ?? 0}명`} />
              <InfoRow label="유료(여)" value={`${record.paidFemaleCount ?? 0}명`} />
              <InfoRow label="합계" value={<span className="font-semibold">{aggregateTotal}명</span>} colSpan />
            </div>
          </Section>
        )}

        {record.recordType === 'STAFF' && (
          <Section title="직원 정보">
            <div className="grid grid-cols-2 gap-3">
              <InfoRow label="이름" value={record.participant?.name ?? '-'} colSpan />
            </div>
          </Section>
        )}

        {record.note && (
          <Section title="메모">
            <p className="text-sm text-surface-900 dark:text-surface-100 whitespace-pre-wrap">
              {record.note}
            </p>
          </Section>
        )}

        <Section title="등록 정보">
          <div className="grid grid-cols-2 gap-3">
            <InfoRow label="등록자" value={record.createdBy?.name ?? '-'} />
            <InfoRow
              label="등록 시각"
              value={
                <span className="text-xs text-surface-500">
                  {new Date(record.createdAt).toLocaleString('ko-KR')}
                </span>
              }
            />
          </div>
        </Section>

        <button
          onClick={() => onDelete(record.id)}
          className="w-full px-3 py-2 text-sm font-medium rounded border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20"
        >
          삭제
        </button>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">{title}</p>
      {children}
    </div>
  );
}

function InfoRow({
  label,
  value,
  colSpan,
}: {
  label: string;
  value: React.ReactNode;
  colSpan?: boolean;
}) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-0.5">{label}</p>
      <div className="text-sm text-surface-900 dark:text-surface-100">{value}</div>
    </div>
  );
}
