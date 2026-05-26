import { useState, useEffect } from 'react';
import useEmployeeManager from '../../hooks/useEmployeeManager';
import { useAuth } from '../../hooks/useAuth';
import { SkeletonList, SkeletonBox } from '../common/Skeleton';
import EmployeeListItem from './EmployeeListItem';
import { createMasterItem, deleteMasterItem } from '../../lib/api/master';
import toast from 'react-hot-toast';
import { useConfirm } from '../../hooks/useConfirm';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';
import type { UserRole, EmploymentStatus, AdminPageKey, AdminPagePermissionLevel } from '../../types/user';
import EmptyDetailPanel from '../common/EmptyDetailPanel';

const PAGE_LABELS: Record<string, string> = {
    dashboard: '📊 실적 현황판',
    employees: '👥 직원 관리',
    clients: '👤 이용자 관리',
    partners: '🏢 단체 관리',
    categories: '📂 사업 관리',
    records: '✏️ 실적 입력',
    'bulk-records': '📦 대량 실적 입력',
    enrollments: '📅 출석부 관리',
    progress: '📈 진척률',
    master: '⚙️ 마스터 데이터',
};

export default function EmployeeManager() {
    const {
        organization, loading,
        showAddForm, setShowAddForm,
        newEmployee, setNewEmployee,
        copiedType, regenerating,
        searchQuery, setSearchQuery,
        filteredUnifiedList, stats,
        teams, selectedEmployee, setSelectedEmployee,
        getEmployeeEmoji, handleUpdateEmployee,
        handleAddEmployee, handleCopyInviteCode, handleRegenerateCode,
        handleDeleteEmployee, handleChangeRole,
        handleDeletePreRegistered, handleRestoreEmployee,
        handleUpdatePagePermissions,
        fetchData
    } = useEmployeeManager();
    const { userData } = useAuth();
    const selfUid = userData?.uid;
    const { confirm } = useConfirm();

    // 부서/팀 관리 모달 상태
    const [showTeamModal, setShowTeamModal] = useState(false);
    const [newTeamName, setNewTeamName] = useState('');
    const [savingTeam, setSavingTeam] = useState(false);

    // 직원 초대 섹션 접기 상태 (기본값: 접힘, localStorage 연동)
    const [isInviteCollapsed, setIsInviteCollapsed] = useState(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('employee_invite_collapsed');
            return saved !== null ? JSON.parse(saved) : true;
        }
        return true;
    });

    // 상태 변경 시 localStorage에 저장
    useEffect(() => {
        localStorage.setItem('employee_invite_collapsed', JSON.stringify(isInviteCollapsed));
    }, [isInviteCollapsed]);

    // 우측 상세 패널 편집 폼 상태
    const [detailForm, setDetailForm] = useState({
        name: '',
        phone: '',
        teamId: '',
        role: 'employee' as UserRole,
        status: 'active' as EmploymentStatus,
    });
    const [savingDetail, setSavingDetail] = useState(false);
    const [isDetailEditing, setIsDetailEditing] = useState(false);

    // 선택된 직원이 바뀌면 폼 초기화 + 편집 모드 해제
    useEffect(() => {
        if (selectedEmployee) {
            setDetailForm({
                name: selectedEmployee.name || '',
                phone: selectedEmployee.phone || '',
                teamId: selectedEmployee.teamId || '',
                role: (selectedEmployee.role as UserRole) || 'employee',
                status: (selectedEmployee.status as EmploymentStatus) || 'active',
            });
            setIsDetailEditing(false);
        }
    }, [selectedEmployee]);

    const isDetailDirty = !!selectedEmployee && (
        (selectedEmployee.name || '') !== detailForm.name ||
        (selectedEmployee.phone || '') !== detailForm.phone ||
        (selectedEmployee.teamId || '') !== detailForm.teamId ||
        ((selectedEmployee.role as UserRole) || 'employee') !== detailForm.role ||
        ((selectedEmployee.status as EmploymentStatus) || 'active') !== detailForm.status
    );

    const handleResetDetailForm = () => {
        if (!selectedEmployee) return;
        setDetailForm({
            name: selectedEmployee.name || '',
            phone: selectedEmployee.phone || '',
            teamId: selectedEmployee.teamId || '',
            role: (selectedEmployee.role as UserRole) || 'employee',
            status: (selectedEmployee.status as EmploymentStatus) || 'active',
        });
        setIsDetailEditing(false);
    };

    const handleSaveDetail = async () => {
        if (!selectedEmployee) return;
        const trimmedName = detailForm.name.trim();
        if (!trimmedName) {
            toast.error('이름을 입력해 주세요.');
            return;
        }
        // 본인 권한 변경 방지
        if (selectedEmployee.id === selfUid && detailForm.role !== selectedEmployee.role) {
            toast.error('자신의 권한은 변경할 수 없습니다.');
            return;
        }
        // 본인 재직 상태 변경 방지
        const currentStatus = (selectedEmployee.status as EmploymentStatus) || 'active';
        if (selectedEmployee.id === selfUid && detailForm.status !== currentStatus) {
            toast.error('자신의 재직 상태는 변경할 수 없습니다.');
            return;
        }
        setSavingDetail(true);
        try {
            const statusChanged = detailForm.status !== currentStatus;
            await handleUpdateEmployee(selectedEmployee.id, {
                name: trimmedName,
                phone: detailForm.phone.trim(),
                teamId: detailForm.teamId || null,
                role: detailForm.role,
                ...(statusChanged ? { status: detailForm.status } : {}),
            });
            setIsDetailEditing(false);
        } finally {
            setSavingDetail(false);
        }
    };

    // 팀 추가 핸들러
    const handleAddTeam = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = newTeamName.trim();
        if (!trimmed) {
            toast.error('부서/팀 이름을 입력해 주세요.');
            return;
        }
        setSavingTeam(true);
        try {
            await createMasterItem('teams', { name: trimmed });
            toast.success('부서/팀이 추가되었습니다.');
            setNewTeamName('');
            await fetchData(); // 훅 내의 데이터를 새로고침하여 드롭다운 및 상태 연동
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : '저장에 실패했습니다.';
            toast.error(message);
        } finally {
            setSavingTeam(false);
        }
    };

    // 팀 삭제 핸들러
    const handleDeleteTeam = async (teamId: string, teamName: string) => {
        const ok = await confirm({
            message: `"${teamName}" 부서를 삭제하시겠습니까?\n해당 부서에 소속된 직원이 있을 경우 삭제가 불가능하거나 미지정 상태가 될 수 있습니다.`,
            confirmColor: 'danger',
        });
        if (!ok) return;
        try {
            await deleteMasterItem('teams', teamId);
            toast.success('부서가 삭제되었습니다.');
            await fetchData();
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : '삭제에 실패했습니다. 사용 중인 부서인지 확인해 주세요.';
            toast.error(message);
        }
    };

    if (loading) {
        return (
            <div className="w-full animate-fade-in">
                <SkeletonBox className="h-7 w-28 mb-1" />
                <SkeletonBox className="h-4 w-40 mb-6" />
                <SkeletonList count={4} />
            </div>
        );
    }

    return (
        <div className="w-full animate-fade-in space-y-6">
            {/* 상단 헤더 */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2">
                        <svg className="w-6 h-6 text-primary-500" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z" />
                        </svg>
                        직원 관리
                    </h1>
                    <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
                        총 {stats.total}명 · 활성 {stats.active}명
                        {stats.pending > 0 && <> · <span className="text-amber-600 dark:text-amber-400">가입 대기 {stats.pending}명</span></>}
                        {stats.disabled > 0 && <> · <span className="text-red-500 dark:text-red-400">비활성 {stats.disabled}명</span></>}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    {/* 부서/팀 관리 버튼 — 보조 액션 */}
                    <button
                        onClick={() => setShowTeamModal(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 21v-7.5a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 .75.75V21m-4.5 0H2.36m11.14 0H18m0 0h3.64m-1.39 0V9.349M3.75 21V9.349m0 0a3.001 3.001 0 0 0 3.75-.615A2.993 2.993 0 0 0 9.75 9.75c.896 0 1.7-.393 2.25-1.016a2.993 2.993 0 0 0 2.25 1.016c.896 0 1.7-.393 2.25-1.015a3.001 3.001 0 0 0 3.75.614m-16.5 0a3.004 3.004 0 0 1-.621-4.72l1.189-1.19A1.5 1.5 0 0 1 5.378 3h13.243a1.5 1.5 0 0 1 1.06.44l1.19 1.189a3 3 0 0 1-.621 4.72M6.75 18h3.5a.75.75 0 0 0 .75-.75V13.5a.75.75 0 0 0-.75-.75h-3a.75.75 0 0 0-.75.75v3.75c0 .414.336.75.75.75Z" />
                        </svg>
                        부서/팀 관리
                    </button>
                    {/* 직원 사전 등록 버튼 — 주 액션 */}
                    <button
                        onClick={() => setShowAddForm(true)}
                        className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
                    >
                        + 직원 사전 등록
                    </button>
                </div>
            </div>

            {/* 직원 초대 섹션 — 전체 폭 */}
            <div className="glass-card rounded-lg p-4 transition-all duration-200">
                <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                        <button
                            onClick={() => setIsInviteCollapsed(!isInviteCollapsed)}
                            className="flex items-center gap-1.5 text-xs font-bold text-surface-600 dark:text-surface-400 uppercase tracking-wider hover:text-primary-500 dark:hover:text-primary-400 transition-colors select-none"
                        >
                            직원 초대
                            <svg 
                                className={`w-3.5 h-3.5 text-surface-400 transition-transform duration-200 ${
                                    isInviteCollapsed ? '' : 'rotate-180'
                                }`} 
                                fill="none" 
                                viewBox="0 0 24 24" 
                                strokeWidth={2.5} 
                                stroke="currentColor"
                            >
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                            </svg>
                        </button>
                        {!isInviteCollapsed && (
                            <button onClick={handleRegenerateCode} disabled={regenerating} className="btn-ghost btn-sm text-surface-400 hover:text-amber-600" title="초대 코드 재발급">
                                <svg className={`w-4 h-4 ${regenerating ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182" />
                                </svg>
                            </button>
                        )}
                    </div>
                    {!isInviteCollapsed && (
                        <div className="animate-slide-down space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-1">
                                {/* 초대 링크 */}
                                <div className="sm:col-span-2 bg-surface-50 dark:bg-surface-800/40 rounded-lg border border-surface-200/50 dark:border-surface-700/50 p-3.5 flex flex-col justify-center relative group overflow-hidden">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">초대 링크</span>
                                        <button onClick={() => handleCopyInviteCode('link')} className={`text-xs flex items-center gap-1 transition-colors ${copiedType === 'link' ? 'text-accent-600 dark:text-accent-400 font-medium' : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200'}`}>
                                            {copiedType === 'link' ? (
                                                <>
                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                                                    복사됨
                                                </>
                                            ) : (
                                                <>
                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" /></svg>
                                                    링크 복사
                                                </>
                                            )}
                                        </button>
                                    </div>
                                    <div className="font-mono text-sm text-surface-700 dark:text-surface-300 break-all select-all pr-2">
                                        https://disability-record-app.web.app?code={organization?.inviteCode || '------'}
                                    </div>
                                </div>

                                {/* 초대 코드 */}
                                <div className="bg-surface-50 dark:bg-surface-800/40 rounded-lg border border-surface-200/50 dark:border-surface-700/50 p-3.5 flex flex-col justify-center">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">기관 코드</span>
                                        <button onClick={() => handleCopyInviteCode('code')} className={`text-xs flex items-center gap-1 transition-colors ${copiedType === 'code' ? 'text-accent-600 dark:text-accent-400 font-medium' : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200'}`}>
                                            {copiedType === 'code' ? (
                                                <>
                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                                                    복사됨
                                                </>
                                            ) : (
                                                <>
                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 0 1-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 0 1 1.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 0 0-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 0 1-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 0 0-3.375-3.375h-1.5a1.125 1.125 0 0 1-1.125-1.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H9.75" /></svg>
                                                    코드 복사
                                                </>
                                            )}
                                        </button>
                                    </div>
                                    <div className="font-mono text-lg font-bold text-primary-600 dark:text-primary-400 select-all">
                                        {organization?.inviteCode || '------'}
                                    </div>
                                </div>
                            </div>
                            <p className="text-[11px] text-surface-400 dark:text-surface-500 mt-1">이 링크 또는 기관 코드를 소속 직원에게 공유해 주세요. 가입 완료 시 부서 배치와 이름이 자동 매칭됩니다.</p>
                        </div>
                    )}
                </div>
            </div>

            {/* 메인 콘텐츠 스플릿 레이아웃 */}
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6 items-start">

                {/* 좌측 메인 패널 — 검색 + 직원 리스트 */}
                <div className="space-y-6">
                    {/* 검색 바 */}
                    {stats.total > 0 && (
                        <div className="relative">
                            <svg className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                            </svg>
                            <input 
                                type="text" 
                                value={searchQuery} 
                                onChange={e => setSearchQuery(e.target.value)} 
                                className="input pl-11 h-11 text-sm bg-white dark:bg-surface-900 border-surface-200/80 focus:border-primary-500 focus:ring-primary-500/20 rounded-lg" 
                                placeholder="이름, 이메일 검색" 
                            />
                        </div>
                    )}

                    {/* 직원 리스트 */}
                    {stats.total === 0 ? (
                        <div className="glass-card rounded-lg p-12 text-center">
                            <svg className="w-16 h-16 mx-auto text-surface-200 dark:text-surface-700 mb-4" fill="none" viewBox="0 0 24 24" strokeWidth={1} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z" />
                            </svg>
                            <p className="text-surface-400 text-lg font-medium">등록된 직원이 없습니다</p>
                            <p className="text-sm text-surface-400 dark:text-surface-500 mt-1">초대 코드를 직원들에게 공유하세요</p>
                        </div>
                    ) : filteredUnifiedList.length === 0 ? (
                        <div className="glass-card rounded-lg p-12 text-center border-dashed">
                            <div className="text-4xl mb-3">🔍</div>
                            <p className="text-surface-400 font-medium">검색 결과가 없습니다</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {filteredUnifiedList.map((member) => (
                                <EmployeeListItem
                                    key={`${member.memberStatus}-${member.id}`}
                                    member={member}
                                    selfUid={selfUid}
                                    onDelete={handleDeleteEmployee}
                                    onChangeRole={handleChangeRole}
                                    onDeletePreRegistered={handleDeletePreRegistered}
                                    onRestore={handleRestoreEmployee}
                                    
                                    // 신설 Props 연동
                                    onSelectEmployee={setSelectedEmployee}
                                    selectedEmployeeId={selectedEmployee?.id}
                                    getEmoji={getEmployeeEmoji}
                                />
                            ))}
                        </div>
                    )}
                </div>

                {/* 우측 서브 패널 (직원 상세 편집 폼) */}
                <aside className="lg:sticky lg:top-4 lg:self-start w-full">
                    {!selectedEmployee ? (
                        <EmptyDetailPanel
                          title="직원 정보"
                          description={`왼쪽 목록에서 직원을 선택하면\n상세 정보가 표시됩니다`}
                          type="employee"
                        />
                    ) : (
                        <form
                            onSubmit={e => { e.preventDefault(); handleSaveDetail(); }}
                            className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden"
                        >
                            {/* 헤더 */}
                            <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
                                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">직원 정보</p>
                                <button
                                    type="button"
                                    onClick={() => setSelectedEmployee(null)}
                                    className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
                                    title="닫기"
                                >
                                    ×
                                </button>
                            </div>

                            <div className="p-4 space-y-5 max-h-[calc(100vh-180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                                {/* 아바타 + 이름 + 통합 편집 버튼 */}
                                <div className="flex flex-col items-center text-center">
                                    <div className="w-20 h-20 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-5xl shadow-sm select-none">
                                        {getEmployeeEmoji(selectedEmployee.email, selectedEmployee.name)}
                                    </div>
                                    {isDetailEditing ? (
                                        <input
                                            type="text"
                                            value={detailForm.name}
                                            onChange={e => setDetailForm(prev => ({ ...prev, name: e.target.value }))}
                                            placeholder="이름"
                                            required
                                            autoFocus
                                            className="mt-2 text-base font-semibold text-center px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 max-w-[200px]"
                                        />
                                    ) : (
                                        <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
                                            {selectedEmployee.name || '(이름 없음)'}
                                        </p>
                                    )}
                                    <p className="font-mono text-xs text-surface-500 mt-0.5 break-all">{selectedEmployee.email}</p>

                                    {/* 통합 편집 버튼 */}
                                    <div className="mt-3 w-full flex justify-end">
                                        {isDetailEditing ? (
                                            <div className="flex gap-2">
                                                <button
                                                    type="button"
                                                    onClick={handleResetDetailForm}
                                                    disabled={savingDetail}
                                                    className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded disabled:opacity-50 font-medium transition-colors"
                                                >
                                                    취소
                                                </button>
                                                <button
                                                    type="submit"
                                                    disabled={!isDetailDirty || savingDetail}
                                                    className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded disabled:opacity-50 font-medium transition-colors"
                                                >
                                                    {savingDetail ? '저장 중...' : '저장'}
                                                </button>
                                            </div>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => setIsDetailEditing(true)}
                                                className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded font-medium flex items-center gap-1.5 transition-colors"
                                            >
                                                ✎ 정보 수정
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* 기본 정보 */}
                                <EmpSection title="기본 정보">
                                    {isDetailEditing ? (
                                        <div className="grid grid-cols-2 gap-3">
                                            <EmpEditField label="연락처" colSpan>
                                                <input
                                                    type="tel"
                                                    value={detailForm.phone}
                                                    onChange={e => setDetailForm(prev => ({ ...prev, phone: formatPhoneNumber(e.target.value) }))}
                                                    placeholder="010-1234-5678"
                                                    className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                                                />
                                            </EmpEditField>
                                            <EmpEditField label="소속 부서/팀" colSpan>
                                                <select
                                                    value={detailForm.teamId}
                                                    onChange={e => setDetailForm(prev => ({ ...prev, teamId: e.target.value }))}
                                                    className="select text-sm rounded-lg"
                                                >
                                                    <option value="" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">미지정</option>
                                                    {teams.map(team => (
                                                        <option key={team.id} value={team.id} className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">
                                                            {team.name}
                                                        </option>
                                                    ))}
                                                </select>
                                            </EmpEditField>
                                        </div>
                                    ) : (
                                        <div className="grid grid-cols-2 gap-3">
                                            <EmpInfoRow label="연락처" value={selectedEmployee.phone || '-'} />
                                            <EmpInfoRow label="소속 부서/팀" value={selectedEmployee.teamName || '-'} />
                                        </div>
                                    )}
                                </EmpSection>

                                {/* 권한 및 재직 상태 */}
                                <EmpSection title="권한 및 재직 상태">
                                    {isDetailEditing ? (
                                        <div className="grid grid-cols-2 gap-3">
                                            <EmpEditField label="직책 권한" colSpan>
                                                <select
                                                    value={detailForm.role}
                                                    disabled={selectedEmployee.id === selfUid}
                                                    onChange={e => setDetailForm(prev => ({ ...prev, role: e.target.value as UserRole }))}
                                                    title={selectedEmployee.id === selfUid ? '본인의 권한은 수정할 수 없습니다.' : ''}
                                                    className="select text-sm rounded-lg disabled:opacity-60 disabled:cursor-not-allowed"
                                                >
                                                    <option value="employee" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">직원</option>
                                                    <option value="teamLeader" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">팀장</option>
                                                    <option value="admin" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">관리자</option>
                                                </select>
                                            </EmpEditField>
                                            <EmpEditField label="재직 상태" colSpan>
                                                <select
                                                    value={detailForm.status}
                                                    disabled={selectedEmployee.id === selfUid}
                                                    onChange={e => setDetailForm(prev => ({ ...prev, status: e.target.value as EmploymentStatus }))}
                                                    title={selectedEmployee.id === selfUid ? '본인의 재직 상태는 변경할 수 없습니다.' : ''}
                                                    className="select text-sm rounded-lg disabled:opacity-60 disabled:cursor-not-allowed"
                                                >
                                                    <option value="active" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">재직 중</option>
                                                    <option value="onLeave" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">휴직 (로그인 가능, 업무 배제)</option>
                                                    <option value="resigned" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">퇴사 / 차단 (로그인 불가)</option>
                                                    <option value="disabled" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">비활성 (로그인 불가)</option>
                                                </select>
                                                {(() => {
                                                    const cur = (selectedEmployee.status as EmploymentStatus) || 'active';
                                                    if (detailForm.status === cur) return null;
                                                    const willBlock = detailForm.status === 'disabled' || detailForm.status === 'resigned';
                                                    return (
                                                        <p className={`text-[11px] mt-1 ${willBlock ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
                                                            {willBlock
                                                                ? '저장 시 이 계정의 로그인이 차단됩니다.'
                                                                : '저장 시 재직 상태가 변경됩니다.'}
                                                        </p>
                                                    );
                                                })()}
                                            </EmpEditField>
                                        </div>
                                    ) : (
                                        <div className="grid grid-cols-2 gap-3">
                                            <EmpInfoRow
                                                label="직책 권한"
                                                value={selectedEmployee.role === 'admin' ? '관리자' : selectedEmployee.role === 'teamLeader' ? '팀장' : '직원'}
                                            />
                                            <EmpInfoRow
                                                label="재직 상태"
                                                value={(() => {
                                                    const s = (selectedEmployee.status as EmploymentStatus) || 'active';
                                                    const meta: Record<EmploymentStatus, { dot: string; text: string; label: string }> = {
                                                        active: { dot: 'bg-emerald-500', text: 'text-surface-700 dark:text-surface-300', label: '재직 중' },
                                                        onLeave: { dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400', label: '휴직' },
                                                        resigned: { dot: 'bg-red-500', text: 'text-red-500 dark:text-red-400', label: '퇴사' },
                                                        disabled: { dot: 'bg-surface-400', text: 'text-surface-500 dark:text-surface-400', label: '비활성' },
                                                    };
                                                    const m = meta[s];
                                                    return (
                                                        <span className="inline-flex items-center gap-1 text-xs">
                                                            <span className={`w-2 h-2 rounded-full ${m.dot}`} />
                                                            <span className={m.text}>{m.label}</span>
                                                        </span>
                                                    );
                                                })()}
                                            />
                                        </div>
                                    )}
                                </EmpSection>

                                {/* 관리자 메뉴 접근 권한 섹션 */}
                                {(selectedEmployee.role === 'employee' || selectedEmployee.role === 'instructor') && (
                                    <EmpSection title="관리자 메뉴 접근 권한">
                                        <div className="space-y-1 border border-surface-200/80 dark:border-surface-700/80 rounded-xl p-3.5 bg-surface-50/50 dark:bg-surface-900/40 select-none">
                                            {Object.entries(PAGE_LABELS).map(([key, label]) => {
                                                const currentPerm = selectedEmployee.adminPagePermissions?.[key as AdminPageKey] ?? 'none';
                                                const opts: { value: AdminPagePermissionLevel; label: string }[] = [
                                                    { value: 'none', label: '숨김' },
                                                    { value: 'read', label: '보기' },
                                                    { value: 'write', label: '쓰기' },
                                                ];
                                                return (
                                                    <div key={key} className="flex items-center justify-between py-2 border-b border-surface-200/40 dark:border-surface-800/40 last:border-0">
                                                        <span className="text-xs font-semibold text-surface-800 dark:text-surface-200 flex-1 min-w-0 truncate pr-2">{label}</span>
                                                        <div className="flex items-center rounded-lg overflow-hidden border border-surface-200 dark:border-surface-700 flex-shrink-0">
                                                            {opts.map((opt, idx) => {
                                                                const isActive = currentPerm === opt.value;
                                                                const colorMap: Record<string, string> = {
                                                                    none: isActive
                                                                        ? 'bg-surface-500 dark:bg-surface-500 text-white'
                                                                        : 'bg-white dark:bg-surface-800 text-surface-400 dark:text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-700',
                                                                    read: isActive
                                                                        ? 'bg-primary-500 dark:bg-primary-600 text-white'
                                                                        : 'bg-white dark:bg-surface-800 text-surface-400 dark:text-surface-500 hover:bg-primary-50 dark:hover:bg-primary-950/30',
                                                                    write: isActive
                                                                        ? 'bg-accent-500 dark:bg-accent-600 text-white'
                                                                        : 'bg-white dark:bg-surface-800 text-surface-400 dark:text-surface-500 hover:bg-accent-50 dark:hover:bg-accent-950/30',
                                                                };
                                                                return (
                                                                    <button
                                                                        key={opt.value}
                                                                        type="button"
                                                                        onClick={async () => {
                                                                            if (isActive) return;
                                                                            const updatedPerms = {
                                                                                ...(selectedEmployee.adminPagePermissions || {}),
                                                                                [key]: opt.value,
                                                                            };
                                                                            await handleUpdatePagePermissions(selectedEmployee.id, updatedPerms);
                                                                        }}
                                                                        className={`text-[11px] font-semibold px-2.5 py-1 transition-colors ${
                                                                            idx === 0 ? '' : 'border-l border-surface-200 dark:border-surface-700'
                                                                        } ${colorMap[opt.value]}`}
                                                                    >
                                                                        {opt.label}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </EmpSection>
                                )}
                            </div>
                        </form>
                    )}
                </aside>
            </div>

            {/* 직원 사전 등록 폼 모달 */}
            {showAddForm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
                    <div className="glass-card rounded-lg p-6 w-full max-w-md animate-scale-in">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-lg font-semibold text-surface-900 dark:text-surface-100">직원 사전 등록</h3>
                            <button
                                type="button"
                                onClick={() => setShowAddForm(false)}
                                className="p-1.5 rounded-lg text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:text-surface-300 dark:hover:bg-surface-700 transition-colors"
                                aria-label="닫기"
                            >
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>
                        <p className="text-sm text-surface-500 dark:text-surface-400 mb-4">
                            직원 이름과 이메일, 그리고 부서를 지정해 두면 가입 시 해당 정보가 자동 매칭됩니다.
                        </p>
                        <form onSubmit={handleAddEmployee} className="space-y-4">
                            <div>
                                <label className="label">이름 <span className="text-red-500">*</span></label>
                                <input type="text" value={newEmployee.name} onChange={e => setNewEmployee({ ...newEmployee, name: e.target.value })} className="input rounded-lg" placeholder="홍길동" required autoFocus />
                            </div>
                            <div>
                                <label className="label">이메일 <span className="text-red-500">*</span></label>
                                <input type="email" value={newEmployee.email} onChange={e => setNewEmployee({ ...newEmployee, email: e.target.value })} className="input rounded-lg" placeholder="example@gmail.com" required />
                            </div>
                            <div>
                                <label className="label">소속 부서/팀</label>
                                <select 
                                    value={newEmployee.teamId} 
                                    onChange={e => setNewEmployee({ ...newEmployee, teamId: e.target.value })} 
                                    className="select rounded-lg"
                                >
                                    <option value="" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">미지정</option>
                                    {teams.map(team => (
                                        <option key={team.id} value={team.id} className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">
                                            {team.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="flex gap-3 pt-2">
                                <button type="button" onClick={() => setShowAddForm(false)} className="btn-secondary flex-1 rounded-lg">취소</button>
                                <button type="submit" className="btn-primary flex-1 rounded-lg">등록</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* 부서/팀 관리 컴팩트 모달 */}
            {showTeamModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={() => setShowTeamModal(false)}>
                    <div className="glass-card rounded-lg p-6 w-full max-w-md animate-scale-in" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100 flex items-center gap-1.5">
                                <svg className="w-5 h-5 text-primary-500" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 21v-4.875c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V21m0 0h4.5V3.545M2.25 21h1.5m18 0h-18" />
                                </svg>
                                부서/팀 관리
                            </h3>
                            <button
                                type="button"
                                onClick={() => setShowTeamModal(false)}
                                className="p-1.5 rounded-lg text-surface-400 hover:text-surface-600 dark:hover:text-surface-300 transition-colors"
                            >
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>

                        {/* 부서 등록 폼 */}
                        <form onSubmit={handleAddTeam} className="flex gap-2 mb-4">
                            <input 
                                type="text" 
                                value={newTeamName} 
                                onChange={e => setNewTeamName(e.target.value)} 
                                placeholder="예: 기획팀, 운영1팀"
                                className="input flex-1"
                                required
                                maxLength={50}
                            />
                            <button 
                                type="submit" 
                                disabled={savingTeam}
                                className="btn-primary px-4 whitespace-nowrap"
                            >
                                {savingTeam ? '추가 중...' : '추가'}
                            </button>
                        </form>

                        {/* 부서 목록 */}
                        <div className="max-h-60 overflow-y-auto border border-surface-200/80 dark:border-surface-800 rounded-xl divide-y divide-surface-200/60 dark:divide-surface-800/60">
                            {teams.length === 0 ? (
                                <p className="p-6 text-center text-sm text-surface-450 dark:text-surface-550 select-none">등록된 부서/팀이 없습니다</p>
                            ) : (
                                teams.map(team => (
                                    <div key={team.id} className="flex items-center justify-between px-4 py-3 hover:bg-surface-50/50 dark:hover:bg-surface-800/30">
                                        <span className="text-sm font-semibold text-surface-800 dark:text-surface-200">{team.name}</span>
                                        <button 
                                            onClick={() => handleDeleteTeam(team.id, team.name)} 
                                            className="p-1.5 text-surface-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors"
                                            title="부서 삭제"
                                        >
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                                            </svg>
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

// 우측 상세 패널 공통 헬퍼 — 이용자 관리 패널과 동일한 시각 패턴(.agent/skills/detail-panel-pattern)
function EmpSection({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div>
            <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">{title}</p>
            {children}
        </div>
    );
}

function EmpInfoRow({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div>
            <p className="text-xs text-surface-500 mb-0.5">{label}</p>
            <div className="text-sm text-surface-900 dark:text-surface-100">{value}</div>
        </div>
    );
}

function EmpEditField({ label, children, colSpan }: { label: string; children: React.ReactNode; colSpan?: boolean }) {
    return (
        <div className={colSpan ? 'col-span-2' : ''}>
            <p className="text-xs text-surface-500 mb-1">{label}</p>
            {children}
        </div>
    );
}
