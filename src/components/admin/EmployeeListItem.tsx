/**
 * EmployeeListItem — 직원 목록의 개별 행 컴포넌트
 * EmployeeManager에서 분리된 서브 컴포넌트
 */
import React from 'react';
import type { UserRole, User } from '../../types';

/** 통합 직원 목록 항목 — original은 active/disabled에서는 User, pending에서는 미사용. */
export interface UnifiedMember {
    id: string;
    memberStatus: 'active' | 'pending' | 'disabled';
    name?: string;
    email?: string;
    role?: string;
    original?: User & { teamName?: string };
}

interface Props {
    member: UnifiedMember;
    selfUid?: string;
    editingId: string | null;
    editForm: { name: string; email: string; teamId: string };
    setEditForm: React.Dispatch<React.SetStateAction<{ name: string; email: string; teamId: string }>>;
    onEdit: (member: User) => void;
    onSaveEdit: (uid: string) => void;
    onCancelEdit: () => void;
    onDelete: (member: User) => void;
    onChangeRole: (member: User, role: UserRole) => void | Promise<void>;
    onDeletePreRegistered: (id: string) => void;
    onRestore: (member: User) => void;

    // 추가 Props
    onSelectEmployee?: (emp: User) => void;
    selectedEmployeeId?: string | null;
    getEmoji?: (email: string, name: string) => string;
}

export default function EmployeeListItem({
    member,
    selfUid,
    editingId,
    editForm,
    setEditForm,
    onEdit,
    onSaveEdit,
    onCancelEdit,
    onDelete,
    onChangeRole,
    onDeletePreRegistered,
    onRestore,
    onSelectEmployee,
    selectedEmployeeId,
    getEmoji,
}: Props) {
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

    return (
        <div 
            onClick={() => onSelectEmployee && member.original && onSelectEmployee(member.original)}
            className={`glass-card rounded-lg p-4 transition-all cursor-pointer border ${cardBorder} ${cardOpacity} ${cardHighlight}`}
        >
            {/* 편집 모드 (활성 직원만) */}
            {isActive && editingId === member.id ? (
                <div className="flex flex-col sm:flex-row gap-3" onClick={e => e.stopPropagation()}>
                    <input
                        type="text"
                        value={editForm.name}
                        onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                        className="input flex-1 rounded-lg"
                        placeholder="이름"
                        autoFocus
                    />
                    <div className="flex gap-2">
                        <button onClick={() => onSaveEdit(member.id)} className="btn-primary btn-sm">
                            저장
                        </button>
                        <button onClick={onCancelEdit} className="btn-secondary btn-sm">
                            취소
                        </button>
                    </div>
                </div>
            ) : (
                <div className="flex items-center gap-4">
                    {/* 이모지 아바타 */}
                    <div
                        className={`w-10 h-10 rounded-full ${avatarBg} flex items-center justify-center text-xl flex-shrink-0 select-none`}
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
                            {member.original?.teamName && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-accent-50 text-accent-600 dark:bg-accent-950/40 dark:text-accent-400 border border-accent-100/50 dark:border-accent-900/30 select-none">
                                    {member.original.teamName}
                                </span>
                            )}
                            {isActive && (
                                <span
                                    className={`badge ${
                                        member.role === 'admin' ? 'badge-primary'
                                        : member.role === 'teamLeader' ? 'bg-accent-100 text-accent-700 dark:bg-accent-900/40 dark:text-accent-400'
                                        : member.role === 'instructor' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300'
                                        : 'badge-neutral'
                                    }`}
                                >
                                    {member.role === 'admin' ? '관리자'
                                        : member.role === 'teamLeader' ? '팀장'
                                        : member.role === 'instructor' ? '강사'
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

                    {/* 액션 버튼 */}
                    <div className="flex items-center gap-1 flex-shrink-0" onClick={e => e.stopPropagation()}>
                        {/* 활성 직원: 역할 변경 + 편집 + 비활성화 */}
                        {isActive && (
                            <>
                                <select
                                    value={member.role || 'employee'}
                                    onChange={e =>
                                        onChangeRole(member.original!, e.target.value as UserRole)
                                    }
                                    disabled={isSelf}
                                    title={isSelf ? '자신의 역할은 변경할 수 없습니다' : ''}
                                    className={`text-xs border border-surface-200 dark:border-surface-600 rounded-lg px-2 py-1 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-400 focus:outline-none focus:ring-2 focus:ring-primary-500/30 ${isSelf ? 'opacity-40 cursor-not-allowed' : ''}`}
                                >
                                    <option value="employee">직원</option>
                                    <option value="teamLeader">팀장</option>
                                    <option value="instructor">강사</option>
                                    <option value="admin">관리자</option>
                                </select>
                                <button
                                    onClick={() => onEdit(member.original!)}
                                    className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-primary-50 text-primary-700 hover:bg-primary-100 dark:bg-primary-900/20 dark:text-primary-300 dark:hover:bg-primary-900/40 transition-colors"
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
                                            d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z"
                                        />
                                    </svg>
                                    수정
                                </button>
                                <button
                                    onClick={() => onDelete(member.original!)}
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
                        {isDisabled && (
                            <div className="flex items-center gap-1.5">
                                <button
                                    onClick={() => onRestore(member.original!)}
                                    className="btn-sm text-xs px-3 py-1.5 bg-accent-50 text-accent-700 hover:bg-accent-100 dark:bg-accent-900/30 dark:text-accent-400 dark:hover:bg-accent-900/50 rounded-lg font-medium transition-colors"
                                >
                                    활성화
                                </button>
                                <button
                                    onClick={() => onDelete(member.original!)}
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
                </div>
            )}
        </div>
    );
}
