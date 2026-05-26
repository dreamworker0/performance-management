import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

const router = Router();

// ── POST /payments/confirm ──────────────────────────────────────────
// 토스페이먼츠 결제 승인 API 호출 후 DB 저장
router.post('/confirm', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ success: false, error: '기관 정보가 없습니다.' });
      return;
    }

    const { paymentKey, orderId, amount } = req.body as {
      paymentKey?: string;
      orderId?: string;
      amount?: number;
    };

    if (!paymentKey || !orderId || typeof amount !== 'number') {
      res.status(400).json({ success: false, error: '필수 파라미터가 누락되었습니다.' });
      return;
    }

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
      console.error('[payments/confirm] 토스 API 호출 실패:', fetchErr);
      res.status(502).json({ success: false, error: '결제 서버 통신 오류입니다.' });
      return;
    }

    // DB 저장
    const payment = await prisma.payment.create({
      data: {
        organizationId: r.organizationId,
        uid: r.uid,
        paymentKey: tossData.paymentKey as string,
        orderId: tossData.orderId as string,
        totalAmount: tossData.totalAmount as number,
        method: tossData.method as string,
        status: tossData.status as string,
        requestedAt: tossData.requestedAt
          ? new Date(tossData.requestedAt as string)
          : null,
        approvedAt: tossData.approvedAt
          ? new Date(tossData.approvedAt as string)
          : null,
      },
    });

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
    console.error('[payments/confirm] DB 저장 실패:', err);
    next(err);
  }
});

// ── GET /payments ───────────────────────────────────────────────────
// 조직 기준 결제 내역 조회
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관 정보가 없습니다.' });
      return;
    }

    const payments = await prisma.payment.findMany({
      where: { organizationId: r.organizationId },
      orderBy: { createdAt: 'desc' },
    });
    res.json(payments);
  } catch (err) {
    console.error('[payments/list] 조회 실패:', err);
    next(err);
  }
});

export default router;
