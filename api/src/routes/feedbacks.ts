import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import type { Request, Response, NextFunction } from 'express';
import { isHttpError } from '../lib/httpError.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { requireSuperAdmin } from '../middleware/auth.js';
import {
  FEEDBACK_MESSAGE_MAX,
  isAllowedImageUrl,
  generateAndSaveDraft,
  createFeedback,
  listFeedbacks,
  updateFeedback,
  replyToFeedback,
  deleteFeedback,
} from '../services/feedbackService.js';

const router = Router();

// ── 1. Zod 스키마 ────────────────────────────────────────────────

// 매 POST가 AI 초안 생성(Gemini)과 Discord 알림을 유발한다. uid당 시간당 10회.
const feedbackCreateLimiter = rateLimit({
  windowMs: 60 * 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req as unknown as AuthenticatedRequest).uid,
  message: { error: '의견 등록이 너무 많습니다. 1시간 후 다시 시도해주세요.' },
});

const CreateSchema = z.object({
  category: z.string().trim().max(50).optional(),
  title: z.string().trim().max(200).optional(),
  message: z.string().trim().min(1, '메시지는 필수입니다.').max(FEEDBACK_MESSAGE_MAX, `의견은 ${FEEDBACK_MESSAGE_MAX}자 이내로 입력해주세요.`), // 클라이언트에서는 message로 전달
  imageUrls: z
    .array(z.string().url().refine(isAllowedImageUrl, '허용되지 않은 이미지 주소입니다.'))
    .optional(),
});

const ListQuerySchema = z.object({
  status: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

const UpdateSchema = z.object({
  status: z.enum(['unread', 'read', 'in_progress', 'resolved']).optional(),
  reply: z.string().trim().optional(),
});

const ReplySchema = z.object({
  replyText: z.string().trim().min(1, '답변 내용은 필수입니다.'),
});

// ── 2. 라우트 ───────────────────────────────────────────────────

// POST /api/feedbacks (일반 사용자 포함, 누구나 피드백 제출 가능)
router.post('/', feedbackCreateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const body = CreateSchema.parse(req.body);
    res.status(201).json(await createFeedback(r.uid, r.organizationId, body));
  } catch (err) {
    if (isHttpError(err)) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// GET /api/feedbacks (슈퍼관리자 전용)
router.get('/', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = ListQuerySchema.parse(req.query);
    res.status(200).json(await listFeedbacks(q));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/feedbacks/:id (슈퍼관리자 전용)
router.patch('/:id', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const id = req.params.id as string;
    const body = UpdateSchema.parse(req.body);
    res.status(200).json(await updateFeedback(r.uid, id, body));
  } catch (err) {
    if (isHttpError(err)) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// POST /api/feedbacks/:id/reply (슈퍼관리자 전용)
router.post('/:id/reply', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { replyText } = ReplySchema.parse(req.body);
    res.status(200).json(await replyToFeedback(id, replyText));
  } catch (err) {
    if (isHttpError(err)) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// POST /api/feedbacks/:id/draft (슈퍼관리자 전용)
router.post('/:id/draft', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const updated = await generateAndSaveDraft(id);
    res.status(200).json(updated);
  } catch (err) {
    if (err instanceof Error && err.message === '피드백을 찾을 수 없습니다.') {
        res.status(404).json({ error: err.message });
        return;
    }
    if (err instanceof Error && err.message === '피드백 본문이 비어있어 분석할 수 없습니다.') {
        res.status(400).json({ error: err.message });
        return;
    }
    next(err);
  }
});

// DELETE /api/feedbacks/:id (슈퍼관리자 전용)
router.delete('/:id', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    await deleteFeedback(id);
    res.status(204).send();
  } catch (err) {
    if (isHttpError(err)) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

export default router;
