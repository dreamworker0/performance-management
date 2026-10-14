/**
 * EmployeeListItem — 직원 목록의 개별 행 컴포넌트
 * EmployeeManager에서 분리된 서브 컴포넌트
 */

import type { UserRole, User } from '../../types';
import type { PreRegisteredEmployee } from '../../lib/api/users';

interface UnifiedMemberBase {
    id: string;
    /** 목록을 만드는 쪽에서 항상 채운다(값이 없으면 빈 문자열). */
    name: string;
    email: string;
    /** 가입 대기는 아직 직책이 없다. */
    role?: string;
}

/** 활성·비활성 직원 — PG users 행이다. 수정·역할변경·삭제·복구 대상. */
export interface UnifiedUserMember extends UnifiedMemberBase {
    memberStatus: 'active' | 'disabled';
    original: User & { teamName?: string };
}

/**
 * 가입 대기 — 사전 등록 행(pre_registered_employees)이다. **PG 사용자가 아니다.**
 * id가 사전 등록 id이므로 PATCH /api/users/:id 에 넘기면 404가 난다
 * (Sentry JAVASCRIPT-REACT-67). 삭제는 전용 액션(onDeletePreRegistered)을 쓴다.
 */
export interface UnifiedPendingMember extends UnifiedMemberBase {
    memberStatus: 'pending';
    original: PreRegisteredEmployee;
}

/**
 * 통합 직원 목록 항목 — memberStatus로 판별되는 유니온.
 * 이 구분이 없던 동안 `pre as User` 캐스팅으로 가입 대기 항목이 직원 수정 API에
 * 흘러들어갔다. 유니온으로 두면 좁히지 않고는 User 자리에 넣을 수 없다.
 */
export type UnifiedMember = UnifiedUserMember | UnifiedPendingMember;

interface Props {
    member: UnifiedMember;
    selfUid?: string;
    onDelete: (member: User) => void;
    onChangeRole: (member: User, role: UserRole) => void | Promise<void>;
    onDeletePreRegistered: (id: string) => void;
    onRestore: (member: User) => void;

    // 추가 Props
    onSelectEmployee?: (emp: User) => void;
    selectedEmployeeId?: string | null;
    getEmoji?: (email: string, name: string) => string;
    // 팀장 등 역할 변경·계정 삭제 권한이 없는 사용자는 목록 액션을 숨긴다.
    hideActions?: boolean;
}

const EmployeeListItem = ({
    member,
    selfUid,
    onDelete,
    onChangeRole,
    onDeletePreRegistered,
    onRestore,
    onSelectEmployee,
    selectedEmployeeId,
    getEmoji,
    hideActions = false,
}: Props) => {
    const isSelf = member.memberStatus === 'active' && member.id === selfUid;
    const isActive = member.memberStatus === 'active';
    const isPending = member.memberStatus === 'pending';
    const isDisabled = member.memberStatus === 'disabled';

    const avatarBg = isDisabled
        ? 'bg-red-50 dark:bg-red-900/30'
        : isPending
            ? 'bg-amber-50 dark:bg-amber-900/30'
            : 'bg-primary-100';

    const cardBorder = isDisabled
        ? 'border-l-4 border-red-400 dark:border-red-500'
        : isPending
            ? 'border-l-4 border-amber-400 dark:border-amber-500'
            : '';
    const cardOpacity = isDisabled || isPending ? 'opacity-85' : '';
    const isSelected = selectedEmployeeId === member.id;
    const cardHighlight = isSelected
        ? 'ring-2 ring-primary-500/80 bg-primary-50/20 dark:bg-primary-950/20 border-primary-500/50'
        : 'hover:shadow-glass-lg border-transparent';

    // 가입 대기(pre-registered)는 Firestore 문서일 뿐 PG 사용자가 아니다.
    // 상세 편집을 열면 저장 시 PATCH /api/users/{Firestore문서ID}가 되어 404가 난다
    // (Sentry JAVASCRIPT-REACT-67 — 목록을 새로 불러와도 그 행은 실재하므로 반복됐다).
    // 초대 예정자라 편집할 내용도 없다 — 삭제는 전용 액션(onDeletePreRegistered)이 따로 있다.
    //
    // 여기서 한 번 좁혀 두면 아래에서 original을 User로 쓸 때 캐스팅이나 `!`가 필요 없다.
    // 타입이 곧 "이 행이 PG 사용자인가"를 답한다.
    const userMember: UnifiedUserMember | null = member.memberStatus === 'pending' ? null : member;

    return (
        <div
            onClick={() => userMember && onSelectEmployee && onSelectEmployee(userMember.original)}
            className={`glass-card rounded-lg p-4 transition-all border ${userMember ? 'cursor-pointer' : ''} ${cardBorder} ${cardOpacity} ${cardHighlight}`}
        >
            <div className="flex items-center gap-4">
                    {/* 이모지 아바타 */}
                    <div
                        className={`w-10 h-10 rounded-full ${avatarBg} flex items-center justify-center text-xl shrink-0 select-none`}
                    >
                        {getEmoji && (member.email || member.name)
                            ? getEmoji(member.email || '', member.name || '')
                            : '🧑'}
                    </div>

                    {/* 정보 */}
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-surface-900 dark:text-surface-100 truncate text-sm sm:text-base">
                                {member.name || '(이름 없음)'}
                            </p>
                            {userMember?.original.teamName && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-accent-50 text-accent-700 dark:bg-accent-950/40 dark:text-accent-300 border border-accent-100/50 dark:border-accent-900/30 select-none">
                                    {userMember?.original.teamName}
                                </span>
                            )}
                            {isActive && (
                                <span
                                    className={`badge ${
                                        member.role === 'admin' ? 'badge-primary'
                                        : member.role === 'teamLeader' ? 'bg-accent-100 text-accent-700 dark:bg-accent-900/40 dark:text-accent-400'
                                        : member.role === 'instructor' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300'
                                        : member.role === 'nutritionist' ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                                        : 'badge-neutral'
                                    }`}
                                >
                                    {member.role === 'admin' ? '관리자'
                                        : member.role === 'teamLeader' ? '팀장'
                                        : member.role === 'instructor' ? '강사'
                                        : member.role === 'nutritionist' ? '영양사'
                                        : '직원'}
                                </span>
                            )}
                            {isPending && (
                                <span className="badge bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 text-xs">
                                    가입 대기
                                </span>
                            )}
                            {isDisabled && (
                                <span className="badge bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400 text-xs">
                                    비활성
                                </span>
                            )}
                            {isSelf && <span className="badge badge-neutral text-xs">나</span>}
                        </div>
                        {member.email && (
                            <p className="text-sm text-surface-400 truncate">{member.email}</p>
                        )}
                    </div>

                    {/* 액션 버튼 — 역할 변경·삭제 권한이 없으면 전체 숨김(상세 패널에서 연락처·상태만 수정) */}
                    {!hideActions && (
                    <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                        {/* 활성 직원: 역할 변경 + 비활성화 */}
                        {isActive && userMember && (
                            <>
                                <select
                                    value={member.role || 'employee'}
                                    onChange={e =>
                                        onChangeRole(userMember.original, e.target.value as UserRole)
                                    }
                                    disabled={isSelf}
                                    title={isSelf ? '자신의 역할은 변경할 수 없습니다' : ''}
                                    className={`text-xs border border-surface-200 dark:border-surface-600 rounded-lg px-2 py-1 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-400 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 ${isSelf ? 'opacity-40 cursor-not-allowed' : ''}`}
                                >
                                    <option value="employee">직원</option>
                                    <option value="teamLeader">팀장</option>
                                    <option value="instructor">강사</option>
                                    <option value="nutritionist">영양사</option>
                                    <option value="admin">관리자</option>
                                </select>
                                <button
                                    onClick={() => onDelete(userMember.original)}
                                    disabled={isSelf}
                                    title={isSelf ? '자기 자신은 삭제할 수 없습니다' : ''}
                                    className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/20 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors ${isSelf ? 'opacity-40 cursor-not-allowed' : ''}`}
                                >
                                    <svg
                                        className="w-3.5 h-3.5"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        strokeWidth={2.5}
                                        stroke="currentColor"
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
                                        />
                                    </svg>
                                    삭제
                                </button>
                            </>
                        )}

                        {/* 가입 대기: 삭제만 */}
                        {isPending && (
                            <button
                                onClick={() => onDeletePreRegistered(member.id)}
                                className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/20 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors"
                                title="사전 등록 취소"
                            >
                                <svg
                                    className="w-3.5 h-3.5"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    strokeWidth={2.5}
                                    stroke="currentColor"
                                >
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
                                    />
                                </svg>
                                삭제
                            </button>
                        )}

                        {/* 비활성: 활성화 + 완전 삭제 */}
                        {isDisabled && userMember && (
                            <div className="flex items-center gap-1.5">
                                <button
                                    onClick={() => onRestore(userMember.original)}
                                    className="btn-sm text-xs px-3 py-1.5 bg-accent-50 text-accent-700 hover:bg-accent-100 dark:bg-accent-900/30 dark:text-accent-400 dark:hover:bg-accent-900/50 rounded-lg font-medium transition-colors"
                                >
                                    활성화
                                </button>
                                <button
                                    onClick={() => onDelete(userMember.original)}
                                    className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/20 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors"
                                    title="완전 삭제"
                                >
                                    <svg
                                        className="w-3.5 h-3.5"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        strokeWidth={2.5}
                                        stroke="currentColor"
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
                                        />
                                    </svg>
                                    삭제
                                </button>
                            </div>
                        )}
                    </div>
                    )}
                </div>
        </div>
    );
};

import React from 'react';
export default React.memo(EmployeeListItem);
