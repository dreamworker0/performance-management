import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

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

    res.status(201).json(feedback);
  } catch (error) {
    console.error('Public feedback creation error:', error);
    res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  }
});

export default router;
