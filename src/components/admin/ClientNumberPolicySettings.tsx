import { useState } from 'react';
import toast from 'react-hot-toast';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import {
  updateMyOrganization,
  CLIENT_NUMBER_POLICY_LABEL,
  type ClientNumberPolicy,
} from '../../lib/api/organizations';

const POLICY_DESCRIPTIONS: Record<ClientNumberPolicy, string> = {
  AUTO: '시스템이 8자리 영숫자 번호를 자동 부여합니다. (기본값)',
  MANUAL: '기관에서 관리하는 번호를 등록 시 직접 입력해야 합니다.',
  HYBRID: '입력하면 그대로 저장, 비우면 자동 생성합니다. 혼용 시 유용합니다.',
  HIDDEN: '이용자번호 칸을 화면에서 숨깁니다. 내부 식별자만으로 운영합니다.',
};

const POLICY_OPTIONS: ClientNumberPolicy[] = ['AUTO', 'MANUAL', 'HYBRID', 'HIDDEN'];

export default function ClientNumberPolicySettings() {
  const { organization, loading, refresh } = useMyOrganization();
  const [saving, setSaving] = useState(false);

  if (loading || !organization) {
    return (
      <div className="glass-card p-6 mb-6">
        <p className="text-sm text-surface-500">불러오는 중...</p>
      </div>
    );
  }

  const current = organization.clientNumberPolicy ?? 'AUTO';

  async function handleChange(next: ClientNumberPolicy) {
    if (next === current || saving) return;
    setSaving(true);
    try {
      await updateMyOrganization({ clientNumberPolicy: next });
      toast.success(`이용자번호 정책을 "${CLIENT_NUMBER_POLICY_LABEL[next]}"으로 변경했습니다.`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="glass-card p-6 mb-6">
      <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-1">이용자번호 정책</h2>
      <p className="text-xs text-surface-500 mb-4">
        이용자번호는 외부 표시·검색용입니다. 내부 식별자는 항상 시스템이 별도로 관리합니다.
      </p>
      <div className="space-y-2">
        {POLICY_OPTIONS.map((policy) => {
          const isSelected = current === policy;
          return (
            <label
              key={policy}
              className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                isSelected
                  ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                  : 'border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800/50'
              } ${saving ? 'opacity-60 pointer-events-none' : ''}`}
            >
              <input
                type="radio"
                name="clientNumberPolicy"
                value={policy}
                checked={isSelected}
                onChange={() => handleChange(policy)}
                className="mt-1 accent-primary-600"
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-surface-900 dark:text-surface-100">
                  {CLIENT_NUMBER_POLICY_LABEL[policy]}
                </p>
                <p className="text-xs text-surface-500 mt-0.5">{POLICY_DESCRIPTIONS[policy]}</p>
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
}
