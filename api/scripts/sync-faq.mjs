// shared/faqData.ts(정본) → api/src/lib/faqData.ts 자동 동기화
//
// Cloud Run API는 Docker 빌드 컨텍스트가 api/로 한정돼 ../shared를 참조할 수 없어
// 사본을 둔다. 이 스크립트를 api의 prebuild/predev/pretest에서 실행해, 배포·개발·
// 테스트 시 사본이 항상 정본과 일치하도록 보장한다(수동 동기화 누락으로 인한 드리프트 방지).
import { copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url)); // api/scripts
const src = resolve(here, '../../shared/faqData.ts');
const dest = resolve(here, '../src/lib/faqData.ts');

if (existsSync(src)) {
  copyFileSync(src, dest);
  console.log('[sync-faq] shared/faqData.ts → api/src/lib/faqData.ts 동기화 완료');
} else if (existsSync(dest)) {
  // ../shared 미접근 컨텍스트(Docker 빌드 등): 커밋된 사본을 그대로 사용하고 건너뛴다.
  console.warn('[sync-faq] 정본(shared/faqData.ts) 미접근 — 기존 사본을 사용하고 동기화를 건너뜁니다(Docker 빌드 컨텍스트 등).');
} else {
  console.error('[sync-faq] 정본과 사본이 모두 없습니다. shared/faqData.ts를 확인하세요.');
  process.exit(1);
}
