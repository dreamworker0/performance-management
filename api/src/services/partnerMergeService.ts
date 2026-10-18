/**
 * 중복 단체 병합.
 *
 * 2026-10-10 현장 요청 — 단체 하나에 유형이 하나뿐이라 "미누플레르"가 상가로 한 번,
 * 유관기관으로 한 번 따로 등록돼 있었다. 유형을 여러 개 붙일 수 있게 되면서 **앞으로**
 * 나뉘는 것은 막지만, 이미 나뉜 것은 합쳐야 한 줄이 된다.
 *
 * 이름이 같다고 저절로 합치지 않는다 — 유형에 동네가 들어 있어("상가(공항동)"·
 * "상가(방화2동)") 같은 이름의 다른 가게일 수 있다. 관리자가 골라서 합친다(사용자 확정).
 *
 * ── 되돌리기 어려운 작업이다. 그래서 이렇게 만든다 (clientMergeService 와 같은 원칙) ──
 * 1. **미리보기와 실행이 같은 계산을 쓴다.** planPartnerMerge() 하나를 양쪽이 부른다.
 * 2. **겹치는 실적은 지우지 않고 삭제 처리(deletedAt)한다.** 남길 쪽에 같은 (사업·날짜·회차)
 *    단체 실적이 이미 있으면 옮길 수 없다(perf_partner_unique). 이용자 병합은 실제로 지웠지만,
 *    단체 실적은 인원수가 달랐을 수 있어 흔적을 남긴다.
 * 3. **흡수된 단체는 지운다.** 실적이 0건이 되고, 이용자와 달리 종결 상태가 없다. 어느 단체가
 *    어디로 갔는지는 감사 로그(PARTNER_MERGE)에 이름과 id로 남는다.
 * 4. **한 트랜잭션이다.** 중간에 실패하면 아무것도 옮겨지지 않는다.
 */
import { prisma } from '../lib/prisma.js';

/** 트랜잭션 클라이언트 타입 — clientMergeService 와 같은 이유로 확장 클라이언트에서 끌어 쓴다. */
type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export interface PartnerMergePlan {
  keepId: string;
  mergeId: string;
  keepName: string;
  mergeName: string;
  /** 남길 쪽으로 옮겨지는 (살아 있는) 실적 수. 이미 삭제된 실적도 함께 옮기지만 세지 않는다. */
  performanceRecordsMoved: number;
  /** 남길 쪽에 같은 사업·날짜·회차가 있어 삭제 처리되는 실적 수. */
  performanceRecordsDropped: number;
  /** 남길 쪽에 새로 붙는 유형. */
  typesAdded: { id: string; name: string }[];
  /** 남길 쪽의 빈 칸을 흡수 쪽 값으로 채우는 항목('contactName' | 'phone'). */
  fieldsFilled: string[];
}

function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const keyOf = (r: { categoryId: string; date: Date; session: number }) =>
  `${r.categoryId}#${dateKey(r.date)}#${r.session}`;

/** 무엇이 어떻게 되는지 계산한다. **아무것도 바꾸지 않는다.** 실행도 이 결과대로 움직인다. */
async function computePlan(organizationId: string, keepId: string, mergeId: string, tx: Db) {
  if (keepId === mergeId) {
    throw { status: 400, message: '같은 단체끼리는 합칠 수 없습니다.' };
  }

  // 절대 규칙 1 — 둘 다 같은 기관 소속인지 확인한다.
  const partners = await tx.partnerOrganization.findMany({
    where: { organizationId, id: { in: [keepId, mergeId] } },
    include: { types: { select: { partnerType: { select: { id: true, name: true } } } } },
  });
  const keep = partners.find((p) => p.id === keepId);
  const merge = partners.find((p) => p.id === mergeId);
  if (!keep || !merge) {
    throw { status: 404, message: '단체를 찾을 수 없습니다.' };
  }

  // ── 실적: 살아 있는 단체 실적끼리 (사업·날짜·회차)가 겹치는지 본다 ──
  // 읽기 확장이 삭제된 실적을 빼 준다. 삭제된 것은 UNIQUE 대상이 아니라 그냥 옮긴다.
  const keepKeys = new Set(
    (await tx.performanceRecord.findMany({
      where: { organizationId, partnerId: keepId },
      select: { categoryId: true, date: true, session: true },
    })).map(keyOf),
  );
  const mergeRecords = await tx.performanceRecord.findMany({
    where: { organizationId, partnerId: mergeId },
    select: { id: true, categoryId: true, date: true, session: true },
  });
  const dropIds = mergeRecords.filter((r) => keepKeys.has(keyOf(r))).map((r) => r.id);

  const keepTypeIds = new Set(keep.types.map((t) => t.partnerType.id));
  const typesAdded = merge.types
    .map((t) => t.partnerType)
    .filter((t) => !keepTypeIds.has(t.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));

  const fieldsFilled: string[] = [];
  if (!keep.contactName && merge.contactName) fieldsFilled.push('contactName');
  if (!keep.phone && merge.phone) fieldsFilled.push('phone');

  const plan: PartnerMergePlan = {
    keepId,
    mergeId,
    keepName: keep.name,
    mergeName: merge.name,
    performanceRecordsMoved: mergeRecords.length - dropIds.length,
    performanceRecordsDropped: dropIds.length,
    typesAdded,
    fieldsFilled,
  };
  return { plan, keep, merge, dropIds };
}

/** 미리보기. 화면이 확인창에 보여줄 숫자다. */
export async function planPartnerMerge(
  organizationId: string,
  keepId: string,
  mergeId: string,
): Promise<PartnerMergePlan> {
  const { plan } = await computePlan(organizationId, keepId, mergeId, prisma as unknown as Db);
  return plan;
}

/** 실제로 합친다. 반환값은 미리보기와 같은 모양이다. */
export async function mergePartners(
  organizationId: string,
  keepId: string,
  mergeId: string,
): Promise<PartnerMergePlan> {
  return prisma.$transaction(async (tx) => {
    // 트랜잭션 안에서 다시 계산한다 — 미리보기 뒤에 데이터가 바뀌었을 수 있다.
    const { plan, keep, merge, dropIds } = await computePlan(organizationId, keepId, mergeId, tx);

    // 1) 겹치는 실적을 먼저 삭제 처리한다 — 그래야 옮길 때 perf_partner_unique 에 걸리지 않는다.
    if (dropIds.length > 0) {
      await tx.performanceRecord.updateMany({
        where: { organizationId, id: { in: dropIds } },
        data: { deletedAt: new Date() },
      });
    }

    // 2) 실적을 전부 옮긴다(이미 삭제된 것 포함 — 남겨 두면 FK 때문에 흡수 쪽 단체를 지울 수 없다).
    //    updateMany 는 읽기 확장 대상이 아니라 deletedAt 과 무관하게 모두 바뀐다.
    await tx.performanceRecord.updateMany({
      where: { organizationId, partnerId: mergeId },
      data: { partnerId: keepId },
    });

    // 3) 유형을 합친다.
    if (plan.typesAdded.length > 0) {
      await tx.partnerOrganizationType.createMany({
        data: plan.typesAdded.map((t) => ({ organizationId, partnerId: keepId, partnerTypeId: t.id })),
        skipDuplicates: true,
      });
    }

    // 4) 남길 쪽의 빈 칸만 채운다. 둘 중 하나라도 활성이면 활성으로 둔다.
    await tx.partnerOrganization.update({
      where: { id: keepId, organizationId },
      data: {
        ...(plan.fieldsFilled.includes('contactName') ? { contactName: merge.contactName } : {}),
        ...(plan.fieldsFilled.includes('phone') ? { phone: merge.phone } : {}),
        ...(merge.isActive && !keep.isActive ? { isActive: true } : {}),
      },
    });

    // 5) 흡수된 단체를 지운다. 연결(유형)은 CASCADE 로 함께 지워진다.
    await tx.partnerOrganization.deleteMany({ where: { organizationId, id: mergeId } });

    return plan;
  });
}
