import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, verifyToken, requireSuperAdmin } from '../middleware/auth.js';
import { orgGuard } from '../middleware/orgGuard.js';
import { createApplicationIpLimiter } from '../middleware/rateLimits.js';
import counselingRouter from './counseling.js';
import organizationsRouter, { createApplicationHandler, myApplicationHandler } from './organizations.js';
import usersRouter, { createUserHandler, leaveOrgHandler, joinOrgHandler, meHandler } from './users.js';
import masterRouter from './master.js';
import clientsRouter from './clients.js';
import categoriesRouter from './categories.js';
import partnersRouter from './partners.js';
import enrollmentsRouter from './enrollments.js';
import performanceRecordsRouter from './performanceRecords.js';
import importsRouter from './imports.js';
import exportsRouter from './exports.js';
import auditLogsRouter from './auditLogs.js';
import addressLookupRouter from './addressLookup.js';
import paymentsRouter from './payments.js';
import statisticsRouter from './statistics.js';
import platformStatsRouter from './platformStats.js';
import holidayRouter from './holiday.js';
import feedbacksRouter from './feedbacks.js';
import publicFeedbacksRouter from './publicFeedbacks.js';
import internalRouter from './internal.js';
import superAdminsRouter from './superAdmins.js';
import notificationsRouter from './notifications.js';
import mealServiceLogsRouter from './mealServiceLogs.js';
import holidaysRouter from './holidays.js';

const router = Router();

// 퍼블릭 피드백 접수는 인증 불필요
router.use('/public-feedbacks', publicFeedbacksRouter);

// 내부 작업(Cloud Scheduler 전용) — 사용자 토큰이 아니라 스케줄러 OIDC 토큰으로 인증한다.
// authenticate 앞이어야 한다(스케줄러 서비스 계정은 앱 사용자가 아니다).
router.use('/internal', internalRouter);

// 신규 사용자 등록은 토큰만 검증한다.
// (authenticate는 DB 사용자 조회까지 하므로 신규 가입 요청이 404로 막힌다.)
router.post('/users', verifyToken, createUserHandler);

// 초대 코드 가입 — 브루트포스 방지로 사용자당 시간당 5회 제한
// (verifyToken 뒤에 두어 keyGenerator가 항상 uid를 쓴다 — IP 키 미사용이라 IPv6 이슈 없음)
const joinLimiter = rateLimit({
  windowMs: 60 * 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req as unknown as { uid: string }).uid,
  message: { error: '가입 시도가 너무 많습니다. 1시간 후 다시 시도해주세요.' },
});
router.post('/users/join', verifyToken, joinLimiter, joinOrgHandler);

// 기관 신청 — PG 미등록 사용자(신청자)가 호출하므로 verifyToken 경로.
// 스팸 방지로 uid당 시간당 3회 제한.
const applicationLimiter = rateLimit({
  windowMs: 60 * 60_000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req as unknown as { uid: string }).uid,
  message: { error: '신청 시도가 너무 많습니다. 1시간 후 다시 시도해주세요.' },
});
router.post('/organizations/applications', verifyToken, applicationLimiter, ...createApplicationIpLimiter(), createApplicationHandler);
router.get('/organizations/applications/mine', verifyToken, myApplicationHandler);

// 기관 탈퇴도 토큰만 검증한다(무소속·삭제 기관 사용자도 호출해야 하므로 authenticate 앞).
// 단 disabled/resigned 사용자는 서비스에서 403 — 스스로 탈퇴해 차단을 풀고 재가입하는 우회를 막는다.
router.patch('/users/leave-org', verifyToken, leaveOrgHandler);

// 그 외 모든 API 라우트는 Firebase Auth 인증 + DB 사용자 조회 + 기관 격리 검증 필요
router.use(authenticate);

// 피드백은 organizationId가 없는 상태(소속 대기/거절)에서도 작성 가능해야 함
router.use('/feedbacks', feedbacksRouter);

// 내 정보 조회는 무소속(기관을 나간) 사용자도 가능해야 한다 — orgGuard 앞 등록 필수.
// orgGuard의 무소속 403을 useAuth가 "차단된 계정"으로 해석해 강제 로그아웃 루프에 빠진다.
router.get('/users/me', meHandler);

router.use(orgGuard);

// 공통
router.use('/organizations', organizationsRouter);
router.use('/users', usersRouter);
router.use('/holiday', holidayRouter);
// 공휴일(전국 캐시·기관 휴일) — 2026-10-16 Firestore 에서 옮겼다(Firestore 종결 A3)
router.use('/holidays', holidaysRouter);
router.use('/notifications', notificationsRouter);
// 급식 운영일지 — 2026-10-15 Firestore 에서 옮겼다(Firestore 종결 A1)
router.use('/meal-service-logs', mealServiceLogsRouter);

// 상담 (별도 도메인, M3에서 clientId 전환)
router.use('/counseling', counselingRouter);

// M1~M2 신규
router.use('/master', masterRouter);
router.use('/clients', clientsRouter);
router.use('/categories', categoriesRouter);
router.use('/partners', partnersRouter);
router.use('/enrollments', enrollmentsRouter);
router.use('/performance-records', performanceRecordsRouter);
router.use('/import', importsRouter);
router.use('/exports', exportsRouter);
// 감사 로그 열람 — 기관 관리자 전용(라우터 안에서 requireAdmin).
router.use('/audit-logs', auditLogsRouter);
router.use('/address', addressLookupRouter);
router.use('/payments', paymentsRouter);
router.use('/statistics', statisticsRouter);

// 슈퍼관리자 전용 크로스-기관 집계 (전체 기관 대상, organizationId 격리 우회)
router.use('/platform-stats', requireSuperAdmin, platformStatsRouter);

// 슈퍼관리자 계정 관리 (승격·강등 — PG 정본 + 클레임 직접 갱신)
router.use('/super-admins', requireSuperAdmin, superAdminsRouter);

export default router;
