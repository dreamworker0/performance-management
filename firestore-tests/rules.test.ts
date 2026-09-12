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

describe('멀티테넌트 격리 — mealServiceLogs', () => {
  beforeEach(async () => {
    await seed('mealServiceLogs/logA', { organizationId: 'orgA', createdById: 'ua', count: 10 });
  });

  it('같은 기관 멤버는 읽을 수 있다', async () => {
    await assertSucceeds(getDoc(doc(db('ua', orgAMember), 'mealServiceLogs/logA')));
  });

  it('타 기관 멤버는 읽을 수 없다 (격리)', async () => {
    await assertFails(getDoc(doc(db('ub', orgBMember), 'mealServiceLogs/logA')));
  });

  it('생성 시 organizationId가 본인 기관과 다르면 거부된다', async () => {
    const ref = doc(db('ub', orgBMember), 'mealServiceLogs/logNew');
    await assertFails(setDoc(ref, { organizationId: 'orgA', createdById: 'ub' }));
  });

  it('생성 시 createdById가 본인 uid여야 한다', async () => {
    const ref = doc(db('ua', orgAMember), 'mealServiceLogs/logNew');
    await assertFails(setDoc(ref, { organizationId: 'orgA', createdById: '남의uid' }));
    await assertSucceeds(setDoc(ref, { organizationId: 'orgA', createdById: 'ua' }));
  });

  /**
   * 2026-09-12 보안 감사에서 찾은 구멍. 생성은 request.resource(들어오는 문서)를 봤는데
   * 수정은 세 분기 전부 resource(기존 문서)만 봤다. "문서가 어디에 있었는가"로 허가하고
   * "문서가 어디로 가는가"는 아무도 안 본 것이다 — 수정 한 번으로 테넌트를 넘겼다.
   *
   * 에뮬레이터로 재현했을 때 네 가지가 전부 통과했다: 타 기관으로 이동, 이동된 문서를
   * 그 기관이 읽기, 작성자 위조, 없는 기관으로 보내 고아 만들기(사전 지식 불필요).
   *
   * 생성 쪽 계약(위 두 테스트)과 짝이 맞는 수정 쪽 계약을 여기에 고정한다.
   */
  it('수정으로 organizationId를 타 기관으로 옮길 수 없다', async () => {
    await assertFails(
      updateDoc(doc(db('ua', orgAMember), 'mealServiceLogs/logA'), { organizationId: 'orgB' }),
    );
  });

  it('수정으로 없는 기관에 보내 고아로 만들 수 없다', async () => {
    // 타 기관 ID를 몰라도 되는 변형이라 더 쉽다 — 원 소유 기관도 못 읽게 된다.
    await assertFails(
      updateDoc(doc(db('ua', orgAMember), 'mealServiceLogs/logA'), { organizationId: '없는기관' }),
    );
  });

  it('수정으로 작성자(createdById)를 위조할 수 없다', async () => {
    await assertFails(
      updateDoc(doc(db('ua', orgAMember), 'mealServiceLogs/logA'), { createdById: '남의uid' }),
    );
  });

  it('기관 관리자도 타 기관으로 옮길 수 없다', async () => {
    // update 의 두 번째 분기(isOrgAdmin)도 같은 제약을 받아야 한다.
    await assertFails(
      updateDoc(doc(db('admA', orgAAdmin), 'mealServiceLogs/logA'), { organizationId: 'orgB' }),
    );
  });

  it('정상 수정은 그대로 된다 — 화면이 보내는 필드만 바꾸는 경우', async () => {
    // 회귀 방지. 앱의 updateMealServiceLog 는 organizationId·createdById 를 보내지 않는다.
    // 부분 수정에서 request.resource.data 는 기존 값과 병합된 결과이므로 새 조건을 통과한다.
    await assertSucceeds(
      updateDoc(doc(db('ua', orgAMember), 'mealServiceLogs/logA'), {
        menu: '수정된 식단',
        personnel: '조리사 2명',
      }),
    );
  });

  it('같은 기관 관리자의 정상 수정도 그대로 된다', async () => {
    await assertSucceeds(
      updateDoc(doc(db('admA', orgAAdmin), 'mealServiceLogs/logA'), { issues: '특이사항 없음' }),
    );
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

  it('서브컬렉션(커스텀 휴일)은 부모 차단과 무관하게 동작한다', async () => {
    const ref = doc(db('admA', orgAAdmin), 'organizations/orgA/customHolidays/h1');
    await assertSucceeds(setDoc(ref, { date: '2026-08-15', name: '광복절' }));
    await assertSucceeds(getDoc(doc(db('ua', orgAMember), 'organizations/orgA/customHolidays/h1')));
  });
});

/**
 * 직원 사전 등록 — 규칙은 있는데 테스트가 없던 유일한 컬렉션이었다(2026-09-05 2차 감사).
 * 가입 전 직원의 개인정보(이름·이메일·연락처)가 들어가므로 격리와 역할 게이트를 함께 고정한다.
 *
 * 규칙(firestore.rules): organizations/{orgId}/preRegistered/{preRegId}
 *   read  : isOrgMember(orgId) || isSuperAdmin()
 *   write : isOrgAdmin(orgId)  || isSuperAdmin()
 * 부모 문서(organizations/{orgId})는 전면 차단이지만 서브컬렉션은 그와 무관하게 동작한다.
 */
describe('직원 사전 등록 — 격리 & 역할 게이트', () => {
  const PATH = 'organizations/orgA/preRegistered/p1';

  beforeEach(async () => {
    await seed(PATH, { name: '홍길동', email: 'hong@x.com', role: 'employee' });
  });

  /**
   * 2026-09-12 보안 감사에서 좁혔다.
   *
   * 예전에는 `allow read: if isOrgMember(orgId)` 라 기관의 모든 역할이 읽었다.
   * 그런데 이 문서에는 **아직 가입하지도 않은 사람의 이름과 이메일**이 들어 있고,
   * 앱은 그 명단을 직원 관리 화면에서만 보여준다 — 그 화면은 pagePermissions 의
   * FULL_ACCESS_ONLY_PAGES 라서 admin·teamLeader 가 아니면 **항상 'none'** 이다.
   * 즉 규칙이 앱의 의도보다 넓었고, 일반 직원이 화면 없이 콘솔로 명단을 받아갈 수 있었다.
   *
   * storage.rules 의 isOrgDocumentReader 가 같은 판단을 이미 한 번 했다 —
   * 기관 증빙 서류를 "일반 직원·강사·영양사가 볼 이유가 없다"며 좁힌 것과 같은 기준이다.
   */
  it('일반 직원은 읽을 수 없다 — 미가입자 이름·이메일이다', async () => {
    await assertFails(getDoc(doc(db('ua', orgAMember), PATH)));
  });

  it('강사·영양사도 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(db('ins', { role: 'instructor', orgId: 'orgA' }), PATH)));
    await assertFails(getDoc(doc(db('nut', { role: 'nutritionist', orgId: 'orgA' }), PATH)));
  });

  it('같은 기관 관리자는 읽을 수 있다 (화면이 쓰는 경로)', async () => {
    await assertSucceeds(getDoc(doc(db('admA', orgAAdmin), PATH)));
  });

  it('같은 기관 팀장도 읽을 수 있다 — 직원 관리 화면이 열리는 역할이다', async () => {
    await assertSucceeds(getDoc(doc(db('tl', { role: 'teamLeader', orgId: 'orgA' }), PATH)));
  });

  it('타 기관 관리자는 읽을 수 없다 (격리가 역할보다 우선)', async () => {
    await assertFails(getDoc(doc(db('admB', { role: 'admin', orgId: 'orgB' }), PATH)));
  });

  it('타 기관 멤버는 읽을 수 없다 (격리)', async () => {
    await assertFails(getDoc(doc(db('ub', orgBMember), PATH)));
  });

  it('미인증 사용자는 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), PATH)));
  });

  it('superAdmin은 타 기관 소속이어도 읽을 수 있다', async () => {
    await assertSucceeds(getDoc(doc(db('sa', superAdmin), PATH)));
  });

  it('같은 기관이어도 일반 멤버는 쓸 수 없다 (관리자 전용)', async () => {
    await assertFails(setDoc(doc(db('ua', orgAMember), PATH), { name: '변조' }));
    await assertFails(deleteDoc(doc(db('ua', orgAMember), PATH)));
  });

  it('같은 기관 관리자는 쓰고 지울 수 있다', async () => {
    await assertSucceeds(setDoc(doc(db('admA', orgAAdmin), PATH), { name: '수정됨' }));
    await assertSucceeds(deleteDoc(doc(db('admA', orgAAdmin), PATH)));
  });

  it('타 기관 관리자는 쓸 수 없다 (격리가 역할보다 우선)', async () => {
    const orgBAdmin = { role: 'admin', orgId: 'orgB' };
    await assertFails(setDoc(doc(db('admB', orgBAdmin), PATH), { name: '남의기관' }));
    await assertFails(deleteDoc(doc(db('admB', orgBAdmin), PATH)));
  });

  it('superAdmin은 쓸 수 있다', async () => {
    await assertSucceeds(setDoc(doc(db('sa', superAdmin), PATH), { name: '운영자수정' }));
  });
});

describe('알림 — 교차기관 피싱 차단', () => {
  it('일반 사용자는 알림을 생성할 수 없다', async () => {
    const ref = doc(db('ua', orgAMember), 'notifications/n1');
    await assertFails(setDoc(ref, { targetUid: 'ub', organizationId: 'orgB', body: 'hi' }));
  });

  it('superAdmin만 알림을 생성할 수 있다', async () => {
    const ref = doc(db('sa', superAdmin), 'notifications/n1');
    await assertSucceeds(setDoc(ref, { targetUid: 'ua', body: '승인되었습니다' }));
  });

  it('수신자 본인만 읽을 수 있다', async () => {
    await seed('notifications/n1', { targetUid: 'ua', body: 'hi' });
    await assertSucceeds(getDoc(doc(db('ua', orgAMember), 'notifications/n1')));
    await assertFails(getDoc(doc(db('ub', orgBMember), 'notifications/n1')));
  });
});

describe('시스템 컬렉션 & 기본 거부', () => {
  it('공휴일(system/holidays)은 로그인 사용자가 읽을 수 있으나 쓰기는 금지', async () => {
    await seed('system/holidays', { '2026': [] });
    await assertSucceeds(getDoc(doc(db('ua', orgAMember), 'system/holidays')));
    await assertFails(setDoc(doc(db('ua', orgAMember), 'system/holidays'), { hacked: true }));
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
