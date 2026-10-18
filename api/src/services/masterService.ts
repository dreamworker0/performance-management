import { prisma } from '../lib/prisma.js';

/**
 * 기관 마스터(행정동·소득구간·단체유형·부서) 도메인 서비스.
 *
 * 라우트(routes/master.ts·routes/addressLookup.ts)는 게이트·파싱·호출·응답만 하고
 * DB 접근은 여기 모인다. 2026-09-25 라우터 계층 정리에서 옮겼고 쿼리는 무변경이다.
 *
 * Prisma P2002·P2003 은 그대로 올려보내 라우트가 409 문구를 붙인다.
 */

// 4종 마스터를 같은 패턴으로 처리하기 위한 모델 키.
// IncomeBracket만 order 필드를 추가로 가진다.
export type MasterModel = 'adminDistrict' | 'incomeBracket' | 'partnerType' | 'team';

// 4종 마스터 테이블이 같은 CRUD 패턴을 가져 model 변수로 동적 dispatch한다.
// Prisma Client는 정적 키 인덱싱만 지원하므로 이 블록 안에서만 any를 허용한다.
/* eslint-disable @typescript-eslint/no-explicit-any */

export async function listMasterItems(organizationId: string, model: MasterModel, hasOrder: boolean) {
  return (prisma[model] as any).findMany({
    where: { organizationId },
    orderBy: hasOrder ? [{ order: 'asc' }, { name: 'asc' }] : { name: 'asc' },
  });
}

export async function createMasterItem(
  organizationId: string,
  model: MasterModel,
  data: Record<string, unknown>,
) {
  return (prisma[model] as any).create({
    data: { ...data, organizationId },
  });
}

/**
 * id 로 한 건을 읽어 이 기관 소속일 때만 돌려준다. 없거나 타 기관이면 null.
 * 라우트는 null 이면 404 를 준다.
 *
 * 쿼리 조건에 organizationId 를 담는다(#211 과 같은 이유). 예전에는 findUnique({ id }) 뒤
 * 메모리 비교였다. 이 호출은 prisma[model] 동적 dispatch 라 orgIsolation 정적 검사가 보지
 * 못하므로, 조건을 여기서 직접 지킨다. 메모리 비교는 2차 방어로 남긴다.
 */
export async function findOwnedMasterItem(organizationId: string, model: MasterModel, id: string) {
  const existing = await (prisma[model] as any).findFirst({ where: { id, organizationId } });
  if (!existing || existing.organizationId !== organizationId) return null;
  return existing;
}

/**
 * 호출자가 findOwnedMasterItem 으로 소속을 확인한 id 만 넘긴다. where 에도 organizationId 를
 * 담아 앞 확인과 별개로 쿼리 자체를 잠근다(orgIsolation 동적 호출 검사, 2026-10-18).
 */
export async function updateMasterItem(
  organizationId: string,
  model: MasterModel,
  id: string,
  data: Record<string, unknown>,
) {
  return (prisma[model] as any).update({
    where: { id, organizationId },
    data,
  });
}

/** updateMasterItem 과 같다 — 확인한 id 만 넘기고, where 에도 organizationId 를 담는다. */
export async function deleteMasterItem(organizationId: string, model: MasterModel, id: string) {
  await (prisma[model] as any).delete({ where: { id, organizationId } });
}

/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * 기관 마스터에서 같은 이름의 행정동을 찾는다. 없으면 null — 만들지 않는다.
 *
 * 조회(GET /address/lookup-district)가 쓴다. 예전에는 없으면 자동으로 만들어, 조회 권한만 있는
 * 모든 역할이 마스터에 행을 늘릴 수 있었다(2026-10-17 권한 감사 #9). 새 행정동은 이용자
 * 프로필 저장(clientProfileService 의 adminDistrictName)이 쓰기 권한 아래에서 만든다.
 */
export async function findAdminDistrictByName(organizationId: string, name: string) {
  return prisma.adminDistrict.findFirst({
    where: { organizationId, name },
    select: { id: true, name: true },
  });
}
