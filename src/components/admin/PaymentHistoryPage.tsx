/**
 * PaymentHistoryPage — 결제 관리 페이지
 *
 * 조직 기준의 결제 내역을 Cloud Run API(/payments)에서 조회하여 표시한다.
 * 원본(Disability 프로젝트)의 Firestore 직접 쿼리를 apiFetch 기반으로 대체했다.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getPayments } from '../../lib/api/payment';
import { format } from 'date-fns';
import type { PaymentRecord } from '../../types/payment';

export default function PaymentHistoryPage() {
  const navigate = useNavigate();

  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getPayments()
      .then(setPayments)
      .catch(() => setError('결제 내역을 불러오지 못했습니다.'))
      .finally(() => setLoading(false));
  }, []);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'DONE':
        return (
          <span className="px-2.5 py-1 text-xs font-medium bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 rounded-full">
            결제 완료
          </span>
        );
      case 'CANCELED':
        return (
          <span className="px-2.5 py-1 text-xs font-medium bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 rounded-full">
            취소됨
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 text-xs font-medium bg-surface-100 text-surface-700 dark:bg-surface-700 dark:text-surface-300 rounded-full">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* 헤더 */}
      <div className="flex justify-between items-center bg-white dark:bg-surface-800 p-6 rounded-2xl shadow-sm border border-surface-200 dark:border-surface-700">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 rounded-xl flex items-center justify-center">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 14.25l6-6m4.5-3.493V21.75l-3.75-1.5-3.75 1.5-3.75-1.5-3.75 1.5V4.757c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0 1 11.186 0c1.1.128 1.907 1.077 1.907 2.185Z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold text-surface-900 dark:text-white">결제 관리</h1>
            <p className="text-sm text-surface-500 dark:text-surface-400">
              서비스 이용료 결제 내역을 확인하고 결제할 수 있습니다.
            </p>
          </div>
        </div>
        <button
          onClick={() => navigate('checkout')}
          className="flex items-center gap-2 px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white font-medium rounded-xl transition-colors shadow-sm"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z" />
          </svg>
          이용료 결제하기
        </button>
      </div>

      {/* 결제 내역 테이블 */}
      <div className="bg-white dark:bg-surface-800 rounded-2xl shadow-sm border border-surface-200 dark:border-surface-700 overflow-hidden">
        <div className="p-6 border-b border-surface-200 dark:border-surface-700">
          <h2 className="text-lg font-semibold text-surface-900 dark:text-white">결제 내역</h2>
        </div>

        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center text-surface-400 gap-3">
            <div className="w-8 h-8 spinner" />
            <p>결제 내역을 불러오는 중...</p>
          </div>
        ) : error ? (
          <div className="p-12 flex flex-col items-center justify-center text-red-500 gap-3">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
            </svg>
            <p>{error}</p>
          </div>
        ) : payments.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center text-surface-400 gap-3">
            <svg className="w-12 h-12 opacity-20" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 14.25l6-6m4.5-3.493V21.75l-3.75-1.5-3.75 1.5-3.75-1.5-3.75 1.5V4.757c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0 1 11.186 0c1.1.128 1.907 1.077 1.907 2.185Z" />
            </svg>
            <p>결제 내역이 없습니다.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-50 dark:bg-surface-800/50 border-b border-surface-200 dark:border-surface-700">
                  <th className="py-4 px-6 text-sm font-medium text-surface-500 dark:text-surface-400 whitespace-nowrap">
                    결제 일시
                  </th>
                  <th className="py-4 px-6 text-sm font-medium text-surface-500 dark:text-surface-400 whitespace-nowrap">
                    주문 번호
                  </th>
                  <th className="py-4 px-6 text-sm font-medium text-surface-500 dark:text-surface-400 whitespace-nowrap">
                    결제 수단
                  </th>
                  <th className="py-4 px-6 text-sm font-medium text-surface-500 dark:text-surface-400 whitespace-nowrap text-right">
                    금액
                  </th>
                  <th className="py-4 px-6 text-sm font-medium text-surface-500 dark:text-surface-400 whitespace-nowrap text-center">
                    상태
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200 dark:divide-surface-700">
                {payments.map((payment) => (
                  <tr
                    key={payment.id}
                    className="hover:bg-surface-50/50 dark:hover:bg-surface-700/20 transition-colors"
                  >
                    <td className="py-4 px-6 text-sm text-surface-900 dark:text-surface-200 whitespace-nowrap">
                      {payment.approvedAt
                        ? format(new Date(payment.approvedAt), 'yyyy-MM-dd HH:mm')
                        : '-'}
                    </td>
                    <td className="py-4 px-6 text-sm text-surface-500 dark:text-surface-400 font-mono whitespace-nowrap">
                      {payment.orderId}
                    </td>
                    <td className="py-4 px-6 text-sm text-surface-900 dark:text-surface-200 whitespace-nowrap">
                      {payment.method || '알 수 없음'}
                    </td>
                    <td className="py-4 px-6 text-sm font-bold text-surface-900 dark:text-surface-100 text-right whitespace-nowrap">
                      {payment.totalAmount.toLocaleString()}원
                    </td>
                    <td className="py-4 px-6 text-center whitespace-nowrap">
                      {getStatusBadge(payment.status)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
