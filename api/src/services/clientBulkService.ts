import { prisma } from '../lib/prisma.js';
import { generateClientNumber, generateClientNumbers } from '../lib/clientNumber.js';
import {
  birthDateToISO,
  parseBirthDate,
  exactMatchKey,
  nameKey,
  hasMatchableContent,
  normalizePhone,
} from '../lib/clientMatch.js';
import {
  KakaoApiAuthError,
  KakaoApiKeyMissingError,
  resolveAddressToAdminDong,
} from '../lib/kakaoAddress.js';
import { normalizeExtraValues, type ClientExtraFieldDef } from './clientShared.js';
import { assertBulkRowLimit } from '../lib/bulkLimits.js';
import { logger } from '../lib/logger.js';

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
  assertBulkRowLimit(rows.length, '이용자');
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
      const k = `${nameKey(c.name)}|${bd}`;
      (nameAndBirth.get(k) ?? nameAndBirth.set(k, []).get(k)!).push(c);
    }
    if (normPh) {
      const k = `${nameKey(c.name)}|${normPh}`;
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
      const cands = nameAndBirth.get(`${nameKey(row.name)}|${bd}`);
      if (cands && cands.length > 0) {
        dbMatch = toDbMatch(cands[0]!, 'similar', '이름·생년월일 일치 (연락처 다름)');
      }
    }
    if (!dbMatch) {
      const normPh = normalizePhone(ph);
      if (normPh) {
        const cands = nameAndPhone.get(`${nameKey(row.name)}|${normPh}`);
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
  assertBulkRowLimit(rows.length, '이용자');
  // 마스터 데이터 + 기관 정책 미리 로드
  const [org, districts, incomes] = await Promise.all([
    prisma.organization.findUnique({ where: { id: organizationId }, select: { clientNumberPolicy: true, clientExtraFieldsDef: true } }),
    prisma.adminDistrict.findMany({ where: { organizationId } }),
    prisma.incomeBracket.findMany({ where: { organizationId } }),
  ]);
  const policy = org?.clientNumberPolicy ?? 'AUTO';
  const extraDefs = (org?.clientExtraFieldsDef as ClientExtraFieldDef[] | null | undefined) ?? null;
  const districtByName = new Map(districts.map((d) => [d.name, d.id]));
  const incomeByName = new Map(incomes.map((i) => [i.name, i.id]));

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
        logger.warn({ err: err.message }, '일괄 등록 — Kakao 비활성, 이후 행정동 자동 조회 건너뜀');
        kakaoDisabledForBulk = true;
      } else {
        logger.warn({ err: (err as Error)?.message ?? err }, '일괄 등록 — 행정동 조회 실패(계속 진행)');
      }
      districtCacheByAddress.set(key, null);
      return null;
    }
  }

  // 신규 등록 행이 쓸 이용자번호를 미리 한 번에 뽑아 둔다.
  // 행마다 뽑으면 번호 중복 검사가 행 수만큼 DB를 왕복해, 200행쯤에서 요청이
  // 게이트웨이 타임아웃(60초)을 넘겨 "등록은 됐는데 결과를 못 받는" 상태가 됐다.
  const needsGeneratedNumber = (row: ClientBulkRow): boolean => {
    const action = row.action ?? 'create';
    if (action !== 'create') return false;
    if (policy === 'MANUAL') return false;
    if (policy === 'HYBRID') return !row.clientNumber;
    return true; // AUTO / HIDDEN — 엑셀 값이 있어도 자동 생성
  };
  const numberPool = await generateClientNumbers(
    organizationId,
    rows.filter((row) => !!row && needsGeneratedNumber(row)).length,
  );
  let numberCursor = 0;
  // 풀이 모자라면(계산과 실제가 어긋나는 예외적 경우) 기존 단건 생성으로 떨어진다.
  const takeClientNumber = async (): Promise<string> =>
    numberPool[numberCursor++] ?? (await generateClientNumber(organizationId));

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
      const normalizedExtra = normalizeExtraValues(row.extraValues, extraDefs);

      if (action === 'updateExisting') {
        if (!row.existingClientId) {
          failed.push({ row: rowNo, name: row.name, reason: '대상 이용자 ID가 없습니다.' });
          continue;
        }
        // 기관 격리 검증
        const target = await prisma.client.findFirst({
          where: { id: row.existingClientId, organizationId },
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
        if (row.birthDate) profileUpdate.birthDate = parseBirthDate(row.birthDate);
        if (row.phone) profileUpdate.phone = row.phone;
        if (row.address) profileUpdate.address = row.address;
        if (row.note) profileUpdate.note = row.note;
        if (adminDistrictId) profileUpdate.adminDistrictId = adminDistrictId;
        if (incomeBracketId) profileUpdate.incomeBracketId = incomeBracketId;
        if (normalizedExtra) profileUpdate.extraValues = normalizedExtra;

        await prisma.clientProfile.upsert({
          where: { clientId: target.id },
          update: profileUpdate,
          create: { clientId: target.id, ...profileUpdate },
        });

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
        clientNumber = row.clientNumber ?? (await takeClientNumber());
      } else {
        // AUTO / HIDDEN — 엑셀에 값이 있어도 무시하고 자동 생성
        clientNumber = await takeClientNumber();
      }

      const created = await prisma.client.create({
        data: {
          organizationId,
          clientNumber,
          name: row.name,
          profile: {
            create: {
              gender: row.gender ?? null,
              birthDate: parseBirthDate(row.birthDate),
              phone: row.phone ?? null,
              address: row.address ?? null,
              adminDistrictId,
              incomeBracketId,
              note: row.note ?? null,
              ...(normalizedExtra ? { extraValues: normalizedExtra } : {}),
            },
          },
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
