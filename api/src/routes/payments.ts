import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { getLogger } from '../middleware/requestContext.js';
import { createPayment, listPayments } from '../services/paymentService.js';

const router = Router();

// 토스페이먼츠 결제 승인 요청 본문 — 양의 정수 금액·비어있지 않은 키
const ConfirmSchema = z.object({
  paymentKey: z.string().min(1).max(200),
  orderId: z.string().min(1).max(200),
  amount: z.number().int().positive(),
});

// ── POST /payments/confirm ──────────────────────────────────────────
// 토스페이먼츠 결제 승인 API 호출 후 DB 저장 (관리자 전용 — 기관 이용료 결제)
router.post('/confirm', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ success: false, error: '기관 정보가 없습니다.' });
      return;
    }

    const parsed = ConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: '필수 파라미터가 누락되었거나 형식이 올바르지 않습니다.' });
      return;
    }
    const { paymentKey, orderId, amount } = parsed.data;

    const secretKey = process.env.TOSS_SECRET_KEY;
    if (!secretKey) {
      res.status(500).json({ success: false, error: '결제 시스템 설정 오류입니다.' });
      return;
    }

    // 토스페이먼츠 승인 API 호출
    const encoded = Buffer.from(`${secretKey}:`).toString('base64');
    let tossData: Record<string, unknown>;

    try {
      const tossRes = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${encoded}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ paymentKey, orderId, amount }),
      });
      tossData = (await tossRes.json()) as Record<string, unknown>;

      if (!tossRes.ok) {
        res.status(400).json({
          success: false,
          error: (tossData.message as string) ?? '결제 승인에 실패했습니다.',
        });
        return;
      }
    } catch (fetchErr) {
      getLogger(req).error({ err: fetchErr }, '토스 결제 승인 API 호출 실패');
      res.status(502).json({ success: false, error: '결제 서버 통신 오류입니다.' });
      return;
    }

    // DB 저장
    const payment = await createPayment(r.organizationId, r.uid, tossData);

    res.json({
      success: true,
      payment: {
        paymentKey: payment.paymentKey,
        orderId: payment.orderId,
        totalAmount: payment.totalAmount,
        method: payment.method,
        status: payment.status,
      },
    });
  } catch (err) {
    getLogger(req).error({ err }, '결제 승인 결과 DB 저장 실패');
    next(err);
  }
});

// ── GET /payments ───────────────────────────────────────────────────
// 조직 기준 결제 내역 조회 (관리자 전용 — 결제 내역은 기관 재무정보)
router.get('/', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관 정보가 없습니다.' });
      return;
    }

    // 과다 노출 방지 — 결제 내역 화면이 쓰는 필드만 반환(paymentKey·uid 제외, 서비스 select 참고).
    const payments = await listPayments(r.organizationId);
    res.json(payments);
  } catch (err) {
    getLogger(req).error({ err }, '결제 내역 조회 실패');
    next(err);
  }
});

export default router;
