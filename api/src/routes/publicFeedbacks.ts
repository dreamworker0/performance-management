import { Router } from 'express';
import { z } from 'zod';
import { sendDiscordAlert } from '../lib/discord.js';
import { logger } from '../lib/logger.js';
import { createPublicFeedback } from '../services/publicFeedbackService.js';
import { createPublicFeedbackLimiter } from '../middleware/rateLimits.js';
import { maskEmail } from '../lib/mask.js';

const router = Router();

// 비로그인 공개 접수라 스팸·저장소 오염 방지로 IP당 시간당 5회 제한.
// 기본 keyGenerator(req.ip)는 Firebase Hosting IP라 전국이 5회를 나눠 썼다 — 실제 클라이언트로 센다.
const publicFeedbackLimiter = createPublicFeedbackLimiter();

/**
 * 비로그인 누구나 적은 글을 Discord 서식으로 해석되지 않게 만든다.
 * '[공식 안내](https://가짜주소)' 같은 위장 링크가 관리자 채널에 진짜 링크처럼 뜨지 않도록
 * 서식 글자 앞에 역슬래시를 붙인다. 맨 주소(https://...)는 그대로 보여 실제 주소가 드러난다.
 */
export function escapeDiscordMarkdown(text: string): string {
  return text.replace(/[\\*_~`|>[\]()#<]/g, (ch) => `\\${ch}`);
}

const PublicFeedbackSchema = z.object({
  userName: z.string().trim().min(1, '이름은 필수입니다.').max(50, '이름은 50자 이내로 입력해주세요.'),
  userEmail: z.string().trim().email('올바른 이메일 형식이 아닙니다.').max(100),
  message: z.string().trim().min(1, '문의 내용은 필수입니다.').max(2000, '문의 내용은 2000자 이내로 입력해주세요.'),
});

router.post('/', ...publicFeedbackLimiter, async (req, res) => {
  try {
    const parsed = PublicFeedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({ error: first?.message ?? '이름, 이메일, 문의 내용을 확인해주세요.' });
    }
    const { userName, userEmail, message } = parsed.data;

    const feedback = await createPublicFeedback({ userName, userEmail, message });

    // 관리자 디스코드로 새 공개 문의 알림 (fire-and-forget)
    // 이메일 원문은 Discord(외부 서비스)에 남기지 않는다 — 답장은 앱의 피드백 화면에서 원문으로 본다.
    const preview = escapeDiscordMarkdown(message.length > 500 ? message.slice(0, 500) + '…' : message);
    sendDiscordAlert({
      title: '💬 새 공개 문의가 접수되었습니다 (비로그인)',
      description: preview,
      color: 3447003,
      fields: [
        { name: '작성자', value: escapeDiscordMarkdown(userName), inline: true },
        { name: '이메일', value: escapeDiscordMarkdown(maskEmail(userEmail)), inline: true },
      ],
    }).catch(e => logger.error({ err: e }, '공개 문의 Discord 알림 실패'));

    res.status(201).json(feedback);
  } catch (error) {
    logger.error({ err: error }, '공개 문의 등록 실패');
    res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  }
});

export default router;
