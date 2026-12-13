/**
 * Storage 보안 규칙 유닛 테스트 — 업로드 경로 격리·크기·MIME 정책의 최후 방어선.
 *
 * 실행: `npm run test:rules:storage` (firebase emulators:exec로 storage 에뮬레이터를 띄워 실행)
 * 규칙 파일: ../storage.rules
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
import { ref, uploadBytes, getBytes, deleteObject } from 'firebase/storage';
import { beforeAll, afterAll, describe, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-perf-mgmt-storage-rules',
    storage: {
      rules: readFileSync(resolve(__dirname, '../storage.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 9199,
    },
  });

  // 규칙을 우회해 읽기 테스트용 객체를 심는다
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const s = ctx.storage();
    const img = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    await uploadBytes(ref(s, 'organizations/orgA/license.jpg'), img, { contentType: 'image/jpeg' });
    await uploadBytes(ref(s, 'feedbacks/user-a/shot.jpg'), img, { contentType: 'image/jpeg' });
    await uploadBytes(ref(s, 'feedbacks/ocr-report/user-a/old.jpg'), img, { contentType: 'image/jpeg' });
    // 덮어쓰기·삭제 시도의 표적. 이미 존재해야 update/delete 로 평가된다.
    await uploadBytes(ref(s, 'mealServicePhotos/orgA/2026-09-12_1_0.jpg'), img, { contentType: 'image/jpeg' });
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

// 커스텀 클레임(role, orgId)을 담은 인증 컨텍스트의 Storage 핸들
function storage(uid: string, claims: Record<string, unknown> = {}) {
  return testEnv.authenticatedContext(uid, claims).storage();
}

const orgAMember = { role: 'employee', orgId: 'orgA' };
const orgAAdmin = { role: 'admin', orgId: 'orgA' };
const orgALeader = { role: 'teamLeader', orgId: 'orgA' };
const orgBMember = { role: 'employee', orgId: 'orgB' };
const superAdmin = { role: 'superAdmin', orgId: 'orgHQ' };

const smallImage = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const imageMeta = { contentType: 'image/jpeg' };

describe('organizations/{orgId} — 기관 서류', () => {
  it('같은 기관 관리자는 읽을 수 있다', async () => {
    await assertSucceeds(getBytes(ref(storage('ua-admin', orgAAdmin), 'organizations/orgA/license.jpg')));
  });

  it('같은 기관 팀장도 읽을 수 있다', async () => {
    await assertSucceeds(getBytes(ref(storage('ua-tl', orgALeader), 'organizations/orgA/license.jpg')));
  });

  // 대표자명·고유번호가 담긴 증빙 서류다. 소속이라는 이유만으로 열어 줄 대상이 아니다.
  it('같은 기관이어도 일반 직원은 읽을 수 없다', async () => {
    await assertFails(getBytes(ref(storage('ua', orgAMember), 'organizations/orgA/license.jpg')));
  });

  it('타 기관 멤버는 읽을 수 없다 (격리)', async () => {
    await assertFails(getBytes(ref(storage('ub', orgBMember), 'organizations/orgA/license.jpg')));
  });

  it('슈퍼관리자는 읽을 수 있다 (심사 화면)', async () => {
    await assertSucceeds(getBytes(ref(storage('sa', superAdmin), 'organizations/orgA/license.jpg')));
  });

  it('클라이언트 쓰기는 기관 멤버여도 거부된다 (서버 Admin SDK 전용)', async () => {
    await assertFails(
      uploadBytes(ref(storage('ua', orgAMember), 'organizations/orgA/new.jpg'), smallImage, imageMeta),
    );
  });
});

describe('feedbacks/{userId} — 피드백 이미지', () => {
  it('본인 폴더에 이미지 업로드는 허용된다', async () => {
    await assertSucceeds(
      uploadBytes(ref(storage('user-a', orgAMember), 'feedbacks/user-a/new.jpg'), smallImage, imageMeta),
    );
  });

  it('타인 폴더 업로드는 거부된다', async () => {
    await assertFails(
      uploadBytes(ref(storage('user-b', orgBMember), 'feedbacks/user-a/evil.jpg'), smallImage, imageMeta),
    );
  });

  it('이미지가 아닌 MIME은 거부된다', async () => {
    await assertFails(
      uploadBytes(ref(storage('user-a', orgAMember), 'feedbacks/user-a/script.html'), smallImage, {
        contentType: 'text/html',
      }),
    );
  });

  it('5MB 초과 파일은 거부된다', async () => {
    const oversized = new Uint8Array(5 * 1024 * 1024 + 1);
    await assertFails(
      uploadBytes(ref(storage('user-a', orgAMember), 'feedbacks/user-a/big.jpg'), oversized, imageMeta),
    );
  });

  // 2026-12-13 보안 점검 #4 — 기관과 무관한 구글 계정이 무제한 올려 요금을 늘리던 틈
  it('기관 소속 클레임이 없는 로그인 사용자는 본인 폴더라도 올릴 수 없다', async () => {
    await assertFails(
      uploadBytes(ref(storage('stranger'), 'feedbacks/stranger/a.jpg'), smallImage, imageMeta),
    );
  });

  it('기관 소속이 없는 슈퍼관리자도 본인 폴더에 올릴 수 있다', async () => {
    // orgId 없이 슈퍼관리자 클레임만 — 소속 조건이 아니라 슈퍼관리자 분기로 통과하는지 본다
    await assertSucceeds(
      uploadBytes(ref(storage('sa', { role: 'superAdmin' }), 'feedbacks/sa/a.jpg'), smallImage, imageMeta),
    );
  });

  it('OCR 오류 신고 폴더는 누구도 새로 올릴 수 없다', async () => {
    await assertFails(
      uploadBytes(ref(storage('user-a', orgAMember), 'feedbacks/ocr-report/user-a/a.jpg'), smallImage, imageMeta),
    );
    await assertFails(
      uploadBytes(ref(storage('stranger'), 'feedbacks/ocr-report/stranger/a.jpg'), smallImage, imageMeta),
    );
  });

  it('이미 올라간 OCR 오류 신고 이미지는 본인과 슈퍼관리자가 계속 읽을 수 있다', async () => {
    await assertSucceeds(getBytes(ref(storage('user-a', orgAMember), 'feedbacks/ocr-report/user-a/old.jpg')));
    await assertSucceeds(getBytes(ref(storage('sa', superAdmin), 'feedbacks/ocr-report/user-a/old.jpg')));
    await assertFails(getBytes(ref(storage('user-b', orgBMember), 'feedbacks/ocr-report/user-a/old.jpg')));
  });

  it('본인 폴더는 본인과 슈퍼관리자만 읽을 수 있다', async () => {
    await assertSucceeds(getBytes(ref(storage('user-a', orgAMember), 'feedbacks/user-a/shot.jpg')));
    await assertSucceeds(getBytes(ref(storage('sa', superAdmin), 'feedbacks/user-a/shot.jpg')));
    await assertFails(getBytes(ref(storage('user-b', orgBMember), 'feedbacks/user-a/shot.jpg')));
  });
});

describe('mealServicePhotos/{orgId} — 급식 사진', () => {
  it('기관 멤버는 이미지 업로드가 허용된다', async () => {
    await assertSucceeds(
      uploadBytes(ref(storage('ua', orgAMember), 'mealServicePhotos/orgA/lunch.jpg'), smallImage, imageMeta),
    );
  });

  it('타 기관 경로 업로드는 거부된다', async () => {
    await assertFails(
      uploadBytes(ref(storage('ub', orgBMember), 'mealServicePhotos/orgA/evil.jpg'), smallImage, imageMeta),
    );
  });

  // 아래 두 개가 이 경로의 핵심이다. 앱은 사진을 덮어쓰지도 지우지도 않는데
  // 규칙은 allow write 로 create·update·delete 를 한꺼번에 열고 있었다.
  it('이미 올라간 사진은 같은 기관 구성원도 덮어쓸 수 없다', async () => {
    await assertFails(
      uploadBytes(
        ref(storage('ua', orgAMember), 'mealServicePhotos/orgA/2026-09-12_1_0.jpg'),
        smallImage,
        imageMeta,
      ),
    );
  });

  it('이미 올라간 사진은 기관 관리자도 지울 수 없다', async () => {
    await assertFails(
      deleteObject(ref(storage('ua', orgAMember), 'mealServicePhotos/orgA/2026-09-12_1_0.jpg')),
    );
    await assertFails(
      deleteObject(ref(storage('adm', orgAAdmin), 'mealServicePhotos/orgA/2026-09-12_1_0.jpg')),
    );
  });
});
