import admin from 'firebase-admin';
import type { Auth } from 'firebase-admin/auth';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

if (!admin.apps.length) {
  // 운영(Cloud Run)에서는 런타임 서비스 계정의 ADC를 사용한다.
  // K_SERVICE는 Cloud Run이 자동 주입하는 환경변수. projectId를 명시해
  // 토큰 검증 "aud"를 FIREBASE_PROJECT_ID로 고정한다.
  if (process.env.K_SERVICE) {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: process.env.FIREBASE_PROJECT_ID,
    });
  } else {
    // 로컬 개발: 명시적으로 서비스 계정 JSON을 로드한다.
    // (gcloud ADC 캐시가 다른 프로젝트를 가리켜 "aud" 불일치가 나는 것을 방지)
    // api/src/lib → ../../ → api/firebase-service-account.json
    const serviceAccountPath = resolve(__dirname, '../../firebase-service-account.json');
    if (existsSync(serviceAccountPath)) {
      const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf-8'));
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: process.env.FIREBASE_PROJECT_ID,
      });
    } else {
      // CI·단위 테스트: 자격증명 파일이 없음. 토큰 검증은 테스트에서 모킹되므로
      // projectId만으로 초기화한다 — import 시점 크래시 방지가 목적.
      console.warn('[API] firebase-service-account.json 없음 — 자격증명 없이 초기화 (CI/테스트 전용)');
      admin.initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID ?? 'test-project' });
    }
  }
}

export const auth: Auth = admin.auth();
export default admin;
