import { prisma } from '../lib/prisma.js';
import type { Role } from '../middleware/auth.js';
import { isClientInTeamScope } from './clientScope.js';
import { assertStatsScope, MAX_STATS_RECORDS } from '../lib/statsGuard.js';

/** 인구통계 한 번이 집계할 수 있는 최대 이용자 수. 복지관 규모를 크게 웃도는 선. */
const MAX_DEMOGRAPHICS_CLIENTS = 50_000;
import {
  ageBandLabel,
  loadAnalyzeFields,
  initExtraMaps,
  accumulateExtra,
  buildExtraResponse,
  AGE_BAND_ORDER,
} from './statisticsHelpers.js';

export async function getStatisticsByClient(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  clientId: string,
  from: Date,
  to: Date,
) {
  // 역할 스코프: instructor·teamLeader는 담당(팀) 사업에 연결된 이용자만 조회 가능.
  // 이용자 상세는 연락처·주소를 복호화하므로, PII를 읽기 전에 권한을 먼저 검증한다.
  // admin 이상은 isClientInTeamScope가 true를 반환해 전체 허용.
  if (!(await isClientInTeamScope(organizationId, role, uid, teamId, clientId))) {
    throw Object.assign(new Error('담당 이용자가 아닙니다.'), { status: 403 });
  }

  const client = await prisma.client.findFirst({
    where: { id: clientId, organizationId },
    select: {
      id: true,
      clientNumber: true,
      name: true,
      status: true,
      profile: {
        select: {
          gender: true,
          birthDate: true,
          phone: true,
          address: true,
          adminDistrict: { select: { id: true, name: true } },
          incomeBracket: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!client) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }

  // 다른 통계 경로에는 다 있는 규모 가드가 여기만 빠져 있었다. timeline은 행마다
  // 항목을 하나씩 만들므로 기간을 넓게 잡으면 그대로 메모리에 쌓인다.
  const recordsWhere = {
    organizationId,
    clientId: client.id,
    recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
    date: { gte: from, lte: to },
  };
  await assertStatsScope(recordsWhere);

  const records = await prisma.performanceRecord.findMany({
    where: recordsWhere as never,
    select: {
      date: true,
      session: true,
      categoryId: true,
      // 실적 입력 때 적은 메모. 그 날 무엇을 했는지가 여기 있어 화면·인쇄물에 함께 보여준다.
      note: true,
      category: { select: { id: true, name: true, path: true } },
    },
    orderBy: [{ date: 'asc' }, { session: 'asc' }],
    take: MAX_STATS_RECORDS,
  });

  const byCategoryMap = new Map<string, { categoryId: string; name: string; path: string; sessions: number }>();
  for (const rec of records) {
    const cat = rec.category;
    if (!cat) continue;
    const existing = byCategoryMap.get(rec.categoryId);
    if (existing) existing.sessions += 1;
    else byCategoryMap.set(rec.categoryId, { categoryId: cat.id, name: cat.name, path: cat.path, sessions: 1 });
  }
  const byCategory = Array.from(byCategoryMap.values()).sort((a, b) => b.sessions - a.sessions);

  const timeline = records.map((rec) => ({
    date: rec.date.toISOString().slice(0, 10),
    session: rec.session,
    categoryId: rec.categoryId,
    categoryName: rec.category?.name ?? '',
    categoryPath: rec.category?.path ?? '',
    note: rec.note,
  }));

  return {
    client: {
      id: client.id,
      clientNumber: client.clientNumber,
      name: client.name,
      status: client.status,
      profile: client.profile
        ? {
            gender: client.profile.gender,
            birthDate: client.profile.birthDate ? client.profile.birthDate.toISOString().slice(0, 10) : null,
            phone: client.profile.phone,
            address: client.profile.address,
            adminDistrict: client.profile.adminDistrict,
            incomeBracket: client.profile.incomeBracket,
          }
        : null,
    },
    byCategory,
    timeline,
  };
}

export async function getMembersDemographics(organizationId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { clientExtraFieldsDef: true },
  });
  const analyzeFields = loadAnalyzeFields(org?.clientExtraFieldsDef);

  // 기관 전체 이용자 + relation 2개를 상한 없이 로드하던 자리다. 인구통계는 잘리면
  // 숫자 자체가 틀리므로, 상한보다 1건 더 받아 초과를 감지하면 거절한다.
  const clients = await prisma.client.findMany({
    where: { organizationId },
    select: {
      id: true,
      profile: {
        select: {
          gender: true,
          birthDate: true,
          incomeBracket: { select: { name: true } },
          adminDistrict: { select: { name: true } },
          extraValues: analyzeFields.length > 0,
        },
      },
    },
    take: MAX_DEMOGRAPHICS_CLIENTS + 1,
  });

  if (clients.length > MAX_DEMOGRAPHICS_CLIENTS) {
    throw Object.assign(
      new Error(
        `등록 이용자가 ${MAX_DEMOGRAPHICS_CLIENTS.toLocaleString('ko-KR')}명을 넘어 ` +
          `한 번에 집계할 수 없습니다. 관리자에게 문의해주세요.`,
      ),
      { status: 400 },
    );
  }

  const refDate = new Date();

  type GBucket = { male: number; female: number; unknown: number };
  const mkG = (): GBucket => ({ male: 0, female: 0, unknown: 0 });

  const gender = { male: 0, female: 0, unknown: 0 };
  const ageMap = new Map<string, GBucket>();
  AGE_BAND_ORDER.forEach((b) => ageMap.set(b, mkG()));
  const incomeMap = new Map<string, GBucket>();
  const districtMap = new Map<string, number>();
  const extraMaps = initExtraMaps(analyzeFields);

  for (const c of clients) {
    const g = c.profile?.gender ?? null;
    const gKey: keyof GBucket = g === 'male' ? 'male' : g === 'female' ? 'female' : 'unknown';
    gender[gKey] += 1;

    const band = ageBandLabel(c.profile?.birthDate ?? null, refDate);
    ageMap.get(band)![gKey] += 1;

    const incomeName = c.profile?.incomeBracket?.name ?? '미지정';
    const incB = incomeMap.get(incomeName) ?? mkG();
    incB[gKey] += 1;
    incomeMap.set(incomeName, incB);

    const districtName = c.profile?.adminDistrict?.name ?? '미지정';
    districtMap.set(districtName, (districtMap.get(districtName) ?? 0) + 1);

    if (analyzeFields.length > 0) {
      accumulateExtra(analyzeFields, extraMaps, c.profile?.extraValues, gKey);
    }
  }

  const age = AGE_BAND_ORDER
    .map((band) => {
      const b = ageMap.get(band)!;
      return { band, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown };
    })
    .filter((b) => b.total > 0);

  const income = Array.from(incomeMap.entries())
    .map(([name, b]) => ({ name, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown }))
    .filter((b) => b.total > 0)
    .sort((a, b) => b.total - a.total);

  const district = Array.from(districtMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  return {
    total: clients.length,
    gender,
    age,
    income,
    district,
    extra: buildExtraResponse(analyzeFields, extraMaps),
  };
}
