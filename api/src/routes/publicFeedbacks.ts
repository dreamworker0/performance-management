import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { sendDiscordAlert } from '../lib/discord.js';

const router = Router();

router.post('/', async (req, res) => {
  try {
    const { userName, userEmail, message } = req.body;

    if (!userName || !userEmail || !message) {
      return res.status(400).json({ error: '이름, 이메일, 문의 내용은 필수입니다.' });
    }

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
    const preview = String(message).length > 500 ? String(message).slice(0, 500) + '…' : String(message);
    sendDiscordAlert({
      title: '💬 새 공개 문의가 접수되었습니다 (비로그인)',
      description: preview,
      color: 3447003,
      fields: [
        { name: '작성자', value: String(userName), inline: true },
        { name: '이메일', value: String(userEmail), inline: true },
      ],
    }).catch(e => console.error('[Discord Alert] 공개 문의 알림 실패:', e));

    res.status(201).json(feedback);
  } catch (error) {
    console.error('Public feedback creation error:', error);
    res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  }
});

export default router;
