import { apiFetch } from './client';
import type { ConfirmPaymentBody, ConfirmPaymentResult, PaymentRecord } from '../../types/payment';

/** 토스페이먼츠 결제 승인 요청 */
export function confirmPayment(body: ConfirmPaymentBody): Promise<ConfirmPaymentResult> {
  return apiFetch('/payments/confirm', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 결제 내역 조회 (조직 기준) */
export function getPayments(): Promise<PaymentRecord[]> {
  return apiFetch('/payments');
}
