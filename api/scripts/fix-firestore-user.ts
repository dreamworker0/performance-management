// Firestore의 김종원 user 문서 organizationId를 PostgreSQL과 일치시킴.
//
// 환경변수:
//   APPLY=1  ← 실제 실행 (없으면 DRY-RUN)
//
// 사용:
//   npx tsx scripts/fix-firestore-user.ts          ← DRY-RUN
//   APPLY=1 npx tsx scripts/fix-firestore-user.ts  ← 실행

import 'dotenv/config';
import admin from 'firebase-admin';

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
    projectId: process.env.FIREBASE_PROJECT_ID,
  });
}

const db = admin.firestore();
const REAL_ORG_ID = 'cmphuqfo30000phuaxrzz0knf'; // PostgreSQL과 동일한 ID (Firestore도 같은 ID로 저장됨)
const KIM_UID = 'sehm04g4TsOwfX0um8fQhHz7dq33';

const APPLY = process.env.APPLY === '1';

async function main() {
  console.log(`Mode: ${APPLY ? 'APPLY (실제 실행)' : 'DRY-RUN'}`);
  console.log('');

  // 1) 김종원 user 문서 BEFORE
  const ref = db.collection('users').doc(KIM_UID);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new Error(`Firestore users/${KIM_UID} 문서가 없습니다.`);
  }
  const before = snap.data();
  console.log('=== Firestore users/김종원 BEFORE ===');
  console.log(JSON.stringify(before, null, 2));
  console.log('');

  if (before?.organizationId === REAL_ORG_ID) {
    console.log('이미 올바른 organizationId입니다. 변경 불필요.');
    return;
  }

  console.log('=== 실행 계획 ===');
  console.log(`  UPDATE users/${KIM_UID}: organizationId='${before?.organizationId}' → '${REAL_ORG_ID}'`);
  console.log('');

  if (!APPLY) {
    console.log('DRY-RUN 종료. 실제 실행하려면 APPLY=1과 함께 다시 실행하세요.');
    return;
  }

  await ref.update({ organizationId: REAL_ORG_ID });

  const after = (await ref.get()).data();
  console.log('=== AFTER ===');
  console.log(JSON.stringify(after, null, 2));
  console.log('');
  console.log('✓ 완료.');
}

main()
  .catch((err) => { console.error('실패:', err); process.exit(1); })
  .finally(() => { void admin.app().delete(); });
