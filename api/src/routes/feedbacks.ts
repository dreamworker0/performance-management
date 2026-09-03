import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { isHttpError } from '../lib/httpError.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { requireSuperAdmin } from '../middleware/auth.js';
import * as nodemailer from 'nodemailer';
import { GoogleGenAI } from '@google/genai';
import { buildFaqPromptText } from '../lib/faqData.js';
import { sendPushToUser, createInAppNotification } from '../lib/notification.js';
import { escapeHtml } from '../lib/escapeHtml.js';
import { sendDiscordAlert } from '../lib/discord.js';

const router = Router();

// 첨부 이미지 fetch 허용 호스트 — SSRF 방지.
// 피드백 이미지는 Firebase Storage에 업로드되므로 그 도메인만 서버가 가져온다.
// (사용자가 내부 메타데이터 엔드포인트·사설망 URL을 넣어 서버 측 요청을 유발하는 것을 차단)
function isAllowedImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'firebasestorage.googleapis.com' ||
      host === 'storage.googleapis.com' ||
      host.endsWith('.firebasestorage.app')
    );
  } catch {
    return false;
  }
}

// ── 1. Zod 스키마 ────────────────────────────────────────────────
// 로그인 사용자 접수라 공개 폼(publicFeedbacks: 2000자·5회/시간)보다는 넉넉하되,
// 상한 자체가 없던 상태는 끝낸다 — 본문 4MB까지 들어오고 매 요청이 Gemini를 부른다.
const FEEDBACK_MESSAGE_MAX = 4000;
const FEEDBACK_LIST_LIMIT_MAX = 1000;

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

// ── 1.5 유틸리티 함수 ─────────────────────────────────────────────
async function generateAndSaveDraft(id: string) {
    const feedback = await prisma.feedback.findUnique({ where: { id } });
    if (!feedback) {
      throw new Error('피드백을 찾을 수 없습니다.');
    }

    const message = feedback.content || '';
    if (!message.trim()) {
      throw new Error('피드백 본문이 비어있어 분석할 수 없습니다.');
    }

    const faqText = buildFaqPromptText();

    // 최근 답변 사례 가져오기
    const recentFeedbacks = await prisma.feedback.findMany({
      where: { status: 'resolved' },
      orderBy: { repliedAt: 'desc' },
      take: 5,
    });
    
    let pastExamples = '';
    if (recentFeedbacks.length > 0) {
      const examples = recentFeedbacks.map(d => {
        return `---\n의견: "${d.content || ''}"\n최종 답변: "${d.reply || ''}"`;
      });
      pastExamples = `\n[과거 답변 사례 — 이 스타일과 톤을 참고하세요]\n${examples.join('\n')}\n`;
    }

    const prompt = `당신은 '실적관리 프로그램' 앱의 고객 지원 담당자입니다.
사용자의 의견에 친절하고 비전문가도 쉽게 이해할 수 있는 일상적인 언어로 답변 초안을 작성해주세요.

[중요 앱 정보]
- PWA(Progressive Web App) 등의 어려운 IT 전문 용어는 절대 사용하지 마세요.
- 앱 다운로드/설치 방법을 묻는 경우: "이 앱은 구글 플레이스토어나 애플 앱스토어어스 다운받는 앱이 아니라, 인터넷 화면에서 직접 추가하는 방식입니다. 안드로이드는 화면 상단 메뉴 모음(점 3개)이나 주소창에서 '홈 화면에 추가' 또는 '앱 설치'를, 아이폰은 하단 공유 버튼(네모 화살표)을 눌러서 '홈 화면에 추가'를 눌러주세요." 라고 쉽게 안내하세요.

[자주 하는 질문(FAQ)]
${faqText}
${pastExamples}
[현재 사용자 의견 (이미지가 첨부된 경우 이미지도 함께 분석하세요)]
"${message}"

다음 규칙을 따르세요:
1. FAQ와 매칭되면 답변을 기반으로 초안을 작성하고, 매칭된 항목의 고유 ID(faqId)와 확신도(confidence, 0~1)를 응답에 포함하세요.
2. 첨부된 이미지가 있는 경우, 텍스트 질문이 너무 짧더라도 이미지 속 상황(수정 버튼 없음, 에러 메시지 등)을 분석해 문의 의도를 파악하세요.
3. FAQ에 없는 내용이라도 (기능 요청, 버그 신고 등) 반드시 친절한 답변 초안을 작성하세요.
4. 과거 답변 사례를 참고해 사람처럼 자연스럽고 친절하게 작성하세요. (존댓말, 2~4문장)
5. FAQ와 매칭된 경우, 답변 끝에 반드시 해당 FAQ 항목으로 바로 이동할 수 있는 링크를 남겨주세요.
   - 링크 형식: https://performance-management-e52ed.web.app/faq#{해당 faqId}
   - 예시 문구: "자세한 설정 방법은 아래 링크(자주 하는 질문)를 참고해 주세요. \n👉 https://performance-management-e52ed.web.app/faq#app-install"

반드시 아래 JSON 형식으로만 응답하세요. 다른 텍스트 없이 JSON만:
{"faqId": "app-install", "confidence": 0.85, "draft": "답변 초안 내용..."}

매칭되는 FAQ가 없다면 faqId를 null로 설정하세요.`;

    const imageUrls = Array.isArray(feedback.imageUrls) ? feedback.imageUrls : [];
    interface GeminiPart {
        text?: string;
        inlineData?: { data: string; mimeType: string };
    }
    const parts: GeminiPart[] = [{ text: prompt }];

    for (const url of imageUrls as string[]) {
        // fetch 직전 호스트 재검증 — 입력 검증을 우회해 저장된 과거 데이터에도 SSRF 방지 적용
        if (!isAllowedImageUrl(url)) {
            console.warn('[generateAndSaveDraft] 허용되지 않은 이미지 호스트 — 건너뜀:', url);
            continue;
        }
        try {
            const resUrl = await fetch(url);
            if (resUrl.ok) {
                const arrayBuffer = await resUrl.arrayBuffer();
                const mimeType = resUrl.headers.get("content-type") || "image/jpeg";
                parts.push({
                    inlineData: {
                        data: Buffer.from(arrayBuffer).toString("base64"),
                        mimeType,
                    },
                });
            }
        } catch (imgErr) {
            console.warn("[generateAndSaveDraft] 이미지 불러오기 실패:", imgErr);
        }
    }

    if (!process.env.GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY가 설정되지 않았습니다.');
    }

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: [{ role: "user", parts }],
    });

    const text = response.text?.trim() || "";
    
    // JSON 파싱
    const parseAiResponse = (t: string) => {
      const defaults = { faqId: null, confidence: 0, draft: "" };
      try {
          const jsonMatch = t.match(/\{[\s\S]*?\}/);
          if (!jsonMatch) return defaults;
          const parsed = JSON.parse(jsonMatch[0]);
          return {
              faqId: parsed.faqId ?? parsed.faqIndex ?? null,
              confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0,
              draft: parsed.draft || "",
          };
      } catch {
          return defaults;
      }
    };
    
    const result = parseAiResponse(text);

    return await prisma.feedback.update({
      where: { id },
      data: {
        aiDraft: result.draft,
        aiMatchedFaqId: result.faqId,
        aiMatchedFaqIndex: null, // 초기화
        aiConfidence: result.confidence,
      },
    });
}

// ── 2. 라우트 ───────────────────────────────────────────────────

// POST /api/feedbacks (일반 사용자 포함, 누구나 피드백 제출 가능)
router.post('/', feedbackCreateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const body = CreateSchema.parse(req.body);

    // 사용자의 최신 정보 조회 (이름, 이메일, 기관명)
    const user = await prisma.user.findUnique({
      where: { id: r.uid },
      include: { organization: true },
    });

    const feedback = await prisma.feedback.create({
      data: {
        organizationId: r.organizationId,
        organizationName: user?.organization?.name || null,
        authorUid: r.uid,
        authorName: user?.name || null,
        authorEmail: user?.email || null,
        category: body.category || null,
        title: body.title || null,
        content: body.message, // message를 content로 매핑
        imageUrls: body.imageUrls || [],
      },
    });

    // 백그라운드에서 AI 답변 초안 생성
    generateAndSaveDraft(feedback.id).catch(e => console.error('[generateAndSaveDraft] 에러:', e));

    // 관리자 디스코드로 새 의견 접수 알림 (fire-and-forget — 실패해도 제출 흐름에 영향 없음)
    const preview = body.message.length > 500 ? body.message.slice(0, 500) + '…' : body.message;
    sendDiscordAlert({
      title: '💬 새 의견이 접수되었습니다',
      description: preview,
      color: 3447003,
      fields: [
        { name: '작성자', value: user?.name || '(이름 없음)', inline: true },
        { name: '기관', value: user?.organization?.name || '(무소속)', inline: true },
        ...(body.category ? [{ name: '분류', value: body.category, inline: true }] : []),
        ...(body.imageUrls?.length ? [{ name: '첨부', value: `이미지 ${body.imageUrls.length}건`, inline: true }] : []),
      ],
    }).catch(e => console.error('[Discord Alert] 의견 접수 알림 실패:', e));

    res.status(201).json(feedback);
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

    const where: Record<string, unknown> = {};
    if (q.status) {
      where.status = q.status;
    }

    const feedbacks = await prisma.feedback.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(q.limit ?? FEEDBACK_LIST_LIMIT_MAX, FEEDBACK_LIST_LIMIT_MAX),
      skip: q.offset ?? 0,
    });

    res.status(200).json(feedbacks);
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

    const existing = await prisma.feedback.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: '피드백을 찾을 수 없습니다.' });
      return;
    }

    const updateData: Record<string, unknown> = { ...body };
    
    // 답변이 달리면 답변자와 답변시간 기록
    if (body.reply !== undefined) {
      const user = await prisma.user.findUnique({ where: { id: r.uid } });
      updateData.repliedBy = user?.name || r.uid;
      updateData.repliedAt = new Date();
    }

    const updated = await prisma.feedback.update({
      where: { id },
      data: updateData,
    });

    res.status(200).json(updated);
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

    const feedback = await prisma.feedback.findUnique({ where: { id } });
    if (!feedback) {
      res.status(404).json({ error: '피드백을 찾을 수 없습니다.' });
      return;
    }

    if (feedback.status === 'resolved') {
      res.status(400).json({ error: '이미 답변이 발송된 의견입니다.' });
      return;
    }

    const updated = await prisma.feedback.update({
      where: { id },
      data: {
        reply: replyText,
        repliedAt: new Date(),
        repliedBy: 'superAdmin',
        status: 'resolved',
      },
    });

    // 알림 발송 로직
    const targetUid = feedback.authorUid;
    const orgId = feedback.organizationId || '';
    const targetEmail = feedback.authorEmail;

    if (targetUid && targetUid !== 'public-inquiry') {
      const previewText = replyText.length > 80 ? replyText.slice(0, 80) + '...' : replyText;
      await sendPushToUser(targetUid, {
        title: '의견에 답변이 도착했습니다',
        body: previewText,
      }).catch(err => console.error('[sendFeedbackReply] FCM 전송 실패:', err));

      await createInAppNotification(
        targetUid,
        'feedback_reply',
        '의견에 답변이 도착했습니다',
        replyText,
        orgId
      ).catch(err => console.error('[sendFeedbackReply] InApp 알림 생성 실패:', err));
    }

    if (targetEmail && process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
      try {
        const transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            user: process.env.GMAIL_USER,
            pass: process.env.GMAIL_APP_PASSWORD,
          },
        });
        const mailOptions = {
          from: `"실적관리 프로그램" <${process.env.GMAIL_USER}>`,
          to: targetEmail,
          subject: `[실적관리 프로그램] 접수하신 문의/의견에 답변이 등록되었습니다.`,
          html: `
              <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                  <div style="background: linear-gradient(135deg, #3B82F6, #2563EB); color: white; padding: 24px; border-radius: 12px 12px 0 0;">
                      <h2 style="margin: 0; font-size: 20px;">💬 문의하신 내용에 답변이 등록되었습니다</h2>
                  </div>
                  <div style="background: #F8FAFC; padding: 24px; border: 1px solid #E2E8F0; border-top: none; border-radius: 0 0 12px 12px;">
                      <p style="color: #1E293B; font-size: 16px;">안녕하세요, <strong>${escapeHtml(feedback.authorName) || '사용자'}</strong>님.</p>
                      <p style="color: #475569;">실적관리 프로그램에 남겨주신 소중한 의견에 대해 관리자의 답변이 등록되었습니다.</p>
                      
                      <div style="background: white; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; margin: 16px 0;">
                          <p style="color: #64748B; font-size: 14px; margin: 0 0 8px; font-weight: bold;">관리자 답변</p>
                          <p style="color: #1E293B; font-size: 15px; margin: 0; white-space: pre-wrap;">${escapeHtml(replyText.trim())}</p>
                      </div>

                      <p style="color: #475569; font-size: 14px;">본 서비스 발전을 위해 남겨주신 의견에 깊이 감사드립니다.</p>
                  </div>
                  <p style="text-align: center; color: #94A3B8; font-size: 12px; margin-top: 16px;">
                      이 메일은 실적관리 프로그램에서 자동 발송되었습니다.
                  </p>
              </div>
          `,
        };
        await transporter.sendMail(mailOptions);
      } catch (err) {
        console.error('[sendFeedbackReply] 이메일 발송 실패:', err);
      }
    }

    res.status(200).json(updated);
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

    const existing = await prisma.feedback.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: '피드백을 찾을 수 없습니다.' });
      return;
    }

    await prisma.feedback.delete({ where: { id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
