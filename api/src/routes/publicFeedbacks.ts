import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma.js';
import { sendDiscordAlert } from '../lib/discord.js';
import { logger } from '../lib/logger.js';

const router = Router();

// 비로그인 공개 접수라 스팸·저장소 오염 방지로 IP당 시간당 5회 제한
const publicFeedbackLimiter = rateLimit({
  windowMs: 60 * 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: '문의 접수가 너무 많습니다. 1시간 후 다시 시도해주세요.' },
});

const PublicFeedbackSchema = z.object({
  userName: z.string().trim().min(1, '이름은 필수입니다.').max(50, '이름은 50자 이내로 입력해주세요.'),
  userEmail: z.string().trim().email('올바른 이메일 형식이 아닙니다.').max(100),
  message: z.string().trim().min(1, '문의 내용은 필수입니다.').max(2000, '문의 내용은 2000자 이내로 입력해주세요.'),
});

router.post('/', publicFeedbackLimiter, async (req, res) => {
  try {
    const parsed = PublicFeedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({ error: first?.message ?? '이름, 이메일, 문의 내용을 확인해주세요.' });
    }
    const { userName, userEmail, message } = parsed.data;

    const feedback = await prisma.feedback.create({
      data: {
        organizationId: null,
        organizationName: null,
        authorUid: 'public-inquiry',
        authorName: userName,
        authorEmail: userEmail,
        content: message,
        status: 'unread',
        imageUrls: [],
      },
    });

    // 관리자 디스코드로 새 공개 문의 알림 (fire-and-forget)
    const preview = message.length > 500 ? message.slice(0, 500) + '…' : message;
    sendDiscordAlert({
      title: '💬 새 공개 문의가 접수되었습니다 (비로그인)',
      description: preview,
      color: 3447003,
      fields: [
        { name: '작성자', value: userName, inline: true },
        { name: '이메일', value: userEmail, inline: true },
      ],
    }).catch(e => logger.error({ err: e }, '공개 문의 Discord 알림 실패'));

    res.status(201).json(feedback);
  } catch (error) {
    logger.error({ err: error }, '공개 문의 등록 실패');
    res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  }
});

export default router;
