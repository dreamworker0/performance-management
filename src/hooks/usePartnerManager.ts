import { useCallback, useEffect, useState, useRef } from 'react';
import toast from 'react-hot-toast';
import { useAsyncData } from './useAsyncData';
import { getPartners, createPartner, updatePartner, deletePartner } from '../lib/api/partners';
import { getMasterItems } from '../lib/api/master';
import type { CreatePartnerInput } from '../types/partner';
import type { PartnerType } from '../types/master';
import { useConfirm } from './useConfirm';
import { getApiErrorMessage } from '../lib/api/errorMessage';

type ActiveFilter = 'all' | 'active' | 'inactive';

export const EMPTY_FORM: CreatePartnerInput = { name: '', partnerTypeIds: [], contactName: '', phone: '', isActive: true };

export function usePartnerManager() {
  const [types, setTypes] = useState<PartnerType[]>([]);
  // 목록 페칭 실패를 화면에 남긴다 — 사라지는 토스트로는 "데이터 없음"과 구분되지 않는다.
  // useAsyncData는 실패 여부(boolean)만 주므로 문구는 여기서 들고 있는다.
  const [errorMessage, setErrorMessage] = useState('단체 목록을 불러오지 못했습니다.');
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
  // 다른 단체와 합치기 창
  const [showMerge, setShowMerge] = useState(false);

  // 검색어는 의존성이 아니다 — 입력할 때마다 조회하지 않고, 제출·포커스아웃에서
  // load()가 불릴 때 그 시점 값을 쓴다(예전 loadPartners가 매 렌더 새로 만들어지며
  // 최신 search를 클로저로 잡던 것과 같은 동작이다).
  const searchRef = useRef(search);
  useEffect(() => { searchRef.current = search; }, [search]);

  // 필터를 빠르게 바꾸면 요청이 겹친다 — 먼저 보낸 필터의 응답이 늦게 도착해도
  // 화면을 덮어쓰지 않아야 한다. useAsyncData가 마지막 요청만 반영한다.
  const fetchPartners = useCallback(
    () => getPartners({
      isActive: activeFilter === 'all' ? undefined : activeFilter === 'active',
      search: searchRef.current.trim() || undefined,
    }),
    [activeFilter],
  );
  const { data, loading, error: failed, refresh: loadPartners } = useAsyncData(fetchPartners, {
    onError: (err) => setErrorMessage(getApiErrorMessage(err, '단체 목록을 불러오지 못했습니다.')),
  });

  // 실패하면 빈 목록을 보여준다 — 옛 목록이 남으면 "실패했는데 데이터가 있는" 화면이 된다.
  const partners = failed ? [] : data ?? [];
  const error = failed ? errorMessage : null;

  const detail = partners.find((p) => p.id === selectedId);

  const hasLoadedMaster = useRef(false);
  async function loadMasterData() {
    if (hasLoadedMaster.current) return;
    try {
      const t = await getMasterItems<PartnerType>('partner-types');
      setTypes(t);
      hasLoadedMaster.current = true;
    } catch {
      toast.error('단체 유형 데이터를 불러오지 못했습니다.');
    }
  }

  async function load() {
    // loading은 loadPartners(useAsyncData)가 관리한다 — 여기서 다시 세우면
    // 늦게 끝난 마스터 조회가 목록의 loading을 뒤늦게 내리는 경우가 생긴다.
    await Promise.all([
      loadMasterData(),
      loadPartners(),
    ]).catch(() => {
      // 에러 처리는 개별 함수 내부에서 진행함
    });
  }

  // 마운트 시엔 마스터 데이터만 로드한다. 목록은 useAsyncData가 activeFilter가
  // 바뀔 때(마운트 포함) 스스로 부르므로, 여기서 load()를 호출하면 중복 호출된다.
  useEffect(() => {
    loadMasterData();
  }, []);

  function openCreate() {
    setForm({ ...EMPTY_FORM, partnerTypeIds: types[0] ? [types[0].id] : [] });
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
    if (form.partnerTypeIds.length === 0) { toast.error('단체유형을 하나 이상 골라주세요.'); return; }
    try {
      await createPartner({
        name,
        partnerTypeIds: form.partnerTypeIds,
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
      partnerTypeIds: detail.partnerTypes.map((t) => t.id),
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
    if (editForm.partnerTypeIds.length === 0) { toast.error('단체유형을 하나 이상 골라주세요.'); return; }
    setSaving(true);
    try {
      await updatePartner(selectedId, {
        name,
        partnerTypeIds: editForm.partnerTypeIds,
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

  // 합친 뒤 — 흡수된 단체는 지워졌고 남긴 단체의 유형·실적이 늘었다. 목록을 다시 읽는다.
  async function handleMerged() {
    setEditMode('none');
    await load();
  }

  return {
    partners,
    types,
    loading,
    error,
    retry: () => { void loadPartners(); },
    activeFilter,
    setActiveFilter,
    search,
    setSearch,
    showForm,
    form,
    setForm,
    selectedId,
    setSelectedId,
    editMode,
    setEditMode,
    editForm,
    setEditForm,
    saving,
    detail,
    load,
    openCreate,
    closeForm,
    handleCreateSubmit,
    enterEdit,
    cancelEdit,
    handleSaveEdit,
    handleDelete,
    showMerge,
    openMerge: () => setShowMerge(true),
    closeMerge: () => setShowMerge(false),
    handleMerged,
  };
}
