/**
 * PaymentPage — 토스페이먼츠 API 개별 연동 V2 결제 페이지
 *
 * 이용자 수 × 5,000원을 계산하여 결제를 요청한다.
 * - 결제 성공 시 /payment/success 로 리다이렉트
 * - 결제 실패 시 /payment/fail 로 리다이렉트
 */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { getClients } from '../../lib/api/clients';
import { useNavigate } from 'react-router-dom';

// ─── 토스페이먼츠 SDK 타입 선언 ──────────────────────────────────────
declare global {
  interface Window {
    TossPayments?: (clientKey: string) => {
      payment: (params: { customerKey: string }) => TossPaymentInstance;
    };
  }
}

interface TossPaymentInstance {
  requestPayment: (params: {
    method: string;
    amount: { value: number; currency: string };
    orderId: string;
    orderName: string;
    successUrl: string;
    failUrl: string;
    customerEmail?: string;
    customerName?: string;
  }) => Promise<void>;
}

// ─── 결제 수단 목록 ──────────────────────────────────────────────────
const PAYMENT_METHODS = [
  {
    id: 'CARD',
    label: '신용/체크카드',
    icon: (
      <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z" />
      </svg>
    ),
  },
  {
    id: 'TRANSFER',
    label: '계좌이체',
    icon: (
      <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 21v-8.25M15.75 21v-8.25M8.25 21v-8.25M3 9l9-6 9 6m-1.5 12V10.33l-7.5-5-7.5 5V21m3.75-2.25h7.5" />
      </svg>
    ),
  },
  {
    id: 'MOBILE_PHONE',
    label: '휴대폰 결제',
    icon: (
      <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 1.5H8.25A2.25 2.25 0 0 0 6 3.75v16.5a2.25 2.25 0 0 0 2.25 2.25h7.5A2.25 2.25 0 0 0 18 20.25V3.75a2.25 2.25 0 0 0-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3" />
      </svg>
    ),
  },
] as const;

type PaymentMethodId = typeof PAYMENT_METHODS[number]['id'];

/** 6~64자 무작위 주문번호 생성 */
function generateOrderId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const randomPart = Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map((b) => chars[b % chars.length])
    .join('');
  return `order_${randomPart}`;
}

const CLIENT_KEY = import.meta.env.VITE_TOSS_CLIENT_KEY as string;
const PRICE_PER_CLIENT = 5000; // 이용자 1인당 이용료

export default function PaymentPage() {
  const { user, userData } = useAuth();
  const navigate = useNavigate();
  const paymentRef = useRef<TossPaymentInstance | null>(null);

  const [sdkReady, setSdkReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [clientCount, setClientCount] = useState<number | null>(null);
  const [loadingClients, setLoadingClients] = useState(true);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodId>('CARD');

  // 활성 이용자 수 조회
  useEffect(() => {
    // 인원 수만 필요하다 — 한 건만 받고 total 을 쓴다(예전엔 전원을 받아 길이를 셌다)
    getClients({ status: 'active', page: 1, limit: 1 })
      .then((res) => setClientCount(res.total))
      .catch(() => setClientCount(0))
      .finally(() => setLoadingClients(false));
  }, []);

  const amount = (clientCount ?? 0) * PRICE_PER_CLIENT;

  // 토스페이먼츠 SDK 초기화
  useEffect(() => {
    if (!user || !CLIENT_KEY) return;

    const init = () => {
      if (!window.TossPayments) return;
      try {
        const tossPayments = window.TossPayments(CLIENT_KEY);
        paymentRef.current = tossPayments.payment({ customerKey: user.uid });
        setSdkReady(true);
      } catch (err) {
        console.error('[PaymentPage] SDK 초기화 실패:', err);
      }
    };

    if (window.TossPayments) {
      init();
    } else {
      const timer = setInterval(() => {
        if (window.TossPayments) {
          clearInterval(timer);
          init();
        }
      }, 200);
      return () => clearInterval(timer);
    }
  }, [user]);

  // 결제 요청
  const handlePayment = async () => {
    if (!paymentRef.current || loading || amount === 0) return;
    setLoading(true);

    try {
      const origin = window.location.origin;
      await paymentRef.current.requestPayment({
        method: selectedMethod,
        amount: { value: amount, currency: 'KRW' },
        orderId: generateOrderId(),
        orderName: '실적관리 서비스 이용료',
        successUrl: `${origin}/payment/success`,
        failUrl: `${origin}/payment/fail`,
        customerEmail: user?.email || undefined,
        customerName: userData?.name || undefined,
      });
    } catch (err) {
      // 사용자 취소 등
      console.error('[PaymentPage] 결제 요청 실패:', err);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-surface-50 dark:bg-surface-900">
      {/* 헤더 */}
      <header className="sticky top-0 z-10 flex items-center gap-3 bg-white/80 dark:bg-surface-800/80 backdrop-blur-md border-b border-surface-200 dark:border-surface-700 px-4 py-3">
        <button
          onClick={() => navigate(-1)}
          className="p-2 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
          aria-label="뒤로가기"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" />
          </svg>
        </button>
        <h1 className="text-lg font-bold text-surface-900 dark:text-surface-100">결제하기</h1>
      </header>

      <div className="max-w-lg mx-auto px-4 py-6 space-y-5">
        {/* 주문 요약 */}
        <div className="bg-white dark:bg-surface-800 rounded-2xl p-5 shadow-sm border border-surface-200 dark:border-surface-700">
          <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100 mb-3 flex items-center gap-2">
            <svg className="w-5 h-5 text-surface-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
            </svg>
            주문 요약
          </h2>
          <div className="space-y-3 mb-4 text-sm">
            <div className="flex justify-between items-center text-surface-600 dark:text-surface-400">
              <span>서비스 이용료 (1인당)</span>
              <span>{PRICE_PER_CLIENT.toLocaleString()}원</span>
            </div>
            <div className="flex justify-between items-center text-surface-600 dark:text-surface-400">
              <span>등록된 이용자 수 (활성)</span>
              <span>{loadingClients ? '조회 중...' : `${clientCount ?? 0}명`}</span>
            </div>
          </div>
          <div className="pt-4 border-t border-surface-100 dark:border-surface-700 flex justify-between items-center">
            <span className="font-medium text-surface-900 dark:text-surface-100">총 결제 금액</span>
            <span className="text-xl font-bold text-primary-600 dark:text-primary-400">
              {amount.toLocaleString()}원
            </span>
          </div>
        </div>

        {/* 결제 수단 */}
        <div className="bg-white dark:bg-surface-800 rounded-2xl p-5 shadow-sm border border-surface-200 dark:border-surface-700">
          <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100 mb-4">
            결제 수단
          </h2>
          <div className="grid grid-cols-3 gap-3">
            {PAYMENT_METHODS.map(({ id, label, icon }) => (
              <button
                key={id}
                onClick={() => setSelectedMethod(id)}
                className={`flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all ${
                  selectedMethod === id
                    ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400'
                    : 'border-surface-200 dark:border-surface-600 text-surface-500 dark:text-surface-400 hover:border-surface-300 dark:hover:border-surface-500'
                }`}
              >
                {icon}
                <span className="text-xs font-medium text-center leading-tight">{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 결제 버튼 */}
        <button
          onClick={handlePayment}
          disabled={!sdkReady || loading || loadingClients || amount === 0}
          className="w-full py-4 rounded-2xl text-white font-semibold text-lg transition-all
            bg-primary-600 hover:bg-primary-700 active:scale-[0.98]
            disabled:bg-surface-300 disabled:dark:bg-surface-600 disabled:cursor-not-allowed
            dark:bg-primary-500 dark:hover:bg-primary-600"
        >
          {loading
            ? '결제 처리 중...'
            : !sdkReady || loadingClients
            ? '준비 중...'
            : amount > 0
            ? `${amount.toLocaleString()}원 결제하기`
            : '결제할 금액이 없습니다'}
        </button>

        {!CLIENT_KEY && (
          <p className="text-center text-xs text-red-500 dark:text-red-400">
            토스페이먼츠 클라이언트 키가 설정되지 않았습니다. (.env.local)
          </p>
        )}
        <p className="text-center text-xs text-surface-400 dark:text-surface-500">
          테스트 모드에서는 실제 결제가 이루어지지 않습니다.
        </p>
      </div>
    </div>
  );
}
