import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin, requireAnyPagePermission, requireRole } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { currentFiscalYear } from '../lib/fiscalYear.js';
import {
  getCategoryTree,
  getCategoryById,
  getCategoryProgress,
  createCategoryNode,
  updateCategoryNode,
  deleteCategoryNode,
  getAttendanceMatrix
} from '../services/categoryService.js';
import { moveCategoryNode } from '../services/categoryMoveService.js';
import {
  bulkRegisterCategories,
  bulkDeleteCategories,
  bulkUpdateCategoryMeta
} from '../services/categoryBulkService.js';
import {
  copyYearTree,
  getYearPolicies,
  getYearPolicy,
  upsertYearPolicy,
  deleteYearPolicy,
  getCategoryYears
} from '../services/categoryPolicyService.js';

const router = Router();

/**
 * @openapi
 * components:
 *   schemas:
 *     Category:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           description: 카테고리 ID
 *         organizationId:
 *           type: string
 *           description: 기관 ID
 *         year:
 *           type: integer
 *           description: 회계연도
 *         name:
 *           type: string
 *           description: 카테고리 이름
 *         parentId:
 *           type: string
 *           nullable: true
 *           description: 부모 카테고리 ID
 *         path:
 *           type: string
 *           description: 카테고리 경로 문자열 (예: "대분류/중분류")
 *         isLeaf:
 *           type: boolean
 *           description: 최하위 노드 여부
 *         isActive:
 *           type: boolean
 *           description: 활성 상태 여부
 */


// ── 회계연도 파라미터 헬퍼 ─────────────────────────────────────
// ?year=2026 미입력 시 현재 양력 연도.
function resolveYear(req: Request): number {
  const raw = (req.query.year as string | undefined) ?? (req.body?.year as number | string | undefined);
  if (raw !== undefined && raw !== null && raw !== '') {
    const n = typeof raw === 'number' ? raw : parseInt(raw, 10);
    if (!Number.isFinite(n) || n < 2000 || n > 2100) {
      throw Object.assign(new Error('year 파라미터가 유효하지 않습니다.'), { status: 400 });
    }
    return n;
  }
  return currentFiscalYear();
}

// 이름에 '/'가 들어가면 path 구분자가 깨지므로 차단한다.
const CategoryNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^/]+$/, { message: "이름에 '/' 문자를 사용할 수 없습니다." });

const CategoryCreateSchema = z.object({
  parentId: z.string().nullable().optional(),
  name: CategoryNameSchema,
  year: z.number().int().min(2000).max(2100).optional(),
});

const CategoryUpdateSchema = z.object({
  name: CategoryNameSchema.optional(),
  isActive: z.boolean().optional(),
  targetCount: z.number().int().min(0).nullable().optional(),
  targetUniquePeople: z.number().int().min(0).nullable().optional(),
  targetTotalPeople: z.number().int().min(0).nullable().optional(),
  isPaid: z.boolean().nullable().optional(),
  assignedUserIds: z.array(z.string()).max(50).optional(),
  assignedTeamIds: z.array(z.string()).max(20).optional(),
  instructorUserIds: z.array(z.string()).max(50).optional(),
  isMealService: z.boolean().optional(),
});

const CategoryBulkRowSchema = z.object({
  // bulk 행은 뒤쪽 공란을 허용하므로 빈 문자열도 받되, 비공란일 때만 '/' 검사한다.
  names: z
    .array(
      z
        .string()
        .trim()
        .max(100)
        .refine((s) => s === '' || !s.includes('/'), {
          message: "이름에 '/' 문자를 사용할 수 없습니다.",
        }),
    )
    .min(1)
    .max(5),
  isActive: z.boolean().optional(),
  isPaid: z.boolean().nullable().optional(),
  targetCount: z.number().int().min(0).nullable().optional(),
  targetUniquePeople: z.number().int().min(0).nullable().optional(),
  targetTotalPeople: z.number().int().min(0).nullable().optional(),
  // 담당 지정 — 일괄 업로드·등록 화면에서 모든 행에 같은 값을 실어 보낸다(팀명 자동 매칭 포함).
  assignedUserIds: z.array(z.string()).max(50).optional(),
  assignedTeamIds: z.array(z.string()).max(20).optional(),
});

const CategoryBulkSchema = z.object({
  rows: z.array(CategoryBulkRowSchema).min(1).max(500),
  year: z.number().int().min(2000).max(2100).optional(),
  // 'upsert'면 이미 있는 사업의 목표치·무료유료·활성을 덮어쓴다(추경 일괄 수정).
  mode: z.enum(['create', 'upsert']).optional(),
});

const CategoryBulkDeleteSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(1000),
});

const CategoryBulkUpdateSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(1000),
  patch: z
    .object({
      isActive: z.boolean().optional(),
      isPaid: z.boolean().nullable().optional(),
      targetCount: z.number().int().min(0).nullable().optional(),
      targetUniquePeople: z.number().int().min(0).nullable().optional(),
      targetTotalPeople: z.number().int().min(0).nullable().optional(),
      // 담당자 일괄 지정 — 단건 수정(NodeEditor)과 같은 상한을 쓴다.
      assigneeMode: z.enum(['replace', 'add', 'clear']).optional(),
      assignedUserIds: z.array(z.string()).max(50).optional(),
      assignedTeamIds: z.array(z.string()).max(20).optional(),
      instructorUserIds: z.array(z.string()).max(50).optional(),
    })
    .refine((p) => Object.keys(p).length > 0, { message: '수정할 항목이 없습니다.' })
    .refine(
      (p) =>
        p.assigneeMode !== 'replace' && p.assigneeMode !== 'add'
          ? true
          : (p.assignedUserIds?.length ?? 0) +
              (p.assignedTeamIds?.length ?? 0) +
              (p.instructorUserIds?.length ?? 0) >
            0,
      { message: '지정할 담당자를 한 명 이상 선택해주세요. (모두 비우려면 "담당 해제"를 쓰세요)' },
    ),
});

const CopyFromYearSchema = z.object({
  fromYear: z.number().int().min(2000).max(2100),
  toYear: z.number().int().min(2000).max(2100),
});

// ── 회계연도별 정책 (단계 수 + 단계명) ──────────────────────────
const LevelLabelsSchema = z
  .array(z.string().trim().min(1).max(20))
  .min(1)
  .max(5);

const PolicyUpsertSchema = z.object({
  fiscalYear: z.number().int().min(2000).max(2100),
  levelLabels: LevelLabelsSchema,
});

// 해당 기관의 모든 년도 정책 (관리자 + 일반 사용자 모두 조회 가능; 화면 라벨용)
router.get('/policies', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const rows = await getYearPolicies(r.organizationId);
    res.json(rows);
  } catch (err) { next(err); }
});

// 특정 년도 정책 (없으면 404; 프론트는 기본값으로 fallback)
router.get('/policies/:year', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const year = parseInt(req.params.year as string, 10);
    if (!Number.isFinite(year) || year < 2000 || year > 2100) {
      res.status(400).json({ error: 'year 파라미터가 유효하지 않습니다.' }); return;
    }
    const row = await getYearPolicy(r.organizationId, year);
    if (!row) { res.status(404).json({ error: '해당 년도 정책이 없습니다.' }); return; }
    res.json(row);
  } catch (err) { next(err); }
});

// 정책 생성/수정 (관리자)
router.put('/policies', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const data = PolicyUpsertSchema.parse(req.body);
    const upserted = await upsertYearPolicy(r.organizationId, data.fiscalYear, data.levelLabels);
    res.json(upserted);
  } catch (err) { next(err); }
});

// 정책 삭제 (관리자) — 해당 년도에 카테고리가 있으면 거부
router.delete('/policies/:year', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const year = parseInt(req.params.year as string, 10);
    if (!Number.isFinite(year) || year < 2000 || year > 2100) {
      res.status(400).json({ error: 'year 파라미터가 유효하지 않습니다.' }); return;
    }
    await deleteYearPolicy(r.organizationId, year);
    res.status(204).end();
  } catch (err) { next(err); }
});

// 카테고리가 존재하는 년도 목록 (선택지용)
router.get('/years', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const rows = await getCategoryYears(r.organizationId);
    res.json(rows);
  } catch (err) { next(err); }
});

// ── 전체 트리 조회 (instructor 스코프 적용, ?year= 또는 현재 회계연도) ──
// ?myScope=true → 역할 무관하게 "내 담당 또는 내 팀 담당 또는 미지정(전원 허용)" 사업만 반환
/**
 * @openapi
 * /api/categories:
 *   get:
 *     summary: 전체 카테고리 트리 조회
 *     description: 기관 내에 속한 카테고리 트리 목록을 회계연도별로 조회합니다.
 *     tags:
 *       - Categories
 *     parameters:
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
 *         description: 조회할 회계연도 (기본값 현재 양력 연도)
 *       - in: query
 *         name: myScope
 *         schema:
 *           type: boolean
 *         description: true 설정 시 로그인한 사용자가 담당하는 사업만 반환
 *     responses:
 *       200:
 *         description: 성공
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/Category'
 *       403:
 *         description: 기관 정보가 없거나 권한 부족
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const year = resolveYear(req);
    const myScope = req.query.myScope === 'true';
    const rows = await getCategoryTree(r.organizationId, year, r.role, r.uid, myScope, r.teamId);
    res.json(rows);
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    if (e?.status && e?.message) { res.status(e.status).json({ error: e.message }); return; }
    next(err);
  }
});

// ── 진척률 (사업 단위, 1년) ─────────────────────────────────────
router.get('/:id/progress', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const id = req.params.id as string;
    const result = await getCategoryProgress(r.organizationId, id, r.role, r.uid, req.query.year as string | undefined);
    res.json(result);
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    if (e?.status && e?.message) { res.status(e.status).json({ error: e.message }); return; }
    next(err);
  }
});

// ── 단일 조회 ──────────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const id = req.params.id as string;
    const category = await getCategoryById(r.organizationId, id);
    res.json(category);
  } catch (err) { next(err); }
});

// ── 신규 생성 (해당 년도 트리에) ────────────────────────────────
/**
 * @openapi
 * /api/categories:
 *   post:
 *     summary: 신규 카테고리 노드 생성 (관리자 전용)
 *     description: 특정 회계연도 트리에 신규 카테고리 노드를 생성합니다.
 *     tags:
 *       - Categories
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               parentId:
 *                 type: string
 *                 nullable: true
 *                 description: 부모 카테고리 ID
 *               name:
 *                 type: string
 *                 description: 생성할 카테고리 이름
 *               year:
 *                 type: integer
 *                 description: 회계연도
 *     responses:
 *       201:
 *         description: 생성 성공
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Category'
 *       409:
 *         description: 중복된 경로의 카테고리가 이미 존재함
 */
router.post('/', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const data = CategoryCreateSchema.parse(req.body);
    const year = data.year ?? resolveYear(req);
    const created = await createCategoryNode(r.organizationId, year, data);
    res.status(201).json(created);
  } catch (err: unknown) {
    const e = err as { code?: string; status?: number; message?: string };
    if (e?.code === 'P2002') {
      res.status(409).json({ error: '같은 경로의 항목이 이미 있습니다.' });
      return;
    }
    if (e?.status && e?.message) { res.status(e.status).json({ error: e.message }); return; }
    next(err);
  }
});

// ── 수정 (이름 변경 시 자기 + 후손 path 일괄 갱신) ───────────────
// 관리자: 전 필드 수정 가능(이름 변경 시 path 일괄 갱신 포함).
// 팀장: 자기 팀 사업(leaf)의 메타데이터만. 이름·팀 배정 변경은 불가(트리 골격/팀 경계는 관리자 전용).
router.patch('/:id', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const id = req.params.id as string;
    const data = CategoryUpdateSchema.parse(req.body);
    const updated = await updateCategoryNode(r.organizationId, id, r.role, r.uid, data);
    res.json(updated);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'P2002') {
      res.status(409).json({ error: '같은 경로의 항목이 이미 있습니다.' });
      return;
    }
    const e = err as { status?: number; message?: string };
    if (e?.status && e?.message) { res.status(e.status).json({ error: e.message }); return; }
    next(err);
  }
});

// ── 분류 이동 (다른 상위 항목 아래로. 실적은 사업과 함께 옮겨진다) ──────
// 트리 골격 변경이라 관리자 전용. dryRun 이면 바꾸지 않고 함께 옮겨질 실적 건수만 돌려준다.
const CategoryMoveSchema = z.object({
  parentId: z.string().min(1).nullable(),
  dryRun: z.boolean().optional(),
});

router.post('/:id/move', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const { parentId, dryRun } = CategoryMoveSchema.parse(req.body);
    const result = await moveCategoryNode(r.organizationId, req.params.id as string, parentId, {
      dryRun,
      actorUid: r.uid,
    });
    res.json(result);
  } catch (err) { next(err); }
});

// ── 삭제 (자식 있으면 거부 + 부모의 isLeaf 재계산) ───────────────
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const id = req.params.id as string;
    await deleteCategoryNode(r.organizationId, id, r.uid);
    res.status(204).end();
  } catch (err) { next(err); }
});

// ── 일괄 수정 ─────────────────────────────────────────────────
// 선택한 사업(leaf)들에 같은 메타데이터(목표치·무료유료·활성)를 일괄 적용한다.
router.post('/bulk-update', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const { ids, patch } = CategoryBulkUpdateSchema.parse(req.body);
    const result = await bulkUpdateCategoryMeta(r.organizationId, ids, patch);
    res.json(result);
  } catch (err) { next(err); }
});

// ── 일괄 삭제 ─────────────────────────────────────────────────
// 실적·출석부 등록명단·하위 항목이 걸린 사업은 건너뛰고, 나머지만 삭제한 뒤 결과 요약을 반환한다.
router.post('/bulk-delete', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const { ids } = CategoryBulkDeleteSchema.parse(req.body);
    const result = await bulkDeleteCategories(r.organizationId, ids, r.uid);
    res.json(result);
  } catch (err) { next(err); }
});

// ── 일괄 등록 (고성능 bulkRegisterCategories 이관 완료) ─────────────────
router.post('/bulk', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { rows, year: bodyYear, mode } = CategoryBulkSchema.parse(req.body);
    const year = bodyYear ?? resolveYear(req);
    const policy = await getYearPolicy(r.organizationId, year);
    const maxLevel = policy?.levelLabels.length ?? 4;

    // 고성능 서비스 레이어 함수 호출
    const result = await bulkRegisterCategories(r.organizationId, year, rows, maxLevel, mode);
    res.json(result);
  } catch (err) { next(err); }
});

// ── 년도 복제 (고성능 copyYearTree 이관 완료) ──────────────────
router.post('/copy-from-year', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { fromYear, toYear } = CopyFromYearSchema.parse(req.body);
    if (fromYear === toYear) {
      res.status(400).json({ error: '같은 년도로는 복제할 수 없습니다.' }); return;
    }

    // 고성능 서비스 레이어 함수 호출
    const result = await copyYearTree(r.organizationId, fromYear, toYear);
    res.json(result);
  } catch (err) { next(err); }
});

// ── 출석부 매트릭스 (명단 × 1~31일) ─────────────────────────────
// 명단이 실리므로 GET /enrollments 와 같은 기준으로 막는다(출석 입력은 records 권한으로 통과).
router.get('/:id/attendance-matrix', requireAnyPagePermission(['enrollments', 'read'], ['records', 'read']), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const year = parseInt((req.query.year as string) ?? '0', 10);
    const month = parseInt((req.query.month as string) ?? '0', 10);
    const matrix = await getAttendanceMatrix(r.organizationId, id, r.role, r.uid, year, month);
    res.json(matrix);
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    if (e?.status && e?.message) { res.status(e.status).json({ error: e.message }); return; }
    next(err);
  }
});

export default router;
