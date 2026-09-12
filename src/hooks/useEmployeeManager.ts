/**
 * useEmployeeManager — 직원 관리 상태 + CRUD 로직
 * EmployeeManager에서 추출된 커스텀 훅
 */
import { useState, useMemo, useCallback } from 'react';
import { useAsyncData } from './useAsyncData';
import { useAuth } from './useAuth';
import { useConfirm } from './useConfirm';
import useRetry from './useRetry';
import { getPreRegisteredEmployees, addPreRegisteredEmployee, deletePreRegisteredEmployee } from '../lib/firestore';
import type { PreRegisteredEmployee } from '../lib/firestore';
import type { UnifiedMember } from '../components/admin/EmployeeListItem';
import type { User, UserRole, EmploymentStatus, AdminPagePermissions } from '../types/user';
import { getMasterItems } from '../lib/api/master';
import { getUsers, updateEmployee, updatePagePermissions } from '../lib/api/users';
import { ApiError } from '../lib/api';
import { getMyOrganization, regenerateInviteCode } from '../lib/api/organizations';
import type { MasterItem } from '../types/master';
import type { Organization } from '../types/organization';
import { captureError } from '../lib/sentry';
import { getApiErrorMessage } from '../lib/api/errorMessage';
import toast from 'react-hot-toast';

/** 한 번의 조회로 함께 채워지는 것들. 각각을 따로 setState 하던 것을 한 덩어리로 모았다. */
interface EmployeeSnapshot {
    organization: Organization | null;
    resolvedOrgId: string;
    teams: MasterItem[];
    employees: User[];
    disabledEmployees: User[];
    preRegisteredEmployees: PreRegisteredEmployee[];
    /** 선택된 직원을 최신 정보로 다시 맞추는 데만 쓴다. */
    allMembers: User[];
}

// 첫 로드 전 빈 값 — 매 렌더 새 배열을 만들면 아래 useMemo들이 매번 다시 돈다.
const EMPTY_USERS: User[] = [];
const EMPTY_PRE_REGISTERED: PreRegisteredEmployee[] = [];
const EMPTY_TEAMS: MasterItem[] = [];

export default function useEmployeeManager() {
    const { userData } = useAuth();
    const { confirm } = useConfirm();
    const { runWithRetry } = useRetry();
    const [selectedEmployee, setSelectedEmployee] = useState<User | null>(null);
    // 목록 페칭 실패를 화면에 남긴다 — 지금까지는 Sentry로만 가고 화면은 빈 목록이었다.
    // useAsyncData는 실패 여부(boolean)만 주므로 문구는 여기서 들고 있는다.
    const [errorMessage, setErrorMessage] = useState('직원 목록을 불러오지 못했습니다.');
    const [showAddForm, setShowAddForm] = useState(false);
    const [newEmployee, setNewEmployee] = useState({ name: '', email: '', teamId: '' });
    const [copiedType, setCopiedType] = useState<'none' | 'link' | 'code'>('none');
    const [regenerating, setRegenerating] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    const orgId = userData?.organizationId;
    const role = userData?.role;
    const isSaTest = role === 'superAdmin' && typeof window !== 'undefined' && !!localStorage.getItem('sa-test-role');
    const canFetch = Boolean(orgId) || isSaTest;

    // orgId·role은 요청 인자가 아니다(서버가 토큰의 기관·역할을 쓴다). 그래도 의존성인
    // 이유는 체험 모드 전환처럼 둘이 바뀌면 다시 받아야 하기 때문이다 — 예전 이펙트의
    // [orgId, userData?.role]과 같은 뜻이다.
    const fetchAll = useCallback(async (): Promise<EmployeeSnapshot> => {
        void orgId; void role;
        // 1단계: 백엔드 API를 통해 체험 모드가 보정된 진짜 기관 정보 우선 획득
        const orgData = await getMyOrganization();
        const realOrgId = orgData.id;

        // 2단계: 보정된 진짜 기관 ID를 사용하여 데이터 병렬 조회
        const [members, preRegList, teamList] = await Promise.all([
            getUsers() as unknown as User[],
            getPreRegisteredEmployees(realOrgId),
            getMasterItems<MasterItem>('teams').catch(() => [] as MasterItem[]),
        ]);

        // 활성 그룹: 재직 중(active) + 휴직(onLeave) — 둘 다 로그인 가능
        // 비활성 그룹: 퇴사/차단(resigned) + 비활성(disabled) — 둘 다 로그인 불가
        const isBlocked = (s?: EmploymentStatus) => s === 'disabled' || s === 'resigned';
        const withTeamName = (m: User) => {
            const team = teamList.find(t => t.id === m.teamId);
            return { ...m, teamName: team ? team.name : undefined };
        };
        const activeMembers = members.filter((m) => !isBlocked(m.status as EmploymentStatus)).map(withTeamName);
        const disabledMembers = members.filter((m) => isBlocked(m.status as EmploymentStatus)).map(withTeamName);

        return {
            organization: orgData as unknown as Organization | null,
            resolvedOrgId: realOrgId,
            teams: teamList,
            employees: activeMembers.sort((a, b) => {
                if (a.role === 'admin' && b.role !== 'admin') return -1;
                if (a.role !== 'admin' && b.role === 'admin') return 1;
                return (a.name || '').localeCompare(b.name || '');
            }) as User[],
            disabledEmployees: disabledMembers.sort((a, b) => (a.name || '').localeCompare(b.name || '')) as User[],
            preRegisteredEmployees: preRegList.map(pre => {
                const team = teamList.find(t => t.id === pre.teamId);
                return {
                    ...pre,
                    teamName: team ? team.name : undefined,
                } as { id: string; name: string; email: string; teamId?: string | null; teamName?: string; createdAt: unknown };
            }).sort((a, b) => (a.name || '').localeCompare(b.name || '')),
            allMembers: [...activeMembers, ...disabledMembers] as User[],
        };
    }, [orgId, role]);

    const { data, loading: fetching, error: failed, refresh, setData } = useAsyncData<EmployeeSnapshot>(fetchAll, {
        skip: !canFetch,
        // 선택된 직원은 조회 결과로 다시 맞춰야 하는 별개 상태다 — 결과가 도착한 그 턴에 세운다.
        onSuccess: (snapshot) => {
            setSelectedEmployee(prev => {
                if (!prev) return null;
                const updated = snapshot.allMembers.find(m => m.id === prev.id);
                return updated ?? null;
            });
        },
        onError: (err) => {
            console.error('데이터 로드 실패:', err);
            captureError(err, { context: 'useEmployeeManager.fetchData', orgId: orgId || data?.resolvedOrgId });
            setErrorMessage(getApiErrorMessage(err, '직원 목록을 불러오지 못했습니다.'));
        },
    });

    // 기관을 아직 모를 때는 조회를 보내지 않지만 화면은 계속 로딩이다(예전과 같다).
    // skip이 loading을 내려 버리면 인증이 오는 사이에 "직원 없음"이 한 번 스친다.
    const loading = !canFetch || fetching;
    const error = failed ? errorMessage : null;

    const organization = data?.organization ?? null;
    const teams = data?.teams ?? EMPTY_TEAMS;
    const employees = data?.employees ?? EMPTY_USERS;
    const disabledEmployees = data?.disabledEmployees ?? EMPTY_USERS;
    const preRegisteredEmployees = data?.preRegisteredEmployees ?? EMPTY_PRE_REGISTERED;
    // 아직 못 받았으면 인증이 준 기관 ID로 대신한다 — 사전 등록 추가·삭제가 이 값을 쓴다.
    const resolvedOrgId = data?.resolvedOrgId ?? orgId ?? null;

    /** 배경 갱신(silent=true)은 loading을 올리지 않는다 — 방금 고친 화면이 깜빡이지 않게. */
    const fetchData = useCallback(
        (silent = false) => refresh({ silent }),
        [refresh],
    );

    /** 조회해 온 덩어리를 그 자리에서 고친다 — 낙관적 갱신과 그 롤백에만 쓴다. */
    const patchSnapshot = useCallback(
        (patch: (prev: EmployeeSnapshot) => EmployeeSnapshot) =>
            setData(prev => (prev ? patch(prev) : prev)),
        [setData],
    );

    const handleAddEmployee = useCallback(async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (!newEmployee.name.trim() || !resolvedOrgId) return;
        await runWithRetry('add-emp', async () => {
            await addPreRegisteredEmployee(resolvedOrgId, {
                name: newEmployee.name.trim(),
                email: newEmployee.email.trim().toLowerCase(),
                teamId: newEmployee.teamId || null,
            });
            setNewEmployee({ name: '', email: '', teamId: '' });
            setShowAddForm(false);
            await fetchData(true);
        }, { errorMessage: '직원 추가에 실패했습니다.' });
    }, [newEmployee, resolvedOrgId, runWithRetry, fetchData]);

    const handleCopyInviteCode = useCallback(async (type: 'link' | 'code' = 'link') => {
        if (!organization?.inviteCode) return;
        const textToCopy = type === 'link' 
            ? `https://performance-management-e52ed.web.app?code=${organization.inviteCode}`
            : organization.inviteCode;
            
        try {
            await navigator.clipboard.writeText(textToCopy);
            setCopiedType(type);
            setTimeout(() => setCopiedType('none'), 2000);
        } catch {
            const textArea = document.createElement('textarea');
            textArea.value = textToCopy;
            document.body.appendChild(textArea);
            textArea.select();
            document.execCommand('copy');
            document.body.removeChild(textArea);
            setCopiedType(type);
            setTimeout(() => setCopiedType('none'), 2000);
        }
    }, [organization?.inviteCode]);

    const handleRegenerateCode = useCallback(async () => {
        if (!resolvedOrgId) return;
        if (!await confirm({ message: '초대 코드를 재발급하시겠습니까?\n기존 코드는 더 이상 사용할 수 없습니다.', confirmColor: 'warning' })) return;
        setRegenerating(true);
        await runWithRetry('regen-code', async () => {
            const newCode = await regenerateInviteCode(resolvedOrgId);
            patchSnapshot(prev => (
                prev.organization
                    ? { ...prev, organization: { ...prev.organization, inviteCode: newCode } }
                    : prev
            ));
        }, { errorMessage: '코드 재발급에 실패했습니다.' });
        setRegenerating(false);
    }, [resolvedOrgId, confirm, runWithRetry, patchSnapshot]);

    const getEmployeeEmoji = useCallback((email: string, name: string): string => {
        const emojis = ['👩‍🦰', '👨', '🧑', '👧', '👩', '👨‍🦱', '👩‍🦱', '👱‍♂️', '👱‍♀️', '👩‍🦲', '👦'];
        let hash = 0;
        const str = (email || '') + (name || '');
        for (let i = 0; i < str.length; i++) {
            hash = str.charCodeAt(i) + ((hash << 5) - hash);
        }
        const index = Math.abs(hash) % emojis.length;
        return emojis[index];
    }, []);

    const handleUpdateEmployee = useCallback(async (
        empId: string,
        data: { name?: string; role?: UserRole; teamId?: string | null; phone?: string; status?: EmploymentStatus }
    ) => {
        await runWithRetry(`update-emp-${empId}`, async () => {
            await updateEmployee(empId, {
                name: data.name,
                role: data.role,
                teamId: data.teamId,
                phone: data.phone,
                status: data.status,
            });
            toast.success('직원 정보가 수정되었습니다.');
            await fetchData(true);
        }, {
            errorMessage: '직원 정보 수정에 실패했습니다.',
            // 404 = 그 직원이 서버에 없다(삭제됐거나 기관을 옮겼다). 화면 목록이 낡은 것이므로
            // 서버 원문("사용자를 찾을 수 없습니다.")을 그대로 띄우면 관리자가 할 수 있는 일이
            // 없고, 목록에 남은 유령 행을 다시 눌러 같은 실패를 반복하게 된다
            // (운영 로그에서 같은 id를 2분 안에 두 번 시도한 기록 — Sentry JAVASCRIPT-REACT-67).
            // 다음 행동을 알려주고 목록을 새로 받아 그 행을 없앤다.
            onError: (err) => {
                if (err instanceof ApiError && err.status === 404) {
                    toast('이미 삭제되었거나 다른 기관으로 옮겨진 직원입니다. 목록을 새로 불러옵니다.', { icon: '⚠️' });
                    setSelectedEmployee(null);
                    void fetchData(true);
                    return true; // 기본 에러 토스트를 띄우지 않는다
                }
            },
        });
    }, [runWithRetry, fetchData]);

    const handleDeleteEmployee = useCallback(async (emp: User) => {
        // 자기 자신 삭제 금지
        if (emp.id === userData?.uid) {
            toast('자기 자신은 삭제할 수 없습니다.', { icon: '⚠️' });
            return;
        }
        if (!await confirm({ message: `${emp.name || emp.email} 직원을 완전히 삭제하시겠습니까?\n\n삭제된 직원은 모든 데이터베이스에서 영구적으로 지워지며 복구할 수 없습니다.`, confirmColor: 'danger' })) return;
        
        await runWithRetry(`delete-emp-${emp.id}`, async () => {
            const { deleteUser: apiDeleteUser } = await import('../lib/api/users');
            await apiDeleteUser(emp.id);

            toast.success('직원이 완전히 삭제되었습니다.');
            
            // 만약 선택된 직원이 삭제되면 상세 정보 닫기
            if (selectedEmployee?.id === emp.id) {
                setSelectedEmployee(null);
            }

            await fetchData(true);
        }, {
            errorMessage: '직원 삭제에 실패했습니다.',
            useBackoff: true,
            onError: (err: unknown) => {
                const message = err instanceof Error ? err.message : null;
                if (message && !message.toLowerCase().includes('network')) {
                    toast.error(message);
                    return true;
                }
            }
        });
    }, [userData?.uid, confirm, runWithRetry, selectedEmployee?.id, fetchData]);

    const handleRestoreEmployee = useCallback(async (emp: User) => {
        if (!await confirm({ message: `${emp.name || emp.email} 직원을 다시 활성화하시겠습니까?` })) return;
        await runWithRetry(`restore-emp-${emp.id}`, async () => {
            await updateEmployee(emp.id, { status: 'active' });
            toast.success('직원이 활성화되었습니다.');
            await fetchData(true);
        }, { errorMessage: '활성화에 실패했습니다.' });
    }, [confirm, runWithRetry, fetchData]);

    const handleChangeRole = useCallback(async (emp: User, newRole: UserRole) => {
        // 자기 자신 역할 변경 금지
        if (emp.id === userData?.uid) {
            toast('자신의 역할은 변경할 수 없습니다.', { icon: '⚠️' });
            await fetchData(true); // select 원래 값으로 복원
            return;
        }
        // 마지막 admin 강등 금지
        if (newRole === 'employee' && emp.role === 'admin') {
            const adminCount = employees.filter(e => e.role === 'admin').length;
            if (adminCount <= 1) {
                toast('관리자는 최소 1명이 있어야 합니다.', { icon: '⚠️' });
                await fetchData(true); // select 원래 값으로 복원
                return;
            }
        }

        // [낙관적 업데이트] 이전 상태 백업
        const previousEmployees = [...employees];
        const previousSelected = selectedEmployee;

        // [낙관적 업데이트] 즉시 반영
        const updatedEmployees = employees.map(e => e.id === emp.id ? { ...e, role: newRole } : e);
        patchSnapshot(prev => ({
            ...prev,
            employees: updatedEmployees.sort((a, b) => {
                if (a.role === 'admin' && b.role !== 'admin') return -1;
                if (a.role !== 'admin' && b.role === 'admin') return 1;
                return (a.name || '').localeCompare(b.name || '');
            }) as User[],
        }));
        if (selectedEmployee?.id === emp.id) {
            setSelectedEmployee(prev => prev ? ({ ...prev, role: newRole }) as User : null);
        }

        try {
            await runWithRetry(`change-role-${emp.id}`, async () => {
                await updateEmployee(emp.id, { role: newRole });
                await fetchData(true); // 배경 갱신을 통해 싱크 완전 보장
            }, { errorMessage: '역할 변경에 실패했습니다.' });
        } catch {
            // [롤백] 실패 시 이전 데이터로 복구
            patchSnapshot(prev => ({ ...prev, employees: previousEmployees }));
            setSelectedEmployee(previousSelected);
        }
    }, [userData?.uid, employees, selectedEmployee, fetchData, runWithRetry, patchSnapshot]);

    const handleUpdatePagePermissions = useCallback(async (
        empId: string,
        permissions: AdminPagePermissions | null,
    ) => {
        await runWithRetry(`update-perms-${empId}`, async () => {
            await updatePagePermissions(empId, permissions);
            toast.success(permissions === null
                ? '직책 기본값으로 변경되었습니다.'
                : '메뉴 권한이 수정되었습니다.');
            await fetchData(true);
        }, { errorMessage: '메뉴 권한 수정에 실패했습니다.' });
    }, [runWithRetry, fetchData]);

    const handleDeletePreRegistered = useCallback(async (preRegId: string) => {
        if (!resolvedOrgId) return;
        if (!await confirm({ message: '사전 등록을 취소하시겠습니까?', confirmColor: 'warning' })) return;
        await runWithRetry(`del-prereg-${preRegId}`, async () => {
            await deletePreRegisteredEmployee(resolvedOrgId, preRegId);
            toast.success('사전 등록이 취소되었습니다.');
            await fetchData(true);
        }, { errorMessage: '삭제에 실패했습니다.' });
    }, [resolvedOrgId, confirm, runWithRetry, fetchData]);

    const filteredEmployees = useMemo(() => employees.filter(emp => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return emp.name?.toLowerCase().includes(q) || emp.email?.toLowerCase().includes(q);
    }), [employees, searchQuery]);

    const admins = useMemo(() => employees.filter(e => e.role === 'admin'), [employees]);
    const regularEmployees = useMemo(() => employees.filter(e => e.role === 'employee'), [employees]);

    // ── 통합 목록: 활성 + 가입대기 + 비활성 ──
    // 타입은 EmployeeListItem이 내보내는 UnifiedMember 하나만 쓴다. 예전에는 훅이 같은
    // 이름의 정의를 따로 갖고 있었고, 그 드리프트 때문에 가입 대기 항목을 `pre as User`로
    // 캐스팅해 직원 수정 API로 흘려보냈다(Sentry JAVASCRIPT-REACT-67).
    const unifiedList = useMemo<UnifiedMember[]>(() => [
        // 1) 활성 직원 — 관리자 먼저, 이름순
        ...employees.map((emp): UnifiedMember => ({
            id: emp.id,
            name: emp.name || '',
            email: emp.email || '',
            role: emp.role,
            memberStatus: 'active',
            original: emp,
        })),
        // 2) 가입 대기 — Firestore preRegistered 문서다. 캐스팅 없이 그대로 담는다.
        ...preRegisteredEmployees.map((pre): UnifiedMember => ({
            id: pre.id,
            name: pre.name || '',
            email: pre.email || '',
            memberStatus: 'pending',
            original: pre,
        })),
        // 3) 비활성 직원
        ...disabledEmployees.map((emp): UnifiedMember => ({
            id: emp.id,
            name: emp.name || '',
            email: emp.email || '',
            role: emp.role,
            memberStatus: 'disabled',
            original: emp,
        })),
    ], [employees, preRegisteredEmployees, disabledEmployees]);

    // 통합 검색
    const filteredUnifiedList = useMemo(() => unifiedList.filter(m => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q);
    }), [unifiedList, searchQuery]);

    // 상태별 통계
    const stats = useMemo(() => ({
        total: employees.length + preRegisteredEmployees.length + disabledEmployees.length,
        active: employees.length,
        pending: preRegisteredEmployees.length,
        disabled: disabledEmployees.length,
        admins: admins.length,
        regularEmployees: regularEmployees.length,
    }), [employees.length, preRegisteredEmployees.length, disabledEmployees.length, admins.length, regularEmployees.length]);

    return {
        employees, disabledEmployees, preRegisteredEmployees, organization, loading,
        error, retry: () => { void fetchData(); },
        showAddForm, setShowAddForm,
        newEmployee, setNewEmployee,
        copiedType, regenerating,
        searchQuery, setSearchQuery,
        filteredEmployees, admins, regularEmployees,
        unifiedList, filteredUnifiedList, stats,
        teams, selectedEmployee, setSelectedEmployee,
        getEmployeeEmoji, handleUpdateEmployee,
        handleAddEmployee, handleCopyInviteCode, handleRegenerateCode,
        handleDeleteEmployee, handleChangeRole,
        handleDeletePreRegistered, handleRestoreEmployee,
        handleUpdatePagePermissions,
        fetchData,
    };
}
