import type { Dispatch, SetStateAction } from 'react';
import { useDialog } from '../../hooks/useDialog';

type NewEmployee = { name: string; email: string; teamId: string };
type TeamItem = { id: string; name: string };

// 직원 사전 등록 폼 모달
export function EmployeeAddModal({
    onClose,
    onSubmit,
    newEmployee,
    setNewEmployee,
    teams,
}: {
    onClose: () => void;
    onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
    newEmployee: NewEmployee;
    setNewEmployee: Dispatch<SetStateAction<NewEmployee>>;
    teams: TeamItem[];
}) {
    // 마운트되면 곧 열린 상태다 — 호출부가 조건부로 렌더한다.
    const { dialogProps, titleId } = useDialog({ open: true, onClose });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" role="presentation">
            <div {...dialogProps} className="glass-card rounded-lg p-6 w-full max-w-md animate-scale-in">
                <div className="flex items-center justify-between mb-4">
                    <h3 id={titleId} className="text-lg font-semibold text-surface-900 dark:text-surface-100">직원 사전 등록</h3>
                    <button
                        type="button"
                        onClick={onClose}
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
                <form onSubmit={onSubmit} className="space-y-4">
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
                        <button type="button" onClick={onClose} className="btn-secondary flex-1 rounded-lg">취소</button>
                        <button type="submit" className="btn-primary flex-1 rounded-lg">등록</button>
                    </div>
                </form>
            </div>
        </div>
    );
}

// 부서/팀 관리 컴팩트 모달
export function TeamManageModal({
    onClose,
    teams,
    newTeamName,
    setNewTeamName,
    savingTeam,
    onAddTeam,
    onDeleteTeam,
}: {
    onClose: () => void;
    teams: TeamItem[];
    newTeamName: string;
    setNewTeamName: (v: string) => void;
    savingTeam: boolean;
    onAddTeam: (e: React.FormEvent) => void;
    onDeleteTeam: (teamId: string, teamName: string) => void;
}) {
    // 마운트되면 곧 열린 상태다 — 호출부가 조건부로 렌더한다.
    const { dialogProps, titleId, requestClose } = useDialog({ open: true, onClose });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" role="presentation" onClick={requestClose}>
            <div {...dialogProps} className="glass-card rounded-lg p-6 w-full max-w-md animate-scale-in" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                    <h3 id={titleId} className="text-lg font-bold text-surface-900 dark:text-surface-100 flex items-center gap-1.5">
                        <svg className="w-5 h-5 text-primary-500" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 21v-4.875c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V21m0 0h4.5V3.545M2.25 21h1.5m18 0h-18" />
                        </svg>
                        부서/팀 관리
                    </h3>
                    <button
                        aria-label="닫기"
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-surface-400 hover:text-surface-600 dark:hover:text-surface-300 transition-colors"
                    >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {/* 부서 등록 폼 */}
                <form onSubmit={onAddTeam} className="flex gap-2 mb-4">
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
                                    onClick={() => onDeleteTeam(team.id, team.name)}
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
    );
}
