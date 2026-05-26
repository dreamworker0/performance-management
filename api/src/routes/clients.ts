import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { generateClientNumber } from '../lib/clientNumber.js';
import {
  birthDateToISO,
  exactMatchKey,
  hasMatchableContent,
  normalizePhone,
} from '../lib/clientMatch.js';
import { requireAdmin } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  KakaoApiAuthError,
  KakaoApiKeyMissingError,
  resolveAddressToAdminDong,
} from '../lib/kakaoAddress.js';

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

    // 기관 내 모든 이용자(활성/종결 모두 — 종결자에게 다시 등록되는 사례도 차단) 로드.
    const existing = await prisma.client.findMany({
      where: { organizationId: r.organizationId },
      select: {
        id: true,
        clientNumber: true,
        name: true,
        status: true,
        profile: { select: { birthDate: true, phone: true } },
      },
    });

    type ExistingClient = (typeof existing)[number];

    // DB 매칭용 인덱스
    const exactByKey = new Map<string, ExistingClient>();
    const nameAndBirth = new Map<string, ExistingClient[]>();
    const nameAndPhone = new Map<string, ExistingClient[]>();
    for (const c of existing) {
      const bd = birthDateToISO(c.profile?.birthDate ?? null);
      const ph = c.profile?.phone ?? null;
      const normPh = normalizePhone(ph);
      exactByKey.set(exactMatchKey(c.name, bd, ph), c);
      if (bd) {
        const k = `${c.name.trim()}|${bd}`;
        (nameAndBirth.get(k) ?? nameAndBirth.set(k, []).get(k)!).push(c);
      }
      if (normPh) {
        const k = `${c.name.trim()}|${normPh}`;
        (nameAndPhone.get(k) ?? nameAndPhone.set(k, []).get(k)!).push(c);
      }
    }

    // Pass 1: 엑셀 내부에서 같은 키가 몇 번 등장하는지 카운트 (이름만 같은 행은 제외)
    const keyCount = new Map<string, number>();
    for (const row of rows) {
      const bd = row.birthDate ?? null;
      const ph = row.phone ?? null;
      if (!hasMatchableContent(bd, ph)) continue;
      const key = exactMatchKey(row.name, bd, ph);
      keyCount.set(key, (keyCount.get(key) ?? 0) + 1);
    }

    // Pass 2: 2회 이상 등장한 키에 그룹 ID 부여
    const keyToGroup = new Map<string, number>();
    let nextGroup = 1;
    for (const [key, cnt] of keyCount) {
      if (cnt >= 2) keyToGroup.set(key, nextGroup++);
    }

    type DbMatch = {
      kind: 'exact' | 'similar';
      reason: string;
      clientId: string;
      clientNumber: string;
      name: string;
      status: string;
      birthDate: string | null;
      phone: string | null;
    };

    function toDbMatch(c: ExistingClient, kind: 'exact' | 'similar', reason: string): DbMatch {
      return {
        kind,
        reason,
        clientId: c.id,
        clientNumber: c.clientNumber,
        name: c.name,
        status: c.status,
        birthDate: birthDateToISO(c.profile?.birthDate ?? null),
        phone: c.profile?.phone ?? null,
      };
    }

    // Pass 3: 행별 결과
    const previewRows = rows.map((row, idx) => {
      const bd = row.birthDate ?? null;
      const ph = row.phone ?? null;
      const exactKey = exactMatchKey(row.name, bd, ph);
      const matchable = hasMatchableContent(bd, ph);

      const intraGroupId = matchable ? keyToGroup.get(exactKey) : undefined;

      let dbMatch: DbMatch | undefined;
      if (matchable) {
        const exact = exactByKey.get(exactKey);
        if (exact) {
          dbMatch = toDbMatch(exact, 'exact', '이름·생년월일·연락처 모두 일치');
        }
      }
      // 완전 일치 후보가 없으면 약한 매칭 시도
      if (!dbMatch && bd) {
        const cands = nameAndBirth.get(`${row.name.trim()}|${bd}`);
        if (cands && cands.length > 0) {
          dbMatch = toDbMatch(cands[0]!, 'similar', '이름·생년월일 일치 (연락처 다름)');
        }
      }
      if (!dbMatch) {
        const normPh = normalizePhone(ph);
        if (normPh) {
          const cands = nameAndPhone.get(`${row.name.trim()}|${normPh}`);
          if (cands && cands.length > 0) {
            dbMatch = toDbMatch(cands[0]!, 'similar', '이름·연락처 일치 (생년월일 다름)');
          }
        }
      }

      return {
        index: idx,
        rowNo: idx + 1,
        name: row.name,
        birthDate: bd,
        phone: ph,
        intraDuplicateGroupId: intraGroupId,
        ...(dbMatch && { dbMatch }),
      };
    });

    // 그룹 → 행 인덱스 매핑
    const groupRowIndexes = new Map<number, number[]>();
    previewRows.forEach((p) => {
      if (p.intraDuplicateGroupId !== undefined) {
        const arr = groupRowIndexes.get(p.intraDuplicateGroupId) ?? [];
        arr.push(p.index);
        groupRowIndexes.set(p.intraDuplicateGroupId, arr);
      }
    });
    const intraGroups = Array.from(groupRowIndexes.entries()).map(([groupId, rowIndexes]) => ({
      groupId,
      rowIndexes,
    }));

    res.json({
      totalRows: rows.length,
      newCount: previewRows.filter((p) => !p.dbMatch && p.intraDuplicateGroupId === undefined).length,
      intraGroupCount: intraGroups.length,
      dbMatchCount: previewRows.filter((p) => p.dbMatch).length,
      rows: previewRows,
      intraGroups,
    });
  } catch (err) { next(err); }
});

router.post('/bulk', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { rows } = BulkCreateSchema.parse(req.body);

    // 마스터 데이터 + 기관 정책 미리 로드
    const [org, districts, incomes, disabilityTypes] = await Promise.all([
      prisma.organization.findUnique({ where: { id: r.organizationId }, select: { clientNumberPolicy: true } }),
      prisma.adminDistrict.findMany({ where: { organizationId: r.organizationId } }),
      prisma.incomeBracket.findMany({ where: { organizationId: r.organizationId } }),
      prisma.disabilityType.findMany({ where: { organizationId: r.organizationId } }),
    ]);
    const policy = org?.clientNumberPolicy ?? 'AUTO';
    const districtByName = new Map(districts.map((d) => [d.name, d.id]));
    const incomeByName = new Map(incomes.map((i) => [i.name, i.id]));
    const disabilityByName = new Map(disabilityTypes.map((t) => [t.name, t.id]));

    // 행정동 자동 조회 캐시 — 같은 주소가 여러 행에 있을 때 한 번만 Kakao 호출.
    // 인증 오류가 한 번 나면 이후 호출은 건너뛰어 시간·로그 낭비 방지.
    const orgId = r.organizationId;
    const districtCacheByAddress = new Map<string, string | null>();
    let kakaoDisabledForBulk = false;
    async function resolveDistrictFromAddress(address: string | null): Promise<string | null> {
      if (kakaoDisabledForBulk || !address) return null;
      const key = address.trim();
      if (!key) return null;
      if (districtCacheByAddress.has(key)) return districtCacheByAddress.get(key) ?? null;
      try {
        const resolved = await resolveAddressToAdminDong(key);
        if (!resolved?.adminDongName) {
          districtCacheByAddress.set(key, null);
          return null;
        }
        const name = resolved.adminDongName;
        let id = districtByName.get(name) ?? null;
        if (!id) {
          const createdDistrict = await prisma.adminDistrict.create({
            data: { organizationId: orgId, name },
            select: { id: true },
          });
          id = createdDistrict.id;
          districtByName.set(name, id);
        }
        districtCacheByAddress.set(key, id);
        return id;
      } catch (err) {
        // 키 누락·인증 실패: 일괄 전체에서 더 이상 시도 안 함
        if (err instanceof KakaoApiKeyMissingError || err instanceof KakaoApiAuthError) {
          console.warn('[bulk] Kakao 비활성 — 이후 행정동 자동 조회 건너뜀:', err.message);
          kakaoDisabledForBulk = true;
        } else {
          console.warn('[bulk] 행정동 조회 실패 (계속 진행):', (err as Error)?.message ?? err);
        }
        districtCacheByAddress.set(key, null);
        return null;
      }
    }

    const success: Array<{ row: number; id: string; clientNumber: string; name: string; action: 'create' | 'updateExisting' }> = [];
    const failed: Array<{ row: number; name: string; reason: string }> = [];
    let skippedCount = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      const rowNo = i + 1;
      const action = row.action ?? 'create';

      if (action === 'skip') {
        skippedCount++;
        continue;
      }

      try {
        // 마스터 매칭은 create/update 양쪽에서 공통.
        // adminDistrictName이 비어있고 주소가 있으면 Kakao로 자동 추론(같은 주소는 캐시).
        let adminDistrictId = row.adminDistrictName ? districtByName.get(row.adminDistrictName) ?? null : null;
        if (!adminDistrictId && row.address) {
          adminDistrictId = await resolveDistrictFromAddress(row.address);
        }
        const incomeBracketId = row.incomeBracketName ? incomeByName.get(row.incomeBracketName) ?? null : null;
        const disabilityTypeIds: string[] = [];
        for (const n of row.disabilityTypeNames ?? []) {
          const id = disabilityByName.get(n);
          if (id) disabilityTypeIds.push(id);
        }

        if (action === 'updateExisting') {
          if (!row.existingClientId) {
            failed.push({ row: rowNo, name: row.name, reason: '대상 이용자 ID가 없습니다.' });
            continue;
          }
          // 기관 격리 검증
          const target = await prisma.client.findUnique({
            where: { id: row.existingClientId },
            select: { id: true, organizationId: true, clientNumber: true, name: true },
          });
          if (!target || target.organizationId !== r.organizationId) {
            failed.push({ row: rowNo, name: row.name, reason: '대상 이용자를 찾을 수 없습니다.' });
            continue;
          }

          // 프로필 업데이트 — 엑셀에 값이 있는 필드만 덮어쓰기. 빈 값은 기존 값 유지.
          // (null/undefined/빈 문자열은 모두 "값 없음"으로 본다.)
          const profileUpdate: Record<string, unknown> = {};
          if (row.gender) profileUpdate.gender = row.gender;
          if (row.birthDate) profileUpdate.birthDate = new Date(row.birthDate);
          if (row.phone) profileUpdate.phone = row.phone;
          if (row.address) profileUpdate.address = row.address;
          if (row.note) profileUpdate.note = row.note;
          if (adminDistrictId) profileUpdate.adminDistrictId = adminDistrictId;
          if (incomeBracketId) profileUpdate.incomeBracketId = incomeBracketId;
          if (disabilityTypeIds.length > 0) profileUpdate.hasDisability = true;

          await prisma.clientProfile.upsert({
            where: { clientId: target.id },
            update: profileUpdate,
            create: { clientId: target.id, ...profileUpdate },
          });

          // 장애유형은 추가만 함 (기존 보존). 이미 있는 건 P2002로 잡아 무시.
          for (const typeId of disabilityTypeIds) {
            try {
              await prisma.clientDisability.create({
                data: { clientId: target.id, disabilityTypeId: typeId },
              });
            } catch (err: unknown) {
              if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') continue;
              throw err;
            }
          }

          success.push({ row: rowNo, id: target.id, clientNumber: target.clientNumber, name: target.name, action: 'updateExisting' });
          continue;
        }

        // action === 'create' — 정책별 이용자번호 처리
        let clientNumber: string;
        if (policy === 'MANUAL') {
          if (!row.clientNumber) {
            failed.push({ row: rowNo, name: row.name, reason: '이용자번호 누락 (정책: 수동 입력 필수)' });
            continue;
          }
          clientNumber = row.clientNumber;
        } else if (policy === 'HYBRID') {
          clientNumber = row.clientNumber ?? (await generateClientNumber(r.organizationId));
        } else {
          // AUTO / HIDDEN — 엑셀에 값이 있어도 무시하고 자동 생성
          clientNumber = await generateClientNumber(r.organizationId);
        }

        const created = await prisma.client.create({
          data: {
            organizationId: r.organizationId,
            clientNumber,
            name: row.name,
            profile: {
              create: {
                gender: row.gender ?? null,
                birthDate: row.birthDate ? new Date(row.birthDate) : null,
                phone: row.phone ?? null,
                address: row.address ?? null,
                adminDistrictId,
                incomeBracketId,
                hasDisability: disabilityTypeIds.length > 0,
                note: row.note ?? null,
              },
            },
            ...(disabilityTypeIds.length > 0 && {
              disabilities: {
                create: disabilityTypeIds.map((typeId) => ({ disabilityTypeId: typeId })),
              },
            }),
          },
        });
        success.push({ row: rowNo, id: created.id, clientNumber: created.clientNumber, name: created.name, action: 'create' });
      } catch (err: unknown) {
        const reason =
          err && typeof err === 'object' && 'code' in err && err.code === 'P2002'
            ? '이용자번호 중복'
            : err instanceof Error
              ? err.message
              : '알 수 없는 오류';
        failed.push({ row: rowNo, name: row.name, reason });
      }
    }

    res.json({ successCount: success.length, failedCount: failed.length, skippedCount, success, failed });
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
