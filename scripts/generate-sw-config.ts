/**
 * FCM Service Worker에 .env의 Firebase 설정을 빌드 시 주입한다.
 *
 * fail-closed 설계 — 값이 하나라도 없으면 파일을 쓰지 않고 빌드를 중단한다.
 *
 * 왜: public/firebase-messaging-sw.js는 저장소에 커밋돼 있으면서 동시에 이 스크립트가
 * 생성한다. 과거에는 값이 없으면 `|| ''`로 빈 문자열을 채워 넣어, .env 없이 빌드하면
 * 커밋된 설정값이 조용히 비워졌다. 그 상태를 눈치채지 못하고 커밋하면 운영에서 FCM 푸시
 * 알림이 죽는다 — 실제로 한 번 나갔고(7ee4859 "빌드가 비워버린 firebase-messaging-sw.js
 * 설정값 복원") 그 뒤로도 같은 실수가 반복됐다.
 *
 * 값이 없는 상태로 빌드를 계속해도 어차피 동작하는 앱이 나오지 않는다(프론트 전체가
 * 같은 VITE_FIREBASE_* 를 쓴다). 그러니 조용히 망가진 산출물을 만드는 대신 즉시 실패시키는
 * 편이 낫다. api/src/lib/pii.ts의 assertPiiKeyConfigured와 같은 방향이다.
 *
 * 참고: .env에 다른 Firebase 프로젝트(스테이징 등)를 넣고 빌드하면 커밋된 파일이 그 값으로
 * 덮여 git 트리가 더러워진다. 그때는 커밋 전에 git checkout으로 되돌릴 것.
 */
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { config } from 'dotenv';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

// .env 로드
config({ path: join(rootDir, '.env') });

/** 템플릿 자리표시자 → 환경변수 이름 */
const PLACEHOLDERS = {
    __FIREBASE_API_KEY__: 'VITE_FIREBASE_API_KEY',
    __FIREBASE_AUTH_DOMAIN__: 'VITE_FIREBASE_AUTH_DOMAIN',
    __FIREBASE_PROJECT_ID__: 'VITE_FIREBASE_PROJECT_ID',
    __FIREBASE_STORAGE_BUCKET__: 'VITE_FIREBASE_STORAGE_BUCKET',
    __FIREBASE_MESSAGING_SENDER_ID__: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
    __FIREBASE_APP_ID__: 'VITE_FIREBASE_APP_ID',
} as const;

const template = readFileSync(
    join(rootDir, 'public', 'firebase-messaging-sw.template.js'),
    'utf-8'
);

// 누락된 값을 한 번에 모아 보고한다 — 하나씩 고치며 여러 번 실패하지 않도록.
const missing: string[] = [];
let output = template;

for (const [placeholder, envName] of Object.entries(PLACEHOLDERS)) {
    const value = process.env[envName];
    if (!value) {
        missing.push(envName);
        continue;
    }
    output = output.replace(placeholder, value);
}

if (missing.length > 0) {
    console.error('\n❌ Firebase 설정값이 없어 firebase-messaging-sw.js를 생성할 수 없습니다.\n');
    console.error('   누락된 환경변수:');
    for (const name of missing) console.error(`     - ${name}`);
    console.error(
        '\n   루트 .env에 값을 넣고 다시 빌드하세요.\n' +
        '   (CI는 secrets.ENV_FILE로 .env를 만듭니다 — ci.yml의 "Create .env file" 단계)\n' +
        '\n   커밋된 public/firebase-messaging-sw.js는 건드리지 않았습니다.\n' +
        '   빈 값으로 덮어쓰면 운영에서 FCM 푸시 알림이 죽습니다.\n'
    );
    process.exit(1);
}

// 치환되지 않고 남은 자리표시자가 있으면 템플릿과 이 스크립트가 어긋난 것이다.
const leftover = Object.keys(PLACEHOLDERS).filter((p) => output.includes(p));
if (leftover.length > 0) {
    console.error(
        `\n❌ 템플릿의 자리표시자가 치환되지 않았습니다: ${leftover.join(', ')}\n` +
        '   public/firebase-messaging-sw.template.js와 PLACEHOLDERS 목록이 어긋났습니다.\n'
    );
    process.exit(1);
}

writeFileSync(
    join(rootDir, 'public', 'firebase-messaging-sw.js'),
    output,
    'utf-8'
);

console.log('✅ firebase-messaging-sw.js generated from template');
