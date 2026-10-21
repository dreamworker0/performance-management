import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useAsyncData } from '../../../hooks/useAsyncData';
import {
  getClients,
  getClient,
  closeClient,
  reactivateClient,
  deleteClient,
  updateClientProfile,
  updateClient,
  bulkCloseClients,
  bulkDeleteClients,
  type PaginatedClientsResult,
  type BulkActionResult,
} from '../../../lib/api/clients';
import { ApiError } from '../../../lib/api';
import { getApiErrorMessage } from '../../../lib/api/errorMessage';
import type { ClientAgeFilter } from '../../../../shared/ageBand';
import type {
  ClientListItem,
  ClientDetail,
  ProfileUpdateInput,
  Gender,
} from '../../../types/client';
import { birthDateError } from '../../../types/client';
import { getMasterItems } from '../../../lib/api/master';
import { lookupAdminDistrict } from '../../../lib/api/addressLookup';
import type { AdminDistrict, IncomeBracket } from '../../../types/master';
import { useConfirm } from '../../../hooks/useConfirm';

export type EditMode = 'none' | 'edit';

/** 첫 로드 전·실패 시의 빈 목록 — 매 렌더 새 배열을 만들면 목록 행이 통째로 다시 그려진다. */
const EMPTY_CLIENTS: ClientListItem[] = [];

/** 목록 화면의 항목별 필터. 고른 항목은 AND로 누적된다. */
export interface ClientFilters {
  status?: 'active' | 'closed';
  adminDistrictId?: string;
  incomeBracketId?: string;
  gender?: Gender;
  /**
   * 연령대(만 나이). 서버가 생년월일 범위로 바꿔 거른다 — 페이지네이션이 맞아야 해서다.
   * 'none'은 "생년월일 없음". 범위로는 절대 걸리지 않는 값이라 서버가 null 조건으로 바꾼다.
   */
  ageBand?: ClientAgeFilter;
}

function profileToForm(c: ClientDetail): ProfileUpdateInput {
  return {
    gender: c.profile?.gender ?? null,
    birthDate: c.profile?.birthDate ? c.profile.birthDate.slice(0, 10) : null,
    phone: c.profile?.phone ?? null,
    address: c.profile?.address ?? null,
    // 화면에선 이름 기반으로 다루고, 서버가 ID로 변환. id 필드는 더 이상 사용 안 함.
    adminDistrictName: c.profile?.adminDistrict?.name ?? null,
    incomeBracketId: c.profile?.incomeBracketId ?? null,
    note: c.profile?.note ?? null,
    // 기관 커스텀 필드는 PATCH 시 함께 전송돼야 일부 필드만 수정해도 나머지 값이 보존된다.
    extraValues: c.profile?.extraValues ?? null,
  };
}

export function useClientManager() {
  const { confirm } = useConfirm();

  // 목록 페칭 실패를 화면에 남긴다 — 토스트만 띄우면 사라진 뒤 "데이터 없음"으로 보인다.
  // useAsyncData는 실패 여부(boolean)만 주므로 문구는 여기서 들고 있는다.
  const [errorMessage, setErrorMessage] = useState('이용자 목록을 불러오지 못했습니다.');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ClientFilters>({});
  const [currentPage, setCurrentPage] = useState(1);
  const limit = 20;

  // 체크박스 선택 — 페이지를 넘겨도 유지된다(선택 해제는 명시적으로만).
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkProcessing, setBulkProcessing] = useState(false);

  // 우측 패널
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // 인라인 편집
  const [editMode, setEditMode] = useState<EditMode>('none');
  const [form, setForm] = useState<ProfileUpdateInput>({});
  // 이름은 프로필이 아니라 Client 본체에 있어 저장 경로가 따로다(PATCH /clients/:id).
  const [nameDraft, setNameDraft] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [lookingUpDistrict, setLookingUpDistrict] = useState(false);
  // self-heal에서 Kakao 503(키 문제)이 떴는지 — 세션당 한 번만 안내해서 토스트 도배 방지
  const districtConfigWarnedRef = useRef(false);

  const [incomes, setIncomes] = useState<IncomeBracket[]>([]);
  const [districts, setDistricts] = useState<AdminDistrict[]>([]);
  const [mastersLoaded, setMastersLoaded] = useState(false);

  // 조회 조건은 state가 아니라 ref로 읽는다.
  //
  // 이 화면은 "상태를 먼저 바꾸고 곧바로 load(새값)을 부르는" 관례로 돌아간다
  // (페이지 이동·필터 선택·검색 제출이 전부 그렇다). 상태 반영을 기다리지 않고 새 값을
  // 인자로 받아 그 자리에서 조회하려는 것이다. 그래서 조건을 useAsyncData의 의존성으로
  // 올리지 않는다 — 올리면 setCurrentPage와 load(page)가 각각 한 번씩, 모두 두 번 나간다.
  // 대신 load가 인자로 받은 값을 ref에 먼저 쓰고 refresh를 부른다. 화면 쪽 호출 관례는
  // 그대로 두면서 언마운트 가드와 경쟁 응답 처리만 얻는다.
  const searchRef = useRef(search);
  const pageRef = useRef(currentPage);
  const filtersRef = useRef(filters);
  useEffect(() => { searchRef.current = search; }, [search]);
  useEffect(() => { pageRef.current = currentPage; }, [currentPage]);
  useEffect(() => { filtersRef.current = filters; }, [filters]);

  const fetchClients = useCallback(async () => {
    const f = filtersRef.current;
    const res = await getClients({
      search: searchRef.current.trim() || undefined,
      page: pageRef.current,
      limit,
      status: f.status,
      adminDistrictId: f.adminDistrictId,
      incomeBracketId: f.incomeBracketId,
      gender: f.gender,
      ageBand: f.ageBand,
    });
    if (res && typeof res === 'object' && 'clients' in res) {
      const paginated = res as PaginatedClientsResult;
      return { clients: paginated.clients, total: paginated.total };
    }
    const list = (res || []) as ClientListItem[];
    return { clients: list, total: list.length };
  }, []);

  const { data, loading, error: failed, refresh } = useAsyncData(fetchClients, {
    // 화면에 남는 에러 상태로 처리한다(ListStateView). 사라지는 토스트로는
    // 사용자가 실패를 "조회 결과 없음"으로 오해한다.
    onError: (err) => setErrorMessage(getApiErrorMessage(err, '이용자 목록을 불러오지 못했습니다.')),
  });

  // 실패하면 목록을 비운다 — 옛 목록이 남으면 "실패했는데 데이터가 있는" 화면이 된다.
  const clients = failed ? EMPTY_CLIENTS : data?.clients ?? EMPTY_CLIENTS;
  const total = failed ? 0 : data?.total ?? 0;
  const error = failed ? errorMessage : null;

  // filtersToUse: 필터를 막 바꾼 직후에는 state 반영 전이라 새 값을 직접 넘긴다.
  const load = useCallback(
    (pageToLoad?: number, filtersToUse?: ClientFilters) => {
      if (pageToLoad !== undefined) pageRef.current = pageToLoad;
      if (filtersToUse !== undefined) filtersRef.current = filtersToUse;
      return refresh();
    },
    [refresh],
  );

  async function loadDetail(id: string) {
    setDetailLoading(true);
    try {
      let c = await getClient(id);
      // Self-heal: 주소가 있지만 행정동이 비어있으면 Kakao로 자동 추론 후 저장.
      // 기존 데이터·수동 입력 누락 케이스를 첫 조회 시점에 한 번에 보정한다.
      const profileAddress = c.profile?.address;
      if (profileAddress && !c.profile?.adminDistrict) {
        try {
          const lookup = await lookupAdminDistrict(profileAddress);
          // 마스터에 아직 없는 행정동(masterMatch: null)도 이름으로 저장한다 — 조회는 마스터를
          // 만들지 않고, 프로필 저장이 이름으로 찾거나 만든다.
          if (lookup.kakao) {
            await updateClientProfile(id, { adminDistrictName: lookup.kakao.adminDongName });
            c = await getClient(id);
          } else {
            // Kakao가 주소를 인식하지 못함 — 괄호·아파트 동호수 등 비표준 형식 가능성
            console.info('[행정동 자동 조회] Kakao 결과 없음', {
              address: profileAddress,
              힌트: '"(아파트명)" "110-509" 같은 부속 정보를 빼면 인식되는 경우 많음',
            });
          }
        } catch (err) {
          // 진단용: ApiError.body에 서버가 담은 추가 필드(kakaoDetail, keyLength, keyPrefix)가 들어있다.
          const apiErr = err instanceof ApiError ? err : null;
          console.warn('[행정동 자동 조회 실패]', {
            status: apiErr?.status,
            message: err instanceof Error ? err.message : String(err),
            address: profileAddress,
            body: apiErr?.body,
          });
          // 503(설정 문제)는 세션당 한 번만 알려준다. 그 외(네트워크 등)는 무음.
          if (apiErr?.status === 503 && !districtConfigWarnedRef.current) {
            districtConfigWarnedRef.current = true;
            toast.error(apiErr.message || '행정동 자동 조회가 비활성화되어 있습니다.', {
              duration: 6000,
            });
          }
        }
      }
      setDetail(c);
      setForm(profileToForm(c));
      setNameDraft(c.name);
    } catch {
      toast.error('이용자 정보를 불러오지 못했습니다.');
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }

  async function ensureMastersLoaded() {
    if (mastersLoaded) return;
    try {
      const i = await getMasterItems<IncomeBracket>('income-brackets');
      setIncomes(i);
      setMastersLoaded(true);
    } catch {
      toast.error('마스터 데이터를 불러오지 못했습니다.');
    }
  }

  // 필터 바의 선택지(행정동·소득구분)는 화면 진입 시 바로 필요하다.
  async function loadFilterMasters() {
    try {
      const [d, i] = await Promise.all([
        getMasterItems<AdminDistrict>('districts'),
        getMasterItems<IncomeBracket>('income-brackets'),
      ]);
      setDistricts(d);
      setIncomes(i);
      setMastersLoaded(true);
    } catch {
      // 필터 선택지가 없어도 목록 자체는 쓸 수 있으므로 조용히 넘어간다.
    }
  }

  /** 항목 하나를 고른다. 빈 값이면 그 항목만 해제. 나머지 필터는 유지된다. */
  function applyFilter<K extends keyof ClientFilters>(key: K, value: ClientFilters[K]) {
    const next: ClientFilters = { ...filters };
    if (value) next[key] = value;
    else delete next[key];
    setFilters(next);
    setCurrentPage(1);
    void load(1, next);
  }

  function clearFilters() {
    setFilters({});
    setCurrentPage(1);
    void load(1, {});
  }

  // 주소 → 행정동 자동 조회 (편집 모드용). form.adminDistrictName에 결과 채움.
  // silent=true 면 빈 주소나 실패에 대해 토스트를 띄우지 않음 (blur 트리거).
  async function handleLookupDistrict(silent = false) {
    const address = (form.address ?? '').trim();
    if (!address) {
      if (!silent) toast.error('주소를 먼저 입력해주세요.');
      return;
    }
    setLookingUpDistrict(true);
    try {
      const result = await lookupAdminDistrict(address);
      if (!result.kakao) {
        if (!silent) toast.error('주소에서 행정동을 찾지 못했습니다.');
        return;
      }
      const name = result.kakao.adminDongName;
      setForm((prev) => ({ ...prev, adminDistrictName: name }));
      if (!silent) toast.success(`행정동: ${name}`);
    } catch (err) {
      if (!silent) toast.error(err instanceof Error ? err.message : '행정동 조회에 실패했습니다.');
    } finally {
      setLookingUpDistrict(false);
    }
  }

  async function enterEdit() {
    if (!detail) return;
    setForm(profileToForm(detail));
    setNameDraft(detail.name);
    await ensureMastersLoaded();
    setEditMode('edit');
  }

  function cancelEdit() {
    if (detail) {
      setForm(profileToForm(detail));
      setNameDraft(detail.name);
    }
    setEditMode('none');
  }

  async function handleProfileSave() {
    if (!detail) return;

    const name = nameDraft.trim();
    if (!name) {
      toast.error('이름을 입력해주세요.');
      return;
    }
    const nameChanged = name !== detail.name;

    // 있던 생년월일을 지우고 저장하는 길을 막는다. 신규 등록에서만 필수로 두면
    // 등록한 뒤 편집에서 지우면 그만이라, 중복 확인 기준이 다시 사라진다.
    const birthError = birthDateError(form.birthDate, {
      previous: detail.profile?.birthDate?.slice(0, 10) ?? null,
    });
    if (birthError) {
      toast.error(birthError);
      return;
    }

    setSavingProfile(true);
    try {
      await updateClientProfile(detail.id, form);
      if (nameChanged) await updateClient(detail.id, { name });
      toast.success('저장되었습니다.');
      setEditMode('none');
      // 이름은 왼쪽 목록에도 보이므로 바뀌었으면 목록도 다시 받는다.
      await Promise.all([loadDetail(detail.id), nameChanged ? load(currentPage) : undefined]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSavingProfile(false);
    }
  }

  // 목록 첫 조회는 useAsyncData가 마운트 시 스스로 한다. 여기서는 필터 선택지만 받는다.
  useEffect(() => {
    void loadFilterMasters();

  }, []);

  useEffect(() => {
    setEditMode('none');
    if (selectedId) loadDetail(selectedId);
    else setDetail(null);
    // loadDetail은 컴포넌트 내부 안정 함수 — selectedId 변경 시에만 재호출.
  }, [selectedId]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCurrentPage(1);
    load(1);
  }

  // 종결은 모달에서 사유 입력 후 호출됨. 활성 → 종결 전환 자체는 부모가 모달을 띄움.
  async function reactivate() {
    if (!detail) return;
    const ok = await confirm({
      message: '재활성화 하시겠습니까?',
    });
    if (!ok) return;
    try {
      await reactivateClient(detail.id);
      toast.success('재활성화 되었습니다.');
      await Promise.all([load(currentPage), loadDetail(detail.id)]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '재활성화에 실패했습니다.');
    }
  }

  async function handleCloseConfirm(reason: string): Promise<boolean> {
    if (!detail) return false;
    try {
      await closeClient(detail.id, reason);
      toast.success('종결 처리되었습니다.');
      await Promise.all([load(), loadDetail(detail.id)]);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '종결 처리에 실패했습니다.');
      return false;
    }
  }

  // 이용자 영구 삭제 — 실적·상담 기록이 1건이라도 있으면 서버가 409로 거부한다.
  // 부속 데이터(프로필·상태이력·사업명단)는 onDelete:Cascade로 자동 정리됨.
  async function handleDelete() {
    if (!detail) return;
    const ok = await confirm({
      title: '이용자 삭제',
      message: `${detail.name} 이용자를 완전히 삭제합니다.\n\n실적·상담 기록이 1건이라도 있으면 삭제할 수 없습니다.\n프로필·상태 변경 이력·사업 명단은 함께 제거됩니다.\n\n이 작업은 되돌릴 수 없습니다.`,
      confirmText: '삭제',
      cancelText: '취소',
      confirmColor: 'danger',
    });
    if (ok !== true) return;

    try {
      await deleteClient(detail.id);
      toast.success('삭제되었습니다.');
      setSelectedId(null);
      setDetail(null);
      await load();
    } catch (err) {
      // 서버가 409로 차단한 경우 안내 — apiFetch 에러 메시지가 그대로 옴
      toast.error(err instanceof Error ? err.message : '삭제에 실패했습니다.');
    }
  }

  // ── 체크박스 선택 ─────────────────────────────────────────────
  // 목록 행이 React.memo라 identity가 흔들리면 매 렌더마다 전 행이 다시 그려진다.
  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // "전체 선택"은 현재 페이지 한정 — 보이지 않는 이용자가 딸려 들어가면 위험하다.
  const allOnPageSelected = clients.length > 0 && clients.every((c) => selectedIds.has(c.id));

  function toggleSelectAll() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (clients.length > 0 && clients.every((c) => next.has(c.id))) {
        clients.forEach((c) => next.delete(c.id));
      } else {
        clients.forEach((c) => next.add(c.id));
      }
      return next;
    });
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  // 건별 결과를 요약해 알리고, 성공분만 선택에서 뺀다.
  // 실패분을 남겨야 무엇이 왜 안 됐는지 확인하고 다시 처리할 수 있다.
  function reportBulkResult(result: BulkActionResult, verb: string) {
    if (result.ok.length > 0) toast.success(`${result.ok.length}명을 ${verb}했습니다.`);
    if (result.failed.length > 0) {
      const nameOf = (id: string) => clients.find((c) => c.id === id)?.name ?? id;
      const head = result.failed
        .slice(0, 3)
        .map((f) => `${nameOf(f.id)}(${f.error})`)
        .join(', ');
      const rest = result.failed.length > 3 ? ` 외 ${result.failed.length - 3}건` : '';
      toast.error(`${result.failed.length}명은 처리하지 못했습니다 — ${head}${rest}`, {
        duration: 8000,
      });
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      result.ok.forEach((id) => next.delete(id));
      return next;
    });
  }

  async function handleBulkClose(reason: string): Promise<boolean> {
    const ids = [...selectedIds];
    if (ids.length === 0) return false;
    setBulkProcessing(true);
    try {
      const result = await bulkCloseClients(ids, reason);
      reportBulkResult(result, '종결');
      await load(currentPage);
      if (selectedId && result.ok.includes(selectedId)) await loadDetail(selectedId);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '일괄 종결에 실패했습니다.');
      return false;
    } finally {
      setBulkProcessing(false);
    }
  }

  async function handleBulkDelete() {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    const ok = await confirm({
      title: '이용자 일괄 삭제',
      message: `선택한 ${ids.length}명을 완전히 삭제합니다.\n\n실적·상담 기록이 있는 이용자는 삭제되지 않고, 건별로 사유가 표시됩니다.\n프로필·상태 변경 이력·사업 명단은 함께 제거됩니다.\n\n이 작업은 되돌릴 수 없습니다.`,
      confirmText: '삭제',
      cancelText: '취소',
      confirmColor: 'danger',
    });
    if (ok !== true) return;

    setBulkProcessing(true);
    try {
      const result = await bulkDeleteClients(ids);
      reportBulkResult(result, '삭제');
      if (selectedId && result.ok.includes(selectedId)) {
        setSelectedId(null);
        setDetail(null);
      }
      await load(currentPage);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '일괄 삭제에 실패했습니다.');
    } finally {
      setBulkProcessing(false);
    }
  }

  return {
    // 목록/쿼리
    clients,
    loading,
    error,
    retry: () => { void load(); },
    search,
    setSearch,
    filters,
    applyFilter,
    clearFilters,
    currentPage,
    setCurrentPage,
    total,
    limit,
    load,
    handleSearchSubmit,
    // 체크박스 선택·일괄 처리
    selectedIds,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    allOnPageSelected,
    bulkProcessing,
    handleBulkClose,
    handleBulkDelete,
    // 선택/상세
    selectedId,
    setSelectedId,
    detail,
    detailLoading,
    // 인라인 편집
    editMode,
    form,
    setForm,
    nameDraft,
    setNameDraft,
    savingProfile,
    enterEdit,
    cancelEdit,
    handleProfileSave,
    // 행정동 조회
    lookingUpDistrict,
    handleLookupDistrict,
    // 마스터
    incomes,
    districts,
    ensureMastersLoaded,
    // 도메인 액션
    reactivate,
    handleCloseConfirm,
    handleDelete,
  };
}
