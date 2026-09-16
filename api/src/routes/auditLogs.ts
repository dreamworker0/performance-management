/**
 * 감사 로그 조회 — 기관 관리자 전용.
 *
 * 기록은 진작 쌓이고 있었는데(auditLogService) 볼 방법이 없었다. 누가 무엇을
 * 내보냈는지, 무슨 사유로 내보냈는지는 관리자가 화면에서 확인할 수 있어야 의미가 있다.
 *
 * append-only 로 다룬다 — 이 라우터에는 조회만 있다. 수정·삭제 엔드포인트를 만들지 않는다.
 * 기관 격리: 모든 조회에 organizationId 를 건다(절대 규칙 1).
 */
import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { DateParam } from '../lib/dateParam.js';
import { blankToUndefined } from '../lib/dateParam.js';
import { prisma } from '../lib/prisma.js';
import { AuditAction } from '../services/auditLogService.js';

const router = Router();

// 고위험 행위의 기록이다. 기관 관리자만 본다.
router.use(requireAdmin);

const AUDIT_ACTIONS = Object.keys(AuditAction) as [keyof typeof AuditAction];

const ListQuerySchema = z.object({
  action: z.preprocess(blankToUndefined, z.enum(AUDIT_ACTIONS).optional()),
  from: z.preprocess(blankToUndefined, DateParam.optional()),
  to: z.preprocess(blankToUndefined, DateParam.optional()),
  limit: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(200).optional()),
  offset: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).optional()),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { action, from, to, limit = 50, offset = 0 } = ListQuerySchema.parse(req.query);

    const where = {
      organizationId: r.organizationId,
      ...(action ? { action: action as never } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
              // to 는 그 날을 포함한다 — 사용자는 날짜를 고르지 시각을 고르지 않는다.
              ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.auditLog.count({ where }),
    ]);

    // 행위자 이름은 기록 당시 값이 없을 수 있다(초기 호출부는 uid 만 남겼다).
    // 지금 직원 명부에 있으면 이름을 붙여 준다 — 없으면 uid 그대로 보여준다.
    const uids = Array.from(new Set(rows.map((row) => row.actorUid)));
    const users = uids.length
      ? await prisma.user.findMany({
          where: { id: { in: uids }, organizationId: r.organizationId },
          select: { id: true, name: true, email: true },
        })
      : [];
    const userById = new Map(users.map((u) => [u.id, u]));

    res.json({
      total,
      rows: rows.map((row) => ({
        id: row.id,
        action: row.action,
        actorUid: row.actorUid,
        actorName: row.actorName ?? userById.get(row.actorUid)?.name ?? null,
        actorEmail: row.actorEmail ?? userById.get(row.actorUid)?.email ?? null,
        targetType: row.targetType,
        targetId: row.targetId,
        targetCount: row.targetCount,
        metadata: row.metadata,
        createdAt: row.createdAt,
      })),
    });
  } catch (err) { next(err); }
});

export default router;
