import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin, requireRole } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  previewBulkClients,
  bulkUpsertClients,
  getClientsList,
  exportClients,
  getClientDetail,
  checkClientDuplicate,
  createClientSingle,
  updateClientName,
  deleteClientSingle,
  closeClient,
  reactivateClient,
  upsertClientProfile,
  addClientDisability,
  removeClientDisability
} from '../services/clientService.js';

const router = Router();

// ── 팀장/강사 이용자 스코프 헬퍼 ─────────────────────────────────
// "담당(팀) 사업에 실적 또는 명단으로 연결된 이용자"만 보이도록 좁힌다.
// 실적·명단은 leaf 사업에만 연결되므로 scopeCategoriesForRole가 돌려주는
// id 집합(leaf+조상)을 그대로 categoryId 필터로 써도 조상은 매칭되지 않아 정확하다.
// admin/superAdmin 등 전체 허용 역할은 null을 반환한다(필터 미적용).



const ClientCreateSchema = z.object({
  name: z.string().trim().min(1).max(50),
  clientNumber: z.string().trim().min(1).max(20).optional(), // 미지정 시 자동 생성
});

const ClientUpdateSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
});

const ProfileSchema = z.object({
  gender: z.enum(['male', 'female', 'other']).nullable().optional(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  adminDistrictId: z.string().nullable().optional(),
  // 행정동 이름 직접 지정. 마스터에 같은 이름이 없으면 자동 생성 후 그 ID로 저장.
  // adminDistrictName이 제공되면 adminDistrictId보다 우선한다.
  adminDistrictName: z.string().trim().max(40).nullable().optional(),
  incomeBracketId: z.string().nullable().optional(),
  hasDisability: z.boolean().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  // 기관별 커스텀 필드 값. 정의(Organization.clientExtraFieldsDef)와 대조해 정규화.
  // null/빈 객체로 보내면 전체 비움.
  extraValues: z.record(z.union([z.string(), z.number(), z.null()])).nullable().optional(),
});

const CloseSchema = z.object({
  closureReason: z.string().trim().max(200),
});

const BulkRowSchema = z.object({
  name: z.string().trim().min(1).max(50),
  clientId: z.string().trim().max(40).optional(),
  clientNumber: z.string().trim().min(1).max(20).optional(),
  gender: z.enum(['male', 'female', 'other']).nullable().optional(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  adminDistrictName: z.string().trim().max(50).nullable().optional(),
  incomeBracketName: z.string().trim().max(50).nullable().optional(),
  disabilityTypeNames: z.array(z.string().trim().max(50)).optional(),
  note: z.string().trim().max(500).nullable().optional(),
  extraValues: z.record(z.union([z.string(), z.number(), z.null()])).nullable().optional(),
  action: z.enum(['create', 'skip', 'updateExisting']).optional(),
  existingClientId: z.string().optional(),
});

const BulkCreateSchema = z.object({
  rows: z.array(BulkRowSchema).min(1).max(500),
});

const BulkPreviewRowSchema = BulkRowSchema.omit({ action: true, existingClientId: true });
const BulkPreviewSchema = z.object({
  rows: z.array(BulkPreviewRowSchema).min(1).max(500),
});

const CheckDuplicateSchema = z.object({
  name: z.string().trim().min(1).max(50),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
});

// ── 이용자 목록 ──────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const status = req.query.status as 'active' | 'closed' | undefined;
    const search = (req.query.search as string | undefined)?.trim();
    const page = req.query.page ? parseInt(req.query.page as string, 10) : undefined;
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;

    const result = await getClientsList(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      status,
      search,
      page,
      limit
    );
    res.json(result);
  } catch (err) { next(err); }
});

// ── 이용자 내보내기 (일괄 등록 "현재 데이터 포함" 다운로드용) ─────
router.get('/export', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const status = req.query.status as 'active' | 'closed' | undefined;

    const result = await exportClients(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      status
    );
    res.json(result);
  } catch (err) { next(err); }
});

// ── 이용자 상세 (프로필 + 장애유형 포함) ────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const result = await getClientDetail(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId
    );
    res.json(result);
  } catch (err) { next(err); }
});

// ── 일괄 등록 미리보기 ───────────────────────────────────────────
router.post('/bulk/preview', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { rows } = BulkPreviewSchema.parse(req.body);
    const result = await previewBulkClients(r.organizationId, rows);
    res.json(result);
  } catch (err) { next(err); }
});

router.post('/bulk', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { rows } = BulkCreateSchema.parse(req.body);
    const result = await bulkUpsertClients(r.organizationId, rows);
    res.json(result);
  } catch (err) { next(err); }
});

// ── 이용자 중복 체크 (신규 등록 사전 검증용) ─────────────────────
router.post('/check-duplicate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { name, birthDate, phone } = CheckDuplicateSchema.parse(req.body);

    const duplicate = await checkClientDuplicate(
      r.organizationId,
      name,
      birthDate,
      phone
    );
    res.json({ duplicate });
  } catch (err) { next(err); }
});

// ── 이용자 등록 ──────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = ClientCreateSchema.parse(req.body);
    const created = await createClientSingle(
      r.organizationId,
      data.name,
      data.clientNumber
    );
    res.status(201).json(created);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
      res.status(409).json({ error: '같은 이용자 번호가 이미 있습니다.' });
      return;
    }
    next(err);
  }
});

// ── 이용자 이름 수정 ─────────────────────────────────────────────
router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = ClientUpdateSchema.parse(req.body);
    if (data.name === undefined) {
      res.status(400).json({ error: '이름을 입력해주세요.' });
      return;
    }

    const updated = await updateClientName(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId,
      data.name
    );
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 이용자 삭제 ──────────────────────────────────────────────────
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    await deleteClientSingle(r.organizationId, req.params.id as string);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── 이용자 종결 ──────────────────────────────────────────────────
router.post('/:id/close', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { closureReason } = CloseSchema.parse(req.body);
    const updated = await closeClient(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId,
      closureReason
    );
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 이용자 재활성화 ──────────────────────────────────────────────
router.post('/:id/reactivate', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const updated = await reactivateClient(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId
    );
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 프로필 upsert ────────────────────────────────────────────────
router.patch('/:id/profile', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = ProfileSchema.parse(req.body);
    const profile = await upsertClientProfile(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId,
      data
    );
    res.json(profile);
  } catch (err) { next(err); }
});

// ── 장애유형 추가 ────────────────────────────────────────────────
router.post('/:id/disabilities', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { disabilityTypeId } = z.object({ disabilityTypeId: z.string() }).parse(req.body);

    await addClientDisability(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId,
      disabilityTypeId
    );

    res.status(201).json({ ok: true });
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
      res.status(409).json({ error: '이미 등록된 장애유형입니다.' });
      return;
    }
    next(err);
  }
});

// ── 장애유형 제거 ────────────────────────────────────────────────
router.delete('/:id/disabilities/:typeId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    await removeClientDisability(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId,
      req.params.typeId as string
    );

    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;
