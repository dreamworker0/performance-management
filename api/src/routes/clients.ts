import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { generateClientNumber } from '../lib/clientNumber.js';
import {
  birthDateToISO,
  normalizePhone,
} from '../lib/clientMatch.js';
import { requireAdmin } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { previewBulkClients, bulkUpsertClients } from '../services/clientService.js';

const router = Router();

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

// 커스텀 필드 정의 1개의 런타임 표현
type ClientExtraFieldDef = {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select' | 'textarea';
  options?: string[];
  required?: boolean;
};

// 입력값(extraValues)을 정의에 맞춰 정규화. 정의에 없는 key는 제거, 타입 불일치는 무시.
// 빈 문자열·null은 키 자체를 빼서 "값 없음"으로 저장 (조회 시 '-' 표시).
function normalizeExtraValues(
  raw: Record<string, string | number | null> | null | undefined,
  defs: ClientExtraFieldDef[] | null | undefined,
): Record<string, string | number> | null {
  if (!raw || !defs || defs.length === 0) return null;
  const out: Record<string, string | number> = {};
  const byKey = new Map(defs.map((d) => [d.key, d]));
  for (const [k, v] of Object.entries(raw)) {
    const def = byKey.get(k);
    if (!def) continue;
    if (v === null || v === '' || v === undefined) continue;
    if (def.type === 'number') {
      const n = typeof v === 'number' ? v : Number(v);
      if (Number.isFinite(n)) out[k] = n;
      continue;
    }
    if (def.type === 'date') {
      const s = String(v).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) out[k] = s;
      continue;
    }
    if (def.type === 'select') {
      const s = String(v);
      if (def.options?.includes(s)) out[k] = s;
      continue;
    }
    // text / textarea
    const s = String(v).slice(0, 500).trim();
    if (s) out[k] = s;
  }
  return Object.keys(out).length === 0 ? null : out;
}

const CloseSchema = z.object({
  closureReason: z.string().trim().max(200),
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

    const where = {
      organizationId: r.organizationId,
      ...(status === 'active' || status === 'closed' ? { status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { clientNumber: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const select = {
      id: true,
      clientNumber: true,
      name: true,
      status: true,
      closedAt: true,
      createdAt: true,
      profile: {
        select: {
          gender: true,
          birthDate: true,
          phone: true,
          adminDistrict: { select: { id: true, name: true } },
          incomeBracket: { select: { id: true, name: true } },
        },
      },
    };

    const orderBy = [{ status: 'asc' as const }, { name: 'asc' as const }];

    if (page !== undefined && limit !== undefined && !isNaN(page) && !isNaN(limit)) {
      const skip = (page - 1) * limit;
      const take = limit;

      const [clients, total] = await Promise.all([
        prisma.client.findMany({
          where,
          select,
          orderBy,
          skip,
          take,
        }),
        prisma.client.count({ where }),
      ]);

      res.json({
        clients,
        total,
        page,
        limit,
      });
    } else {
      // 페이지네이션 인자가 없을 경우 하위 호환을 위해 기존처럼 배열 자체를 응답하되,
      // 3000명 이상 대용량 데이터를 소화할 수 있도록 take 제한을 넉넉히 10000으로 조정
      const clients = await prisma.client.findMany({
        where,
        select,
        orderBy,
        take: 10000,
      });
      res.json(clients);
    }
  } catch (err) { next(err); }
});

// ── 이용자 상세 (프로필 + 장애유형 포함) ────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const client = await prisma.client.findUnique({
      where: { id: (req.params.id as string) },
      include: {
        profile: {
          include: {
            adminDistrict: { select: { id: true, name: true } },
            incomeBracket: { select: { id: true, name: true } },
          },
        },
        disabilities: {
          include: { disabilityType: { select: { id: true, name: true } } },
        },
        statusChanges: {
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { id: true, name: true } } },
        },
      },
    });

    if (!client || client.organizationId !== r.organizationId) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }
    res.json(client);
  } catch (err) { next(err); }
});

// ── 이용자 일괄 등록 ────────────────────────────────────────────
// 엑셀 업로드 등 외부 입력을 받아 한 번에 다수의 이용자를 생성한다.
// 행 단위로 검증 → 실패한 행은 건너뛰고 결과를 모아서 반환.
const BulkRowSchema = z.object({
  name: z.string().trim().min(1).max(50),
  clientNumber: z.string().trim().min(1).max(20).optional(),
  gender: z.enum(['male', 'female', 'other']).nullable().optional(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  adminDistrictName: z.string().trim().max(50).nullable().optional(),
  incomeBracketName: z.string().trim().max(50).nullable().optional(),
  disabilityTypeNames: z.array(z.string().trim().max(50)).optional(),
  note: z.string().trim().max(500).nullable().optional(),
  // 행 단위 액션 — 미리보기 결과로 직원이 선택. 미지정 시 'create'.
  // 'skip'           : 등록하지 않음
  // 'create'         : 새 이용자로 생성 (기본)
  // 'updateExisting' : existingClientId의 프로필을 이 행 값으로 업데이트
  action: z.enum(['create', 'skip', 'updateExisting']).optional(),
  existingClientId: z.string().optional(),
});

const BulkCreateSchema = z.object({
  rows: z.array(BulkRowSchema).min(1).max(500),
});

// 미리보기 — 행은 action/existingClientId 없이도 충분.
const BulkPreviewRowSchema = BulkRowSchema.omit({ action: true, existingClientId: true });
const BulkPreviewSchema = z.object({
  rows: z.array(BulkPreviewRowSchema).min(1).max(500),
});

// ── 일괄 등록 미리보기 ───────────────────────────────────────────
// 실제 생성 전, 엑셀 내부 중복과 기존 DB와의 중복을 탐지해 반환한다.
// 직원이 결과를 보고 행마다 액션을 결정한 뒤 /bulk 호출.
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
// 이름 + 생년월일 + 정규화된 전화가 모두 일치하는 활성/종결 이용자가 있는지 확인.
// 셋 다 있어야 검증(이름만, 또는 둘 중 하나만으론 동명이인 위험이 커서 null 반환).
const CheckDuplicateSchema = z.object({
  name: z.string().trim().min(1).max(50),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
});

router.post('/check-duplicate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { name, birthDate, phone } = CheckDuplicateSchema.parse(req.body);

    // 매칭 조건 미충족 — 검증 건너뜀
    if (!birthDate || !normalizePhone(phone)) {
      res.json({ duplicate: null });
      return;
    }

    // 같은 기관 내에서 이름+생년월일이 일치하는 후보 조회 후 전화 정규화 비교
    const candidates = await prisma.client.findMany({
      where: {
        organizationId: r.organizationId,
        name: name.trim(),
        profile: { birthDate: new Date(birthDate) },
      },
      select: {
        id: true,
        clientNumber: true,
        name: true,
        status: true,
        profile: { select: { birthDate: true, phone: true } },
      },
    });

    const normalizedTarget = normalizePhone(phone);
    const match = candidates.find((c) => normalizePhone(c.profile?.phone ?? null) === normalizedTarget);
    if (!match) {
      res.json({ duplicate: null });
      return;
    }

    res.json({
      duplicate: {
        id: match.id,
        clientNumber: match.clientNumber,
        name: match.name,
        status: match.status,
        birthDate: birthDateToISO(match.profile?.birthDate ?? null),
        phone: match.profile?.phone ?? null,
      },
    });
  } catch (err) { next(err); }
});

// ── 이용자 등록 ──────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = ClientCreateSchema.parse(req.body);

    // 기관의 이용자번호 정책에 따라 처리
    const org = await prisma.organization.findUnique({
      where: { id: r.organizationId },
      select: { clientNumberPolicy: true },
    });
    const policy = org?.clientNumberPolicy ?? 'AUTO';

    let clientNumber: string;
    if (policy === 'MANUAL') {
      if (!data.clientNumber) {
        res.status(400).json({ error: '이용자번호를 입력해주세요. (기관 정책: 수동 입력)' });
        return;
      }
      clientNumber = data.clientNumber;
    } else if (policy === 'HYBRID') {
      clientNumber = data.clientNumber ?? (await generateClientNumber(r.organizationId));
    } else {
      // AUTO / HIDDEN — 입력값 무시
      clientNumber = await generateClientNumber(r.organizationId);
    }

    const created = await prisma.client.create({
      data: {
        organizationId: r.organizationId,
        clientNumber,
        name: data.name,
        // 빈 프로필을 함께 생성 — 이후 PATCH /profile로 채움
        profile: { create: {} },
      },
      include: { profile: true },
    });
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

    const existing = await prisma.client.findUnique({ where: { id: (req.params.id as string) } });
    if (!existing || existing.organizationId !== r.organizationId) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }

    const data = ClientUpdateSchema.parse(req.body);
    const updated = await prisma.client.update({ where: { id: (req.params.id as string) }, data });
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 이용자 삭제 ──────────────────────────────────────────────────
// 실적(PerformanceRecord) 또는 상담(CounselingRecord) 참조가 1건이라도 있으면 삭제 거부.
// 부속 데이터(프로필·장애·상태이력·사업명단)는 스키마에 onDelete:Cascade로 정의되어 자동 정리된다.
// 실수 방지: requireAdmin 필수. 종결 처리(soft delete)와 별개로 동작.
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const existing = await prisma.client.findUnique({ where: { id } });
    if (!existing || existing.organizationId !== r.organizationId) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }

    // 실적·상담 카운트 확인 (병렬). 1건이라도 있으면 차단.
    const [performanceCount, counselingCount] = await Promise.all([
      prisma.performanceRecord.count({ where: { clientId: id } }),
      prisma.counselingRecord.count({ where: { clientId: id } }),
    ]);
    if (performanceCount > 0 || counselingCount > 0) {
      res.status(409).json({
        error: '실적 또는 상담 기록이 있어 삭제할 수 없습니다.',
        performanceCount,
        counselingCount,
      });
      return;
    }

    // cascade로 ClientProfile, ClientDisability, ClientStatusChange, ProgramEnrollment 자동 정리.
    await prisma.client.delete({ where: { id } });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── 이용자 종결 ──────────────────────────────────────────────────
router.post('/:id/close', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const existing = await prisma.client.findUnique({ where: { id: (req.params.id as string) } });
    if (!existing || existing.organizationId !== r.organizationId) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }
    if (existing.status === 'closed') {
      res.status(409).json({ error: '이미 종결된 이용자입니다.' });
      return;
    }

    const { closureReason } = CloseSchema.parse(req.body);
    const clientId = req.params.id as string;
    const orgId = r.organizationId;
    const [, updated] = await prisma.$transaction([
      prisma.clientStatusChange.create({
        data: {
          clientId,
          organizationId: orgId,
          action: 'close',
          reason: closureReason,
          userId: r.uid,
        },
      }),
      prisma.client.update({
        where: { id: clientId },
        data: {
          status: 'closed',
          closedAt: new Date(),
          closureReason,
        },
      }),
    ]);
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 이용자 재활성화 ──────────────────────────────────────────────
// closedAt·closureReason은 보존한다 — 종결 사유는 "현재 상태에서 보여줄 마지막 사유"가 아니라
// 이력에서 가져오므로, 활성 상태에선 client.closedAt/closureReason은 null로 비운다.
router.post('/:id/reactivate', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const existing = await prisma.client.findUnique({ where: { id: (req.params.id as string) } });
    if (!existing || existing.organizationId !== r.organizationId) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }
    const clientId = req.params.id as string;
    const orgId = r.organizationId;
    const [, updated] = await prisma.$transaction([
      prisma.clientStatusChange.create({
        data: {
          clientId,
          organizationId: orgId,
          action: 'reactivate',
          userId: r.uid,
        },
      }),
      prisma.client.update({
        where: { id: clientId },
        data: {
          status: 'active',
          closedAt: null,
          closureReason: null,
        },
      }),
    ]);
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 프로필 upsert ────────────────────────────────────────────────
router.patch('/:id/profile', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const client = await prisma.client.findUnique({ where: { id: (req.params.id as string) } });
    if (!client || client.organizationId !== r.organizationId) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }

    const data = ProfileSchema.parse(req.body);

    // extraValues가 들어왔으면 기관 정의에 맞춰 정규화. 안 들어왔으면 건드리지 않음.
    let normalizedExtra: Record<string, string | number> | null | undefined = undefined;
    if (data.extraValues !== undefined) {
      if (data.extraValues === null) {
        normalizedExtra = null;
      } else {
        const org = await prisma.organization.findUnique({
          where: { id: r.organizationId },
          select: { clientExtraFieldsDef: true },
        });
        const defs = (org?.clientExtraFieldsDef as ClientExtraFieldDef[] | null | undefined) ?? null;
        normalizedExtra = normalizeExtraValues(data.extraValues, defs);
      }
    }

    // 행정동 이름이 제공되면 마스터에서 찾거나 자동 생성해 ID로 변환.
    // adminDistrictId보다 adminDistrictName이 우선.
    let resolvedDistrictId: string | null | undefined = undefined;
    if (data.adminDistrictName !== undefined) {
      const name = (data.adminDistrictName ?? '').trim();
      if (!name) {
        resolvedDistrictId = null;
      } else {
        const existing = await prisma.adminDistrict.findFirst({
          where: { organizationId: r.organizationId, name },
          select: { id: true },
        });
        resolvedDistrictId = existing
          ? existing.id
          : (
              await prisma.adminDistrict.create({
                data: { organizationId: r.organizationId, name },
                select: { id: true },
              })
            ).id;
      }
    }

    // Prisma는 adminDistrictName 컬럼을 모르므로 분리해서 제거하고 재조합.
    const { adminDistrictName: _unused, ...dataWithoutDistrictName } = data;
    void _unused;
    const profileData = {
      ...dataWithoutDistrictName,
      ...(data.birthDate !== undefined && { birthDate: data.birthDate ? new Date(data.birthDate) : null }),
      ...(normalizedExtra !== undefined && { extraValues: normalizedExtra }),
      ...(resolvedDistrictId !== undefined && { adminDistrictId: resolvedDistrictId }),
    };

    const profile = await prisma.clientProfile.upsert({
      where: { clientId: (req.params.id as string) },
      // Zod 출력 타입과 Prisma 입력 타입의 JSON/nullable 차이로 정확 매핑이 어려움 — Zod가 사전 검증.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      update: profileData as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      create: { clientId: (req.params.id as string), ...profileData } as any,
      include: {
        adminDistrict: { select: { id: true, name: true } },
        incomeBracket: { select: { id: true, name: true } },
      },
    });
    res.json(profile);
  } catch (err) { next(err); }
});

// ── 장애유형 추가 ────────────────────────────────────────────────
router.post('/:id/disabilities', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const client = await prisma.client.findUnique({ where: { id: (req.params.id as string) } });
    if (!client || client.organizationId !== r.organizationId) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }

    const { disabilityTypeId } = z.object({ disabilityTypeId: z.string() }).parse(req.body);

    // 같은 기관의 disabilityType인지 검증
    const type = await prisma.disabilityType.findUnique({ where: { id: disabilityTypeId } });
    if (!type || type.organizationId !== r.organizationId) {
      res.status(404).json({ error: '장애유형을 찾을 수 없습니다.' });
      return;
    }

    await prisma.clientDisability.create({
      data: { clientId: (req.params.id as string), disabilityTypeId },
    });
    // hasDisability 플래그 자동 갱신
    await prisma.clientProfile.upsert({
      where: { clientId: (req.params.id as string) },
      update: { hasDisability: true },
      create: { clientId: (req.params.id as string), hasDisability: true },
    });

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

    const client = await prisma.client.findUnique({ where: { id: (req.params.id as string) } });
    if (!client || client.organizationId !== r.organizationId) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }

    await prisma.clientDisability.delete({
      where: { clientId_disabilityTypeId: { clientId: (req.params.id as string), disabilityTypeId: req.params.typeId as string } },
    });

    // 남은 장애유형이 없으면 hasDisability=false
    const remaining = await prisma.clientDisability.count({ where: { clientId: (req.params.id as string) } });
    if (remaining === 0) {
      await prisma.clientProfile.updateMany({
        where: { clientId: (req.params.id as string) },
        data: { hasDisability: false },
      });
    }

    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;
