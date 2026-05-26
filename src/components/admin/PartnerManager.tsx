import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getPartners, createPartner, updatePartner, deletePartner } from '../../lib/api/partners';
import { getMasterItems } from '../../lib/api/master';
import type { Partner, CreatePartnerInput } from '../../types/partner';
import type { PartnerType } from '../../types/master';
import { useConfirm } from '../../hooks/useConfirm';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';

type ActiveFilter = 'all' | 'active' | 'inactive';

const EMPTY_FORM: CreatePartnerInput = { name: '', partnerTypeId: '', contactName: '', phone: '', isActive: true };

export default function PartnerManager() {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [types, setTypes] = useState<PartnerType[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('active');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<CreatePartnerInput>(EMPTY_FORM);
  const { confirm } = useConfirm();

  // 상세 패널 상태
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<'none' | 'edit'>('none');
  const [editForm, setEditForm] = useState<CreatePartnerInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const detail = partners.find((p) => p.id === selectedId);

  async function load() {
    setLoading(true);
    try {
      const [p, t] = await Promise.all([
        getPartners({
          isActive: activeFilter === 'all' ? undefined : activeFilter === 'active',
          search: search.trim() || undefined,
        }),
        getMasterItems<PartnerType>('partner-types'),
      ]);
      setPartners(p);
      setTypes(t);
    } catch {
      toast.error('단체 목록을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFilter]);

  function openCreate() {
    setForm({ ...EMPTY_FORM, partnerTypeId: types[0]?.id ?? '' });
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setForm(EMPTY_FORM);
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) { toast.error('단체명을 입력해주세요.'); return; }
    if (!form.partnerTypeId) { toast.error('단체유형을 선택해주세요.'); return; }
    try {
      await createPartner({
        name,
        partnerTypeId: form.partnerTypeId,
        contactName: form.contactName || null,
        phone: form.phone || null,
        isActive: form.isActive ?? true,
      });
      toast.success('등록되었습니다.');
      closeForm();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    }
  }

  // 우측 상세 수정 핸들러
  function enterEdit() {
    if (!detail) return;
    setEditForm({
      name: detail.name,
      partnerTypeId: detail.partnerTypeId,
      contactName: detail.contactName ?? '',
      phone: detail.phone ?? '',
      isActive: detail.isActive,
    });
    setEditMode('edit');
  }

  function cancelEdit() {
    setEditMode('none');
    setEditForm(EMPTY_FORM);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId || !detail) return;
    const name = editForm.name.trim();
    if (!name) { toast.error('단체명을 입력해주세요.'); return; }
    if (!editForm.partnerTypeId) { toast.error('단체유형을 선택해주세요.'); return; }
    setSaving(true);
    try {
      await updatePartner(selectedId, {
        name,
        partnerTypeId: editForm.partnerTypeId,
        contactName: editForm.contactName || null,
        phone: editForm.phone || null,
        isActive: editForm.isActive,
      });
      toast.success('수정되었습니다.');
      setEditMode('none');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!selectedId || !detail) return;
    const ok = await confirm({
      message: `"${detail.name}" 단체를 완전히 삭제하시겠습니까?`,
      confirmColor: 'danger',
    });
    if (!ok) return;
    try {
      await deletePartner(selectedId);
      toast.success('삭제되었습니다.');
      setSelectedId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '삭제에 실패했습니다.');
    }
  }

  return (
    <div className="p-4 space-y-4">
      {/* 상단 헤더 */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">단체 관리</h1>
          <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
            전체: {partners.length}개
          </span>
        </div>
        <button
          onClick={openCreate}
          disabled={types.length === 0}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
          title={types.length === 0 ? '마스터 데이터에서 단체유형을 먼저 등록해주세요.' : ''}
        >
          + 신규 등록
        </button>
      </div>

      <p className="text-sm text-surface-600 dark:text-surface-400">
        협력 단체(교회·봉사단체·학교·기업 등)를 등록·관리합니다. 단체 실적(PARTNER 유형)에 사용됩니다.
      </p>

      {types.length === 0 && (
        <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-sm text-amber-800 dark:text-amber-300 rounded">
          단체유형이 없습니다. <a href="/admin/master" className="underline">마스터 데이터</a>에서 먼저 등록해주세요.
        </div>
      )}

      {/* 필터 및 검색 바 */}
      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex gap-1 bg-surface-100 dark:bg-surface-800 p-1 rounded">
          {(['active', 'inactive', 'all'] as ActiveFilter[]).map((s) => (
            <button
              key={s}
              onClick={() => setActiveFilter(s)}
              className={`px-3 py-1.5 text-xs font-medium rounded ${
                activeFilter === s
                  ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-100 shadow-sm'
                  : 'text-surface-600 dark:text-surface-400'
              }`}
            >
              {s === 'active' ? '활성' : s === 'inactive' ? '비활성' : '전체'}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); load(); }}
          className="flex gap-2 flex-1 min-w-[240px]"
        >
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onBlur={() => load()}
            placeholder="단체명으로 검색"
            className="flex-1 px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
          <button
            type="submit"
            className="px-3 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-sm font-medium rounded"
          >
            검색
          </button>
        </form>
      </div>

      {/* 좌우 분할 모던 레이아웃 */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-4">
        {/* 좌측: 카드형 리스트 */}
        <div className="space-y-2">
          {loading ? (
            <p className="text-sm text-surface-500">불러오는 중...</p>
          ) : partners.length === 0 ? (
            <p className="text-sm text-surface-500">조회된 단체가 없습니다.</p>
          ) : (
            partners.map((p) => {
              const isSelected = p.id === selectedId;
              return (
                <button
                  key={p.id}
                  onClick={() => { setSelectedId(p.id); setEditMode('none'); }}
                  className={`w-full text-left px-4 py-3 rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                      : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-base font-medium text-surface-700 dark:text-surface-200 flex-shrink-0 select-none">
                      {p.name.slice(0, 1)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">{p.name}</p>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-accent-50 text-accent-600 dark:bg-accent-950/40 dark:text-accent-400 border border-accent-100/50 dark:border-accent-900/30 select-none">
                          {p.partnerType.name}
                        </span>
                      </div>
                      <p className="text-xs text-surface-500 mt-0.5 truncate">
                        {p.contactName ? `담당자: ${p.contactName}` : '담당자 없음'}
                        {p.phone && ` · ${p.phone}`}
                      </p>
                    </div>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full flex-shrink-0 ${
                        p.isActive
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                          : 'bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-300'
                      }`}
                    >
                      {p.isActive ? '활성' : '비활성'}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* 우측: sticky 상세 정보 패널 */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          {!selectedId ? (
            <div className="border border-dashed border-surface-300 dark:border-surface-700 rounded-lg p-8 text-center min-h-[400px] flex flex-col items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
                <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                </svg>
              </div>
              <p className="text-sm font-medium text-surface-700 dark:text-surface-300">단체 정보</p>
              <p className="text-xs text-surface-500 mt-1">왼쪽 목록에서 단체를 선택하면<br />상세 정보가 표시됩니다</p>
            </div>
          ) : !detail ? (
            <div className="border border-surface-200 dark:border-surface-700 rounded-lg p-6 min-h-[400px] flex items-center justify-center">
              <p className="text-sm text-surface-500">불러오는 중...</p>
            </div>
          ) : (
            <form onSubmit={handleSaveEdit} className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
              {/* 헤더 */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">단체 정보</p>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
                  title="닫기"
                >
                  ×
                </button>
              </div>

              {/* 본문 */}
              <div className="p-4 space-y-5 max-h-[calc(100vh-180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                {/* 아바타 및 이름 */}
                <div className="flex flex-col items-center text-center">
                  <div className="w-20 h-20 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-2xl font-medium text-surface-700 dark:text-surface-200">
                    {detail.name.slice(0, 1)}
                  </div>
                  <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
                    {detail.name}
                  </p>
                  <p className="font-mono text-xs text-surface-500 mt-0.5">{detail.partnerType.name}</p>

                  {/* 통합 편집 버튼 */}
                  <div className="mt-3 w-full flex justify-end">
                    {editMode === 'edit' ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          disabled={saving}
                          className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded disabled:opacity-50 font-medium transition-colors"
                        >
                          취소
                        </button>
                        <button
                          type="submit"
                          disabled={saving}
                          className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded disabled:opacity-50 font-medium transition-colors"
                        >
                          {saving ? '저장 중...' : '저장'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={enterEdit}
                        className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded font-medium flex items-center gap-1.5 transition-colors"
                      >
                        ✎ 정보 수정
                      </button>
                    )}
                  </div>
                </div>

                {/* 기본 정보 */}
                <Section title="기본 정보">
                  {editMode === 'edit' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <EditField label="단체명" colSpan>
                        <input
                          type="text"
                          value={editForm.name}
                          onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <EditField label="단체유형" colSpan>
                        <select
                          value={editForm.partnerTypeId}
                          onChange={(e) => setEditForm({ ...editForm, partnerTypeId: e.target.value })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        >
                          <option value="">선택...</option>
                          {types.map((t) => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      </EditField>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <InfoRow label="단체명" value={detail.name} />
                      <InfoRow label="단체유형" value={detail.partnerType.name} />
                    </div>
                  )}
                </Section>

                {/* 담당자 정보 */}
                <Section title="담당자 정보">
                  {editMode === 'edit' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <EditField label="담당자명">
                        <input
                          type="text"
                          value={editForm.contactName ?? ''}
                          onChange={(e) => setEditForm({ ...editForm, contactName: e.target.value })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <EditField label="연락처">
                        <input
                          type="text"
                          value={editForm.phone ?? ''}
                          onChange={(e) => setEditForm({ ...editForm, phone: formatPhoneNumber(e.target.value) })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <InfoRow label="담당자명" value={detail.contactName ?? '-'} />
                      <InfoRow label="연락처" value={detail.phone ?? '-'} />
                    </div>
                  )}
                </Section>

                {/* 상태 */}
                <Section title="상태 및 설정">
                  {editMode === 'edit' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <EditField label="활성 상태" colSpan>
                        <label className="flex items-center gap-2 text-sm select-none py-1">
                          <input
                            type="checkbox"
                            checked={editForm.isActive}
                            onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })}
                          />
                          <span className="text-surface-700 dark:text-surface-300">활성 단체로 노출</span>
                        </label>
                      </EditField>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <InfoRow
                        label="활성 상태"
                        value={
                          <span className={`inline-flex items-center gap-1 text-xs ${detail.isActive ? 'text-green-700 dark:text-green-300' : 'text-surface-500'}`}>
                            <span className={`w-2 h-2 rounded-full ${detail.isActive ? 'bg-green-500' : 'bg-surface-400'}`} />
                            {detail.isActive ? '활성' : '비활성'}
                          </span>
                        }
                      />
                    </div>
                  )}
                </Section>

                {/* 위험 액션: 삭제 버튼 */}
                {editMode !== 'edit' && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="w-full px-3 py-2 text-sm font-medium rounded border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all"
                  >
                    단체 삭제
                  </button>
                )}
              </div>
            </form>
          )}
        </aside>
      </div>

      {/* 신규 등록 모달 다이얼로그 */}
      {showForm && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={closeForm}
        >
          <div
            className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-md p-6 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">
              신규 단체 등록
            </h2>
            <form onSubmit={handleCreateSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                  단체명 *
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  maxLength={100}
                  autoFocus
                  className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                  단체유형 *
                </label>
                <select
                  value={form.partnerTypeId}
                  onChange={(e) => setForm({ ...form, partnerTypeId: e.target.value })}
                  className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                >
                  <option value="">선택...</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                    담당자
                  </label>
                  <input
                    type="text"
                    value={form.contactName ?? ''}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                    maxLength={50}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                    연락처
                  </label>
                  <input
                    type="text"
                    value={form.phone ?? ''}
                    onChange={(e) => setForm({ ...form, phone: formatPhoneNumber(e.target.value) })}
                    maxLength={20}
                    placeholder="010-0000-0000"
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm select-none py-1">
                <input
                  type="checkbox"
                  checked={form.isActive ?? true}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                />
                <span className="text-surface-700 dark:text-surface-300">활성</span>
              </label>
              <div className="flex gap-2 justify-end pt-2">
                <button
                  type="button"
                  onClick={closeForm}
                  className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-sm font-medium rounded"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
                >
                  등록
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// 상세 패널 컴포넌트 내부 헬퍼 (Section, InfoRow, EditField)
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2 border-b border-surface-100 dark:border-surface-800 pb-1">{title}</p>
      {children}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-surface-500 mb-0.5">{label}</p>
      <div className="text-sm font-medium text-surface-900 dark:text-surface-100">{value}</div>
    </div>
  );
}

function EditField({ label, children, colSpan }: { label: string; children: React.ReactNode; colSpan?: boolean }) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-1">{label}</p>
      {children}
    </div>
  );
}
