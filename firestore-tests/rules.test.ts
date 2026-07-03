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
});

describe('사용자 문서 — 읽기 격리 & 자가 권한상승 차단', () => {
  beforeEach(async () => {
    await seed('users/ua', { email: 'ua@x.com', role: 'employee', organizationId: 'orgA' });
  });

  it('본인은 자기 문서를 읽을 수 있다', async () => {
    await assertSucceeds(getDoc(doc(db('ua', orgAMember), 'users/ua')));
  });

  it('같은 기관 멤버는 읽을 수 있다', async () => {
    await assertSucceeds(getDoc(doc(db('ua2', orgAMember), 'users/ua')));
  });

  it('타 기관 멤버는 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(db('ub', orgBMember), 'users/ua')));
  });

  it('생성 시 role/organizationId를 스스로 주입하면 거부된다', async () => {
    const selfBad = doc(db('unew', {}), 'users/unew');
    await assertFails(setDoc(selfBad, { email: 'n@x.com', role: 'admin', organizationId: 'orgA' }));
  });

  it('생성 시 email만 담으면 허용된다 (역할/기관 미주입)', async () => {
    const selfOk = doc(db('unew', {}), 'users/unew');
    await assertSucceeds(setDoc(selfOk, { email: 'n@x.com' }));
  });

  it('orgAdmin은 소속 사용자에게 superAdmin 역할을 부여할 수 없다', async () => {
    const ref = doc(db('admA', orgAAdmin), 'users/ua');
    await assertFails(updateDoc(ref, { role: 'superAdmin' }));
  });

  it('orgAdmin은 소속 사용자의 role을 변경할 수 없다 (역할 변경은 API 경유)', async () => {
    const ref = doc(db('admA', orgAAdmin), 'users/ua');
    await assertFails(updateDoc(ref, { role: 'admin' }));
  });

  it('orgAdmin은 소속 사용자의 organizationId를 바꿀 수 없다 (기관 이동/이탈 차단)', async () => {
    const ref = doc(db('admA', orgAAdmin), 'users/ua');
    await assertFails(updateDoc(ref, { organizationId: 'orgB' }));
  });

  it('orgAdmin은 소속 사용자의 status를 변조할 수 없다 (비활성화는 Functions 경유)', async () => {
    const ref = doc(db('admA', orgAAdmin), 'users/ua');
    await assertFails(updateDoc(ref, { status: 'disabled' }));
  });

  it('orgAdmin은 소속 사용자의 일반 필드(name)는 수정할 수 있다', async () => {
    const ref = doc(db('admA', orgAAdmin), 'users/ua');
    await assertSucceeds(updateDoc(ref, { name: '수정된이름' }));
  });

  it('타 기관 admin은 남의 기관 사용자를 수정할 수 없다', async () => {
    const ref = doc(db('admB', { role: 'admin', orgId: 'orgB' }), 'users/ua');
    await assertFails(updateDoc(ref, { name: '해킹' }));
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

  it('stats 서브컬렉션은 소속 멤버가 읽되 클라이언트 쓰기는 금지', async () => {
    await seed('organizations/orgA/stats/s1', { total: 5 });
    await assertSucceeds(getDoc(doc(db('ua', orgAMember), 'organizations/orgA/stats/s1')));
    await assertFails(setDoc(doc(db('admA', orgAAdmin), 'organizations/orgA/stats/s2'), { total: 9 }));
  });
});

describe('피드백 & 기관 신청', () => {
  it('피드백은 로그인 사용자가 생성하되 superAdmin만 읽는다', async () => {
    await assertSucceeds(setDoc(doc(db('ua', orgAMember), 'feedbacks/f1'), { text: 'hi' }));
    await seed('feedbacks/f2', { text: 'x' });
    await assertFails(getDoc(doc(db('ua', orgAMember), 'feedbacks/f2')));
    await assertSucceeds(getDoc(doc(db('sa', superAdmin), 'feedbacks/f2')));
  });

  it('기관 신청은 본인 이메일로만 생성/조회할 수 있다', async () => {
    const applicant = testEnv.authenticatedContext('appl', { email: 'me@x.com' }).firestore();
    await assertSucceeds(setDoc(doc(applicant, 'orgApplications/a1'), { applicantEmail: 'me@x.com', name: '기관' }));
    await assertFails(setDoc(doc(applicant, 'orgApplications/a2'), { applicantEmail: 'other@x.com', name: '기관' }));
    // superAdmin만 삭제 가능
    await assertFails(deleteDoc(doc(applicant, 'orgApplications/a1')));
    await assertSucceeds(deleteDoc(doc(db('sa', superAdmin), 'orgApplications/a1')));
  });
});
