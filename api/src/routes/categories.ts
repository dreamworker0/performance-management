import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, requireRole, scopeCategoriesForRole, checkCategoryAccess } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { computeProgress } from '../lib/computeProgress.js';
import { currentFiscalYear } from '../lib/fiscalYear.js';
import { bulkRegisterCategories, copyYearTree } from '../services/categoryService.js';

const router = Router();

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
});

const CategoryBulkSchema = z.object({
  rows: z.array(CategoryBulkRowSchema).min(1).max(500),
  year: z.number().int().min(2000).max(2100).optional(),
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
    const rows = await prisma.categoryYearPolicy.findMany({
      where: { organizationId: r.organizationId },
      orderBy: { fiscalYear: 'desc' },
    });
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
    const row = await prisma.categoryYearPolicy.findUnique({
      where: { organizationId_fiscalYear: { organizationId: r.organizationId, fiscalYear: year } },
    });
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

    // 해당 년도에 이미 카테고리가 있으면, levelLabels 길이를 더 줄이는 변경은 거부.
    const existing = await prisma.categoryYearPolicy.findUnique({
      where: { organizationId_fiscalYear: { organizationId: r.organizationId, fiscalYear: data.fiscalYear } },
    });
    if (existing && existing.levelLabels.length > data.levelLabels.length) {
      const maxLevelExists = await prisma.category.findFirst({
        where: { organizationId: r.organizationId, fiscalYear: data.fiscalYear, level: { gt: data.levelLabels.length } },
        select: { id: true },
      });
      if (maxLevelExists) {
        res.status(409).json({ error: '해당 년도에 더 깊은 단계의 사업이 존재해 단계 수를 줄일 수 없습니다.' });
        return;
      }
    }

    const upserted = await prisma.categoryYearPolicy.upsert({
      where: { organizationId_fiscalYear: { organizationId: r.organizationId, fiscalYear: data.fiscalYear } },
      create: {
        organizationId: r.organizationId,
        fiscalYear: data.fiscalYear,
        levelLabels: data.levelLabels,
      },
      update: { levelLabels: data.levelLabels },
    });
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
    const hasCategory = await prisma.category.findFirst({
      where: { organizationId: r.organizationId, fiscalYear: year }, select: { id: true },
    });
    if (hasCategory) { res.status(409).json({ error: '해당 년도에 카테고리가 있어 정책을 삭제할 수 없습니다.' }); return; }
    await prisma.categoryYearPolicy.delete({
      where: { organizationId_fiscalYear: { organizationId: r.organizationId, fiscalYear: year } },
    }).catch(() => null);
    res.status(204).end();
  } catch (err) { next(err); }
});

// 카테고리가 존재하는 년도 목록 (선택지용)
router.get('/years', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const rows = await prisma.category.groupBy({
      by: ['fiscalYear'],
      where: { organizationId: r.organizationId },
      orderBy: { fiscalYear: 'desc' },
    });
    res.json(rows.map((r) => r.fiscalYear));
  } catch (err) { next(err); }
});

// ── 정책 헬퍼 (라우트 내부에서만 사용) ───────────────────────────
async function getEffectiveLevelCount(organizationId: string, year: number): Promise<number> {
  const policy = await prisma.categoryYearPolicy.findUnique({
    where: { organizationId_fiscalYear: { organizationId, fiscalYear: year } },
  });
  return policy?.levelLabels.length ?? 4;
}

// ── 전체 트리 조회 (instructor 스코프 적용, ?year= 또는 현재 회계연도) ──
// ?myScope=true → 역할 무관하게 "내 담당 또는 내 팀 담당 또는 미지정(전원 허용)" 사업만 반환
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const year = resolveYear(req);
    const myScope = req.query.myScope === 'true';

    let scope: Record<string, unknown>;
    if (myScope) {
      // 역할 무관: 내 uid 담당 OR 내 팀 담당 OR 미지정 사업만
      scope = await scopeCategoriesForRole(r.organizationId, 'instructor', r.uid, year);
    } else {
      scope = await scopeCategoriesForRole(r.organizationId, r.role, r.uid, year);
    }

    const rows = await prisma.category.findMany({
      where: { organizationId: r.organizationId, fiscalYear: year, ...scope },
      orderBy: [{ level: 'asc' }, { path: 'asc' }],
    });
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
    
    // 공통 권한 헬퍼 checkCategoryAccess 적용으로 중복 코드 완전 제거
    const cat = await checkCategoryAccess(id, r.organizationId, r.role, r.uid);
    
    const year = parseInt((req.query.year as string) ?? String(cat.fiscalYear), 10);
    if (!year || year < 2000 || year > 2100) {
      res.status(400).json({ error: 'year 파라미터가 유효하지 않습니다.' });
      return;
    }

    const result = await computeProgress(r.organizationId, id, year);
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
    const category = await prisma.category.findFirst({ where: { id, organizationId: r.organizationId } });
    if (!category) {
      res.status(404).json({ error: '카테고리를 찾을 수 없습니다.' });
      return;
    }
    res.json(category);
  } catch (err) { next(err); }
});

// ── 신규 생성 (해당 년도 트리에) ────────────────────────────────
router.post('/', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = CategoryCreateSchema.parse(req.body);
    const year = data.year ?? resolveYear(req);

    let level = 1;
    let path = `/${data.name}`;
    let parent: Awaited<ReturnType<typeof prisma.category.findUnique>> = null;
    const maxLevel = await getEffectiveLevelCount(r.organizationId, year);

    if (data.parentId) {
      parent = await prisma.category.findFirst({ where: { id: data.parentId, organizationId: r.organizationId } });
      if (!parent) {
        res.status(404).json({ error: '상위 항목을 찾을 수 없습니다.' });
        return;
      }
      if (parent.fiscalYear !== year) {
        res.status(400).json({ error: '상위 항목과 회계연도가 일치하지 않습니다.' });
        return;
      }
      if (parent.level >= maxLevel) {
        res.status(400).json({ error: `${maxLevel}단계까지만 생성할 수 있습니다.` });
        return;
      }
      level = parent.level + 1;
      path = `${parent.path}/${data.name}`;
    }

    // 새 노드는 항상 leaf로 시작 → 같은 회계연도 내 leaf 이름 중복 차단
    const dupLeaf = await prisma.category.findFirst({
      where: {
        organizationId: r.organizationId,
        fiscalYear: year,
        isLeaf: true,
        name: data.name,
      },
      select: { path: true },
    });
    if (dupLeaf) {
      res.status(409).json({ error: `이미 같은 이름의 사업 단위가 있습니다: ${dupLeaf.path}` });
      return;
    }

    const created = await prisma.$transaction(async (tx) => {
      const node = await tx.category.create({
        data: {
          organizationId: r.organizationId!,
          fiscalYear: year,
          parentId: data.parentId ?? null,
          name: data.name,
          level,
          path,
          isLeaf: true,
        },
      });
      if (parent && parent.isLeaf) {
        await tx.category.updateMany({
          where: { id: parent.id, organizationId: r.organizationId! },
          data: { isLeaf: false }
        });
      }
      return node;
    });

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
    const existing = await prisma.category.findFirst({ where: { id, organizationId: r.organizationId } });
    if (!existing) {
      res.status(404).json({ error: '카테고리를 찾을 수 없습니다.' });
      return;
    }

    const data = CategoryUpdateSchema.parse(req.body);

    // 팀장 가드: 자기 팀 사업(leaf)의 메타만 수정 가능
    if (r.role === 'teamLeader') {
      // 자기 팀/담당 사업인지 검증 (아니면 403 throw)
      await checkCategoryAccess(id, r.organizationId, r.role, r.uid);
      if (!existing.isLeaf) {
        res.status(403).json({ error: '사업 단위(leaf)만 수정할 수 있습니다.' });
        return;
      }
      if (data.name !== undefined || data.assignedTeamIds !== undefined) {
        res.status(403).json({ error: '이름 변경·팀 배정은 관리자만 할 수 있습니다.' });
        return;
      }
    }

    if (data.name && data.name !== existing.name) {
      // leaf의 이름을 다른 leaf와 같은 이름으로 변경하는 것 차단
      if (existing.isLeaf) {
        const dupLeaf = await prisma.category.findFirst({
          where: {
            organizationId: r.organizationId,
            fiscalYear: existing.fiscalYear,
            isLeaf: true,
            name: data.name,
            NOT: { id },
          },
          select: { path: true },
        });
        if (dupLeaf) {
          res.status(409).json({ error: `이미 같은 이름의 사업 단위가 있습니다: ${dupLeaf.path}` });
          return;
        }
      }

      const oldPath = existing.path;
      const parentPath = oldPath.substring(0, oldPath.lastIndexOf('/'));
      const newPath = `${parentPath}/${data.name}`;

      await prisma.$transaction(async (tx) => {
        // 다중 테넌트 격리(organizationId 강제화)
        await tx.category.updateMany({
          where: { id, organizationId: r.organizationId! },
          data: { name: data.name, path: newPath, ...stripNameFields(data) },
        });
        // 후손 path 일괄 갱신 — 같은 회계연도 안에서만
        await tx.$executeRaw`
          UPDATE categories
          SET path = ${newPath} || SUBSTRING(path FROM ${oldPath.length + 1})
          WHERE "organizationId" = ${r.organizationId!}
            AND "fiscalYear" = ${existing.fiscalYear}
            AND path LIKE ${oldPath + '/%'}
        `;
      });
    } else {
      // 다중 테넌트 격리(organizationId 강제화)
      await prisma.category.updateMany({
        where: { id, organizationId: r.organizationId! },
        data: stripNameFields(data)
      });
    }

    const updated = await prisma.category.findFirst({ where: { id, organizationId: r.organizationId! } });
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

// ── 삭제 (자식 있으면 거부 + 부모의 isLeaf 재계산) ───────────────
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const existing = await prisma.category.findFirst({ where: { id, organizationId: r.organizationId } });
    if (!existing) {
      res.status(404).json({ error: '카테고리를 찾을 수 없습니다.' });
      return;
    }

    const childCount = await prisma.category.count({ where: { parentId: id, organizationId: r.organizationId } });
    if (childCount > 0) {
      res.status(409).json({ error: '하위 항목이 있어 삭제할 수 없습니다.' });
      return;
    }

    const orgId = r.organizationId!;
    await prisma.$transaction(async (tx) => {
      // 다중 테넌트 격리(organizationId 강제화)
      await tx.category.deleteMany({
        where: { id, organizationId: orgId }
      });
      if (existing.parentId) {
        const parentId: string = existing.parentId!;
        const siblings = await tx.category.count({ where: { parentId, organizationId: orgId } });
        if (siblings === 0) {
          await tx.category.updateMany({
            where: { id: parentId, organizationId: orgId },
            data: { isLeaf: true }
          });
        }
      }
    });

    res.status(204).end();
  } catch (err) { next(err); }
});

function stripNameFields(data: z.infer<typeof CategoryUpdateSchema>) {
  const { name: _name, ...rest } = data;
  return rest;
}

// ── 일괄 등록 (고성능 bulkRegisterCategories 이관 완료) ─────────────────
router.post('/bulk', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { rows, year: bodyYear } = CategoryBulkSchema.parse(req.body);
    const year = bodyYear ?? resolveYear(req);
    const maxLevel = await getEffectiveLevelCount(r.organizationId, year);

    // 고성능 서비스 레이어 함수 호출
    const result = await bulkRegisterCategories(r.organizationId, year, rows, maxLevel);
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
router.get('/:id/attendance-matrix', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const year = parseInt((req.query.year as string) ?? '0', 10);
    const month = parseInt((req.query.month as string) ?? '0', 10);
    if (!year || !month || month < 1 || month > 12) {
      res.status(400).json({ error: 'year·month 파라미터가 필요합니다.' });
      return;
    }

    // 공통 권한 헬퍼 checkCategoryAccess 적용으로 중복 코드 완전 제거
    const category = await checkCategoryAccess(id, r.organizationId, r.role, r.uid);
    if (!category.isLeaf) {
      res.status(400).json({ error: '매트릭스는 사업 단위(leaf)만 지원합니다.' });
      return;
    }

    const from = new Date(Date.UTC(year, month - 1, 1));
    const to = new Date(Date.UTC(year, month, 0));
    const daysInMonth = to.getUTCDate();

    const enrollments = await prisma.programEnrollment.findMany({
      where: { categoryId: id, organizationId: r.organizationId },
      include: {
        client: { select: { id: true, clientNumber: true, name: true } },
      },
      orderBy: { client: { name: 'asc' } },
    });

    const records = await prisma.performanceRecord.findMany({
      where: {
        categoryId: id,
        organizationId: r.organizationId,
        recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
        date: { gte: from, lte: to },
      },
      select: { clientId: true, date: true },
    });

    const cellMap = new Map<string, Set<number>>();
    records.forEach((rec) => {
      if (!rec.clientId) return;
      const day = new Date(rec.date).getUTCDate();
      if (!cellMap.has(rec.clientId)) cellMap.set(rec.clientId, new Set());
      cellMap.get(rec.clientId)!.add(day);
    });

    const rowsOut = enrollments.map((e) => {
      const days = cellMap.get(e.clientId) ?? new Set<number>();
      const cells: (1 | 0)[] = [];
      for (let d = 1; d <= daysInMonth; d++) {
        cells.push(days.has(d) ? 1 : 0);
      }
      return {
        client: e.client,
        cells,
        rowTotal: days.size,
      };
    });

    const colTotals: number[] = [];
    for (let d = 0; d < daysInMonth; d++) {
      colTotals.push(rowsOut.reduce((sum, r) => sum + r.cells[d], 0));
    }

    res.json({
      year,
      month,
      daysInMonth,
      rows: rowsOut,
      colTotals,
      grandTotal: colTotals.reduce((a, b) => a + b, 0),
    });
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    if (e?.status && e?.message) { res.status(e.status).json({ error: e.message }); return; }
    next(err);
  }
});

export default router;
