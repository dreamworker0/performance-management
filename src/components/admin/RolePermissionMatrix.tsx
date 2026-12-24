import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  getRolePermissionTemplates,
  updateRolePermissionTemplates,
  getMobilePermissionTemplates,
  updateMobilePermissionTemplates,
} from '../../lib/api/users';
import { ADMIN_MENU_GUIDE } from '../../lib/adminMenuGuide';
import {
  ADMIN_PAGE_KEYS,
  MOBILE_PAGE_KEYS,
  FULL_ACCESS_ONLY_PAGES,
  getSystemDefaultPermissions,
  getDefaultMobilePermissions,
} from '../../types/user';
import type {
  AdminPageKey,
  AdminPagePermissionLevel,
  OverridableRole,
  RolePermissionTemplates,
  AdminPagePermissions,
  MobilePageKey,
  MobilePageVisibility,
  MobileRolePermissionTemplates,
  MobilePagePermissions,
} from '../../types/user';

const ROLE_LABELS: Record<OverridableRole, string> = {
  teamLeader: '팀장',
  employee: '직원',
  instructor: '강사',
  nutritionist: '영양사',
};

const ROLES: OverridableRole[] = ['teamLeader', 'employee', 'instructor', 'nutritionist'];

// 핸드폰 공통 페이지를 실제로 보는 직책 (강사·영양사는 전용 화면만 사용)
const MOBILE_ROLES: OverridableRole[] = ['teamLeader', 'employee'];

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

const MOBILE_PAGE_LABELS: Record<MobilePageKey, string> = {
  today: '🏠 오늘 현황',
  input: '✏️ 실적 등록',
  'my-records': '📄 내 실적',
  stats: '📊 내 통계',
  clients: '👥 이용자 찾기',
};

const LEVEL_OPTIONS: { value: AdminPagePermissionLevel; label: string }[] = [
  { value: 'none', label: '숨김' },
  { value: 'read', label: '보기' },
  { value: 'write', label: '쓰기' },
];

const MOBILE_OPTIONS: { value: MobilePageVisibility; label: string }[] = [
  { value: 'hide', label: '숨김' },
  { value: 'show', label: '표시' },
];

type SavingScope = 'admin' | 'mobile' | null;

export default function RolePermissionMatrix() {
  // 관리자 화면 매트릭스
  const [adminTemplates, setAdminTemplates] = useState<RolePermissionTemplates>({});
  const [adminDirty, setAdminDirty] = useState(false);

  // 핸드폰 화면 매트릭스
  const [mobileTemplates, setMobileTemplates] = useState<MobileRolePermissionTemplates>({});
  const [mobileDirty, setMobileDirty] = useState(false);

  const [loading, setLoading] = useState(true);
  const [savingScope, setSavingScope] = useState<SavingScope>(null);

  useEffect(() => {
    Promise.all([getRolePermissionTemplates(), getMobilePermissionTemplates()])
      .then(([adminT, mobileT]) => {
        const initialAdmin: RolePermissionTemplates = {};
        for (const role of ROLES) {
          initialAdmin[role] = (adminT?.[role] ?? getSystemDefaultPermissions(role)) as AdminPagePermissions;
        }
        setAdminTemplates(initialAdmin);

        const initialMobile: MobileRolePermissionTemplates = {};
        for (const role of MOBILE_ROLES) {
          initialMobile[role] = (mobileT?.[role] ?? getDefaultMobilePermissions()) as MobilePagePermissions;
        }
        setMobileTemplates(initialMobile);
      })
      .catch(() => toast.error('권한 설정을 불러오지 못했습니다.'))
      .finally(() => setLoading(false));
  }, []);

  function setAdminCell(role: OverridableRole, page: AdminPageKey, value: AdminPagePermissionLevel) {
    setAdminTemplates((prev) => ({
      ...prev,
      [role]: { ...(prev[role] ?? {}), [page]: value },
    }));
    setAdminDirty(true);
  }

  function setMobileCell(role: OverridableRole, page: MobilePageKey, value: MobilePageVisibility) {
    setMobileTemplates((prev) => ({
      ...prev,
      [role]: { ...(prev[role] ?? {}), [page]: value },
    }));
    setMobileDirty(true);
  }

  async function saveAdmin() {
    setSavingScope('admin');
    try {
      const saved = await updateRolePermissionTemplates(adminTemplates);
      setAdminTemplates(saved);
      setAdminDirty(false);
      toast.success('관리자 화면 권한이 저장되었습니다.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSavingScope(null);
    }
  }

  async function saveMobile() {
    setSavingScope('mobile');
    try {
      const saved = await updateMobilePermissionTemplates(mobileTemplates);
      setMobileTemplates(saved);
      setMobileDirty(false);
      toast.success('핸드폰 화면 권한이 저장되었습니다.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSavingScope(null);
    }
  }

  function resetAdminToDefault() {
    const next: RolePermissionTemplates = {};
    for (const role of ROLES) next[role] = getSystemDefaultPermissions(role);
    setAdminTemplates(next);
    setAdminDirty(true);
  }

  function resetMobileToDefault() {
    const next: MobileRolePermissionTemplates = {};
    for (const role of MOBILE_ROLES) next[role] = getDefaultMobilePermissions();
    setMobileTemplates(next);
    setMobileDirty(true);
  }

  if (loading) return <p className="text-sm text-surface-500">불러오는 중...</p>;

  return (
    <div className="space-y-10">
      {/* ── 관리자 화면 ─────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-base font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2">
          🖥️ 관리자 화면
        </h3>

        <div className="px-3.5 py-2.5 bg-primary-50 dark:bg-primary-950/30 border border-primary-200 dark:border-primary-900/50 rounded-lg text-xs text-primary-800 dark:text-primary-300">
          관리자 화면의 직책별 메뉴 접근 권한 기본값입니다. 직원 관리에서 개별 직원의 권한을 따로 지정하지 않으면 이 값이 적용됩니다.
          <br />
          {ADMIN_MENU_GUIDE}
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
                    // 직원관리 등 관리자 전용 페이지는 팀장 외 역할에 부여해도 API가 막으므로
                    // (GET /users 403) 토글 대신 잠금 표시한다.
                    if (FULL_ACCESS_ONLY_PAGES.includes(page) && role !== 'teamLeader') {
                      return (
                        <td key={role} className="px-3 py-2 text-center">
                          <span className="text-[11px] text-surface-400 dark:text-surface-500">관리자·팀장 전용</span>
                        </td>
                      );
                    }
                    const current = adminTemplates[role]?.[page] ?? 'none';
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
                                onClick={() => setAdminCell(role, page, opt.value)}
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
            onClick={resetAdminToDefault}
            className="text-xs px-3 py-1.5 rounded-lg border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700"
          >
            시스템 기본값으로 되돌리기
          </button>
          <button
            type="button"
            onClick={saveAdmin}
            disabled={!adminDirty || savingScope !== null}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-semibold rounded shadow"
          >
            {savingScope === 'admin' ? '저장 중...' : adminDirty ? '변경 사항 저장' : '저장됨'}
          </button>
        </div>
      </section>

      {/* ── 핸드폰 화면 ─────────────────────────────── */}
      <section className="space-y-4 pt-2 border-t border-surface-200 dark:border-surface-700">
        <h3 className="text-base font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2 pt-4">
          📱 핸드폰 화면
        </h3>

        <div className="px-3.5 py-2.5 bg-primary-50 dark:bg-primary-950/30 border border-primary-200 dark:border-primary-900/50 rounded-lg text-xs text-primary-800 dark:text-primary-300">
          핸드폰(직원) 화면 하단 탭에 노출할 페이지를 직책별로 정합니다.
          <br />
          <span className="text-[11px] opacity-80">※ 강사·영양사는 전용 화면(출석·일지)을 사용하므로 공통 탭 설정 대상이 아닙니다. ‘더보기’ 탭은 항상 표시됩니다.</span>
        </div>

        <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded-lg">
          <table className="w-full text-sm">
            <thead className="bg-surface-50 dark:bg-surface-800/60">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-semibold text-surface-700 dark:text-surface-300 border-b border-surface-200 dark:border-surface-700">
                  페이지
                </th>
                {MOBILE_ROLES.map((role) => (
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
              {MOBILE_PAGE_KEYS.map((page) => (
                <tr key={page} className="border-b border-surface-200/40 dark:border-surface-700/40 last:border-0">
                  <td className="px-3 py-2.5 text-sm text-surface-900 dark:text-surface-100 whitespace-nowrap">
                    {MOBILE_PAGE_LABELS[page]}
                  </td>
                  {MOBILE_ROLES.map((role) => {
                    const current = mobileTemplates[role]?.[page] ?? 'show';
                    return (
                      <td key={role} className="px-3 py-2 text-center">
                        <div className="inline-flex rounded-lg overflow-hidden border border-surface-200 dark:border-surface-700">
                          {MOBILE_OPTIONS.map((opt, idx) => {
                            const active = current === opt.value;
                            const cls = active
                              ? opt.value === 'show'
                                ? 'bg-accent-500 dark:bg-accent-600 text-white'
                                : 'bg-surface-500 dark:bg-surface-500 text-white'
                              : 'bg-white dark:bg-surface-800 text-surface-400 dark:text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-700';
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => setMobileCell(role, page, opt.value)}
                                className={`text-[11px] font-semibold px-3 py-1 transition-colors ${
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
            onClick={resetMobileToDefault}
            className="text-xs px-3 py-1.5 rounded-lg border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700"
          >
            시스템 기본값으로 되돌리기
          </button>
          <button
            type="button"
            onClick={saveMobile}
            disabled={!mobileDirty || savingScope !== null}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-semibold rounded shadow"
          >
            {savingScope === 'mobile' ? '저장 중...' : mobileDirty ? '변경 사항 저장' : '저장됨'}
          </button>
        </div>
      </section>
    </div>
  );
}
