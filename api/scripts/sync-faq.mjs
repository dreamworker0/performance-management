// shared/faqData.ts(정본) → api/src/lib/faqData.ts 자동 동기화
//
// Cloud Run API는 Docker 빌드 컨텍스트가 api/로 한정돼 ../shared를 참조할 수 없어
// 사본을 둔다. 이 스크립트를 api의 prebuild/predev/pretest에서 실행해, 배포·개발·
// 테스트 시 사본이 항상 정본과 일치하도록 보장한다(수동 동기화 누락으로 인한 드리프트 방지).
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url)); // api/scripts
const src = resolve(here, '../../shared/faqData.ts');
const dest = resolve(here, '../src/lib/faqData.ts');

copyFileSync(src, dest);
console.log('[sync-faq] shared/faqData.ts → api/src/lib/faqData.ts 동기화 완료');
