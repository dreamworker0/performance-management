import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin, requirePagePermission } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { isHttpError } from '../lib/httpError.js';
import { recordAudit, AuditAction } from '../services/auditLogService.js';
import { planPartnerMerge, mergePartners } from '../services/partnerMergeService.js';
import {
  listPartners,
  getPartner,
  createPartner,
  updatePartner,
  deletePartner,
} from '../services/partnerService.js';

const router = Router();

const PartnerCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  // 유형은 여러 개다(2026-10-10~). 옛 화면은 partnerTypeId 하나만 보낸다 — 둘 중 하나는 있어야 한다.
  partnerTypeIds: z.array(z.string().min(1)).min(1).max(30).optional(),
  partnerTypeId: z.string().min(1).optional(),
  contactName: z.string().trim().max(50).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  isActive: z.boolean().optional().default(true),
}).refine((d) => d.partnerTypeIds !== undefined || d.partnerTypeId !== undefined, {
  message: '단체유형을 하나 이상 골라주세요.',
  path: ['partnerTypeIds'],
});

const MergeSchema = z.object({
  keepId: z.string().min(1),
  mergeId: z.string().min(1),
});

/** 404는 서비스가 던지고 여기서 같은 형태로 되돌린다. 옮기기 전 res.status(404) 와 동일하다. */
function handle(err: unknown, res: Response, next: NextFunction): void {
  if (isHttpError(err)) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

// ── 단체 목록 ──────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    res.json(await listPartners(r.organizationId, {
      isActive: req.query.isActive as string | undefined,
      search: req.query.search as string | undefined,
    }));
  } catch (err) { next(err); }
});

// ── 단일 조회 ──────────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    res.json(await getPartner(r.organizationId, req.params.id as string));
  } catch (err) { handle(err, res, next); }
});

// ── 등록 ────────────────────────────────────────────────────────
// 등록·수정은 단체 관리 "쓰기" 권한을 따른다. 예전에는 관리자만 허용해서, 직책 권한에서
// 쓰기를 준 직원도 팀장도 저장할 때 403을 받았다. 삭제·병합은 되돌리기 어려워 관리자만 한다.
router.post('/', requirePagePermission('partners', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = PartnerCreateSchema.parse(req.body);
    // 같은 이름·같은 유형 중복은 서비스가 409로 막는다(이름 UNIQUE는 다중 유형 전환 때 지웠다).
    res.status(201).json(await createPartner(r.organizationId, data));
  } catch (err: unknown) { handle(err, res, next); }
});

// ── 병합 미리보기 — 아무것도 바꾸지 않는다 ─────────────────────────
router.post('/merge/preview', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { keepId, mergeId } = MergeSchema.parse(req.body);
    res.json(await planPartnerMerge(r.organizationId, keepId, mergeId));
  } catch (err) { handle(err, res, next); }
});

// ── 병합 — 되돌리기 어려운 행위라 감사 로그를 남긴다(절대 규칙 9) ──────
router.post('/merge', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { keepId, mergeId } = MergeSchema.parse(req.body);
    const result = await mergePartners(r.organizationId, keepId, mergeId);

    // 단체명은 개인정보가 아니다(상호·기관명). 흡수된 단체는 지워지므로 이름을 남겨야
    // 나중에 "어느 단체가 어디로 갔나"를 되짚을 수 있다. 담당자·연락처는 남기지 않는다.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.PARTNER_MERGE,
      actorUid: r.uid,
      targetType: 'PartnerOrganization',
      targetId: keepId,
      targetCount: 1,
      metadata: {
        mergedId: mergeId,
        keepName: result.keepName,
        mergedName: result.mergeName,
        performanceRecordsMoved: result.performanceRecordsMoved,
        performanceRecordsDropped: result.performanceRecordsDropped,
        typesAdded: result.typesAdded.map((t) => t.name),
      },
    });

    res.json(result);
  } catch (err) { handle(err, res, next); }
});

// ── 수정 ────────────────────────────────────────────────────────
router.patch('/:id', requirePagePermission('partners', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    res.json(await updatePartner(r.organizationId, req.params.id as string, req.body));
  } catch (err: unknown) { handle(err, res, next); }
});

// ── 삭제 ────────────────────────────────────────────────────────
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    await deletePartner(r.organizationId, req.params.id as string);
    res.status(204).end();
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2003') {
      res.status(409).json({ error: '실적이 등록된 단체는 삭제할 수 없습니다. 비활성으로 전환하세요.' });
      return;
    }
    handle(err, res, next);
  }
});

export default router;
