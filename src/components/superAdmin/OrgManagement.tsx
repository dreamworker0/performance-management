/**
 * OrgManagement — 기관 관리 페이지
 * 활성 기관 카드: OrgCard, 삭제된 기관 카드: DeletedOrgCard 서브 컴포넌트 사용
 * 멤버 데이터는 기관 카드를 펼칠 때 레이지 로딩
 */
import { useState, useEffect, useCallback } from 'react';
import { updateUserRole, getUsers, removeUserFromOrg, restoreUserAccount } from '../../lib/api/users';
import {
    getOrganizations, deleteOrganization, restoreOrganization, permanentDeleteOrganization,
    updateOrganizationById, getOrganizationPurgePreview,
} from '../../lib/api/organizations';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import { describePurgePreview } from './orgPurgeText';
import { useConfirm } from '../../hooks/useConfirm';
import OrgCard from './OrgCard';
import DeletedOrgCard from './DeletedOrgCard';
import { parseTimestampToDate } from '../../lib/dateUtils';
import type { Organization } from '../../types';
import toast from 'react-hot-toast';

interface OrgMember {
    id: string;
    name?: string;
    email?: string;
    role?: string;
    [key: string]: unknown;
}
const EMPTY_ARRAY: OrgMember[] = [];

export default function OrgManagement() {
    const [organizations, setOrganizations] = useState<Organization[]>([]);
    const [deletedOrgs, setDeletedOrgs] = useState<Organization[]>([]);
    const [loading, setLoading] = useState(true);
    const [membersMap, setMembersMap] = useState<Record<string, OrgMember[]>>({});
    const [memberCountMap, setMemberCountMap] = useState<Record<string, number>>({});
    const [loadingMembers, setLoadingMembers] = useState<Record<string, boolean>>({});
    const [expandedOrg, setExpandedOrg] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [changingRole, setChangingRole] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<'active' | 'inactive' | 'deleted'>('active');
    const [deletingOrgId, setDeletingOrgId] = useState<string | null>(null);
    const { confirm } = useConfirm();

    const fetchOrganizations = useCallback(async () => {
        setLoading(true);
        // 내부 함수로 재시도 — useCallback 변수의 자기 참조(선언 전 접근) 회피
        const attempt = async (retryCount: number): Promise<void> => {
            try {
                // 기관 정본은 PG — 한 번의 조회로 상태·멤버 수를 함께 받는다 (2026-07-06 이관)
                const all = await getOrganizations();
                const orgs = all.filter(o => (o.status ?? 'approved') === 'approved');
                const deleted = all.filter(o => o.status === 'deleted');
                const counts: Record<string, number> = {};
                for (const o of all) counts[o.id] = o._count?.users ?? 0;

                setOrganizations(orgs as unknown as Organization[]);
                setDeletedOrgs(deleted as unknown as Organization[]);
                setMemberCountMap(counts);
            } catch (err) {
                // 일시적 연결 실패 시 자동 재시도 (최대 2회, 지수 백오프)
                const isTransient = err instanceof Error && (
                    err.message.includes('Connection failed') ||
                    err.message.includes('unavailable') ||
                    err.message.includes('internal')
                );
                if (isTransient && retryCount < 2) {
                    const delay = 1000 * Math.pow(2, retryCount); // 1s, 2s
                    console.warn(`[OrgManagement] 일시적 연결 실패, ${delay}ms 후 재시도 (${retryCount + 1}/2)`);
                    await new Promise(r => setTimeout(r, delay));
                    return attempt(retryCount + 1);
                }
                console.error('기관 목록 로드 실패:', err);
                toast.error('기관 목록을 불러오는 데 실패했습니다. 잠시 후 다시 시도해주세요.');
            }
        };
        try {
            await attempt(0);
        } finally {
            setLoading(false);
        }
    }, []);

    // 특정 기관의 멤버를 레이지 로드
    const loadMembers = useCallback(async (orgId: string) => {
        if (membersMap[orgId] || loadingMembers[orgId]) return;
        setLoadingMembers(prev => ({ ...prev, [orgId]: true }));
        try {
            // 멤버 목록은 PG(User 정본) 기준 — 상태·소속이 실제 접근 권한과 일치한다
            const members = await getUsers(orgId);
            const rows: OrgMember[] = members.map(m => ({ id: m.id, name: m.name, email: m.email, role: m.role }));
            setMembersMap(prev => ({ ...prev, [orgId]: rows }));
        } catch (err) {
            console.error('멤버 로드 실패:', err);
        } finally {
            setLoadingMembers(prev => ({ ...prev, [orgId]: false }));
        }
    }, [membersMap, loadingMembers]);

    useEffect(() => {
        fetchOrganizations();
    }, [fetchOrganizations]);

    // 기관 카드 토글 시 멤버 레이지 로드
    const toggleExpand = useCallback((orgId: string) => {
        setExpandedOrg(prev => {
            const next = prev === orgId ? null : orgId;
            if (next && !membersMap[orgId]) {
                loadMembers(orgId);
            }
            return next;
        });
    }, [membersMap, loadMembers]);

    const handleDelete = useCallback(async (org: Organization) => {
        if (!await confirm({ message: `${org.name} 기관을 삭제하시겠습니까?\n\n• 30일 내 복구 가능합니다.\n• 소속 직원은 기능 접근이 차단됩니다.`, confirmColor: 'danger' })) return;
        try {
            await deleteOrganization(org.id);
            toast.success('기관이 삭제되었습니다. 30일 내 복구 가능합니다.');
            await fetchOrganizations();
        } catch (err) {
            console.error('삭제 실패:', err);
            toast.error('삭제에 실패했습니다.');
        }
    }, [confirm, fetchOrganizations]);

    const handleRestore = useCallback(async (org: Organization) => {
        if (!await confirm({ message: `${org.name} 기관을 복구하시겠습니까?` })) return;
        try {
            await restoreOrganization(org.id);
            toast.success('기관이 복구되었습니다.');
            await fetchOrganizations();
        } catch (err) {
            console.error('복구 실패:', err);
            toast.error('복구에 실패했습니다.');
        }
    }, [confirm, fetchOrganizations]);

    // 영구 삭제 = 데이터 파기. 되돌릴 수 없으므로 지워질 건수를 보여주고 기관 이름을 직접 입력받는다.
    const handlePermanentDelete = useCallback(async (org: Organization) => {
        let preview;
        try {
            preview = await getOrganizationPurgePreview(org.id);
        } catch (err) {
            toast.error(getApiErrorMessage(err, '영구 삭제 대상을 확인하지 못했습니다.'));
            return;
        }
        const typed = await confirm({
            type: 'input',
            title: '⚠️ 영구 삭제 (데이터 파기)',
            message: describePurgePreview(preview),
            inputLabel: `확인을 위해 기관 이름 "${org.name}"을(를) 그대로 입력하세요.`,
            inputPlaceholder: org.name,
            confirmText: '영구 삭제',
            confirmColor: 'danger',
        });
        if (typed === null || typed === false) return;
        if (typeof typed !== 'string' || typed.trim() !== org.name.trim()) {
            toast.error('기관 이름이 일치하지 않아 영구 삭제를 취소했습니다.');
            return;
        }
        setDeletingOrgId(org.id);
        try {
            const res = await permanentDeleteOrganization(org.id);
            if (res.ok) {
                toast.success('기관 데이터를 파기했습니다.');
            } else {
                // DB 파기는 끝났고 Firestore·Storage 일부가 남았다 — 다시 실행하면 남은 것만 지운다.
                toast('기관 데이터는 파기했지만 일부 파일·문서 정리가 실패했습니다. 영구 삭제를 한 번 더 실행해 주세요.', { icon: '⚠️' });
            }
            await fetchOrganizations();
        } catch (err) {
            console.error('영구 삭제 실패:', err);
            toast.error(getApiErrorMessage(err, '영구 삭제에 실패했습니다.'));
        } finally {
            setDeletingOrgId(null);
        }
    }, [confirm, fetchOrganizations]);

    const handleRoleChange = useCallback(async (member: OrgMember, orgId: string, newRole: string) => {
        if (member.role === newRole) return;
        const roleLabel = newRole === 'admin' ? '기관관리자' : '직원';
        if (!await confirm({ message: `${member.name || member.email}의 역할을 "${roleLabel}"(으)로 변경하시겠습니까?` })) return;

        setChangingRole(member.id);
        try {
            // 역할은 Postgres(앱 /me)·Firebase 클레임·Firestore를 함께 동기화하는 API로 변경한다.
            // (과거 Firestore updateUser만 호출해 Postgres role이 어긋나 메뉴가 직원으로 고정되던 버그 수정)
            await updateUserRole(member.id, newRole as 'admin' | 'teamLeader' | 'employee' | 'instructor');
            setMembersMap(prev => ({
                ...prev,
                [orgId]: prev[orgId].map((m) =>
                    m.id === member.id ? { ...m, role: newRole } : m
                )
            }));
        } catch (err) {
            console.error('역할 변경 실패:', err);
            toast.error('역할 변경에 실패했습니다.');
        } finally {
            setChangingRole(null);
        }
    }, [confirm]);

    const handleRemoveMember = useCallback(async (member: OrgMember, orgId: string) => {
        if (!await confirm({ message: `${member.name || member.email || '이 사용자'}를 기관에서 제거하시겠습니까?\n\n제거된 사용자는 초대 코드를 통해 다시 가입할 수 있습니다.`, confirmColor: 'danger' })) return;
        try {
            // 서버가 PG(정본) 소속 해제 + Firestore 미러 삭제를 함께 처리한다.
            // (과거 Firestore 문서만 지워 제거된 직원의 API 접근이 살아 있던 문제 수정)
            await removeUserFromOrg(member.id);
            setMembersMap(prev => ({
                ...prev,
                [orgId]: prev[orgId].filter((m) => m.id !== member.id)
            }));
            toast.success('직원이 제거되었습니다.');
        } catch (err) {
            console.error('직원 제거 실패:', err);
            toast.error('직원 제거에 실패했습니다.');
        }
    }, [confirm]);

    const handleEditOrg = useCallback(async (orgId: string, updates: { name: string; address: string }) => {
        try {
            // 서버가 PG 갱신 + Firestore 미러를 함께 처리한다 (기관 정보 쓰기 단일 창구)
            await updateOrganizationById(orgId, updates);
            setOrganizations(prev => prev.map(o =>
                o.id === orgId ? { ...o, ...updates } : o
            ));
            toast.success('기관 정보가 수정되었습니다.');
        } catch (err) {
            console.error('기관 정보 수정 실패:', err);
            toast.error('기관 정보 수정에 실패했습니다.');
            throw err;
        }
    }, []);

    const handleRestoreUser = useCallback(async (email: string, orgId: string, name: string) => {
        if (!await confirm({ message: `${email} 계정을 복원하시겠습니까?\n\n• Auth 계정이 다시 활성화됩니다.\n• 이 기관의 직원으로 복원됩니다.` })) return;
        try {
            // 서버(POST /users/restore)가 Auth re-enable + PG 복원 + 클레임 설정을 처리한다
            const data = await restoreUserAccount(email, orgId, name || undefined);
            // 멤버 목록에 추가
            setMembersMap(prev => ({
                ...prev,
                [orgId]: [...(prev[orgId] || []), { id: data.uid, name: data.name, email: data.email, role: 'employee' }]
            }));
            toast.success(`${data.name || email} 계정이 복원되었습니다.`);
        } catch (err: unknown) {
            console.error('계정 복원 실패:', err);
            const msg = (err as Error)?.message || '계정 복원에 실패했습니다.';
            toast.error(msg);
            throw err;
        }
    }, [confirm]);

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="w-8 h-8 spinner" />
            </div>
        );
    }

    // 직원 1명 이상 = 활성 기관, 0명 = 미활성 기관 (페이지 로드 시 일괄 조회한 memberCountMap 기반)
    // 활성 기관은 생성일(createdAt) 최신순 정렬
    const activeOrgs = organizations
        .filter(org => memberCountMap[org.id] > 0)
        .sort((a, b) => {
            const aTime = parseTimestampToDate(a.createdAt)?.getTime() ?? 0;
            const bTime = parseTimestampToDate(b.createdAt)?.getTime() ?? 0;
            return bTime - aTime; // 최신순
        });
    const inactiveOrgs = organizations.filter(org => !memberCountMap[org.id] || memberCountMap[org.id] === 0);

    // 검색 기준 목록 결정
    const baseOrgs = activeTab === 'active' ? activeOrgs : activeTab === 'inactive' ? inactiveOrgs : organizations;

    // 검색 필터
    const filteredOrgs = baseOrgs.filter(org => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
            org.name?.toLowerCase().includes(q) ||
            org.uniqueNumber?.toLowerCase().includes(q) ||
            org.address?.toLowerCase().includes(q) ||
            org.applicantName?.toLowerCase().includes(q) ||
            org.applicantEmail?.toLowerCase().includes(q) ||
            org.applicantPhone?.includes(q) ||
            org.inviteCode?.toLowerCase().includes(q)
        );
    });

    return (
        <div className="max-w-4xl mx-auto animate-fade-in">
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100">기관 관리</h1>
                <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">승인된 기관 목록을 관리하세요</p>
            </div>

            {/* 탭 */}
            <div className="flex gap-1 mb-4 bg-surface-100 dark:bg-surface-800 rounded-xl p-1">
                <button
                    onClick={() => setActiveTab('active')}
                    className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-all
                        ${activeTab === 'active' ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-100 shadow-sm' : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:text-surface-300'}`}
                >
                    활성 기관 ({activeOrgs.length})
                </button>
                <button
                    onClick={() => setActiveTab('inactive')}
                    className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-all
                        ${activeTab === 'inactive' ? 'bg-white dark:bg-surface-700 text-amber-600 dark:text-amber-400 shadow-sm' : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:text-surface-300'}`}
                >
                    미활성 기관 ({inactiveOrgs.length})
                </button>
                <button
                    onClick={() => setActiveTab('deleted')}
                    className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-all
                        ${activeTab === 'deleted' ? 'bg-white dark:bg-surface-700 text-red-600 dark:text-red-400 shadow-sm' : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:text-surface-300'}`}
                >
                    삭제된 기관 ({deletedOrgs.length})
                </button>
            </div>

            {/* 검색 */}
            {(activeTab === 'active' || activeTab === 'inactive') && baseOrgs.length > 0 && (
                <div className="mb-4">
                    <div className="relative">
                        <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                        </svg>
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            className="input pl-10"
                            placeholder="기관명, 고유번호, 주소, 신청자 검색"
                        />
                    </div>
                </div>
            )}

            {/* 활성/미활성 기관 탭 */}
            {(activeTab === 'active' || activeTab === 'inactive') && (
                baseOrgs.length === 0 ? (
                    <div className="glass-card p-12 text-center">
                        {activeTab === 'inactive' ? (
                            <>
                                <div className="text-4xl mb-3">🎉</div>
                                <p className="text-surface-400 text-lg font-medium">모든 기관에 직원이 등록되어 있습니다</p>
                            </>
                        ) : (
                            <>
                                <svg className="w-16 h-16 mx-auto text-surface-200 mb-4" fill="none" viewBox="0 0 24 24" strokeWidth={1} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 21h19.5M3.75 3v18m16.5-18v18M5.25 3h13.5M5.25 21h13.5" />
                                </svg>
                                <p className="text-surface-400 text-lg font-medium">등록된 기관이 없습니다</p>
                            </>
                        )}
                    </div>
                ) : filteredOrgs.length === 0 ? (
                    <div className="glass-card p-12 text-center">
                        <div className="text-4xl mb-3">🔍</div>
                        <p className="text-surface-400 font-medium">검색 결과가 없습니다</p>
                    </div>
                ) : (
                    <div className="grid gap-2">
                        {filteredOrgs.map((org) => (
                            <OrgCard
                                key={org.id}
                                org={org}
                                members={membersMap[org.id] || EMPTY_ARRAY}
                                memberCount={memberCountMap[org.id] || 0}
                                isExpanded={expandedOrg === org.id}
                                changingRole={changingRole}
                                loadingMembers={loadingMembers[org.id] || false}
                                onToggle={toggleExpand}
                                onDelete={handleDelete}
                                onEditOrg={handleEditOrg}
                                onRoleChange={handleRoleChange}
                                onRemoveMember={handleRemoveMember}
                                onRestoreUser={handleRestoreUser}
                            />
                        ))}
                    </div>
                )
            )}

            {/* 삭제된 기관 탭 */}
            {activeTab === 'deleted' && (
                deletedOrgs.length === 0 ? (
                    <div className="glass-card p-12 text-center">
                        <div className="text-4xl mb-3">✨</div>
                        <p className="text-surface-400 font-medium">삭제된 기관이 없습니다</p>
                    </div>
                ) : (
                    <div className="grid gap-2">
                        {deletedOrgs.map((org) => (
                            <DeletedOrgCard
                                key={org.id}
                                org={org}
                                isDeleting={deletingOrgId === org.id}
                                onRestore={handleRestore}
                                onPermanentDelete={handlePermanentDelete}
                            />
                        ))}
                    </div>
                )
            )}
        </div>
    );
}
