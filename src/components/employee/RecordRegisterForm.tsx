import React, { useState } from 'react';
import toast from 'react-hot-toast';

export default function RecordRegisterForm() {
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [program, setProgram] = useState('');
  const [client, setClient] = useState('');
  const [details, setDetails] = useState('');
  const [hours, setHours] = useState('');
  const [expense, setExpense] = useState('');

  const programs = [
    '독거어르신 식사 배달 서비스',
    '아동 방과후 기초학습 및 돌봄 교실',
    '장애인 가정 방문 재활 교실',
    '다문화가정 한국어 교육 및 생활 상담',
  ];

  const clients = [
    '이*순 어르신',
    '강*우 아동',
    '박*호 님',
    '김*민 어르신',
    '마리아 님',
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!program || !client || !details) {
      toast.error('필수 항목을 모두 입력해주세요.');
      return;
    }

    toast.success('실적 등록이 완료되었습니다! (승인 대기 중)');
    // 입력 리셋
    setProgram('');
    setClient('');
    setDetails('');
    setHours('');
    setExpense('');
  };

  return (
    <div className="max-w-md mx-auto space-y-6 pb-20 animate-fade-in">
      <div className="text-center pt-2">
        <h2 className="text-xl font-bold text-surface-900 dark:text-surface-50">간편 실적 등록</h2>
        <p className="text-xs text-surface-400 dark:text-surface-500 mt-1">오늘 진행한 복지 서비스 실적을 간편하게 기록해봐.</p>
      </div>

      <form onSubmit={handleSubmit} className="bg-white dark:bg-surface-900 rounded-3xl p-5 border border-surface-100 dark:border-surface-800 shadow-sm space-y-4">
        {/* 날짜 */}
        <div>
          <label className="block text-xs font-semibold text-surface-400 dark:text-surface-500 mb-1.5">활동 일자 *</label>
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full h-[48px] rounded-xl border border-surface-200 dark:border-surface-700 bg-transparent px-3.5 py-2.5 text-sm outline-hidden focus:border-primary-500"
          />
        </div>

        {/* 복지 사업 선택 */}
        <div>
          <label className="block text-xs font-semibold text-surface-400 dark:text-surface-500 mb-1.5">참여 사업(프로그램) *</label>
          <select
            required
            value={program}
            onChange={(e) => setProgram(e.target.value)}
            className="w-full h-[48px] rounded-xl border border-surface-200 dark:border-surface-700 bg-transparent px-3.5 py-2.5 text-sm outline-hidden focus:border-primary-500 dark:bg-surface-900"
          >
            <option value="">사업을 선택해줘</option>
            {programs.map((p, idx) => (
              <option key={idx} value={p}>{p}</option>
            ))}
          </select>
        </div>

        {/* 서비스 대상자 선택 */}
        <div>
          <label className="block text-xs font-semibold text-surface-400 dark:text-surface-500 mb-1.5">이용자(대상자) *</label>
          <select
            required
            value={client}
            onChange={(e) => setClient(e.target.value)}
            className="w-full h-[48px] rounded-xl border border-surface-200 dark:border-surface-700 bg-transparent px-3.5 py-2.5 text-sm outline-hidden focus:border-primary-500 dark:bg-surface-900"
          >
            <option value="">이용자를 선택해줘</option>
            {clients.map((c, idx) => (
              <option key={idx} value={c}>{c}</option>
            ))}
          </select>
        </div>

        {/* 활동 시간 및 부가 비용 */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-surface-400 dark:text-surface-500 mb-1.5">소요 시간 (시간)</label>
            <input
              type="number"
              placeholder="예: 2"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              className="w-full h-[48px] rounded-xl border border-surface-200 dark:border-surface-700 bg-transparent px-3.5 py-2.5 text-sm outline-hidden focus:border-primary-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-surface-400 dark:text-surface-500 mb-1.5">지출 비용 (원)</label>
            <input
              type="number"
              placeholder="예: 5000"
              value={expense}
              onChange={(e) => setExpense(e.target.value)}
              className="w-full h-[48px] rounded-xl border border-surface-200 dark:border-surface-700 bg-transparent px-3.5 py-2.5 text-sm outline-hidden focus:border-primary-500"
            />
          </div>
        </div>

        {/* 세부 제공 내용 */}
        <div>
          <label className="block text-xs font-semibold text-surface-400 dark:text-surface-500 mb-1.5">제공 내용 및 안부 *</label>
          <textarea
            required
            rows={4}
            placeholder="제공한 서비스 내용과 대상자의 상태나 안부 사항을 기록해줘."
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            className="w-full rounded-xl border border-surface-200 dark:border-surface-700 bg-transparent px-3.5 py-2.5 text-sm outline-hidden focus:border-primary-500"
          />
        </div>

        {/* 사진 증빙 목업 */}
        <div>
          <label className="block text-xs font-semibold text-surface-400 dark:text-surface-500 mb-1.5">활동 증빙 사진</label>
          <div className="mt-1 flex justify-center px-6 pt-5 pb-6 border-2 border-surface-300 dark:border-surface-700 border-dashed rounded-xl cursor-pointer hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors">
            <div className="space-y-1 text-center">
              <svg className="mx-auto h-12 w-12 text-surface-400" stroke="currentColor" fill="none" viewBox="0 0 48 48" aria-hidden="true">
                <path d="M28 8H12a4 4 0 00-4 4v20m32-12v8m0 0v8a4 4 0 01-4 4H12a4 4 0 01-4-4v-4m32-4l-3.172-3.172a4 4 0 00-5.656 0L28 28M8 32l9.172-9.172a4 4 0 015.656 0L28 28m0 0l4 4m4-24h8m-4-4v8m-12 4h.02" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div className="flex text-sm text-surface-600 dark:text-surface-400">
                <span className="relative rounded-md font-semibold text-primary-600 dark:text-primary-400 hover:text-primary-500">파일 업로드</span>
                <p className="pl-1">또는 사진 끌어다 놓기</p>
              </div>
              <p className="text-xs text-surface-400">PNG, JPG, GIF 최대 10MB</p>
            </div>
          </div>
        </div>

        {/* 등록 버튼 */}
        <button
          type="submit"
          className="w-full h-[52px] mt-6 flex items-center justify-center rounded-2xl bg-primary-600 text-white font-bold hover:bg-primary-700 transition-colors shadow-sm text-base active:scale-[0.98] duration-150"
        >
          실적 등록 완료
        </button>
      </form>
    </div>
  );
}
