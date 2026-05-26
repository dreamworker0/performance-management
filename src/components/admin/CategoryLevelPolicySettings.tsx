import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  getCategoryYearPolicies,
  upsertCategoryYearPolicy,
  copyCategoriesFromYear,
} from '../../lib/api/categories';
import type { CategoryYearPolicy } from '../../types/category';
import { DEFAULT_LEVEL_LABELS } from '../../types/category';
import { currentFiscalYear } from '../../lib/fiscalYear';
import { useConfirm } from '../../hooks/useConfirm';
import type { ConfirmOptions } from '../../store/useConfirmStore';
import { getMyOrganization, updateMyOrganization } from '../../lib/api/organizations';

const MAX_LEVELS = 5;

export default function CategoryLevelPolicySettings() {
  const { confirm } = useConfirm();

  const [policies, setPolicies] = useState<CategoryYearPolicy[]>([]);
  const [policiesLoading, setPoliciesLoading] = useState(true);

  const thisYear = currentFiscalYear();

  // 편집 중인 년도. 기본은 현재 회계연도.
  const [selectedYear, setSelectedYear] = useState<number>(thisYear);

  // 활성 회계연도 선언 상태
  const [activeFiscalYear, setActiveFiscalYear] = useState<number>(thisYear);
  const [declaredYear, setDeclaredYear] = useState<number>(thisYear); // 현재 저장된 값
  const [declareSaving, setDeclareSaving] = useState(false);

  async function loadPolicies() {
    setPoliciesLoading(true);
    try {
      const rows = await getCategoryYearPolicies();
      setPolicies(rows);
    } catch {
      toast.error('회계연도별 정책을 불러오지 못했습니다.');
    } finally {
      setPoliciesLoading(false);
    }
  }

  useEffect(() => {
    loadPolicies();
    // 기관 정보에서 현재 선언된 활성 연도를 불러옴
    getMyOrganization()
      .then((org) => {
        const active = org.activeFiscalYear ?? thisYear;
        setActiveFiscalYear(active);
        setDeclaredYear(active);
      })
      .catch(() => {/* 조용히 폴백 */});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleDeclare() {
    setDeclareSaving(true);
    try {
      await updateMyOrganization({ activeFiscalYear });
      setDeclaredYear(activeFiscalYear);
      toast.success(`${activeFiscalYear}년을 활성 회계연도로 변경했습니다. 모든 화면의 기본 연도가 변경됩니다.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '저장에 실패했습니다.';
      toast.error(msg);
    } finally {
      setDeclareSaving(false);
    }
  }

  const currentPolicy = policies.find((p) => p.fiscalYear === selectedYear) ?? null;
  const availableYears = (() => {
    const set = new Set<number>(policies.map((p) => p.fiscalYear));
    set.add(thisYear);
    set.add(thisYear + 1); // 내년 사업계획 미리 준비할 수 있게
    set.add(declaredYear); // 변경된 연도는 반드시 포함
    return Array.from(set).sort((a, b) => b - a);
  })();

  // 변경 드롭다운에서 선택 가능한 연도 (현재 연도 ± 1)
  const declareYearOptions = [thisYear - 1, thisYear, thisYear + 1];

  return (
    <div className="space-y-6">
      {/* 활성 회계연도 변경 카드 */}
      <section className="glass-card p-6 border-l-4 border-primary-500">
        <div className="flex items-start justify-between gap-4 mb-2">
          <div>
            <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100 flex items-center gap-2">
              🗓 활성 회계연도 변경
              {declaredYear !== thisYear && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300 font-medium">
                  {declaredYear}년 적용 중
                </span>
              )}
            </h2>
            <p className="text-xs text-surface-500 mt-1">
              "지금부터 {activeFiscalYear}년도 기준으로 운영합니다"라고 변경하면 앱 전체의 기본 연도가 즉시 변경됩니다.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 mt-4">
          <label className="text-sm text-surface-600 dark:text-surface-400 whitespace-nowrap">
            활성 회계연도
          </label>
          <select
            value={activeFiscalYear}
            onChange={(e) => setActiveFiscalYear(Number(e.target.value))}
            className="px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            aria-label="활성 회계연도 선택"
          >
            {declareYearOptions.map((y) => (
              <option key={y} value={y}>{y}년</option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleDeclare}
            disabled={declareSaving || activeFiscalYear === declaredYear}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
          >
            {declareSaving ? '저장 중...' : '변경 저장'}
          </button>
          {activeFiscalYear === declaredYear && (
            <span className="text-xs text-surface-500">현재 설정과 동일합니다</span>
          )}
        </div>

        <p className="text-xs text-amber-600 dark:text-amber-400 mt-3 flex items-center gap-1">
          <svg className="w-3.5 h-3.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd"/>
          </svg>
          저장 후 모든 화면(사업 관리, 실적 입력 등)의 기본 연도가 변경됩니다. 각 화면에서 드롭다운으로 다른 연도를 선택하는 것은 여전히 가능합니다.
        </p>
      </section>

      {/* 회계연도별 분류 단계 정책 */}
      <section className="glass-card p-6">
        <div className="flex items-start justify-between gap-4 mb-1">
          <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">
            연도별 분류 단계 정책
          </h2>
          <div className="flex items-center gap-2">
            <label className="text-xs text-surface-500">회계연도</label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y}년</option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-xs text-surface-500 mb-4">
          기관에서 운영하는 사업(관항목)의 단계 수와 단계명을 회계연도별로 설정합니다. 매년 분류 체계가 달라져도 과거 실적은 그 해의 트리로 그대로 유지됩니다.
        </p>

        {policiesLoading ? (
          <p className="text-sm text-surface-500">불러오는 중...</p>
        ) : (
          <PolicyEditor
            year={selectedYear}
            policy={currentPolicy}
            policies={policies}
            confirm={confirm}
            onSaved={loadPolicies}
          />
        )}
      </section>
    </div>
  );
}

function PolicyEditor({
  year,
  policy,
  policies,
  confirm,
  onSaved,
}: {
  year: number;
  policy: CategoryYearPolicy | null;
  policies: CategoryYearPolicy[];
  confirm: (options: ConfirmOptions) => Promise<boolean | string | null>;
  onSaved: () => Promise<void>;
}) {
  const initial = policy?.levelLabels ?? Array.from(DEFAULT_LEVEL_LABELS);
  const [labels, setLabels] = useState<string[]>(initial);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copyFromYear, setCopyFromYear] = useState<number | null>(null);

  // year/policy 변경 시 입력 상태 초기화
  useEffect(() => {
    setLabels(policy?.levelLabels ?? Array.from(DEFAULT_LEVEL_LABELS));
    // 직전 년도 정책이 있으면 복제 출처 기본값으로
    const earlier = policies
      .map((p) => p.fiscalYear)
      .filter((y) => y < year)
      .sort((a, b) => b - a)[0];
    setCopyFromYear(earlier ?? null);
  }, [year, policy, policies]);

  function setLabelAt(idx: number, value: string) {
    setLabels((prev) => prev.map((v, i) => (i === idx ? value : v)));
  }

  function addLevel() {
    if (labels.length >= MAX_LEVELS) return;
    setLabels((prev) => [...prev, DEFAULT_LEVEL_LABELS[prev.length] ?? `${prev.length + 1}단계`]);
  }

  function removeLastLevel() {
    if (labels.length <= 1) return;
    setLabels((prev) => prev.slice(0, -1));
  }

  async function handleSave() {
    const trimmed = labels.map((s) => s.trim());
    if (trimmed.some((s) => !s)) {
      toast.error('빈 단계명이 있습니다.');
      return;
    }
    if (trimmed.length < 1 || trimmed.length > MAX_LEVELS) {
      toast.error(`단계 수는 1~${MAX_LEVELS}개여야 합니다.`);
      return;
    }
    setSaving(true);
    try {
      await upsertCategoryYearPolicy({ fiscalYear: year, levelLabels: trimmed });
      toast.success(`${year}년도 정책을 저장했습니다.`);
      await onSaved();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '저장에 실패했습니다.';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyTree() {
    if (copyFromYear === null) return;
    const ok = await confirm({
      message: `${copyFromYear}년도 사업 트리를 ${year}년도로 복제하시겠습니까?\n\n· 사업 노드·메타값은 그대로 복사됩니다.\n· 강사·담당자(assignedUserIds)는 빈 값으로 초기화됩니다.\n· 대상 년도에 이미 사업이 있으면 복제할 수 없습니다.`,
      confirmColor: 'primary',
    });
    if (!ok) return;
    setCopying(true);
    try {
      const result = await copyCategoriesFromYear(copyFromYear, year);
      toast.success(`${result.copiedCount}개 노드를 ${copyFromYear} → ${year}년도로 복제했습니다.`);
      await onSaved();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '복제에 실패했습니다.';
      toast.error(msg);
    } finally {
      setCopying(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* 단계명 입력 */}
      <div className="space-y-2">
        {labels.map((label, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <span className="w-12 text-center text-xs font-medium text-surface-500">{idx + 1}단계</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabelAt(idx, e.target.value)}
              placeholder={`예) ${DEFAULT_LEVEL_LABELS[idx] ?? `${idx + 1}단계`}`}
              maxLength={20}
              className="flex-1 px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </div>
        ))}
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={addLevel}
            disabled={labels.length >= MAX_LEVELS}
            className="px-3 py-1.5 text-xs font-medium rounded bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 disabled:opacity-50"
          >
            + 단계 추가
          </button>
          <button
            type="button"
            onClick={removeLastLevel}
            disabled={labels.length <= 1}
            className="px-3 py-1.5 text-xs font-medium rounded bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 disabled:opacity-50"
          >
            − 마지막 단계 제거
          </button>
        </div>
        <p className="text-xs text-surface-500">
          단계 수는 1~{MAX_LEVELS}개. 가장 아래 단계가 실제 사업 단위(leaf)가 됩니다. 예: "관 → 항 → 목" 또는 "분야 → 사업명".
        </p>
        <p className="text-xs text-surface-500">
          이 년도에 더 깊은 단계의 사업이 이미 존재하면 단계 수를 줄일 수 없습니다.
        </p>
      </div>

      <div className="flex gap-2 pt-2 border-t border-surface-200 dark:border-surface-700">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
        >
          {saving ? '저장 중...' : `${year}년도 정책 저장`}
        </button>
      </div>

      {/* 직전 년도 트리 복제 */}
      <div className="pt-4 border-t border-surface-200 dark:border-surface-700">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-1">
          직전 년도 트리 복제
        </p>
        <p className="text-xs text-surface-500 mb-3">
          작년 사업 분류를 그대로 가져와 시작점으로 사용. 대상 년도에 사업이 없을 때만 가능합니다.
        </p>
        <div className="flex items-center gap-2">
          <select
            value={copyFromYear ?? ''}
            onChange={(e) => setCopyFromYear(e.target.value ? Number(e.target.value) : null)}
            className="px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          >
            <option value="">출처 년도 선택</option>
            {policies
              .map((p) => p.fiscalYear)
              .filter((y) => y !== year)
              .sort((a, b) => b - a)
              .map((y) => (
                <option key={y} value={y}>{y}년도</option>
              ))}
          </select>
          <span className="text-surface-400 text-sm">→ {year}년도로 복제</span>
          <button
            type="button"
            onClick={handleCopyTree}
            disabled={copyFromYear === null || copying}
            className="ml-auto px-3 py-1.5 text-xs font-medium rounded bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 disabled:opacity-50"
          >
            {copying ? '복제 중...' : '복제 실행'}
          </button>
        </div>
      </div>
    </div>
  );
}
