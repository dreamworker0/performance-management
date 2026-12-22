/**
 * 토스페이먼츠 결제 SDK — 결제 페이지에 들어올 때만 불러온다.
 *
 * 예전에는 index.html 이 모든 페이지에서 받았다. 결제 페이지 하나만 쓰는 외부 스크립트가
 * 로그인한 모든 화면에서 실행되고 비로그인 방문자도 받았다. CSP(firebase.json)는
 * 그대로 js.tosspayments.com 을 허용한다.
 */
export const TOSS_SDK_URL = 'https://js.tosspayments.com/v2/standard';

export interface TossPaymentInstance {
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

declare global {
  interface Window {
    TossPayments?: (clientKey: string) => {
      payment: (params: { customerKey: string }) => TossPaymentInstance;
    };
  }
}

let loading: Promise<void> | null = null;

/** SDK를 한 번만 불러온다. 실패하면 거절하고, 다음 호출은 다시 시도한다. */
export function loadTossPaymentsSdk(): Promise<void> {
  if (window.TossPayments) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TOSS_SDK_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('결제 모듈을 불러오지 못했습니다. 잠시 뒤 다시 시도해주세요.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** 테스트 전용 — 모듈 상태를 처음으로 되돌린다. */
export function resetTossSdkLoaderForTest(): void {
  loading = null;
}
