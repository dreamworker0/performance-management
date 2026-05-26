// 토스페이먼츠 결제 내역 타입

export interface PaymentRecord {
  id: string;
  organizationId: string;
  uid: string;
  paymentKey: string;
  orderId: string;
  totalAmount: number;
  method: string;
  status: string; // 'DONE' | 'CANCELED' | 기타
  requestedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface ConfirmPaymentBody {
  paymentKey: string;
  orderId: string;
  amount: number;
}

export interface ConfirmPaymentResult {
  success: boolean;
  payment?: {
    paymentKey: string;
    orderId: string;
    totalAmount: number;
    method: string;
    status: string;
  };
  error?: string;
}
