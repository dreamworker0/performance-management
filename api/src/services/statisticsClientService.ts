import { prisma } from '../lib/prisma.js';
import type { Role } from '../middleware/auth.js';
import { isClientInTeamScope } from './clientScope.js';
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

  const records = await prisma.performanceRecord.findMany({
    where: {
      organizationId,
      clientId: client.id,
      recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
      date: { gte: from, lte: to },
    },
    select: {
      date: true,
      session: true,
      categoryId: true,
      category: { select: { id: true, name: true, path: true } },
    },
    orderBy: [{ date: 'asc' }, { session: 'asc' }],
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
  });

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
