import { prisma } from '../lib/prisma.js';
import { generateClientNumber } from '../lib/clientNumber.js';
import {
  birthDateToISO,
  exactMatchKey,
  hasMatchableContent,
  normalizePhone,
} from '../lib/clientMatch.js';
import {
  KakaoApiAuthError,
  KakaoApiKeyMissingError,
  resolveAddressToAdminDong,
} from '../lib/kakaoAddress.js';

// 기관 커스텀 필드 정의 1개의 런타임 표현 (Organization.clientExtraFieldsDef)
export type ClientExtraFieldDef = {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select' | 'textarea';
  options?: string[];
  required?: boolean;
};

// 입력값(extraValues)을 정의에 맞춰 정규화. 정의에 없는 key는 제거, 타입 불일치는 무시.
// 빈 문자열·null은 키 자체를 빼서 "값 없음"으로 저장 (조회 시 '-' 표시).
// 단건 등록(routes/clients.ts)과 일괄 등록(bulkUpsertClients)이 공유한다.
export function normalizeExtraValues(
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

// 일괄 등록 1행의 런타임 표현 (라우트의 Zod 스키마 출력과 구조 호환)
export interface ClientBulkRow {
  name: string;
  // "현재 데이터 포함" 다운로드의 고유번호 열에서 온 식별자. 있으면 이 이용자로 우선 매칭.
  clientId?: string;
  clientNumber?: string;
  gender?: 'male' | 'female' | 'other' | null;
  birthDate?: string | null;
  phone?: string | null;
  address?: string | null;
  adminDistrictName?: string | null;
  incomeBracketName?: string | null;
  disabilityTypeNames?: string[];
  note?: string | null;
  // 기관 커스텀 필드 값. 정의와 대조해 정규화 후 저장.
  extraValues?: Record<string, string | number | null> | null;
  // 행 단위 액션 — 미리보기 결과로 직원이 선택. 미지정 시 'create'.
  action?: 'create' | 'skip' | 'updateExisting';
  existingClientId?: string;
}

// 미리보기 행 — action/existingClientId 없이도 충분.
export type ClientPreviewRow = Omit<ClientBulkRow, 'action' | 'existingClientId'>;

export interface BulkPreviewResult {
  totalRows: number;
  newCount: number;
  intraGroupCount: number;
  dbMatchCount: number;
  rows: Array<{
    index: number;
    rowNo: number;
    name: string;
    birthDate: string | null;
    phone: string | null;
    intraDuplicateGroupId?: number;
    dbMatch?: {
      kind: 'id' | 'exact' | 'similar';
      reason: string;
      clientId: string;
      clientNumber: string;
      name: string;
      status: string;
      birthDate: string | null;
      phone: string | null;
    };
  }>;
  intraGroups: Array<{ groupId: number; rowIndexes: number[] }>;
}

export interface BulkUpsertResult {
  successCount: number;
  failedCount: number;
  skippedCount: number;
  success: Array<{ row: number; id: string; clientNumber: string; name: string; action: 'create' | 'updateExisting' }>;
  failed: Array<{ row: number; name: string; reason: string }>;
}

/**
 * 일괄 등록 미리보기 — 엑셀 내부 중복과 기존 DB와의 중복을 탐지해 반환한다.
 * 직원이 결과를 보고 행마다 액션을 결정한 뒤 bulkUpsertClients를 호출한다.
 */
export async function previewBulkClients(
  organizationId: string,
  rows: ClientPreviewRow[],
): Promise<BulkPreviewResult> {
  // 기관 내 모든 이용자(활성/종결 모두 — 종결자에게 다시 등록되는 사례도 차단) 로드.
  const existing = await prisma.client.findMany({
    where: { organizationId },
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
  const byId = new Map<string, ExistingClient>(existing.map((c) => [c.id, c]));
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

  type DbMatch = NonNullable<BulkPreviewResult['rows'][number]['dbMatch']>;

  function toDbMatch(c: ExistingClient, kind: 'id' | 'exact' | 'similar', reason: string): DbMatch {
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
    // 고유번호(client.id)가 있으면 최우선 — 이름·생년월일·연락처가 바뀌어도 정확히 식별.
    if (row.clientId) {
      const byIdMatch = byId.get(row.clientId);
      if (byIdMatch) {
        dbMatch = toDbMatch(byIdMatch, 'id', '고유번호로 식별됨 (다운로드한 이용자)');
      }
    }
    if (!dbMatch && matchable) {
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

  return {
    totalRows: rows.length,
    newCount: previewRows.filter((p) => !p.dbMatch && p.intraDuplicateGroupId === undefined).length,
    intraGroupCount: intraGroups.length,
    dbMatchCount: previewRows.filter((p) => p.dbMatch).length,
    rows: previewRows,
    intraGroups,
  };
}

/**
 * 일괄 등록 — 행 단위 액션(create/skip/updateExisting)에 따라 이용자를 생성·갱신한다.
 * 주소 → 행정동 자동 추론은 같은 주소를 캐시하고, Kakao 인증 오류가 한 번 나면 이후 건너뛴다.
 */
export async function bulkUpsertClients(
  organizationId: string,
  rows: ClientBulkRow[],
): Promise<BulkUpsertResult> {
  // 마스터 데이터 + 기관 정책 미리 로드
  const [org, districts, incomes, disabilityTypes] = await Promise.all([
    prisma.organization.findUnique({ where: { id: organizationId }, select: { clientNumberPolicy: true, clientExtraFieldsDef: true } }),
    prisma.adminDistrict.findMany({ where: { organizationId } }),
    prisma.incomeBracket.findMany({ where: { organizationId } }),
    prisma.disabilityType.findMany({ where: { organizationId } }),
  ]);
  const policy = org?.clientNumberPolicy ?? 'AUTO';
  const extraDefs = (org?.clientExtraFieldsDef as ClientExtraFieldDef[] | null | undefined) ?? null;
  const districtByName = new Map(districts.map((d) => [d.name, d.id]));
  const incomeByName = new Map(incomes.map((i) => [i.name, i.id]));
  const disabilityByName = new Map(disabilityTypes.map((t) => [t.name, t.id]));

  // 행정동 자동 조회 캐시 — 같은 주소가 여러 행에 있을 때 한 번만 Kakao 호출.
  // 인증 오류가 한 번 나면 이후 호출은 건너뛰어 시간·로그 낭비 방지.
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
          data: { organizationId, name },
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

  const success: BulkUpsertResult['success'] = [];
  const failed: BulkUpsertResult['failed'] = [];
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
      const normalizedExtra = normalizeExtraValues(row.extraValues, extraDefs);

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
        if (!target || target.organizationId !== organizationId) {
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
        if (normalizedExtra) profileUpdate.extraValues = normalizedExtra;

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
        clientNumber = row.clientNumber ?? (await generateClientNumber(organizationId));
      } else {
        // AUTO / HIDDEN — 엑셀에 값이 있어도 무시하고 자동 생성
        clientNumber = await generateClientNumber(organizationId);
      }

      const created = await prisma.client.create({
        data: {
          organizationId,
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
              ...(normalizedExtra ? { extraValues: normalizedExtra } : {}),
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

  return { successCount: success.length, failedCount: failed.length, skippedCount, success, failed };
}
