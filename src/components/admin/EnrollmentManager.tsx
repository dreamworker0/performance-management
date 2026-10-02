import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getCategories, getCategory, updateCategory } from '../../lib/api/categories';
import { getOrgMembers, type OrgMember } from '../../lib/api/users';
import { getMasterItems } from '../../lib/api/master';
import type { MasterItem } from '../../types/master';
import { getEnrollments, deleteEnrollment } from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Enrollment } from '../../types/performance';
import { useConfirm } from '../../hooks/useConfirm';
import { useAuth } from '../../hooks/useAuth';
import { useFiscalYear } from '../../hooks/useFiscalYear';
import CategoryCascadePicker from './CategoryCascadePicker';
import { MatrixPanel } from './EnrollmentMatrixPanel';
import EnrollmentBulkAddModal from './EnrollmentBulkAddModal';
import { NoAssignedCategoriesNotice } from './NoAssignedCategoriesNotice';
import {
  EnrollmentAddPanel,
  EnrollmentDetailPanel,
  AssignedInstructors,
  InstructorAddPanel,
} from './EnrollmentPanels';
import ListStateView from '../common/ListStateView';
import { getApiErrorMessage } from '../../lib/api/errorMessage';


export default function EnrollmentManager() {
  // 사업 목록은 기관이 선언한 활성 회계연도를 따른다 (사업 관리·실적 입력과 같은 기준)
  const { year, currentYear } = useFiscalYear();
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [tab, setTab] = useState<'enrollment' | 'matrix'>('enrollment');
  // 담당 → 상위 사업 → 세부 프로그램 순으로 좁혀 고른다.
  // (팀 담당 사업까지 한 목록에 다 나와 원하는 사업을 찾기 어려웠다)
  const [owner, setOwner] = useState('');
  const [parentPath, setParentPath] = useState('');
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [teams, setTeams] = useState<MasterItem[]>([]);

  useEffect(() => {
    getCategories(year, true).then((rows) => {
      // leaf는 조직 단계 정책에 따라 level이 1~5로 다양하므로 isLeaf만 기준으로 한다.
      const leafs = rows.filter((c) => c.isLeaf && c.isActive);
      leafs.sort((a, b) => a.path.localeCompare(b.path, 'ko'));
      setCategories(leafs);
      // 사업이 하나뿐이면 선택기가 자동으로 고른다. 여럿이면 직접 고르게 둔다 —
      // 예전처럼 첫 사업을 자동 선택하면 "내 사업이 아닌 명단"을 보고 있게 된다.
    }).catch(() => toast.error('사업 목록을 불러오지 못했습니다.'));
  }, [year]);

  // 담당 이름 표시용 — 직원·팀 목록. 실패해도 선택기는 id로 동작한다.
  useEffect(() => {
    getOrgMembers().then(setMembers).catch(() => {});
    getMasterItems('teams').then(setTeams).catch(() => {});
  }, []);

  return (
    <div className="p-4 space-y-4">
      {/* 화면 제목·선택기는 인쇄물에 필요 없다 — 출석부 패널이 자기 머리글을 따로 찍는다 */}
      <div className="no-print">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">출석부 관리</h1>
          {/* 활성 회계연도가 올해가 아니면 어느 연도 사업을 보고 있는지 드러낸다 */}
          {year !== currentYear && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
              {year}년도
            </span>
          )}
        </div>
        <p className="text-sm text-surface-600 dark:text-surface-400 mt-1">
          사업별 이용자 명단을 등록·관리하고, 월별 출석 매트릭스를 확인합니다.
          {year !== currentYear && ` 기관 설정의 활성 회계연도(${year}년) 사업만 표시됩니다.`}
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3 no-print">
        <CategoryCascadePicker
          categories={categories}
          members={members}
          teams={teams}
          owner={owner}
          onOwnerChange={setOwner}
          parentPath={parentPath}
          onParentPathChange={setParentPath}
          categoryId={categoryId}
          onCategoryChange={setCategoryId}
          disabled={categories.length === 0}
          showParent={false}
        />
        <div className="flex gap-1 bg-surface-100 dark:bg-surface-800 p-1 rounded">
          <button onClick={() => setTab('enrollment')} className={`px-3 py-1.5 text-xs font-medium rounded ${tab === 'enrollment' ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-100 shadow-sm' : 'text-surface-600 dark:text-surface-400'}`}>
            명단 등록
          </button>
          <button onClick={() => setTab('matrix')} className={`px-3 py-1.5 text-xs font-medium rounded ${tab === 'matrix' ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-100 shadow-sm' : 'text-surface-600 dark:text-surface-400'}`}>
            출석부 출력
          </button>
        </div>
      </div>

      {/* 사업이 0개면 여기서 막힌다 — 원인(연도·미등록·담당)을 갈라 안내한다 */}
      {categories.length === 0 && <NoAssignedCategoriesNotice />}

      {/* 아직 세부 프로그램을 안 골랐을 때 — 빈 화면 대신 다음에 할 일을 알려준다 */}
      {categories.length > 0 && !categoryId && (
        <div className="border border-dashed border-surface-300 dark:border-surface-700 rounded-lg p-8 text-center">
          <p className="text-sm font-medium text-surface-700 dark:text-surface-300">
            세부 프로그램을 선택하세요
          </p>
          <p className="text-xs text-surface-500 mt-1">
            담당(직원·팀)과 사업을 고르면 세부 프로그램 목록이 좁혀집니다.
          </p>
        </div>
      )}

      {categoryId && tab === 'enrollment' && <EnrollmentPanel key={`enr-${categoryId}`} categoryId={categoryId} />}
      {categoryId && tab === 'matrix' && (
        <MatrixPanel
          key={`mtx-${categoryId}`}
          categoryId={categoryId}
          categoryName={categories.find((c) => c.id === categoryId)?.name ?? ''}
        />
      )}
    </div>
  );
}

type PanelMode =
  | { type: 'empty' }
  | { type: 'add' }
  | { type: 'add-instructor' }
  | { type: 'view'; enrollment: Enrollment };

function EnrollmentPanel({ categoryId }: { categoryId: string }) {
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);
  // 명단 페칭 실패를 화면에 남긴다 — 토스트만으로는 "등록된 이용자 없음"과 구분되지 않는다.
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelMode>({ type: 'empty' });
  const [bulkOpen, setBulkOpen] = useState(false);
  const { confirm } = useConfirm();
  const { userData } = useAuth();
  const canEditInstructors =
    userData?.role === 'admin' || userData?.role === 'teamLeader' || userData?.role === 'superAdmin';

  // 강사 — 카테고리 + 기관 멤버를 공유 상태로 (칩 표시·우측 추가 패널 양쪽에서 사용)
  const [category, setCategory] = useState<CategoryNode | null>(null);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [instructorLoading, setInstructorLoading] = useState(true);
  const [instructorSaving, setInstructorSaving] = useState(false);

  const loadInstructors = useCallback(async () => {
    setInstructorLoading(true);
    try {
      const [cat, mems] = await Promise.all([getCategory(categoryId), getOrgMembers()]);
      setCategory(cat);
      setMembers(mems);
    } catch {
      // 조용히 — 칩만 비어 보이게.
    } finally {
      setInstructorLoading(false);
    }
  }, [categoryId]);

  useEffect(() => { loadInstructors(); }, [loadInstructors]);

  async function updateInstructors(nextIds: string[]) {
    if (!category) return;
    setInstructorSaving(true);
    try {
      const updated = await updateCategory(category.id, { instructorUserIds: nextIds });
      setCategory(updated);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '강사 변경에 실패했습니다.');
    } finally {
      setInstructorSaving(false);
    }
  }

  async function handleAddInstructor(memberId: string) {
    const current = category?.instructorUserIds ?? [];
    if (current.includes(memberId)) return;
    await updateInstructors([...current, memberId]);
  }

  async function handleRemoveInstructor(memberId: string) {
    const current = category?.instructorUserIds ?? [];
    await updateInstructors(current.filter((id) => id !== memberId));
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setEnrollments(await getEnrollments(categoryId));
    } catch (err) {
      setError(getApiErrorMessage(err, '명단을 불러오지 못했습니다.'));
      setEnrollments([]);
    } finally { setLoading(false); }
  }, [categoryId]);

  useEffect(() => { load(); }, [load]);

  // 카테고리 바뀌면 패널 닫기
  useEffect(() => {
    setPanel({ type: 'empty' });
  }, [categoryId]);

  async function handleRemove(e: Enrollment) {
    const ok = await confirm({
      message: `"${e.client.name}"을(를) 명단에서 제거하시겠습니까?`,
      confirmColor: 'danger',
    });
    if (!ok) return;
    try {
      await deleteEnrollment(e.id);
      toast.success('제거되었습니다.');
      setPanel({ type: 'empty' });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '제거에 실패했습니다.');
    }
  }

  const isSelected = (id: string) => panel.type === 'view' && panel.enrollment.id === id;

  return (
    <div className="space-y-3">
      <EnrollmentBulkAddModal
        open={bulkOpen}
        categoryId={categoryId}
        categoryName={category?.name}
        enrollments={enrollments}
        onClose={() => setBulkOpen(false)}
        onSaved={load}
      />
      <AssignedInstructors
        category={category}
        members={members}
        loading={instructorLoading}
        saving={instructorSaving}
        canEdit={canEditInstructors}
        onRemove={handleRemoveInstructor}
      />
      <div className="flex items-center justify-between">
        <p className="text-sm text-surface-700 dark:text-surface-300">등록된 명단: {enrollments.length}명</p>
        <div className="flex items-center gap-2">
          {canEditInstructors && (
            <button
              onClick={() => setPanel({ type: 'add-instructor' })}
              className="px-3 py-1.5 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 text-sm font-medium rounded"
            >
              + 강사 추가
            </button>
          )}
          {/* 새 학기 명단처럼 수십 명을 한 번에 올릴 때 — 한 명씩 검색해 체크하는
              "+ 이용자 추가"와 나란히 둔다. */}
          <button
            onClick={() => setBulkOpen(true)}
            className="px-3 py-1.5 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 text-sm font-medium rounded"
          >
            명단 일괄 등록
          </button>
          <button
            onClick={() => setPanel({ type: 'add' })}
            className="px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
          >
            + 이용자 추가
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
        <div>
          <ListStateView
            loading={loading}
            error={error}
            isEmpty={enrollments.length === 0}
            emptyMessage="등록된 이용자가 없습니다."
            onRetry={() => { void load(); }}
          >
            <div className="border border-surface-200 dark:border-surface-700 rounded overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-surface-50 dark:bg-surface-800/50 text-xs text-surface-600 dark:text-surface-400">
                  <tr>
                    <th className="px-4 py-2 text-left">이름</th>
                    <th className="px-4 py-2 text-left">이용자번호</th>
                    <th className="px-4 py-2 text-left">성별</th>
                    <th className="px-4 py-2 text-left">나이</th>
                    <th className="px-4 py-2 text-left">등록자</th>
                    <th className="px-4 py-2 text-right">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-200 dark:divide-surface-700">
                  {enrollments.map((e) => (
                    <tr
                      key={e.id}
                      onClick={() => setPanel({ type: 'view', enrollment: e })}
                      className={`cursor-pointer ${
                        isSelected(e.id)
                          ? 'bg-primary-50 dark:bg-primary-900/20'
                          : 'hover:bg-surface-50 dark:hover:bg-surface-800/50'
                      }`}
                    >
                      <td className="px-4 py-2 text-surface-900 dark:text-surface-100">{e.client.name}</td>
                      <td className="px-4 py-2 font-mono text-xs">{e.client.clientNumber}</td>
                      <td className="px-4 py-2 text-surface-900 dark:text-surface-100">
                        {e.client.profile?.gender ? GENDER_LABEL[e.client.profile.gender as keyof typeof GENDER_LABEL] : '-'}
                      </td>
                      <td className="px-4 py-2 text-surface-900 dark:text-surface-100">
                        {e.client.profile?.birthDate ? `${computeAge(e.client.profile.birthDate)}세` : '-'}
                      </td>
                      <td className="px-4 py-2 text-surface-500">{e.registeredBy.name}</td>
                      <td className="px-4 py-2 text-right">
                        <button
                          onClick={(ev) => { ev.stopPropagation(); handleRemove(e); }}
                          className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/20 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap"
                          title="명단에서 제거"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
                            />
                          </svg>
                          제거
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ListStateView>
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          {panel.type === 'add' ? (
            <EnrollmentAddPanel
              categoryId={categoryId}
              enrollments={enrollments}
              onClose={() => setPanel({ type: 'empty' })}
              onSaved={async () => {
                await load();
                setPanel({ type: 'empty' });
              }}
            />
          ) : panel.type === 'add-instructor' ? (
            <InstructorAddPanel
              category={category}
              members={members}
              saving={instructorSaving}
              onAdd={handleAddInstructor}
              onClose={() => setPanel({ type: 'empty' })}
            />
          ) : panel.type === 'view' ? (
            <EnrollmentDetailPanel
              enrollment={panel.enrollment}
              onClose={() => setPanel({ type: 'empty' })}
              onRemove={handleRemove}
            />
          ) : (
            <div className="border border-dashed border-surface-300 dark:border-surface-700 rounded-lg p-8 text-center min-h-[400px] flex flex-col items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
                <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
              </div>
              <p className="text-sm font-medium text-surface-700 dark:text-surface-300">이용자 정보</p>
              <p className="text-xs text-surface-500 mt-1">왼쪽 명단에서 이용자를 선택하거나<br />+ 이용자 추가 버튼을 눌러주세요</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
