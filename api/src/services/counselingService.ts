import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { DateParam } from '../lib/dateParam.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

/**
 * 상담(CounselingRecord) 도메인 서비스.
 *
 * 라우트(routes/counseling.ts)는 게이트·파싱·호출·응답만 하고 DB 접근은 여기 모인다.
 * 3차 라운드 W4에서 옮겼고 쿼리는 무변경이다.
 *
 * 403·404는 { status, message } 로 throw한다 — errorHandler 의 4xx 분기가 옮기기 전
 * res.status(...).json({ error }) 과 같은 응답을 만든다.
 *
 * organizationId 는 모든 쿼리의 첫 조건이다(절대 규칙 1).
 */

// 한 번에 내려줄 수 있는 최대 건수. 상한이 없어 기관 전체 상담이 통째로 나갔다.
export const COUNSELING_LIMIT_MAX = 1000;

export const CounselingTypeEnum = z.enum(['INDIVIDUAL', 'FAMILY', 'GROUP', 'CRISIS']);
export const CounselingMethodEnum = z.enum(['FACE_TO_FACE', 'PHONE', 'ONLINE', 'VISIT']);

export const RecordSchema = z.object({
  date: DateParam,
  type: CounselingTypeEnum,
  method: CounselingMethodEnum,
  clientId: z.string().nullable().optional(), // M3: Client FK. 외부인은 null
  durationMinutes: z.number().int().min(1).max(480).optional(),
  content: z.string().max(1000).optional(),
  followUpRequired: z.boolean().optional().default(false),
});

// clientId가 현재 기관 소속 이용자인지 검증한다. (교차 기관 참조 차단)
async function isClientInOrg(clientId: string, orgId: string): Promise<boolean> {
  const client = await prisma.client.findFirst({
    where: { id: clientId, organizationId: orgId },
  });
  return !!client && client.organizationId === orgId;
}

/**
 * 상담 열람·수정 범위(2026-10-17 권한 감사 결정 #14). 상담 내용은 암호화되지 않은 민감정보다.
 *   - admin·superAdmin: 기관 전체
 *   - teamLeader: 본인 + 자기 팀원이 쓴 것(팀이 없으면 본인 것만)
 *   - 그 밖의 역할: 본인 것만 — 기본 거부. 예전에는 employee·instructor 만 나열해 좁혀서,
 *     실적 권한을 받은 영양사는 기관 전체가 열렸고 팀장은 다른 팀 상담까지 고치고 지웠다.
 * 작성자 팀은 지금 소속 기준이다(팀을 옮기면 새 팀장이 본다).
 */
function counselingVisibility(
  role: AuthenticatedRequest['role'],
  uid: string,
  teamId: string | null,
): Record<string, unknown> {
  if (role === 'admin' || role === 'superAdmin') return {};
  if (role === 'teamLeader' && teamId) return { OR: [{ userId: uid }, { user: { teamId } }] };
  return { userId: uid };
}

function canManageCounseling(
  record: { userId: string; user?: { teamId: string | null } | null },
  r: AuthenticatedRequest,
): boolean {
  if (r.role === 'admin' || r.role === 'superAdmin') return true;
  if (record.userId === r.uid) return true;
  return r.role === 'teamLeader' && !!r.teamId && record.user?.teamId === r.teamId;
}

export async function listCounseling(
  orgId: string,
  role: AuthenticatedRequest['role'],
  uid: string,
  teamId: string | null,
  q: {
    from?: string;
    to?: string;
    type?: string;
    method?: string;
    clientId?: string;
    limit?: number;
    offset?: number;
  },
) {
  return prisma.counselingRecord.findMany({
    where: {
      organizationId: orgId,
      ...counselingVisibility(role, uid, teamId),
      ...(q.type && { type: q.type as never }),
      ...(q.method && { method: q.method as never }),
      ...(q.clientId && { clientId: q.clientId }),
      ...(q.from && q.to && { date: { gte: new Date(q.from), lte: new Date(q.to) } }),
    },
    include: {
      user: { select: { id: true, name: true } },
      client: { select: { id: true, clientNumber: true, name: true } },
    },
    orderBy: { date: 'desc' },
    take: Math.min(q.limit ?? COUNSELING_LIMIT_MAX, COUNSELING_LIMIT_MAX),
    skip: q.offset ?? 0,
  });
}

export async function createCounseling(
  orgId: string,
  uid: string,
  data: z.infer<typeof RecordSchema>,
) {
  // clientId가 있으면 같은 기관 소속인지 검증
  if (data.clientId && !(await isClientInOrg(data.clientId, orgId))) {
    throw { status: 404, message: '이용자를 찾을 수 없습니다.' };
  }

  return prisma.counselingRecord.create({
    data: {
      ...data,
      date: new Date(data.date),
      organizationId: orgId,
      userId: uid,
    },
  });
}

/**
 * 대상 상담을 찾고 수정·삭제 권한을 확인한다.
 * 옮기기 전 PATCH·DELETE 가 똑같이 하던 두 단계를 그대로 묶었다.
 */
async function findEditable(
  orgId: string,
  id: string,
  r: AuthenticatedRequest,
  forbiddenMessage: string,
) {
  const existing = await prisma.counselingRecord.findFirst({
    where: { id, organizationId: orgId },
    // 팀장 판정에 작성자의 지금 팀이 필요하다
    include: { user: { select: { teamId: true } } },
  });
  if (!existing || existing.organizationId !== orgId) {
    throw { status: 404, message: '실적을 찾을 수 없습니다.' };
  }
  if (!canManageCounseling(existing, r)) {
    throw { status: 403, message: forbiddenMessage };
  }
  return existing;
}

/**
 * rawBody 를 받아 여기서 파싱하는 이유: 옮기기 전 PATCH 는 404·403 확인을 **먼저** 하고
 * 본문을 나중에 파싱했다. 라우트에서 먼저 파싱하면 "없는 id + 잘못된 본문" 요청의 응답이
 * 404에서 400으로 바뀐다. 상태 코드를 바꾸지 않는 것이 조건이라 원래 순서를 지킨다.
 */
export async function updateCounseling(
  orgId: string,
  id: string,
  r: AuthenticatedRequest,
  rawBody: unknown,
) {
  await findEditable(orgId, id, r, '본인이 작성한 실적만 수정할 수 있습니다.');

  const data = RecordSchema.partial().parse(rawBody);

  // 수정으로 clientId를 바꾸는 경우에도 같은 기관 소속인지 검증 (교차 기관 연결 차단)
  if (data.clientId && !(await isClientInOrg(data.clientId, orgId))) {
    throw { status: 404, message: '이용자를 찾을 수 없습니다.' };
  }

  return prisma.counselingRecord.update({
    where: { id, organizationId: orgId },
    data: { ...data, ...(data.date && { date: new Date(data.date) }) },
  });
}

export async function deleteCounseling(orgId: string, id: string, r: AuthenticatedRequest) {
  await findEditable(orgId, id, r, '본인이 작성한 실적만 삭제할 수 있습니다.');
  await prisma.counselingRecord.delete({ where: { id, organizationId: orgId } });
}
