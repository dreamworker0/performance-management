/**
 * 급식 운영일지 — 영양사가 급식 사업의 하루 운영(메뉴·사진·인력·건의사항)을 남긴다.
 *
 * 정본: PG meal_service_logs (2026-10-15, Firestore 종결 A1 —
 * docs/plans/2026-09-12-firestore-exit-plan.md §2-1). 사진은 Storage mealServicePhotos/{기관}/ 에
 * 클라이언트가 올리고 여기에는 URL 만 둔다.
 *
 * Firestore 시절과 달라진 점 — 클라이언트가 채우던 값을 서버가 정한다.
 *   - 작성자(createdById·createdByName)는 토큰과 직원 정보로
 *   - 사업명(categoryName)은 사업 정보로. 같은 기관의 급식 사업인지도 여기서 본다
 *   - 사진 URL 은 그 기관의 Storage 경로만 받는다
 * 목록은 본인 일지만 돌려준다 — 화면이 원래 본인 것만 보여줬다(예전 rules 는 기관 전체 읽기).
 */
import { prisma } from '../lib/prisma.js';
import type { Role } from '../middleware/auth.js';

/** 목록 상한. 한 사람이 매일 써도 1년 반이다. */
const LIST_LIMIT = 500;
/** 화면은 1장을 올린다. 여유를 두되 무한히 받지는 않는다. */
const MAX_PHOTOS = 5;

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

export interface MealServiceLogContent {
  menu?: string;
  photoUrls?: string[];
  personnel?: string;
  issues?: string;
  unreceivedReason?: string;
  notes?: string;
}

export interface MealServiceLogCreateInput extends MealServiceLogContent {
  categoryId: string;
  /** YYYY-MM-DD */
  date: string;
}

export interface MealServiceLogActor {
  uid: string;
  role: Role;
}

/**
 * Storage 다운로드 URL 이 그 기관의 급식 사진 경로인지 본다.
 * 예: https://firebasestorage.googleapis.com/v0/b/<버킷>/o/mealServicePhotos%2F<기관>%2F<파일>?alt=media&token=…
 */
export function isAllowedPhotoUrl(organizationId: string, raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.host !== 'firebasestorage.googleapis.com') return false;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  return /^\/v0\/b\/[^/]+\/o\//.test(path) && path.includes(`/o/mealServicePhotos/${organizationId}/`);
}

function assertPhotoUrls(organizationId: string, photoUrls: string[] | undefined): void {
  if (!photoUrls) return;
  if (photoUrls.length > MAX_PHOTOS) throw httpError(400, `사진은 ${MAX_PHOTOS}장까지 올릴 수 있습니다.`);
  if (!photoUrls.every((u) => isAllowedPhotoUrl(organizationId, u))) {
    throw httpError(400, '사진 주소가 올바르지 않습니다.');
  }
}

function canManage(actor: MealServiceLogActor, createdById: string): boolean {
  return actor.uid === createdById || actor.role === 'admin' || actor.role === 'superAdmin';
}

/** 본인 일지 — 최신 날짜순 */
export async function listMyMealServiceLogs(organizationId: string, uid: string) {
  return prisma.mealServiceLog.findMany({
    where: { organizationId, createdById: uid },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    take: LIST_LIMIT,
  });
}

/** 같은 사업·날짜에 본인이 이미 쓴 일지(화면의 중복 확인) */
export async function findMyExistingLog(organizationId: string, uid: string, categoryId: string, date: string) {
  return prisma.mealServiceLog.findFirst({
    where: { organizationId, categoryId, date, createdById: uid },
  });
}

export async function createMealServiceLog(
  organizationId: string,
  actor: MealServiceLogActor,
  input: MealServiceLogCreateInput,
) {
  const category = await prisma.category.findFirst({
    where: { id: input.categoryId, organizationId, isMealService: true, isLeaf: true },
    select: { name: true },
  });
  if (!category) throw httpError(400, '급식 사업을 찾을 수 없습니다.');
  assertPhotoUrls(organizationId, input.photoUrls);
  const author = await prisma.user.findFirst({
    where: { id: actor.uid, organizationId },
    select: { name: true },
  });
  if (!author) throw httpError(403, '기관 소속 직원만 일지를 쓸 수 있습니다.');

  try {
    return await prisma.mealServiceLog.create({
      data: {
        organizationId,
        categoryId: input.categoryId,
        categoryName: category.name.slice(0, 200),
        date: input.date,
        menu: input.menu ?? '',
        photoUrls: input.photoUrls ?? [],
        personnel: input.personnel ?? '',
        issues: input.issues ?? '',
        unreceivedReason: input.unreceivedReason ?? '',
        notes: input.notes ?? '',
        createdById: actor.uid,
        createdByName: author.name.slice(0, 50),
      },
    });
  } catch (err) {
    if ((err as { code?: string })?.code === 'P2002') {
      throw httpError(409, '같은 날짜·사업으로 작성한 일지가 이미 있습니다.');
    }
    throw err;
  }
}

async function loadForChange(organizationId: string, actor: MealServiceLogActor, id: string) {
  const existing = await prisma.mealServiceLog.findFirst({
    where: { id, organizationId },
    select: { id: true, createdById: true },
  });
  if (!existing) throw httpError(404, '일지를 찾을 수 없습니다.');
  if (!canManage(actor, existing.createdById)) {
    throw httpError(403, '본인이 쓴 일지만 고치거나 지울 수 있습니다.');
  }
}

/** 내용만 고친다 — 사업·날짜·작성자는 바꾸지 않는다(Firestore 시절과 같다) */
export async function updateMealServiceLog(
  organizationId: string,
  actor: MealServiceLogActor,
  id: string,
  patch: MealServiceLogContent,
) {
  await loadForChange(organizationId, actor, id);
  assertPhotoUrls(organizationId, patch.photoUrls);
  return prisma.mealServiceLog.update({
    where: { id, organizationId },
    data: patch,
  });
}

export async function deleteMealServiceLog(organizationId: string, actor: MealServiceLogActor, id: string) {
  await loadForChange(organizationId, actor, id);
  await prisma.mealServiceLog.delete({ where: { id, organizationId } });
}
