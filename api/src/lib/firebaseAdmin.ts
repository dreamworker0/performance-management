import admin from 'firebase-admin';
import type { Auth } from 'firebase-admin/auth';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

if (!admin.apps.length) {
  // applicationDefault()는 gcloud ADC 캐시(다른 프로젝트)를 참조할 수 있다.
  // 명시적으로 서비스 계정 JSON을 로드하여 "aud" 불일치 오류를 방지한다.
  // api/src/lib → ../../ → api/firebase-service-account.json
  const serviceAccountPath = resolve(__dirname, '../../firebase-service-account.json');
  const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf-8'));

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: process.env.FIREBASE_PROJECT_ID,
  });
}

export const auth: Auth = admin.auth();
export default admin;
