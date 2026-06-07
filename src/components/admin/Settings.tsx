/**
 * Settings — 기관 설정 페이지
 * 로직은 useSettings 훅, 공휴일 관리는 HolidayManager 사용
 */
import { useState } from 'react';
import useSettings from '../../hooks/useSettings';
import { parseTimestampToDate } from '../../lib/dateUtils';
import {
    CheckIcon, LockClosedIcon, CloseIcon, CogIcon
} from '../icons';

import HolidayManager from './HolidayManager';
import FeedbackForm from '../common/FeedbackForm';

export default function Settings() {
    const {
        org, orgId, loading, saving, success,
        form, setForm,
        holidayYear, setHolidayYear,
        holidayForm, setHolidayForm,
        addingHoliday, publicHolidays,
        filteredCustomHolidays,
        handleSave, handlePhoneChange, handleAddHoliday, handleDeleteHoliday,
    } = useSettings();

    const [showFeedback, setShowFeedback] = useState(false);


    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="w-8 h-8 spinner" />
            </div>
        );
    }

    return (
        <div className="w-full animate-fade-in">
            <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 mb-6">기관 설정</h1>

            {success && (
                <div className="mb-4 p-4 rounded-xl bg-accent-50 border border-accent-200 text-accent-700 text-sm flex items-center gap-2 animate-fade-in">
                    <CheckIcon className="w-5 h-5 flex-shrink-0" />
                    저장되었습니다!
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6">
                {/* 좌측: 기존 설정 폼 카드 목록 */}
                <div className="space-y-6">
                    {/* 기관 관리 섹션 */}
                    <div>
                        <h2 className="text-sm font-semibold text-surface-400 dark:text-surface-500 uppercase tracking-wider mb-3 px-1">기관 관리</h2>

                        {/* 기관 정보 */}
                        <div className="glass-card p-6 mb-6">
                            <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-4">기관 정보</h2>
                            <form onSubmit={handleSave} className="space-y-4">
                                <div>
                                    <label className="label">기관명</label>
                                    <input type="text" value={form.name} className="input opacity-60 cursor-not-allowed" disabled />
                                </div>
                                <div>
                                    <label className="label">주소</label>
                                    {form.address ? (
                                        <input type="text" value={form.address} className="input opacity-60 cursor-not-allowed" disabled />
                                    ) : (
                                        <input
                                            type="text"
                                            value={form.address}
                                            onChange={e => setForm({ ...form, address: e.target.value })}
                                            className="input"
                                            placeholder="AI가 주소를 읽지 못한 경우 직접 입력해주세요"
                                        />
                                    )}
                                    <p className="text-xs text-surface-400 mt-1">
                                        💡 주소를 입력하면 예약 시 목적지까지의 소요 시간, 거리, 톨게이트비가 자동으로 계산됩니다.
                                    </p>
                                </div>
                                <div>
                                    <label className="label">관리자 이메일</label>
                                    <input type="email" value={form.adminEmail} onChange={e => setForm({ ...form, adminEmail: e.target.value })} className="input" />
                                </div>
                                <div>
                                    <label className="label">전화번호</label>
                                    <input type="tel" value={form.phone} onChange={handlePhoneChange} className="input" placeholder="010-0000-0000" />
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowFeedback(true)}
                                    className="text-xs text-primary-500 dark:text-primary-400 hover:text-primary-600 dark:hover:text-primary-300 flex items-center gap-1 transition-colors"
                                >
                                    <LockClosedIcon className="w-3.5 h-3.5 flex-shrink-0" />
                                    기관명과 주소 변경은 슈퍼관리자에게 요청하세요.
                                </button>
                                <div className="flex justify-end">
                                    <button type="submit" disabled={saving} className="btn-primary">
                                        {saving ? (<><div className="w-4 h-4 spinner" />저장 중...</>) : '변경사항 저장'}
                                    </button>
                                </div>
                            </form>
                        </div>

                        {/* 결재 라인 설정 */}
                        <div className="glass-card p-6 mb-6">
                            <div className="flex items-center justify-between mb-1">
                                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">결재 라인</h2>
                                <label className="flex items-center gap-2 cursor-pointer select-none">
                                    <span className={`text-xs font-medium ${form.hideApprovalLine ? 'text-surface-400' : 'text-primary-600 dark:text-primary-400'}`}>
                                        {form.hideApprovalLine ? 'PDF 결재란 숨김' : 'PDF 결재란 표시'}
                                    </span>
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={!form.hideApprovalLine}
                                        onClick={() => setForm({ ...form, hideApprovalLine: !form.hideApprovalLine })}
                                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${!form.hideApprovalLine ? 'bg-primary-600' : 'bg-surface-300 dark:bg-surface-600'}`}
                                    >
                                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${!form.hideApprovalLine ? 'translate-x-6' : 'translate-x-1'}`} />
                                    </button>
                                </label>
                            </div>
                            <p className="text-xs text-surface-400 mb-4">PDF 운행일지에 표시될 결재란을 설정합니다. (수동 결재용)</p>

                            <div className={`space-y-2 mb-3 transition-opacity ${form.hideApprovalLine ? 'opacity-40 pointer-events-none' : ''}`}>
                                {form.approvalLine.map((item, idx) => (
                                    <div key={idx} className="flex items-center gap-2">
                                        <input
                                            type="text"
                                            value={item.title}
                                            onChange={e => {
                                                const next = [...form.approvalLine];
                                                next[idx] = { ...next[idx], title: e.target.value };
                                                setForm({ ...form, approvalLine: next });
                                            }}
                                            className="input text-sm flex-1"
                                            placeholder="직급 (예: 담당, 팀장)"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const next = form.approvalLine.filter((_, i) => i !== idx);
                                                setForm({ ...form, approvalLine: next });
                                            }}
                                            className="text-red-400 hover:text-red-600 transition-colors p-1"
                                            title="삭제"
                                        >
                                            <CloseIcon className="w-4 h-4" />
                                        </button>
                                    </div>
                                ))}
                            </div>

                            {form.approvalLine.length < 5 && !form.hideApprovalLine && (
                                <button
                                    type="button"
                                    onClick={() => setForm({ ...form, approvalLine: [...form.approvalLine, { title: '' }] })}
                                    className="text-xs text-primary-500 hover:text-primary-700 dark:text-primary-400 font-medium transition-colors"
                                >
                                    + 결재자 추가
                                </button>
                            )}

                            <div className="flex justify-end mt-4">
                                <button onClick={handleSave} disabled={saving} className="btn-primary btn-sm">
                                    {saving ? (<><div className="w-4 h-4 spinner" />저장 중...</>) : '결재 라인 저장'}
                                </button>
                            </div>
                        </div>

                        {/* 공휴일 관리 */}
                        <HolidayManager
                            holidayYear={holidayYear}
                            setHolidayYear={setHolidayYear}
                            holidayForm={holidayForm}
                            setHolidayForm={setHolidayForm}
                            addingHoliday={addingHoliday}
                            publicHolidays={publicHolidays}
                            filteredCustomHolidays={filteredCustomHolidays}
                            onAddHoliday={handleAddHoliday}
                            onDeleteHoliday={handleDeleteHoliday}
                        />

                        {/* 기관 식별 정보 (읽기 전용) */}
                        <div className="glass-card p-6 mb-6">
                            <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-4">기관 식별 정보</h2>
                            <div className="space-y-3 text-sm">
                                <div className="flex justify-between items-center p-3 bg-surface-50 dark:bg-surface-800 rounded-xl">
                                    <span className="text-surface-500 dark:text-surface-400">기관 ID</span>
                                    <span className="font-mono text-surface-600 dark:text-surface-300 text-xs">{orgId}</span>
                                </div>
                                <div className="flex justify-between items-center p-3 bg-surface-50 dark:bg-surface-800 rounded-xl">
                                    <span className="text-surface-500 dark:text-surface-400">상태</span>
                                    <span className="badge-success">{org?.status === 'approved' ? '승인됨' : org?.status}</span>
                                </div>
                                <div className="flex justify-between items-center p-3 bg-surface-50 dark:bg-surface-800 rounded-xl">
                                    <span className="text-surface-500 dark:text-surface-400">등록일</span>
                                    <span className="text-surface-600 dark:text-surface-300">
                                        {parseTimestampToDate(org?.createdAt)?.toLocaleDateString('ko-KR') ?? '-'}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* 우측: 설정 안내 고정 패널 */}
                <aside className="lg:sticky lg:top-4 lg:self-start">
                    <div className="border border-dashed border-surface-200 dark:border-surface-800 rounded-lg p-8 text-center min-h-[400px] flex flex-col items-center justify-center bg-white dark:bg-surface-900/30">
                        <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
                            <CogIcon className="w-8 h-8 text-surface-400" />
                        </div>
                        <p className="text-sm font-medium text-surface-700 dark:text-surface-300">설정 안내</p>
                        <p className="text-xs text-surface-500 mt-1">왼쪽에서 설정 항목을 확인하고<br />수정할 수 있습니다</p>
                    </div>
                </aside>
            </div>

            {showFeedback && <FeedbackForm onClose={() => setShowFeedback(false)} />}
        </div>
    );
}
