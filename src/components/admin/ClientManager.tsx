import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import {
  getClients,
  getClient,
  createClient,
  closeClient,
  reactivateClient,
  checkDuplicateClient,
  deleteClient,
  updateClientProfile,
  addClientDisability,
  removeClientDisability,
  type PaginatedClientsResult,
} from '../../lib/api/clients';
import { ApiError } from '../../lib/api';
import type {
  BulkClientRow,
  BulkPreviewResult,
} from '../../lib/api/clients';
import type { ClientListItem, ClientDetail, Gender, ProfileUpdateInput } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import { getMasterItems } from '../../lib/api/master';
import { lookupAdminDistrict } from '../../lib/api/addressLookup';
import type { AdminDistrict, IncomeBracket, DisabilityType } from '../../types/master';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { useConfirm } from '../../hooks/useConfirm';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';
import { useClientBulkUpload } from '../../hooks/useClientBulkUpload';
import ClientBulkRegisterModal from './ClientBulkRegisterModal';


type EditMode = 'none' | 'edit';

export default function ClientManager() {
  const { organization } = useMyOrganization();
  const policy = organization?.clientNumberPolicy ?? 'AUTO';
  const { confirm } = useConfirm();

  const showClientNumber = policy !== 'HIDDEN';
  const requireClientNumber = policy === 'MANUAL';
  const allowClientNumberInput = policy === 'MANUAL' || policy === 'HYBRID';
  const [clients, setClients] = useState<ClientListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 20;

  // 우측 패널
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // 인라인 편집
  const [editMode, setEditMode] = useState<EditMode>('none');
  const [form, setForm] = useState<ProfileUpdateInput>({});
  const [savingProfile, setSavingProfile] = useState(false);
  const [pendingDisability, setPendingDisability] = useState('');
  const [lookingUpDistrict, setLookingUpDistrict] = useState(false);
  // self-heal에서 Kakao 503(키 문제)이 떴는지 — 세션당 한 번만 안내해서 토스트 도배 방지
  const districtConfigWarnedRef = useRef(false);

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
  const [_districts, setDistricts] = useState<AdminDistrict[]>([]);
  const [incomes, setIncomes] = useState<IncomeBracket[]>([]);
  const [disabilityTypes, setDisabilityTypes] = useState<DisabilityType[]>([]);
  const [mastersLoaded, setMastersLoaded] = useState(false);

  // 신규 등록 모달 — 이름·이용자번호 외에 프로필·장애유형까지 한 번에 입력 가능
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newClientNumber, setNewClientNumber] = useState('');
  const [newProfile, setNewProfile] = useState<ProfileUpdateInput>({});
  const [newDisabilities, setNewDisabilities] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [newLookingUpDistrict, setNewLookingUpDistrict] = useState(false);

  // 신규 등록 모달용 행정동 자동 조회. newProfile.adminDistrictName에 결과 채움.
  async function handleLookupDistrictForNew(silent = false) {
    const address = (newProfile.address ?? '').trim();
    if (!address) {
      if (!silent) toast.error('주소를 먼저 입력해주세요.');
      return;
    }
    setNewLookingUpDistrict(true);
    try {
      const result = await lookupAdminDistrict(address);
      if (!result.kakao) {
        if (!silent) toast.error('주소에서 행정동을 찾지 못했습니다.');
        return;
      }
      const name = result.kakao.adminDongName;
      setNewProfile((prev) => ({ ...prev, adminDistrictName: name }));
      if (!silent) toast.success(`행정동: ${name}`);
    } catch (err) {
      if (!silent) toast.error(err instanceof Error ? err.message : '행정동 조회에 실패했습니다.');
    } finally {
      setNewLookingUpDistrict(false);
    }
  }

  function resetCreateForm() {
    setNewName('');
    setNewClientNumber('');
    setNewProfile({});
    setNewDisabilities([]);
  }

  async function openCreate() {
    resetCreateForm();
    setShowCreate(true);
    // 행정동·소득구분·장애유형 셀렉트를 채우기 위해 미리 로드
    await ensureMastersLoaded();
  }

  // 종결 모달
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closureReason, setClosureReason] = useState('');

  // 일괄 등록 모달 — 표 입력 + 엑셀 붙여넣기 → 즉시 등록 (단일 화면)
  const [showBulkRegister, setShowBulkRegister] = useState(false);

  // 일괄 업로드 (단계: 업로드 → 미리보기 → 확정 → 결과). 상태머신은 훅에 위임.
  const bulkUpload = useClientBulkUpload({ onSuccess: () => load() });
  const {
    showBulk,
    setShowBulk,
    bulkStep,
    setBulkStep,
    bulkUploading,
    bulkSubmitting,
    bulkRows,
    bulkPreview,
    bulkResult,
    dbDecisions,
    setDbDecisions,
    groupDecisions,
    setGroupDecisions,
    fileInputRef,
    resetBulk,
    handleBulkUpload,
    handleBulkConfirm,
  } = bulkUpload;

  async function load(pageToLoad = currentPage) {
    setLoading(true);
    try {
      const res = await getClients({
        search: search.trim() || undefined,
        page: pageToLoad,
        limit,
      });
      if (res && typeof res === 'object' && 'clients' in res) {
        const paginated = res as PaginatedClientsResult;
        setClients(paginated.clients);
        setTotal(paginated.total);
      } else {
        const list = (res || []) as ClientListItem[];
        setClients(list);
        setTotal(list.length);
      }
    } catch {
      toast.error('이용자 목록을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }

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
          if (lookup.kakao && lookup.masterMatch) {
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
    } catch {
      toast.error('이용자 정보를 불러오지 못했습니다.');
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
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

  async function ensureMastersLoaded() {
    if (mastersLoaded) return;
    try {
      const [d, i, dt] = await Promise.all([
        getMasterItems<AdminDistrict>('districts'),
        getMasterItems<IncomeBracket>('income-brackets'),
        getMasterItems<DisabilityType>('disability-types'),
      ]);
      setDistricts(d);
      setIncomes(i);
      setDisabilityTypes(dt);
      setMastersLoaded(true);
    } catch {
      toast.error('마스터 데이터를 불러오지 못했습니다.');
    }
  }

  async function enterEdit() {
    if (!detail) return;
    setForm(profileToForm(detail));
    setPendingDisability('');
    await ensureMastersLoaded();
    setEditMode('edit');
  }

  function cancelEdit() {
    if (detail) setForm(profileToForm(detail));
    setPendingDisability('');
    setEditMode('none');
  }

  async function handleProfileSave() {
    if (!detail) return;
    setSavingProfile(true);
    try {
      await updateClientProfile(detail.id, form);
      toast.success('저장되었습니다.');
      setEditMode('none');
      await loadDetail(detail.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAddDisability() {
    if (!detail || !pendingDisability) return;
    try {
      await addClientDisability(detail.id, pendingDisability);
      setPendingDisability('');
      await loadDetail(detail.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '장애유형 추가에 실패했습니다.');
    }
  }

  async function handleRemoveDisability(typeId: string) {
    if (!detail) return;
    try {
      await removeClientDisability(detail.id, typeId);
      await loadDetail(detail.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '장애유형 제거에 실패했습니다.');
    }
  }

  useEffect(() => {
    load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setEditMode('none');
    setPendingDisability('');
    if (selectedId) loadDetail(selectedId);
    else setDetail(null);
    // loadDetail은 컴포넌트 내부 안정 함수 — selectedId 변경 시에만 재호출.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCurrentPage(1);
    load(1);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      toast.error('이름을 입력해주세요.');
      return;
    }
    const trimmedNo = newClientNumber.trim();
    if (requireClientNumber && !trimmedNo) {
      toast.error('이용자번호를 입력해주세요.');
      return;
    }

    // 중복 체크 — 이름·생년월일·전화가 모두 채워졌을 때만 서버에 문의.
    // 셋 다 일치하는 이용자가 있으면 등록을 막고, 직원이 동명이인이라고 판단하면 confirm으로 강행할 수 있게 한다.
    const trimmedPhone = (newProfile.phone ?? '').trim();
    if (newProfile.birthDate && trimmedPhone) {
      try {
        const { duplicate } = await checkDuplicateClient({
          name: trimmed,
          birthDate: newProfile.birthDate,
          phone: trimmedPhone,
        });
        if (duplicate) {
          const ok = await confirm({
            title: '이미 등록된 이용자입니다',
            message: `${duplicate.name} (${duplicate.clientNumber}) — 같은 이름·생년월일·연락처로 ${duplicate.status === 'closed' ? '종결된' : '활성'} 이용자가 있습니다.\n\n그래도 별개로 등록하시겠습니까? (동명이인 등)`,
            confirmText: '그래도 등록',
            cancelText: '취소',
            confirmColor: 'warning',
          });
          if (ok !== true) return;
        }
      } catch {
        // 체크 실패는 등록 자체를 막진 않는다 — 네트워크 오류 등은 무시하고 진행.
      }
    }

    setCreating(true);
    try {
      const created = await createClient({
        name: trimmed,
        ...(allowClientNumberInput && trimmedNo ? { clientNumber: trimmedNo } : {}),
      });

      // 프로필에 값이 하나라도 있으면 같이 저장. 비어있으면 기본 빈 프로필 그대로 둠.
      const profilePayload: ProfileUpdateInput = {};
      if (newProfile.birthDate) profilePayload.birthDate = newProfile.birthDate;
      if (newProfile.gender) profilePayload.gender = newProfile.gender;
      if (newProfile.phone) profilePayload.phone = newProfile.phone;
      if (newProfile.address) profilePayload.address = newProfile.address;
      if (newProfile.adminDistrictName) profilePayload.adminDistrictName = newProfile.adminDistrictName;
      if (newProfile.incomeBracketId) profilePayload.incomeBracketId = newProfile.incomeBracketId;
      if (newProfile.note) profilePayload.note = newProfile.note;
      if (Object.keys(profilePayload).length > 0) {
        try {
          await updateClientProfile(created.id, profilePayload);
        } catch (err) {
          // 프로필 저장 실패해도 본 등록은 성공 — 부분 실패만 경고
          toast.error(err instanceof Error ? err.message : '프로필 저장에 실패했습니다.');
        }
      }

      // 장애유형 등록 (선택된 것 각각)
      for (const typeId of newDisabilities) {
        try {
          await addClientDisability(created.id, typeId);
        } catch (err) {
          // 한 건 실패해도 나머지 진행
          toast.error(err instanceof Error ? err.message : '장애유형 등록에 실패했습니다.');
        }
      }

      toast.success(showClientNumber ? `등록 완료 (이용자번호: ${created.clientNumber})` : '등록되었습니다.');
      resetCreateForm();
      setShowCreate(false);
      await load(1);
      setSelectedId(created.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleStatus() {
    if (!detail) return;
    if (detail.status === 'active') {
      setShowCloseModal(true);
      return;
    }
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


  // 일괄 등록용 엑셀 다운로드.
  // - withExistingData=true: 현재 이용자 목록 + 샘플 1행. 기존 자료 점검·보완용.
  // - withExistingData=false: 헤더 + 샘플 1행만. 신규 등록용.
  // 컬럼 순서: 이름 | (이용자번호) | 생년월일 | 성별 | 연락처 | 주소 | 소득구분 | 장애유형 | 메모
  // 행정동은 주소로부터 추론 가능하므로 템플릿에서 제외 — 등록 후 개별 편집으로 보정.
  function handleDownloadTemplate(withExistingData: boolean) {
    const includeNumber = policy !== 'HIDDEN';
    const header = [
      '이름',
      ...(includeNumber ? ['이용자번호'] : []),
      '생년월일',
      '성별',
      '연락처',
      '주소',
      '소득구분',
      '장애유형',
      '메모',
    ];
    const sampleRow = includeNumber
      ? [
          '홍길동',
          policy === 'MANUAL' ? '2026-001' : '',
          '1950-03-15',
          '남',
          '010-0000-0000',
          '서울특별시 강남구 …',
          '',
          '지체장애',
          '샘플 행 — 작성 후 삭제 가능',
        ]
      : ['홍길동', '1950-03-15', '남', '010-0000-0000', '서울특별시 강남구 …', '', '지체장애', '샘플 행 — 작성 후 삭제 가능'];

    let aoa: (string | undefined)[][];
    let fileNameSuffix: string;
    if (withExistingData) {
      const existing = clients.map((c) => [
        c.name,
        ...(includeNumber ? [c.clientNumber] : []),
        c.profile?.birthDate ? c.profile.birthDate.slice(0, 10) : '',
        c.profile?.gender ? GENDER_LABEL[c.profile.gender] : '',
        c.profile?.phone ?? '',
        '', // 주소 — 목록 API에 없어 비워둠. 다운로드 후 직접 보강.
        '',
        '',
        '',
      ]);
      aoa = [header, ...existing, ...(existing.length === 0 ? [sampleRow] : [])];
      fileNameSuffix = '현재데이터포함';
    } else {
      aoa = [header, sampleRow];
      fileNameSuffix = '빈틀';
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = header.map(() => ({ wch: 14 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '이용자');
    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `이용자_일괄등록_${fileNameSuffix}_${today}.xlsx`);
  }

  async function handleClose() {
    if (!detail) return;
    const reason = closureReason.trim();
    if (!reason) {
      toast.error('종결 사유를 입력해주세요.');
      return;
    }
    try {
      await closeClient(detail.id, reason);
      toast.success('종결 처리되었습니다.');
      setShowCloseModal(false);
      setClosureReason('');
      await Promise.all([load(), loadDetail(detail.id)]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '종결 처리에 실패했습니다.');
    }
  }

  // 이용자 영구 삭제 — 실적·상담 기록이 1건이라도 있으면 서버가 409로 거부한다.
  // 부속 데이터(프로필·장애·상태이력·사업명단)는 onDelete:Cascade로 자동 정리됨.
  async function handleDelete() {
    if (!detail) return;
    const ok = await confirm({
      title: '이용자 삭제',
      message: `${detail.name} 이용자를 완전히 삭제합니다.\n\n실적·상담 기록이 1건이라도 있으면 삭제할 수 없습니다.\n프로필·장애유형·상태 변경 이력·사업 명단은 함께 제거됩니다.\n\n이 작업은 되돌릴 수 없습니다.`,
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

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">이용자 관리</h1>
          <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
            전체: {clients.length}명
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { resetBulk(); setShowBulk(true); }}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
            </svg>
            일괄 업로드
          </button>
          <button
            onClick={async () => { await ensureMastersLoaded(); setShowBulkRegister(true); }}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
            title="표에 직접 입력하거나 엑셀에서 셀 단위로 붙여넣기"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            일괄 등록
          </button>
          <button
            onClick={openCreate}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
          >
            + 신규 등록
          </button>
        </div>
      </div>
      <p className="text-sm text-surface-600 dark:text-surface-400">
        등록된 이용자를 조회하고 새 이용자를 등록합니다.
      </p>

      <form onSubmit={handleSearchSubmit}>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onBlur={() => { setCurrentPage(1); load(1); }}
          placeholder={showClientNumber ? '이름 또는 이용자번호로 검색' : '이름으로 검색'}
          className="w-full px-4 py-2.5 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-4">
        {/* 좌측: 카드 리스트 */}
        <div className="space-y-2">
          {loading ? (
            <p className="text-sm text-surface-500">불러오는 중...</p>
          ) : clients.length === 0 ? (
            <p className="text-sm text-surface-500">조회된 이용자가 없습니다.</p>
          ) : (
            clients.map((c, idx) => {
              const age = computeAge(c.profile?.birthDate);
              const isSelected = c.id === selectedId;
              const rowNumber = (currentPage - 1) * limit + idx + 1;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left px-4 py-3 rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                      : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-surface-400 dark:text-surface-500 tabular-nums w-6 text-right flex-shrink-0">
                      {rowNumber}
                    </span>
                    <div className="w-10 h-10 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-base font-medium text-surface-700 dark:text-surface-200 flex-shrink-0">
                      {c.name.slice(0, 1)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">{c.name}</p>
                      <p className="text-xs text-surface-500 mt-0.5 truncate">
                        {showClientNumber && <span className="font-mono">{c.clientNumber}</span>}
                        {c.profile?.birthDate && (
                          <>{showClientNumber && ' · '}{c.profile.birthDate.slice(0, 10)}{age !== null ? ` (만 ${age}세)` : ''}</>
                        )}
                        {c.profile?.gender && <> · {GENDER_LABEL[c.profile.gender]}</>}
                        {c.profile?.phone && <> · {c.profile.phone}</>}
                        {c.profile?.adminDistrict?.name && <> · {c.profile.adminDistrict.name}</>}
                        {c.profile?.incomeBracket?.name && <> · {c.profile.incomeBracket.name}</>}
                        <> · 등록: {new Date(c.createdAt).toLocaleDateString('ko-KR')}</>
                      </p>
                    </div>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full flex-shrink-0 ${
                        c.status === 'active'
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                          : 'bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-300'
                      }`}
                    >
                      {c.status === 'active' ? '활성' : '종결'}
                    </span>
                  </div>
                </button>
              );
            })
          )}
          
          {/* 모던 프리미엄 페이지네이션 컨트롤 */}
          {total > limit && (
            <div className="flex items-center justify-between pt-4 border-t border-surface-200/50 dark:border-surface-800/50 mt-4 select-none animate-fade-in">
              <span className="text-xs font-medium text-surface-500 dark:text-surface-400">
                전체 {total}명 중 {(currentPage - 1) * limit + 1}-{Math.min(currentPage * limit, total)}명
              </span>
              <div className="flex items-center gap-1.5">
                {/* 이전 페이지 버튼 */}
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => {
                    const prev = Math.max(1, currentPage - 1);
                    setCurrentPage(prev);
                    load(prev);
                  }}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200"
                  aria-label="이전 페이지"
                  style={{ minHeight: '44px', minWidth: '44px' }}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                  </svg>
                </button>

                {/* 페이지 번호 동적 생성 및 매핑 */}
                {(() => {
                  const totalPages = Math.ceil(total / limit);
                  const pages: (number | string)[] = [];
                  const range = 2; // 현재 페이지 앞뒤로 보여줄 범위

                  for (let i = 1; i <= totalPages; i++) {
                    if (
                      i === 1 ||
                      i === totalPages ||
                      (i >= currentPage - range && i <= currentPage + range)
                    ) {
                      pages.push(i);
                    } else if (
                      pages[pages.length - 1] !== '...'
                    ) {
                      pages.push('...');
                    }
                  }

                  return pages.map((p, idx) => {
                    if (p === '...') {
                      return (
                        <span
                          key={`ellipsis-${idx}`}
                          className="w-9 h-9 flex items-center justify-center text-xs font-semibold text-surface-400"
                        >
                          •••
                        </span>
                      );
                    }
                    const isPageSelected = p === currentPage;
                    return (
                      <button
                        key={`page-${p}`}
                        type="button"
                        onClick={() => {
                          setCurrentPage(p as number);
                          load(p as number);
                        }}
                        className={`w-9 h-9 flex items-center justify-center text-xs font-semibold rounded-lg transition-all duration-200 ${
                          isPageSelected
                            ? 'bg-primary-600 text-white shadow-md shadow-primary-500/20'
                            : 'border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700'
                        }`}
                        style={{ minHeight: '44px', minWidth: '44px' }} // 모바일 터치 타겟 최소 규격 확보
                      >
                        {p}
                      </button>
                    );
                  });
                })()}

                {/* 다음 페이지 버튼 */}
                <button
                  type="button"
                  disabled={currentPage >= Math.ceil(total / limit)}
                  onClick={() => {
                    const totalPages = Math.ceil(total / limit);
                    const next = Math.min(totalPages, currentPage + 1);
                    setCurrentPage(next);
                    load(next);
                  }}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200"
                  aria-label="다음 페이지"
                  style={{ minHeight: '44px', minWidth: '44px' }}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                  </svg>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 우측: 상세 패널 */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          {!selectedId ? (
            <div className="border border-dashed border-surface-300 dark:border-surface-700 rounded-lg p-8 text-center min-h-[400px] flex flex-col items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
                <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
              </div>
              <p className="text-sm font-medium text-surface-700 dark:text-surface-300">이용자 정보</p>
              <p className="text-xs text-surface-500 mt-1">왼쪽 목록에서 이용자를 선택하면<br />상세 정보가 표시됩니다</p>
            </div>
          ) : detailLoading || !detail ? (
            <div className="border border-surface-200 dark:border-surface-700 rounded-lg p-6 min-h-[400px] flex items-center justify-center">
              <p className="text-sm text-surface-500">불러오는 중...</p>
            </div>
          ) : (
            <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
              {/* 헤더 */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">이용자 정보</p>
                <button
                  onClick={() => setSelectedId(null)}
                  className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
                  title="닫기"
                >
                  ×
                </button>
              </div>

              <div className="p-4 space-y-5 max-h-[calc(100vh-180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                {/* 아바타 + 이름 */}
                <div className="flex flex-col items-center text-center">
                  <div className="w-20 h-20 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-2xl font-medium text-surface-700 dark:text-surface-200">
                    {detail.name.slice(0, 1)}
                  </div>
                  <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
                    {detail.name}
                  </p>
                  {showClientNumber && (
                    <p className="font-mono text-xs text-surface-500 mt-0.5">{detail.clientNumber}</p>
                  )}
                  
                  {/* 통합 편집 버튼 */}
                  <div className="mt-3 w-full flex justify-end">
                    {editMode === 'edit' ? (
                      <div className="flex gap-2">
                        <button
                          onClick={cancelEdit}
                          disabled={savingProfile}
                          className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded disabled:opacity-50 font-medium transition-colors"
                        >
                          취소
                        </button>
                        <button
                          onClick={handleProfileSave}
                          disabled={savingProfile}
                          className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded disabled:opacity-50 font-medium transition-colors"
                        >
                          {savingProfile ? '저장 중...' : '저장'}
                        </button>
                      </div>
                    ) : (
                      <button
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
                      <EditField label="생년월일">
                        <input
                          type="date"
                          value={form.birthDate ?? ''}
                          onChange={(e) => setForm({ ...form, birthDate: e.target.value || null })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <EditField label="성별">
                        <select
                          value={form.gender ?? ''}
                          onChange={(e) => setForm({ ...form, gender: (e.target.value || null) as Gender | null })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        >
                          <option value="">선택 안 함</option>
                          <option value="male">남</option>
                          <option value="female">여</option>
                          <option value="other">기타</option>
                        </select>
                      </EditField>
                      <EditField label="연락처" colSpan>
                        <input
                          type="text"
                          value={form.phone ?? ''}
                          onChange={(e) => setForm({ ...form, phone: formatPhoneNumber(e.target.value) || null })}
                          placeholder="010-0000-0000"
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <div className="col-span-2">
                        <p className="text-xs text-surface-500 mb-1">장애유형</p>
                        <div className="flex flex-wrap gap-1 mb-2">
                          {detail.disabilities.length === 0 ? (
                            <span className="text-xs text-surface-400">등록된 장애유형 없음</span>
                          ) : (
                            detail.disabilities.map((d) => (
                              <span
                                key={d.disabilityTypeId}
                                className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300"
                              >
                                {d.disabilityType.name}
                                <button
                                  onClick={() => handleRemoveDisability(d.disabilityTypeId)}
                                  className="hover:bg-primary-200 dark:hover:bg-primary-800/50 rounded-full w-4 h-4 flex items-center justify-center"
                                  title="제거"
                                >
                                  ×
                                </button>
                              </span>
                            ))
                          )}
                        </div>
                        {(() => {
                          const registered = new Set(detail.disabilities.map((d) => d.disabilityTypeId));
                          const available = disabilityTypes.filter((t) => !registered.has(t.id));
                          if (available.length === 0) return null;
                          return (
                            <div className="flex gap-2">
                              <select
                                value={pendingDisability}
                                onChange={(e) => setPendingDisability(e.target.value)}
                                className="flex-1 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                              >
                                <option value="">장애유형 선택...</option>
                                {available.map((t) => (
                                  <option key={t.id} value={t.id}>{t.name}</option>
                                ))}
                              </select>
                              <button
                                onClick={handleAddDisability}
                                disabled={!pendingDisability}
                                className="px-3 py-1 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-xs font-medium rounded"
                              >
                                추가
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <InfoRow label="생년월일" value={detail.profile?.birthDate ? detail.profile.birthDate.slice(0, 10) : '-'} />
                      <InfoRow label="성별" value={detail.profile?.gender ? GENDER_LABEL[detail.profile.gender] : '-'} />
                      <InfoRow label="만 나이" value={computeAge(detail.profile?.birthDate) ?? '-'} />
                      <InfoRow label="연락처" value={detail.profile?.phone ?? '-'} />
                      <div className="col-span-2">
                        <p className="text-xs text-surface-500 mb-0.5">장애유형</p>
                        <div className="flex flex-wrap gap-1">
                          {detail.disabilities.length === 0 ? (
                            <span className="text-sm text-surface-400">-</span>
                          ) : (
                            detail.disabilities.map((d) => (
                              <span
                                key={d.disabilityTypeId}
                                className="text-xs px-2 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300"
                              >
                                {d.disabilityType.name}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </Section>

                {/* 추가 정보 */}
                <Section title="추가 정보">
                  {editMode === 'edit' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <EditField label="주소" colSpan>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={form.address ?? ''}
                            onChange={(e) => setForm({ ...form, address: e.target.value || null })}
                            onBlur={() => handleLookupDistrict(true)}
                            placeholder="예: 인천광역시 미추홀구 주안로 100"
                            className="flex-1 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                          />
                          <button
                            type="button"
                            onClick={() => handleLookupDistrict(false)}
                            disabled={lookingUpDistrict || !(form.address ?? '').trim()}
                            className="flex-shrink-0 px-3 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 text-xs font-medium rounded border border-surface-300 dark:border-surface-600 disabled:opacity-50"
                            title="주소로 행정동 다시 찾기"
                          >
                            {lookingUpDistrict ? '찾는 중...' : '다시 찾기'}
                          </button>
                        </div>
                      </EditField>
                      <EditField label="행정동">
                        {/* 주소 blur 시 Kakao로 자동 채움. 결과가 잘못되면 직접 수정 가능. */}
                        <input
                          type="text"
                          value={form.adminDistrictName ?? ''}
                          onChange={(e) =>
                            setForm({ ...form, adminDistrictName: e.target.value || null })
                          }
                          placeholder={lookingUpDistrict ? '찾는 중...' : '주소 입력 시 자동 추론'}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <EditField label="소득구분">
                        <select
                          value={form.incomeBracketId ?? ''}
                          onChange={(e) => setForm({ ...form, incomeBracketId: e.target.value || null })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        >
                          <option value="">선택 안 함</option>
                          {incomes.map((i) => (
                            <option key={i.id} value={i.id}>{i.name}</option>
                          ))}
                        </select>
                      </EditField>
                      <EditField label="메모" colSpan>
                        <textarea
                          value={form.note ?? ''}
                          onChange={(e) => setForm({ ...form, note: e.target.value || null })}
                          rows={2}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="col-span-2">
                          <InfoRow label="주소" value={detail.profile?.address ?? '-'} />
                        </div>
                        <InfoRow label="행정동" value={detail.profile?.adminDistrict?.name ?? '-'} />
                        <InfoRow label="소득구분" value={detail.profile?.incomeBracket?.name ?? '-'} />
                        <InfoRow
                          label="상태"
                          value={
                            <span
                              className={`inline-flex items-center gap-1 text-xs ${
                                detail.status === 'active'
                                  ? 'text-green-700 dark:text-green-300'
                                  : 'text-surface-500'
                              }`}
                            >
                              <span className={`w-2 h-2 rounded-full ${detail.status === 'active' ? 'bg-green-500' : 'bg-surface-400'}`} />
                              {detail.status === 'active' ? '활성' : '종결'}
                            </span>
                          }
                        />
                        <InfoRow label="등록일자" value={new Date(detail.createdAt).toLocaleDateString('ko-KR')} />
                      </div>
                      <StatusHistory detail={detail} />
                    </>
                  )}
                </Section>

                {/* 기관 커스텀 필드 — 설정 > 이용자 추가 필드에서 정의 */}
                {organization?.clientExtraFieldsDef && organization.clientExtraFieldsDef.length > 0 && (
                  <Section title="기관 추가 정보">
                    {editMode === 'edit' ? (
                      <div className="grid grid-cols-2 gap-3">
                        {organization.clientExtraFieldsDef.map((def) => {
                          const current = (form.extraValues ?? {})[def.key];
                          const setValue = (v: string | number | null) => {
                            const next = { ...(form.extraValues ?? {}) };
                            if (v === null || v === '') delete next[def.key];
                            else next[def.key] = v;
                            setForm({ ...form, extraValues: next });
                          };
                          const inputCls =
                            'w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100';
                          const colSpan = def.type === 'textarea' || def.type === 'text';
                          return (
                            <EditField
                              key={def.key}
                              label={`${def.label}${def.required ? ' *' : ''}`}
                              colSpan={colSpan}
                            >
                              {def.type === 'textarea' ? (
                                <textarea
                                  value={typeof current === 'string' ? current : ''}
                                  onChange={(e) => setValue(e.target.value || null)}
                                  rows={2}
                                  className={inputCls}
                                  maxLength={500}
                                />
                              ) : def.type === 'select' ? (
                                <select
                                  value={typeof current === 'string' ? current : ''}
                                  onChange={(e) => setValue(e.target.value || null)}
                                  className={inputCls}
                                >
                                  <option value="">선택 안 함</option>
                                  {def.options?.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              ) : def.type === 'number' ? (
                                <input
                                  type="number"
                                  value={current === undefined || current === null ? '' : String(current)}
                                  onChange={(e) =>
                                    setValue(e.target.value === '' ? null : Number(e.target.value))
                                  }
                                  className={inputCls}
                                />
                              ) : def.type === 'date' ? (
                                <input
                                  type="date"
                                  value={typeof current === 'string' ? current : ''}
                                  onChange={(e) => setValue(e.target.value || null)}
                                  className={inputCls}
                                />
                              ) : (
                                <input
                                  type="text"
                                  value={typeof current === 'string' ? current : ''}
                                  onChange={(e) => setValue(e.target.value || null)}
                                  className={inputCls}
                                  maxLength={500}
                                />
                              )}
                            </EditField>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-3">
                        {organization.clientExtraFieldsDef.map((def) => {
                          const v = detail.profile?.extraValues?.[def.key];
                          const display: React.ReactNode =
                            v === undefined || v === null || v === ''
                              ? '-'
                              : String(v);
                          const colSpan = def.type === 'textarea' || def.type === 'text';
                          return (
                            <div key={def.key} className={colSpan ? 'col-span-2' : ''}>
                              <InfoRow label={def.label} value={display} />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Section>
                )}

                {/* 상태 전환 */}
                <button
                  onClick={handleToggleStatus}
                  className={`w-full px-3 py-2 text-sm font-medium rounded ${
                    detail.status === 'active'
                      ? 'bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100'
                      : 'bg-green-600 hover:bg-green-700 text-white'
                  }`}
                >
                  {detail.status === 'active' ? '종결 처리' : '재활성화'}
                </button>

                {/* 영구 삭제 — 실적·상담 기록 없을 때만 가능. 종결과 별개 */}
                <button
                  onClick={handleDelete}
                  className="w-full px-3 py-2 text-sm font-medium rounded border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20"
                >
                  이용자 삭제
                </button>
                <p className="text-xs text-surface-500 -mt-2">
                  실적·상담 기록이 1건이라도 있으면 삭제되지 않습니다. 종결과 달리 되돌릴 수 없습니다.
                </p>
              </div>
            </div>
          )}
        </aside>
      </div>

      {showCreate && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => { if (!creating) setShowCreate(false); }}
        >
          <div
            className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3 border-b border-surface-200 dark:border-surface-700">
              <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100">
                신규 이용자 등록
              </h2>
              <button
                type="button"
                onClick={() => { if (!creating) setShowCreate(false); }}
                disabled={creating}
                className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 disabled:opacity-50"
                aria-label="닫기"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleCreate} className="flex flex-col overflow-hidden">
              <div className="overflow-y-auto p-5 space-y-5">
                {/* 기본 정보 */}
                <section className="space-y-3">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">기본 정보</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                        이름 <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        autoFocus
                        maxLength={50}
                        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                      />
                    </div>

                    {allowClientNumberInput && (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                          이용자번호 {requireClientNumber ? <span className="text-red-500">*</span> : <span className="text-surface-400">(선택)</span>}
                        </label>
                        <input
                          type="text"
                          value={newClientNumber}
                          onChange={(e) => setNewClientNumber(e.target.value)}
                          maxLength={20}
                          placeholder={requireClientNumber ? '예: 2026-001' : '비우면 자동 생성됩니다'}
                          className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                        />
                      </div>
                    )}
                    {policy === 'AUTO' && (
                      <p className="sm:col-span-2 text-xs text-surface-500">
                        이용자번호는 시스템이 자동 생성합니다 (8자리 영숫자).
                      </p>
                    )}
                    {policy === 'HIDDEN' && (
                      <p className="sm:col-span-2 text-xs text-surface-500">
                        이 기관은 이용자번호를 사용하지 않도록 설정되어 있습니다.
                      </p>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">생년월일</label>
                      <input
                        type="date"
                        value={newProfile.birthDate ?? ''}
                        onChange={(e) => setNewProfile({ ...newProfile, birthDate: e.target.value || null })}
                        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">성별</label>
                      <select
                        value={newProfile.gender ?? ''}
                        onChange={(e) => setNewProfile({ ...newProfile, gender: (e.target.value || null) as Gender | null })}
                        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                      >
                        <option value="">선택 안 함</option>
                        <option value="male">남</option>
                        <option value="female">여</option>
                        <option value="other">기타</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">연락처</label>
                      <input
                        type="text"
                        value={newProfile.phone ?? ''}
                        onChange={(e) => setNewProfile({ ...newProfile, phone: formatPhoneNumber(e.target.value) || null })}
                        placeholder="010-0000-0000"
                        maxLength={20}
                        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                      />
                    </div>
                  </div>
                </section>

                {/* 추가 정보 */}
                <section className="space-y-3 border-t border-surface-200 dark:border-surface-700 pt-4">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">추가 정보</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">주소</label>
                      <input
                        type="text"
                        value={newProfile.address ?? ''}
                        onChange={(e) => setNewProfile({ ...newProfile, address: e.target.value || null })}
                        onBlur={() => handleLookupDistrictForNew(true)}
                        placeholder="예: 인천광역시 미추홀구 주안로 100"
                        maxLength={200}
                        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">행정동</label>
                      <input
                        type="text"
                        value={newProfile.adminDistrictName ?? ''}
                        onChange={(e) => setNewProfile({ ...newProfile, adminDistrictName: e.target.value || null })}
                        placeholder={newLookingUpDistrict ? '찾는 중...' : '주소 입력 시 자동 추론'}
                        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">소득구분</label>
                      <select
                        value={newProfile.incomeBracketId ?? ''}
                        onChange={(e) => setNewProfile({ ...newProfile, incomeBracketId: e.target.value || null })}
                        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                      >
                        <option value="">선택 안 함</option>
                        {incomes.map((i) => (
                          <option key={i.id} value={i.id}>{i.name}</option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">장애유형</label>
                      {disabilityTypes.length === 0 ? (
                        <p className="text-xs text-surface-400 py-1">마스터에 등록된 장애유형이 없습니다.</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {disabilityTypes.map((t) => {
                            const selected = newDisabilities.includes(t.id);
                            return (
                              <button
                                type="button"
                                key={t.id}
                                onClick={() =>
                                  setNewDisabilities((prev) =>
                                    selected ? prev.filter((id) => id !== t.id) : [...prev, t.id],
                                  )
                                }
                                className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                                  selected
                                    ? 'bg-primary-600 border-primary-600 text-white'
                                    : 'bg-white dark:bg-surface-800 border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 hover:border-primary-400'
                                }`}
                              >
                                {t.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">메모</label>
                      <textarea
                        value={newProfile.note ?? ''}
                        onChange={(e) => setNewProfile({ ...newProfile, note: e.target.value || null })}
                        rows={2}
                        maxLength={500}
                        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                      />
                    </div>
                  </div>
                </section>
              </div>

              <div className="flex gap-2 justify-end px-5 py-3 border-t border-surface-200 dark:border-surface-700">
                <button
                  type="button"
                  onClick={() => { if (!creating) setShowCreate(false); }}
                  disabled={creating}
                  className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-sm font-medium rounded"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
                >
                  {creating ? '등록 중...' : '등록'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCloseModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowCloseModal(false)}>
          <div className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-4">
              이용자 종결
            </h2>
            <p className="text-sm text-surface-600 dark:text-surface-400 mb-4">
              종결된 이용자는 새 출석부에 노출되지 않지만, 과거 실적은 그대로 보존됩니다.
            </p>
            <div>
              <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                종결 사유 *
              </label>
              <textarea
                value={closureReason}
                onChange={(e) => setClosureReason(e.target.value)}
                rows={3}
                autoFocus
                maxLength={200}
                placeholder="예: 타지역 전출, 사망, 본인 요청 등"
                className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
              />
            </div>
            <div className="flex gap-2 justify-end pt-4">
              <button
                onClick={() => { setShowCloseModal(false); setClosureReason(''); }}
                className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-sm font-medium rounded"
              >
                취소
              </button>
              <button
                onClick={handleClose}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded"
              >
                종결 처리
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 일괄 등록 모달 — 표 입력 + 엑셀 셀 단위 붙여넣기 (단일 화면) */}
      <ClientBulkRegisterModal
        open={showBulkRegister}
        onClose={() => setShowBulkRegister(false)}
        incomes={incomes}
        onCreated={() => { void load(1); }}
      />

      {showBulk && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => { if (!bulkUploading && !bulkSubmitting) { setShowBulk(false); resetBulk(); } }}
        >
          <div
            className={`bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full ${bulkStep === 'preview' ? 'max-w-3xl' : 'max-w-xl'} max-h-[90vh] overflow-hidden flex flex-col`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3 bg-primary-600 text-white">
              <h2 className="text-base font-semibold flex items-center gap-2">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                이용자 일괄 등록
                {bulkStep === 'preview' && <span className="text-xs font-normal opacity-80">· 중복 확인</span>}
                {bulkStep === 'result' && <span className="text-xs font-normal opacity-80">· 결과</span>}
              </h2>
              <button
                onClick={() => { if (!bulkUploading && !bulkSubmitting) { setShowBulk(false); resetBulk(); } }}
                className="hover:bg-white/10 rounded p-1"
                disabled={bulkUploading || bulkSubmitting}
                aria-label="닫기"
              >
                ×
              </button>
            </div>

            {bulkStep === 'upload' && (
              <>
                <div className="overflow-y-auto p-5 space-y-5">
                  <div className="flex gap-3">
                    <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">1</span>
                    <div className="flex-1 space-y-2">
                      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 다운로드</p>
                      <p className="text-xs text-surface-500">처음 등록하면 <strong>빈 틀</strong>을, 기존 자료를 정리하려면 <strong>현재 데이터 포함</strong>을 받으세요.</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => handleDownloadTemplate(false)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium rounded"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                          </svg>
                          빈 틀 다운로드
                        </button>
                        <button
                          onClick={() => handleDownloadTemplate(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-xs font-medium rounded border border-surface-300 dark:border-surface-600"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                          </svg>
                          현재 데이터 포함 다운로드
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-surface-200 dark:border-surface-700" />

                  <div className="flex gap-3">
                    <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">2</span>
                    <div className="flex-1 space-y-2">
                      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀에 이용자 정보 추가</p>
                      <p className="text-xs text-surface-500">각 열을 아래 형식에 맞게 작성하세요. <strong className="text-surface-900 dark:text-surface-100">이름은 필수</strong>입니다.</p>
                      <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded">
                        <table className="w-full text-xs">
                          <thead className="bg-surface-50 dark:bg-surface-800/50 text-surface-600 dark:text-surface-400">
                            <tr>
                              <th className="px-2 py-1.5 text-left font-medium">이름*</th>
                              <th className="px-2 py-1.5 text-left font-medium">생년월일</th>
                              <th className="px-2 py-1.5 text-left font-medium">성별</th>
                              <th className="px-2 py-1.5 text-left font-medium">장애유형</th>
                            </tr>
                          </thead>
                          <tbody className="text-surface-700 dark:text-surface-300">
                            <tr>
                              <td className="px-2 py-1.5">홍길동</td>
                              <td className="px-2 py-1.5">1950-03-15</td>
                              <td className="px-2 py-1.5">남</td>
                              <td className="px-2 py-1.5">지체장애, 시각장애</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <p className="text-xs text-surface-500">
                        성별: <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">남</code> / <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">여</code> / <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">기타</code> · 장애유형은 쉼표로 구분 · 소득구분·장애유형은 마스터에 등록된 이름과 정확히 일치해야 매칭됩니다. 행정동은 주소를 입력하면 등록 후 개별 편집에서 보정합니다.
                      </p>
                      <p className="text-xs text-primary-700 dark:text-primary-300">
                        💡 <strong>이름 + 생년월일 + 연락처</strong>가 같으면 중복으로 묶입니다. 파일 첨부 후 직접 확인하고 등록 여부를 결정할 수 있습니다.
                      </p>
                      {policy === 'MANUAL' && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          현재 기관 정책: 이용자번호 <strong>수동 입력 필수</strong> — 이용자번호 칸이 비어있는 행은 건너뜁니다.
                        </p>
                      )}
                      {policy === 'HIDDEN' && (
                        <p className="text-xs text-surface-500">
                          현재 기관 정책: 이용자번호 <strong>사용 안 함</strong> — 엑셀에 이용자번호 열은 포함되지 않습니다.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-surface-200 dark:border-surface-700" />

                  <div className="flex gap-3">
                    <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">3</span>
                    <div className="flex-1 space-y-2">
                      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 업로드</p>
                      <label
                        className={`block border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                          bulkUploading
                            ? 'border-surface-300 dark:border-surface-700 opacity-50 cursor-not-allowed'
                            : 'border-surface-300 dark:border-surface-600 hover:border-primary-500 hover:bg-primary-50/30 dark:hover:bg-primary-900/10'
                        }`}
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".xlsx,.xls"
                          disabled={bulkUploading}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleBulkUpload(f);
                          }}
                          className="hidden"
                        />
                        <svg className="w-8 h-8 mx-auto text-surface-400 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
                        </svg>
                        <p className="text-sm font-medium text-surface-700 dark:text-surface-300">
                          {bulkUploading ? '미리보기 준비 중...' : '파일 첨부하기'}
                        </p>
                        <p className="text-xs text-surface-500 mt-1">.xlsx 또는 .xls 파일을 클릭하여 선택하세요</p>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
                  <button
                    onClick={() => { if (!bulkUploading) { setShowBulk(false); resetBulk(); } }}
                    disabled={bulkUploading}
                    className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-sm font-medium rounded"
                  >
                    닫기
                  </button>
                </div>
              </>
            )}

            {bulkStep === 'preview' && bulkPreview && (
              <BulkPreviewView
                preview={bulkPreview}
                rows={bulkRows}
                dbDecisions={dbDecisions}
                setDbDecisions={setDbDecisions}
                groupDecisions={groupDecisions}
                setGroupDecisions={setGroupDecisions}
                submitting={bulkSubmitting}
                onBack={() => setBulkStep('upload')}
                onConfirm={handleBulkConfirm}
              />
            )}

            {bulkStep === 'result' && bulkResult && (
              <>
                <div className="overflow-y-auto p-5 space-y-3">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">등록 결과</p>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300 rounded px-3 py-2">
                      <p className="text-xs">성공</p>
                      <p className="text-lg font-semibold">{bulkResult.successCount}명</p>
                    </div>
                    <div className="bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 rounded px-3 py-2">
                      <p className="text-xs">건너뜀</p>
                      <p className="text-lg font-semibold">{bulkResult.skippedCount}건</p>
                    </div>
                    <div className="bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 rounded px-3 py-2">
                      <p className="text-xs">실패</p>
                      <p className="text-lg font-semibold">{bulkResult.failedCount}건</p>
                    </div>
                  </div>
                  {bulkResult.success.length > 0 && (
                    <div className="text-xs text-surface-600 dark:text-surface-400">
                      신규 {bulkResult.success.filter((s) => s.action === 'create').length}명 ·
                      정보 업데이트 {bulkResult.success.filter((s) => s.action === 'updateExisting').length}명
                    </div>
                  )}
                  {bulkResult.failed.length > 0 && (
                    <div className="max-h-40 overflow-y-auto bg-surface-50 dark:bg-surface-800/50 rounded p-2 text-xs space-y-1">
                      {bulkResult.failed.map((f, i) => (
                        <p key={i} className="text-red-700 dark:text-red-300">
                          행 {f.row} ({f.name || '이름 없음'}): {f.reason}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex justify-end gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
                  <button
                    onClick={() => { setShowBulk(false); resetBulk(); }}
                    className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
                  >
                    닫기
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 일괄 등록 미리보기 화면 — 엑셀 내부 중복 그룹 + DB 중복 후보를 행별로 검토.
// 부모(ClientManager)가 결정 상태를 보유하고, 본 컴포넌트는 그것을 변경한다.
function BulkPreviewView({
  preview,
  rows,
  dbDecisions,
  setDbDecisions,
  groupDecisions,
  setGroupDecisions,
  submitting,
  onBack,
  onConfirm,
}: {
  preview: BulkPreviewResult;
  rows: BulkClientRow[];
  dbDecisions: Record<number, 'skip' | 'updateExisting' | 'create'>;
  setDbDecisions: React.Dispatch<React.SetStateAction<Record<number, 'skip' | 'updateExisting' | 'create'>>>;
  groupDecisions: Record<number, { action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }>;
  setGroupDecisions: React.Dispatch<
    React.SetStateAction<Record<number, { action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }>>
  >;
  submitting: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  // 그룹에 속한 행 인덱스 집합 — 신규 행 카운트에서 제외 + 중복 표시 회피용
  const groupedIndexes = new Set<number>();
  preview.intraGroups.forEach((g) => g.rowIndexes.forEach((i) => groupedIndexes.add(i)));

  const dbMatchRows = preview.rows.filter((p) => p.dbMatch && !groupedIndexes.has(p.index));
  const newRows = preview.rows.filter((p) => !p.dbMatch && !groupedIndexes.has(p.index));

  // 최종 등록 예정 카운트 (현재 결정 기준)
  function estimateFinalCount(): { create: number; update: number; skip: number } {
    let create = 0;
    let update = 0;
    let skip = 0;

    // 그룹: 결정에 따라 카운트
    for (const g of preview.intraGroups) {
      const decision = groupDecisions[g.groupId];
      const memberRows = g.rowIndexes.map((i) => preview.rows.find((p) => p.index === i)!);
      if (!decision || decision.action === 'pickOne' || decision.action === 'merge') {
        const repIdx = decision?.representativeIndex ?? g.rowIndexes[0]!;
        const repPreview = preview.rows.find((p) => p.index === repIdx);
        if (repPreview?.dbMatch) {
          const d = dbDecisions[repIdx] ?? 'skip';
          if (d === 'updateExisting') update++;
          else if (d === 'create') create++;
          else skip++;
        } else {
          create++;
        }
        skip += memberRows.length - 1;
      } else {
        // separate
        for (const mp of memberRows) {
          if (mp?.dbMatch) {
            const d = dbDecisions[mp.index] ?? 'skip';
            if (d === 'updateExisting') update++;
            else if (d === 'create') create++;
            else skip++;
          } else {
            create++;
          }
        }
      }
    }
    // 그룹 밖
    for (const p of preview.rows) {
      if (groupedIndexes.has(p.index)) continue;
      if (p.dbMatch) {
        const d = dbDecisions[p.index] ?? 'skip';
        if (d === 'updateExisting') update++;
        else if (d === 'create') create++;
        else skip++;
      } else {
        create++;
      }
    }
    return { create, update, skip };
  }

  const est = estimateFinalCount();

  function setGroup(
    groupId: number,
    patch: Partial<{ action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }>,
  ) {
    setGroupDecisions((prev) => ({
      ...prev,
      [groupId]: { ...(prev[groupId] ?? { action: 'pickOne', representativeIndex: 0 }), ...patch },
    }));
  }

  function setDb(idx: number, value: 'skip' | 'updateExisting' | 'create') {
    setDbDecisions((prev) => ({ ...prev, [idx]: value }));
  }

  function formatRowSummary(idx: number): string {
    const row = rows[idx];
    if (!row) return '';
    const parts: string[] = [row.name];
    if (row.birthDate) parts.push(row.birthDate);
    if (row.phone) parts.push(row.phone);
    return parts.join(' · ');
  }

  function formatRowExtras(idx: number): string {
    const row = rows[idx];
    if (!row) return '';
    const extras: string[] = [];
    if (row.adminDistrictName) extras.push(`동: ${row.adminDistrictName}`);
    if (row.incomeBracketName) extras.push(`소득: ${row.incomeBracketName}`);
    if (row.address) extras.push(`주소: ${row.address}`);
    if (row.disabilityTypeNames && row.disabilityTypeNames.length > 0) extras.push(`장애: ${row.disabilityTypeNames.join(', ')}`);
    if (row.note) extras.push(`메모: ${row.note}`);
    return extras.join(' · ');
  }

  return (
    <>
      <div className="overflow-y-auto p-5 space-y-5">
        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="bg-surface-100 dark:bg-surface-800 rounded px-2 py-2">
            <p className="text-xs text-surface-500">엑셀 총</p>
            <p className="text-base font-semibold text-surface-900 dark:text-surface-100">{preview.totalRows}행</p>
          </div>
          <div className="bg-green-50 dark:bg-green-900/20 rounded px-2 py-2">
            <p className="text-xs text-green-700 dark:text-green-300">신규 (중복 없음)</p>
            <p className="text-base font-semibold text-green-700 dark:text-green-300">{newRows.length}건</p>
          </div>
          <div className="bg-amber-50 dark:bg-amber-900/20 rounded px-2 py-2">
            <p className="text-xs text-amber-700 dark:text-amber-300">엑셀 내부 중복</p>
            <p className="text-base font-semibold text-amber-700 dark:text-amber-300">{preview.intraGroupCount}그룹</p>
          </div>
          <div className="bg-blue-50 dark:bg-blue-900/20 rounded px-2 py-2">
            <p className="text-xs text-blue-700 dark:text-blue-300">DB 중복 후보</p>
            <p className="text-base font-semibold text-blue-700 dark:text-blue-300">{dbMatchRows.length}건</p>
          </div>
        </div>

        {/* 엑셀 내부 중복 그룹 */}
        {preview.intraGroups.length > 0 && (
          <section className="space-y-3">
            <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
              엑셀 내부 중복 ({preview.intraGroups.length}그룹)
            </p>
            <p className="text-xs text-surface-500">
              <strong>이름·생년월일·연락처</strong>가 모두 같은 행입니다. 처리 방식을 선택하세요.
            </p>
            {preview.intraGroups.map((g) => {
              const decision = groupDecisions[g.groupId] ?? { action: 'pickOne' as const, representativeIndex: g.rowIndexes[0] ?? 0 };
              const firstRow = rows[g.rowIndexes[0] ?? 0];
              return (
                <div key={g.groupId} className="border border-amber-200 dark:border-amber-800/50 rounded-lg p-3 bg-amber-50/30 dark:bg-amber-900/10 space-y-3">
                  <p className="text-sm font-medium text-surface-900 dark:text-surface-100">
                    {firstRow?.name} · {firstRow?.birthDate ?? '생년월일 없음'} · {firstRow?.phone ?? '연락처 없음'}
                    <span className="ml-2 text-xs text-surface-500">({g.rowIndexes.length}개 행)</span>
                  </p>

                  <div className="space-y-1">
                    {(['pickOne', 'merge', 'separate'] as const).map((act) => (
                      <label key={act} className="flex items-start gap-2 cursor-pointer text-sm">
                        <input
                          type="radio"
                          name={`group-${g.groupId}`}
                          checked={decision.action === act}
                          onChange={() => setGroup(g.groupId, { action: act })}
                          className="mt-0.5"
                        />
                        <span className="text-surface-700 dark:text-surface-300">
                          {act === 'pickOne' && <><strong>대표 행만 등록</strong> — 선택한 행만 등록, 나머지는 건너뜀</>}
                          {act === 'merge' && <><strong>병합 등록</strong> — 대표 행의 빈 칸을 다른 행 값으로 채워서 등록</>}
                          {act === 'separate' && <><strong>모두 별개로 등록</strong> — 동명이인일 수도 있으니 따로 등록</>}
                        </span>
                      </label>
                    ))}
                  </div>

                  {(decision.action === 'pickOne' || decision.action === 'merge') && (
                    <div className="border-t border-amber-200 dark:border-amber-800/50 pt-2 space-y-1">
                      <p className="text-xs text-surface-500">대표 행 선택:</p>
                      {g.rowIndexes.map((idx) => (
                        <label key={idx} className="flex items-start gap-2 cursor-pointer text-xs">
                          <input
                            type="radio"
                            name={`group-rep-${g.groupId}`}
                            checked={decision.representativeIndex === idx}
                            onChange={() => setGroup(g.groupId, { representativeIndex: idx })}
                            className="mt-0.5"
                          />
                          <span className="text-surface-700 dark:text-surface-300">
                            <span className="font-mono text-surface-500">행 {idx + 1}</span>
                            {formatRowExtras(idx) ? <> · {formatRowExtras(idx)}</> : <span className="text-surface-400"> · (추가 정보 없음)</span>}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {/* DB 중복 후보 */}
        {dbMatchRows.length > 0 && (
          <section className="space-y-3">
            <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
              기존 이용자와 일치 ({dbMatchRows.length}건)
            </p>
            <p className="text-xs text-surface-500">
              이미 등록된 이용자와 매칭되는 행입니다. 기본은 안전을 위해 <strong>건너뛰기</strong>이며, 필요시 변경하세요.
            </p>
            {dbMatchRows.map((p) => {
              const m = p.dbMatch!;
              const decision = dbDecisions[p.index] ?? 'skip';
              return (
                <div key={p.index} className="border border-blue-200 dark:border-blue-800/50 rounded-lg p-3 bg-blue-50/30 dark:bg-blue-900/10 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <p className="text-surface-500 mb-0.5">엑셀 행 {p.rowNo}</p>
                      <p className="text-surface-900 dark:text-surface-100">{formatRowSummary(p.index)}</p>
                      {formatRowExtras(p.index) && <p className="text-surface-500 mt-0.5">{formatRowExtras(p.index)}</p>}
                    </div>
                    <div>
                      <p className="text-surface-500 mb-0.5">
                        기존 이용자 <span className={`ml-1 px-1.5 py-0.5 rounded ${m.kind === 'exact' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'}`}>{m.kind === 'exact' ? '완전 일치' : '유사 일치'}</span>
                      </p>
                      <p className="text-surface-900 dark:text-surface-100">
                        {m.name} · <span className="font-mono text-surface-500">{m.clientNumber}</span>
                        {m.status === 'closed' && <span className="ml-1 text-xs text-surface-500">(종결)</span>}
                      </p>
                      <p className="text-surface-500 mt-0.5">{[m.birthDate, m.phone].filter(Boolean).join(' · ') || '추가 정보 없음'}</p>
                      <p className="text-surface-500 mt-0.5">{m.reason}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3 pt-1 border-t border-blue-200/60 dark:border-blue-800/40">
                    {(['skip', 'updateExisting', 'create'] as const).map((v) => (
                      <label key={v} className="flex items-center gap-1.5 cursor-pointer text-sm">
                        <input
                          type="radio"
                          name={`db-${p.index}`}
                          checked={decision === v}
                          onChange={() => setDb(p.index, v)}
                        />
                        <span className="text-surface-700 dark:text-surface-300">
                          {v === 'skip' && '건너뛰기'}
                          {v === 'updateExisting' && '기존 정보 업데이트'}
                          {v === 'create' && '별개로 등록 (동명이인)'}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* 신규 — 매칭 없는 행 */}
        {newRows.length > 0 && (
          <section>
            <details>
              <summary className="text-sm font-semibold text-surface-900 dark:text-surface-100 cursor-pointer">
                신규 등록 예정 ({newRows.length}건)
              </summary>
              <div className="mt-2 max-h-40 overflow-y-auto bg-surface-50 dark:bg-surface-800/50 rounded p-2 text-xs space-y-0.5">
                {newRows.map((p) => (
                  <p key={p.index} className="text-surface-700 dark:text-surface-300">
                    행 {p.rowNo}: {formatRowSummary(p.index)}
                  </p>
                ))}
              </div>
            </details>
          </section>
        )}

        {preview.totalRows === 0 && (
          <p className="text-sm text-surface-500">엑셀에서 유효한 행을 찾지 못했습니다.</p>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
        <p className="text-xs text-surface-600 dark:text-surface-400">
          확정 시: <strong className="text-green-700 dark:text-green-300">{est.create}명 신규</strong>
          {est.update > 0 && <> · <strong className="text-blue-700 dark:text-blue-300">{est.update}명 업데이트</strong></>}
          {est.skip > 0 && <> · <strong className="text-surface-500">{est.skip}건 건너뜀</strong></>}
        </p>
        <div className="flex gap-2">
          <button
            onClick={onBack}
            disabled={submitting}
            className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-sm font-medium rounded"
          >
            처음으로
          </button>
          <button
            onClick={onConfirm}
            disabled={submitting || (est.create === 0 && est.update === 0)}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
          >
            {submitting ? '등록 중...' : '확정 등록'}
          </button>
        </div>
      </div>
    </>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">{title}</p>
        {action}
      </div>
      {children}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-surface-500 mb-0.5">{label}</p>
      <div className="text-sm text-surface-900 dark:text-surface-100">{value}</div>
    </div>
  );
}

function EditField({
  label,
  children,
  colSpan,
}: {
  label: string;
  children: React.ReactNode;
  colSpan?: boolean;
}) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-1">{label}</p>
      {children}
    </div>
  );
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
}

function StatusHistory({ detail }: { detail: ClientDetail }) {
  const changes = detail.statusChanges ?? [];
  if (changes.length === 0) return null;

  return (
    <div className="mt-3 pt-3 border-t border-surface-200 dark:border-surface-700">
      <p className="text-xs font-medium text-surface-500 mb-1.5">상태 변경 이력</p>
      <ul className="text-xs space-y-1.5">
        {changes.map((c) => {
          const isClose = c.action === 'close';
          return (
            <li key={c.id} className="flex gap-2">
              <span className={`flex-shrink-0 ${isClose ? 'text-surface-400' : 'text-green-500'}`}>●</span>
              <div className="flex-1">
                <span className="text-surface-700 dark:text-surface-300 font-medium">
                  {isClose ? '종결' : '재활성화'}
                </span>
                {c.user && (
                  <span className="text-surface-600 dark:text-surface-400"> · {c.user.name}</span>
                )}
                <span className="text-surface-500"> · {formatDateTime(c.createdAt)}</span>
                {isClose && c.reason && (
                  <p className="text-surface-500 mt-0.5">사유: {c.reason}</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
