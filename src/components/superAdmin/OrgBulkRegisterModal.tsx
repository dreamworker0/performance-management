import { TableRow } from './OrgBulkRegisterHelpers';
import { useOrgBulkRegister } from './hooks/useOrgBulkRegister';

interface Props {
    open: boolean;
    onClose: () => void;
    /** 등록 완료 후 부모 목록을 새로고침할 콜백 */
    onCreated: () => void;
}

export default function OrgBulkRegisterModal({ open, onClose, onCreated }: Props) {
    const {
        rows,
        saving,
        savableCount,
        updateCell,
        deleteRow,
        addRows,
        handlePaste,
        handleClose,
        handleSubmit,
    } = useOrgBulkRegister({ onClose, onCreated });

    if (!open) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={handleClose}>
            <div
                className="bg-white dark:bg-surface-900 rounded-lg w-full max-w-6xl max-h-[90vh] flex flex-col border border-surface-200 dark:border-surface-700 shadow-glass-lg"
                onClick={(e) => e.stopPropagation()}
            >
                {/* 헤더 */}
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-surface-200 dark:border-surface-700">
                    <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100 flex items-center gap-1.5">
                        <svg className="w-5 h-5 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                        단체 일괄 등록
                        <span className="text-xs font-normal text-surface-500">· 엑셀 붙여넣기 지원</span>
                    </h2>
                    <button
                        type="button"
                        onClick={handleClose}
                        className="p-1.5 rounded text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:text-surface-300 dark:hover:bg-surface-800 transition-colors"
                        aria-label="닫기"
                    >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {/* 가이드 */}
                <div className="px-5 pt-4">
                    <div className="border border-primary-200 dark:border-primary-900/50 bg-primary-50/60 dark:bg-primary-900/20 rounded-md px-4 py-3 text-xs text-surface-700 dark:text-surface-300 space-y-1.5">
                        <p className="flex items-center gap-1.5 font-semibold text-surface-900 dark:text-surface-100">
                            <svg className="w-4 h-4 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            엑셀(스프레드시트) 복사/붙여넣기 가이드
                        </p>
                        <p>
                            1. 엑셀에서 <strong>기관명 · 고유번호 · 주소 · 전화번호 · 대표자명 · 관리자이메일</strong> 순서로 작성한 뒤 복사하세요.
                        </p>
                        <p>
                            2. 아래 표의 입력칸(기관명 부분 등)을 클릭한 뒤 <strong>Ctrl + V</strong>를 누르면 일괄 입력됩니다.
                        </p>
                        <p>
                            3. 기관명이 입력된 행만 저장됩니다. 고유번호 10자리(예: 110-82-12345)면 비영리법인으로 자동 승인되고, 그 외에는 대기 상태로 들어갑니다.
                        </p>
                    </div>
                </div>

                {/* 표 */}
                <div className="flex-1 overflow-auto px-5 mt-4">
                    <table className="w-full text-sm border-collapse">
                        <thead className="sticky top-0 bg-surface-50 dark:bg-surface-800/80 backdrop-blur z-10">
                            <tr className="border-b border-surface-200 dark:border-surface-700">
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-12">No</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2">
                                    기관명 <span className="text-red-500 dark:text-red-400">*</span>
                                </th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-40">고유번호</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2">주소</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-40">전화번호</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-32">대표자명</th>
                                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-48">관리자이메일</th>
                                <th className="text-center text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-12">삭제</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row, idx) => (
                                <TableRow
                                    key={row.id}
                                    row={row}
                                    idx={idx}
                                    updateCell={updateCell}
                                    handlePaste={handlePaste}
                                    deleteRow={deleteRow}
                                />
                            ))}
                        </tbody>
                    </table>

                    {/* 행 추가 */}
                    <div className="py-3">
                        <button
                            type="button"
                            onClick={() => addRows(5)}
                            className="inline-flex items-center gap-1 text-xs text-surface-600 dark:text-surface-400 hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
                        >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.5v15m7.5-7.5h-15" />
                            </svg>
                            입력 칸 5개 추가
                        </button>
                    </div>
                </div>

                {/* 푸터 */}
                <div className="flex items-center justify-between px-5 py-3.5 border-t border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-800/30">
                    <p className="text-xs text-surface-600 dark:text-surface-400">
                        저장 가능 <span className="font-semibold text-surface-900 dark:text-surface-100">{savableCount}건</span>
                        <span className="text-surface-400 dark:text-surface-500"> · 기관명 필수</span>
                    </p>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleClose}
                            disabled={saving}
                            className="px-4 py-2 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50 transition-colors"
                        >
                            취소
                        </button>
                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={saving || savableCount === 0}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-surface-300 dark:disabled:bg-surface-700 disabled:text-surface-500 text-white text-sm font-medium rounded transition-colors"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                            {saving ? '저장 중…' : `일괄 저장${savableCount > 0 ? ` (${savableCount}건)` : ''}`}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
