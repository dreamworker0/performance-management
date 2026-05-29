import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getRolePermissionTemplates, updateRolePermissionTemplates } from '../../lib/api/users';
import {
  ADMIN_PAGE_KEYS,
  getSystemDefaultPermissions,
} from '../../types/user';
import type {
  AdminPageKey,
  AdminPagePermissionLevel,
  OverridableRole,
  RolePermissionTemplates,
  AdminPagePermissions,
} from '../../types/user';

const ROLE_LABELS: Record<OverridableRole, string> = {
  teamLeader: '팀장',
  employee: '직원',
  instructor: '강사',
};

const ROLES: OverridableRole[] = ['teamLeader', 'employee', 'instructor'];

const PAGE_LABELS: Record<AdminPageKey, string> = {
  dashboard: '📊 실적 현황판',
  employees: '👥 직원 관리',
  clients: '👤 이용자 관리',
  partners: '🏢 단체 관리',
  categories: '📂 사업 관리',
  records: '✏️ 실적 입력',
  enrollments: '📅 출석부 관리',
  progress: '📈 진척률',
  master: '⚙️ 마스터 데이터',
};

const LEVEL_OPTIONS: { value: AdminPagePermissionLevel; label: string }[] = [
  { value: 'none', label: '숨김' },
  { value: 'read', label: '보기' },
  { value: 'write', label: '쓰기' },
];

export default function RolePermissionMatrix() {
  const [templates, setTemplates] = useState<RolePermissionTemplates>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    getRolePermissionTemplates()
      .then((t) => {
        // 기관에 저장된 값이 없으면 시스템 기본값으로 초기화
        const initial: RolePermissionTemplates = {};
        for (const role of ROLES) {
          initial[role] = (t?.[role] ?? getSystemDefaultPermissions(role)) as AdminPagePermissions;
        }
        setTemplates(initial);
      })
      .catch(() => toast.error('직책 권한 설정을 불러오지 못했습니다.'))
      .finally(() => setLoading(false));
  }, []);

  function setCell(role: OverridableRole, page: AdminPageKey, value: AdminPagePermissionLevel) {
    setTemplates((prev) => ({
      ...prev,
      [role]: { ...(prev[role] ?? {}), [page]: value },
    }));
    setDirty(true);
  }

  async function save() {
    setSaving(true);
    try {
      const saved = await updateRolePermissionTemplates(templates);
      setTemplates(saved);
      setDirty(false);
      toast.success('직책 권한 기본값이 저장되었습니다.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  function resetToSystemDefault() {
    const next: RolePermissionTemplates = {};
    for (const role of ROLES) next[role] = getSystemDefaultPermissions(role);
    setTemplates(next);
    setDirty(true);
  }

  if (loading) return <p className="text-sm text-surface-500">불러오는 중...</p>;

  return (
    <div className="space-y-4">
      <div className="px-3.5 py-2.5 bg-primary-50 dark:bg-primary-950/30 border border-primary-200 dark:border-primary-900/50 rounded-lg text-xs text-primary-800 dark:text-primary-300">
        직책별 메뉴 접근 권한 기본값입니다. 직원 관리에서 개별 직원의 권한을 따로 지정하지 않으면 이 값이 적용됩니다.
        <br />
        <span className="text-[11px] opacity-80">※ 관리자·슈퍼관리자는 항상 전체 권한이며 여기서 제어하지 않습니다.</span>
      </div>

      <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded-lg">
        <table className="w-full text-sm">
          <thead className="bg-surface-50 dark:bg-surface-800/60">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-semibold text-surface-700 dark:text-surface-300 border-b border-surface-200 dark:border-surface-700">
                메뉴
              </th>
              {ROLES.map((role) => (
                <th
                  key={role}
                  className="px-3 py-2 text-center text-xs font-semibold text-surface-700 dark:text-surface-300 border-b border-surface-200 dark:border-surface-700"
                >
                  {ROLE_LABELS[role]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ADMIN_PAGE_KEYS.map((page) => (
              <tr key={page} className="border-b border-surface-200/40 dark:border-surface-700/40 last:border-0">
                <td className="px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 whitespace-nowrap">
                  {PAGE_LABELS[page]}
                </td>
                {ROLES.map((role) => {
                  const current = templates[role]?.[page] ?? 'none';
                  return (
                    <td key={role} className="px-3 py-2 text-center">
                      <div className="inline-flex rounded-lg overflow-hidden border border-surface-200 dark:border-surface-700">
                        {LEVEL_OPTIONS.map((opt, idx) => {
                          const active = current === opt.value;
                          const cls = active
                            ? opt.value === 'write'
                              ? 'bg-accent-500 dark:bg-accent-600 text-white'
                              : opt.value === 'read'
                                ? 'bg-primary-500 dark:bg-primary-600 text-white'
                                : 'bg-surface-500 dark:bg-surface-500 text-white'
                            : 'bg-white dark:bg-surface-800 text-surface-400 dark:text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-700';
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setCell(role, page, opt.value)}
                              className={`text-[11px] font-semibold px-2.5 py-1 transition-colors ${
                                idx === 0 ? '' : 'border-l border-surface-200 dark:border-surface-700'
                              } ${cls}`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={resetToSystemDefault}
          className="text-xs px-3 py-1.5 rounded-lg border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700"
        >
          시스템 기본값으로 되돌리기
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!dirty || saving}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-semibold rounded shadow"
        >
          {saving ? '저장 중...' : dirty ? '변경 사항 저장' : '저장됨'}
        </button>
      </div>
    </div>
  );
}
