/**
 * PaymentSuccess — 결제 성공 후 승인 처리 페이지
 *
 * 토스페이먼츠 결제 요청 성공 시 리다이렉트되는 페이지.
 * 쿼리 파라미터(paymentKey, orderId, amount)를 Cloud Run API로 전달하여
 * 결제를 최종 승인하고 DB에 저장한다.
 */
import { useEffect, useState, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { confirmPayment } from '../../lib/api/payment';
import type { ConfirmPaymentResult } from '../../types/payment';

export default function PaymentSuccess() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [result, setResult] = useState<ConfirmPaymentResult | null>(null);

  const hasAttempted = useRef(false);

  useEffect(() => {
    if (hasAttempted.current) return;

    const paymentKey = searchParams.get('paymentKey');
    const orderId = searchParams.get('orderId');
    const amount = searchParams.get('amount');

    if (!paymentKey || !orderId || !amount) {
      setStatus('error');
      setResult({ success: false, error: '결제 정보가 누락되었습니다.' });
      return;
    }

    hasAttempted.current = true;

    confirmPayment({ paymentKey, orderId, amount: Number(amount) })
      .then((data) => {
        setResult(data);
        setStatus(data.success ? 'success' : 'error');
      })
      .catch((err: unknown) => {
        console.error('[PaymentSuccess] 결제 승인 실패:', err);
        setResult({
          success: false,
          error: err instanceof Error ? err.message : '결제 승인 중 오류가 발생했습니다.',
        });
        setStatus('error');
      });
  }, [searchParams]);

  return (
    <div className="min-h-screen bg-surface-50 dark:bg-surface-900 flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-white dark:bg-surface-800 rounded-2xl p-8 shadow-lg border border-surface-200 dark:border-surface-700 text-center space-y-6">
        {/* 로딩 */}
        {status === 'loading' && (
          <>
            <div className="w-14 h-14 mx-auto spinner text-primary-500" />
            <h2 className="text-xl font-bold text-surface-900 dark:text-surface-100">
              결제 승인 중...
            </h2>
            <p className="text-surface-500 dark:text-surface-400">
              잠시만 기다려주세요. 결제를 확인하고 있습니다.
            </p>
          </>
        )}

        {/* 성공 */}
        {status === 'success' && result?.payment && (
          <>
            <div className="w-16 h-16 mx-auto rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
              <svg className="w-10 h-10 text-green-600 dark:text-green-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-surface-900 dark:text-surface-100">
              결제가 완료되었습니다
            </h2>
            <div className="bg-surface-50 dark:bg-surface-700/50 rounded-xl p-4 space-y-2 text-left">
              <div className="flex justify-between text-sm">
                <span className="text-surface-500 dark:text-surface-400">주문번호</span>
                <span className="text-surface-800 dark:text-surface-200 font-mono text-xs">
                  {result.payment.orderId}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-surface-500 dark:text-surface-400">결제수단</span>
                <span className="text-surface-800 dark:text-surface-200">
                  {result.payment.method}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-surface-500 dark:text-surface-400">결제금액</span>
                <span className="text-lg font-bold text-primary-600 dark:text-primary-400">
                  {result.payment.totalAmount.toLocaleString()}원
                </span>
              </div>
            </div>
          </>
        )}

        {/* 실패 */}
        {status === 'error' && (
          <>
            <div className="w-16 h-16 mx-auto rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
              <svg className="w-10 h-10 text-red-600 dark:text-red-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-surface-900 dark:text-surface-100">
              결제 승인 실패
            </h2>
            <p className="text-surface-500 dark:text-surface-400">
              {result?.error || '알 수 없는 오류가 발생했습니다.'}
            </p>
          </>
        )}

        {/* 버튼 */}
        {status !== 'loading' && (
          <div className="flex gap-3">
            <button
              onClick={() => navigate('/admin/payment')}
              className="flex-1 py-3 rounded-xl font-semibold transition-colors
                bg-surface-100 hover:bg-surface-200 text-surface-700
                dark:bg-surface-700 dark:hover:bg-surface-600 dark:text-surface-200"
            >
              결제 내역
            </button>
            {status === 'error' && (
              <button
                onClick={() => navigate('/admin/payment/checkout')}
                className="flex-1 py-3 rounded-xl font-semibold transition-colors
                  bg-primary-600 hover:bg-primary-700 text-white
                  dark:bg-primary-500 dark:hover:bg-primary-600"
              >
                다시 결제하기
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
