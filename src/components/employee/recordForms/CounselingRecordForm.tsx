import { useState } from 'react';
import { createCounselingRecord } from '../../../lib/api';
import type { CounselingType, CounselingMethod } from '../../../types/records';
import { COUNSELING_TYPE_LABEL, COUNSELING_METHOD_LABEL } from '../../../types/records';
import toast from 'react-hot-toast';

interface Props { date: string; }

export default function CounselingRecordForm({ date }: Props) {
  const [type, setType] = useState<CounselingType>('INDIVIDUAL');
  const [method, setMethod] = useState<CounselingMethod>('FACE_TO_FACE');
  const [clientCode, setClientCode] = useState('');
  const [durationMinutes, setDurationMinutes] = useState<number | ''>('');
  const [content, setContent] = useState('');
  const [followUpRequired, setFollowUpRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await createCounselingRecord({
        date, type, method,
        clientCode: clientCode || undefined,
        durationMinutes: durationMinutes !== '' ? durationMinutes : undefined,
        content: content || undefined,
        followUpRequired,
        note: undefined,
      });
      toast.success('상담 실적이 저장되었습니다.');
      setClientCode(''); setDurationMinutes(''); setContent(''); setFollowUpRequired(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="p-4 space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="counseling-type" className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">상담 유형</label>
          <select
            id="counseling-type"
            value={type} onChange={e => setType(e.target.value as CounselingType)}
            className="w-full border rounded px-3 py-2 text-sm dark:bg-surface-800 dark:border-surface-600"
          >
            {(Object.entries(COUNSELING_TYPE_LABEL) as [CounselingType, string][]).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="counseling-method" className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">상담 방법</label>
          <select
            id="counseling-method"
            value={method} onChange={e => setMethod(e.target.value as CounselingMethod)}
            className="w-full border rounded px-3 py-2 text-sm dark:bg-surface-800 dark:border-surface-600"
          >
            {(Object.entries(COUNSELING_METHOD_LABEL) as [CounselingMethod, string][]).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="counseling-client-code" className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">
            대상자 코드 <span className="text-xs text-surface-400">(개인정보 보호)</span>
          </label>
          <input
            id="counseling-client-code"
            value={clientCode} onChange={e => setClientCode(e.target.value)}
            className="w-full border rounded px-3 py-2 text-sm dark:bg-surface-800 dark:border-surface-600"
            placeholder="예) C-001"
          />
        </div>
        <div>
          <label htmlFor="counseling-duration" className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">상담 시간(분)</label>
          <input
            id="counseling-duration"
            type="number" min={1} max={480} value={durationMinutes}
            onChange={e => setDurationMinutes(e.target.value === '' ? '' : Number(e.target.value))}
            className="w-full border rounded px-3 py-2 text-sm dark:bg-surface-800 dark:border-surface-600"
            placeholder="분 단위"
          />
        </div>
      </div>

      <div>
        <label htmlFor="counseling-content" className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">상담 내용 요약</label>
        <textarea
          id="counseling-content"
          value={content} onChange={e => setContent(e.target.value)} rows={3}
          className="w-full border rounded px-3 py-2 text-sm dark:bg-surface-800 dark:border-surface-600 resize-none"
          placeholder="상담 내용 요약 (선택)"
        />
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox" checked={followUpRequired}
          onChange={e => setFollowUpRequired(e.target.checked)}
          className="rounded"
        />
        <span className="text-surface-700 dark:text-surface-300">사후 관리 필요</span>
      </label>

      <button
        type="submit" disabled={submitting}
        className="w-full py-2 rounded-lg bg-primary-600 text-white text-sm font-medium hover:bg-primary-700 disabled:opacity-50"
      >
        {submitting ? '저장 중...' : '실적 저장'}
      </button>
    </form>
  );
}
