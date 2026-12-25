/**
 * 핵심 API 응답의 런타임 스키마.
 *
 * client.ts는 `res.json() as Promise<T>`로 타입을 단정할 뿐이라, 서버 응답
 * 형태가 바뀌면 화면 깊은 곳에서 undefined 접근으로 터진다. 원인이 API 계약
 * 변화라는 사실은 드러나지 않는다(2026-09-03 전수 감사).
 *
 * 설계 방침
 * - **모르는 키는 통과시킨다.** zod 객체는 기본적으로 추가 키를 문제 삼지 않는다.
 *   서버가 필드를 더하는 것(additive)은 정상적인 변화이고, 그때마다 경보가
 *   울리면 아무도 보지 않게 된다. 잡으려는 것은 "없어졌거나 타입이 바뀐 필드"다.
 * - **화면이 실제로 읽는 필드만 적는다.** 전수 미러링은 유지 비용만 크다.
 * - 검증 결과는 apiFetch가 보고에만 쓰고, 데이터는 원본을 그대로 흘려보낸다.
 *   그래서 zod가 추가 키를 벗겨내도 화면에는 영향이 없다.
 */
import { z } from 'zod';

const Gender = z.enum(['male', 'female', 'other']);
const ClientStatus = z.enum(['active', 'closed']);
const MasterRef = z.object({ id: z.string(), name: z.string() });

// ── GET /clients ────────────────────────────────────────────────
export const ClientListItemSchema = z.object({
  id: z.string(),
  clientNumber: z.string(),
  name: z.string(),
  status: ClientStatus,
  closedAt: z.string().nullable(),
  createdAt: z.string(),
  profile: z
    .object({
      gender: Gender.nullable(),
      birthDate: z.string().nullable(),
      phone: z.string().nullable(),
      adminDistrict: MasterRef.nullish(),
      incomeBracket: MasterRef.nullish(),
    })
    .nullable(),
});

/** 목록은 page·limit 유무에 따라 배열 또는 봉투로 온다 — 두 형태 모두 받는다. */
export const ClientsListResponseSchema = z.union([
  z.array(ClientListItemSchema),
  z.object({
    clients: z.array(ClientListItemSchema),
    total: z.number(),
    page: z.number(),
    limit: z.number(),
  }),
]);

// ── GET /categories ─────────────────────────────────────────────
export const CategoryNodeSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  fiscalYear: z.number(),
  parentId: z.string().nullable(),
  level: z.number(),
  path: z.string(),
  name: z.string(),
  isLeaf: z.boolean(),
  isActive: z.boolean(),
  targetCount: z.number().nullable(),
  targetUniquePeople: z.number().nullable(),
  targetTotalPeople: z.number().nullable(),
  isPaid: z.boolean().nullable(),
  assignedUserIds: z.array(z.string()),
  assignedTeamIds: z.array(z.string()),
  instructorUserIds: z.array(z.string()),
  sessionLabels: z.array(z.string()),
  extraFieldsDef: z.unknown().nullable(),
  isMealService: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CategoriesResponseSchema = z.array(CategoryNodeSchema);

// ── GET /performance-records ────────────────────────────────────
const RecordType = z.enum(['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF']);

export const PerformanceRecordSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  categoryId: z.string(),
  date: z.string(),
  session: z.number(),
  recordType: RecordType,
  clientId: z.string().nullable(),
  participantUserId: z.string().nullable(),
  partnerId: z.string().nullable(),
  headCount: z.number().nullable(),
  freeMaleCount: z.number().nullable(),
  freeFemaleCount: z.number().nullable(),
  paidMaleCount: z.number().nullable(),
  paidFemaleCount: z.number().nullable(),
  freeUnknownCount: z.number().nullable().optional(),
  paidUnknownCount: z.number().nullable().optional(),
  extraValues: z.record(z.string(), z.union([z.string(), z.number()])).nullable(),
  isPaid: z.boolean().nullable(),
  note: z.string().nullable(),
  createdById: z.string(),
  createdAt: z.string(),
});

export const PerformanceRecordsResponseSchema = z.array(PerformanceRecordSchema);

// ── GET /enrollments ────────────────────────────────────────────
export const EnrollmentSchema = z.object({
  id: z.string(),
  categoryId: z.string(),
  clientId: z.string(),
  defaultIsPaid: z.boolean().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  client: z.object({
    id: z.string(),
    clientNumber: z.string(),
    name: z.string(),
    status: ClientStatus,
    profile: z
      .object({
        gender: z.string().nullable(),
        birthDate: z.string().nullable(),
        phone: z.string().nullable(),
      })
      .nullable(),
  }),
  registeredBy: MasterRef,
});

export const EnrollmentsResponseSchema = z.array(EnrollmentSchema);

// ── GET /organizations/me ───────────────────────────────────────
// 30개 넘는 선택 필드를 전수로 옮기면 유지 비용만 크다. 화면이 없으면 곧바로
// 깨지는 필드(식별·표시·정책)만 적고 나머지는 서버 자유로 둔다.
export const MyOrganizationSchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string(),
  createdAt: z.string(),
  inviteCode: z.string().nullish(),
  address: z.string().nullish(),
  phone: z.string().nullish(),
  status: z.enum(['pending', 'approved', 'rejected', 'deleted']).optional(),
  clientNumberPolicy: z.enum(['AUTO', 'MANUAL', 'HYBRID', 'HIDDEN']).optional(),
});
