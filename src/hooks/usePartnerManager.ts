import { useEffect, useState, useRef } from 'react';
import toast from 'react-hot-toast';
import { getPartners, createPartner, updatePartner, deletePartner } from '../lib/api/partners';
import { getMasterItems } from '../lib/api/master';
import type { Partner, CreatePartnerInput } from '../types/partner';
import type { PartnerType } from '../types/master';
import { useConfirm } from './useConfirm';
import { getApiErrorMessage } from '../lib/api/errorMessage';

type ActiveFilter = 'all' | 'active' | 'inactive';

export const EMPTY_FORM: CreatePartnerInput = { name: '', partnerTypeId: '', contactName: '', phone: '', isActive: true };

export function usePartnerManager() {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [types, setTypes] = useState<PartnerType[]>([]);
  const [loading, setLoading] = useState(true);
  // 목록 페칭 실패를 화면에 남긴다 — 사라지는 토스트로는 "데이터 없음"과 구분되지 않는다.
  const [error, setError] = useState<string | null>(null);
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

  async function loadPartners() {
    setLoading(true);
    setError(null);
    try {
      const p = await getPartners({
        isActive: activeFilter === 'all' ? undefined : activeFilter === 'active',
        search: search.trim() || undefined,
      });
      setPartners(p);
    } catch (err) {
      setError(getApiErrorMessage(err, '단체 목록을 불러오지 못했습니다.'));
      setPartners([]);
    } finally {
      setLoading(false);
    }
  }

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
    setLoading(true);
    try {
      await Promise.all([
        loadMasterData(),
        loadPartners()
      ]);
    } catch {
      // 에러 처리는 개별 함수 내부에서 진행함
    } finally {
      setLoading(false);
    }
  }

  // 마운트 시엔 마스터 데이터만 로드한다. 목록(loadPartners)은 아래 activeFilter
  // 이펙트가 마운트 시점에도 실행하므로, 여기서 load()를 호출하면 getPartners가 중복 호출된다.
  useEffect(() => {
    loadMasterData();
  }, []);

  useEffect(() => {
    loadPartners();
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
    handleDelete
  };
}
