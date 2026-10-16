/**
 * Firestore 보안 규칙 유닛 테스트 — 멀티테넌트 격리 & 역할 게이트의 최후 방어선.
 *
 * 실행: `npm run test:rules` (firebase emulators:exec로 firestore 에뮬레이터를 띄워 실행)
 * 규칙 파일: ../firestore.rules
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { beforeAll, afterAll, beforeEach, describe, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-perf-mgmt-rules',
    firestore: {
      rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

// 커스텀 클레임(role, orgId)을 담은 인증 컨텍스트의 Firestore 핸들
function db(uid: string, claims: Record<string, unknown> = {}) {
  return testEnv.authenticatedContext(uid, claims).firestore();
}

// 규칙을 우회해 초기 데이터를 심는다
async function seed(path: string, data: Record<string, unknown>) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });
}

const orgAAdmin = { role: 'admin', orgId: 'orgA' };
const orgAMember = { role: 'employee', orgId: 'orgA' };
const orgBMember = { role: 'employee', orgId: 'orgB' };
const superAdmin = { role: 'superAdmin', orgId: 'orgHQ' };

/**
 * 급식 운영일지 — 전면 차단 (2026-10-15, Firestore 종결 A1).
 *
 * 정본은 PostgreSQL meal_service_logs, 접근은 /api/meal-service-logs 뿐이다.
 * 예전에 지키던 것(같은 기관만 읽기, 작성자·관리자만 수정, 교차 기관 이동 차단)은 이제 API 가
 * 지킨다(api/src/__tests__/mealServiceLogs.routes.test.ts). 여기서는 "누구도 클라이언트로 직접
 * 읽고 쓰지 못한다"만 고정한다 — 예전에 열려 있던 경로를 하나씩 확인해 규칙이 다시 열리면 드러난다.
 */
describe('급식 운영일지 — 전면 차단 (정본은 PostgreSQL)', () => {
  beforeEach(async () => {
    await seed('mealServiceLogs/logA', { organizationId: 'orgA', createdById: 'ua', count: 10 });
  });

  it('같은 기관 작성자 본인도 읽을 수 없다 — 예전에 열려 있던 경로', async () => {
    await assertFails(getDoc(doc(db('ua', orgAMember), 'mealServiceLogs/logA')));
  });

  it('같은 기관 관리자·superAdmin 도 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(db('admA', orgAAdmin), 'mealServiceLogs/logA')));
    await assertFails(getDoc(doc(db('sa', superAdmin), 'mealServiceLogs/logA')));
  });

  it('본인 기관·본인 uid 로도 새로 쓸 수 없다', async () => {
    await assertFails(
      setDoc(doc(db('ua', orgAMember), 'mealServiceLogs/logNew'), { organizationId: 'orgA', createdById: 'ua' }),
    );
  });

  it('작성자·관리자도 고치거나 지울 수 없다', async () => {
    await assertFails(updateDoc(doc(db('ua', orgAMember), 'mealServiceLogs/logA'), { issues: '수정' }));
    await assertFails(updateDoc(doc(db('admA', orgAAdmin), 'mealServiceLogs/logA'), { issues: '수정' }));
    await assertFails(deleteDoc(doc(db('ua', orgAMember), 'mealServiceLogs/logA')));
    await assertFails(deleteDoc(doc(db('admA', orgAAdmin), 'mealServiceLogs/logA')));
  });

  it('superAdmin 도 쓸 수 없다', async () => {
    await assertFails(setDoc(doc(db('sa', superAdmin), 'mealServiceLogs/logA'), { issues: '운영자' }));
  });
});

describe('사용자 문서 — 전면 차단 (정본은 PostgreSQL, users 미러 제거)', () => {
  beforeEach(async () => {
    // 정리 스크립트 실행 전 남아 있을 수 있는 잔존 문서를 가정
    await seed('users/ua', { email: 'ua@x.com', role: 'employee', organizationId: 'orgA' });
  });

  it('본인도 자기 문서를 읽을 수 없다 (사용자 조회는 API 경유)', async () => {
    await assertFails(getDoc(doc(db('ua', orgAMember), 'users/ua')));
  });

  it('superAdmin도 클라이언트에서는 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(db('sa', superAdmin), 'users/ua')));
  });

  it('본인 명의 문서 생성이 거부된다 (가입은 POST /api/users/join 경유)', async () => {
    const selfDoc = doc(db('unew', {}), 'users/unew');
    await assertFails(setDoc(selfDoc, { email: 'n@x.com' }));
  });

  it('orgAdmin의 소속 사용자 문서 수정도 거부된다 (직원 정보 수정은 API 경유)', async () => {
    const ref = doc(db('admA', orgAAdmin), 'users/ua');
    await assertFails(updateDoc(ref, { name: '수정된이름' }));
  });

  it('superAdmin의 삭제도 클라이언트에서는 거부된다 (정리는 Admin SDK 스크립트)', async () => {
    await assertFails(deleteDoc(doc(db('sa', superAdmin), 'users/ua')));
  });
});

describe('기관 문서 — 전면 차단 (정본은 PostgreSQL, 서버 미러만 잔존)', () => {
  beforeEach(async () => {
    await seed('organizations/orgA', { name: '기관A', status: 'approved' });
  });

  it('소속 멤버도 기관 문서를 직접 읽을 수 없다 (조회는 REST 경유)', async () => {
    await assertFails(getDoc(doc(db('ua', orgAMember), 'organizations/orgA')));
  });

  it('orgAdmin의 기관 문서 수정도 거부된다 (수정은 REST 경유)', async () => {
    await assertFails(updateDoc(doc(db('admA', orgAAdmin), 'organizations/orgA'), { name: '변경' }));
  });

  it('신청자 명의의 기관 문서 생성이 거부된다 (신청은 POST /api/organizations/applications)', async () => {
    const ref = doc(db('applicant', {}), 'organizations/newOrg');
    await assertFails(setDoc(ref, { name: '새기관', applicantUid: 'applicant' }));
  });

  // 기관 휴일 — 전면 차단 (2026-10-16, Firestore 종결 A3). 예전에는 직원이 읽고 관리자가 썼다.
  // 그 기준은 이제 API 가 지킨다(api/src/__tests__/holidays.routes.test.ts).
  it('서브컬렉션(기관 휴일)도 막힌다 — 관리자도 쓰지 못하고 직원도 읽지 못한다', async () => {
    await seed('organizations/orgA/customHolidays/h1', { date: '2026-08-15', name: '광복절' });
    await assertFails(setDoc(doc(db('admA', orgAAdmin), 'organizations/orgA/customHolidays/h2'), { date: '2026-08-16', name: 'x' }));
    await assertFails(getDoc(doc(db('ua', orgAMember), 'organizations/orgA/customHolidays/h1')));
    await assertFails(getDoc(doc(db('admA', orgAAdmin), 'organizations/orgA/customHolidays/h1')));
  });
});

/**
 * 직원 사전 등록 — 전면 차단 (2026-10-14, Firestore 종결 A2).
 *
 * 정본은 PostgreSQL pre_registered_employees, 접근은 /api/users/pre-registered 뿐이다.
 * 예전에는 같은 기관 관리자·팀장·superAdmin 이 읽고 관리자·superAdmin 이 썼다 — 그 기준은
 * 이제 API 가 지킨다(api/src/__tests__/users.preRegistered.routes.test.ts).
 * 여기서는 "누구도 클라이언트로 직접 읽고 쓰지 못한다"만 고정한다. 예전에 열려 있던 역할을
 * 하나씩 확인해, 규칙이 다시 열리면 바로 드러나게 한다.
 */
describe('직원 사전 등록 — 전면 차단 (정본은 PostgreSQL)', () => {
  const PATH = 'organizations/orgA/preRegistered/p1';

  beforeEach(async () => {
    await seed(PATH, { name: '홍길동', email: 'hong@x.com' });
  });

  it('같은 기관 관리자도 읽을 수 없다 — 예전에 열려 있던 경로', async () => {
    await assertFails(getDoc(doc(db('admA', orgAAdmin), PATH)));
  });

  it('같은 기관 팀장도 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(db('tl', { role: 'teamLeader', orgId: 'orgA' }), PATH)));
  });

  it('superAdmin 도 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(db('sa', superAdmin), PATH)));
  });

  it('일반 직원·미인증 사용자는 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(db('ua', orgAMember), PATH)));
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), PATH)));
  });

  it('같은 기관 관리자도 쓰거나 지울 수 없다', async () => {
    await assertFails(setDoc(doc(db('admA', orgAAdmin), PATH), { name: '수정됨' }));
    await assertFails(deleteDoc(doc(db('admA', orgAAdmin), PATH)));
  });

  it('superAdmin 도 쓸 수 없다', async () => {
    await assertFails(setDoc(doc(db('sa', superAdmin), PATH), { name: '운영자수정' }));
  });
});

// 인앱 알림은 2026-10-16 PG 로 옮겼다(Firestore 종결 A4) — 정본은 in_app_notifications,
// 본인·기관 경계는 API 가 지킨다(api/src/__tests__/notifications.routes.test.ts).
describe('알림 — 전면 차단 (PG 이관)', () => {
  it('수신자 본인도 더는 읽거나 고치거나 지울 수 없다', async () => {
    await seed('notifications/n1', { targetUid: 'ua', read: false, body: 'hi' });
    const ref = doc(db('ua', orgAMember), 'notifications/n1');
    await assertFails(getDoc(ref));
    await assertFails(updateDoc(ref, { read: true }));
    await assertFails(deleteDoc(ref));
    await assertFails(getDoc(doc(db('ub', orgBMember), 'notifications/n1')));
  });

  it('일반 사용자·superAdmin 모두 만들 수 없다', async () => {
    await assertFails(setDoc(doc(db('ua', orgAMember), 'notifications/n2'), { targetUid: 'ub', organizationId: 'orgB', body: 'hi' }));
    await assertFails(setDoc(doc(db('sa', superAdmin), 'notifications/n3'), { targetUid: 'ua', body: '승인되었습니다' }));
  });
});

describe('시스템 컬렉션 & 기본 거부', () => {
  // 전국 공휴일은 2026-10-16 PG 로 옮겼다(Firestore 종결 A3) — 로그인 사용자 읽기 예외를 지웠다.
  it('공휴일(system/holidays)도 이제 일반 사용자가 읽거나 쓸 수 없다', async () => {
    await seed('system/holidays', { '2026': [] });
    await assertFails(getDoc(doc(db('ua', orgAMember), 'system/holidays')));
    await assertFails(setDoc(doc(db('ua', orgAMember), 'system/holidays'), { hacked: true }));
  });

  it('시스템 문서는 superAdmin 만 읽는다', async () => {
    await seed('system/alimtalkLogs', { last: 1 });
    await assertSucceeds(getDoc(doc(db('sa', superAdmin), 'system/alimtalkLogs')));
    await assertFails(getDoc(doc(db('admA', orgAAdmin), 'system/alimtalkLogs')));
  });

  it('규칙에 없는 컬렉션은 기본 거부된다', async () => {
    await assertFails(getDoc(doc(db('ua', orgAMember), 'randomCollection/x')));
    await assertFails(setDoc(doc(db('ua', orgAMember), 'randomCollection/x'), { a: 1 }));
  });

  it('stats 서브컬렉션은 전면 차단된다 — 집계를 쓰던 함수가 폐기됐다', async () => {
    // 기관별 집계 캐시는 Cloud Functions가 채우고 소속 멤버가 읽는 구조였다.
    // 슈퍼관리자 대시보드 집계가 PG(/api/platform-stats)로 이관되면서 쓰는 쪽이
    // 사라졌고, 읽는 코드도 저장소에 한 곳도 남지 않았다. 규칙만 남으면
    // "이 컬렉션이 살아 있다"는 잘못된 신호가 된다 — feedbacks와 같은 방식으로 닫는다.
    await seed('organizations/orgA/stats/s1', { total: 5 });
    await assertFails(getDoc(doc(db('ua', orgAMember), 'organizations/orgA/stats/s1')));
    await assertFails(setDoc(doc(db('admA', orgAAdmin), 'organizations/orgA/stats/s2'), { total: 9 }));
    // superAdmin도 예외가 아니다
    await assertFails(getDoc(doc(db('sa', superAdmin), 'organizations/orgA/stats/s1')));
  });
});

describe('피드백 & 기관 신청', () => {
  it('피드백 컬렉션은 전면 차단된다 — 정본이 PG로 이관됐다', async () => {
    // 이관 후에도 allow create: if isSignedIn()이 남아, 아무도 읽지 않는 문서를
    // 인증된 사용자가 무한히 쓸 수 있는 경로가 열려 있었다. 읽기·쓰기 모두 막는다.
    // (조회·작성은 /api/feedbacks 경유)
    await assertFails(setDoc(doc(db('ua', orgAMember), 'feedbacks/f1'), { text: 'hi' }));
    await seed('feedbacks/f2', { text: 'x' });
    await assertFails(getDoc(doc(db('ua', orgAMember), 'feedbacks/f2')));
    // superAdmin도 예외가 아니다 — 클라이언트 경로를 완전히 닫는다
    await assertFails(getDoc(doc(db('sa', superAdmin), 'feedbacks/f2')));
    await assertFails(setDoc(doc(db('sa', superAdmin), 'feedbacks/f3'), { text: 'y' }));
  });

  it('orgApplications는 전면 차단된다 — 신청 워크플로가 PG로 이관됐다', async () => {
    // 신청·승인 정본은 PostgreSQL Organization이고, Firestore 쪽 짝은
    // organizations/{id} 서버 미러다(§7-2). orgApplications를 읽거나 쓰는 코드는
    // 프론트·API·Functions 어디에도 없다. 이메일 검증까지 갖춘 규칙이 남아 있으면
    // 쓰이는 컬렉션처럼 보인다 — 닫는다.
    const applicant = testEnv
      .authenticatedContext('appl', { email: 'me@x.com', email_verified: true })
      .firestore();
    await assertFails(setDoc(doc(applicant, 'orgApplications/a1'), { applicantEmail: 'me@x.com', name: '기관' }));

    await seed('orgApplications/a9', { applicantEmail: 'me@x.com', name: '기관' });
    await assertFails(getDoc(doc(applicant, 'orgApplications/a9')));
    await assertFails(deleteDoc(doc(applicant, 'orgApplications/a9')));

    // superAdmin도 예외가 아니다 — 클라이언트 경로를 완전히 닫는다
    await assertFails(getDoc(doc(db('sa', superAdmin), 'orgApplications/a9')));
    await assertFails(deleteDoc(doc(db('sa', superAdmin), 'orgApplications/a9')));
  });
});
