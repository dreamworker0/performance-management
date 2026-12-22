// shared/*.ts(정본) → api/src/lib/*.ts 자동 동기화
//
// Cloud Run API는 Docker 빌드 컨텍스트가 api/로 한정돼 ../shared를 참조할 수 없어
// 사본을 둔다. 이 스크립트를 api의 prebuild/predev/pretest에서 실행해, 배포·개발·
// 테스트 시 사본이 항상 정본과 일치하도록 보장한다(수동 동기화 누락으로 인한 드리프트 방지).
//
// --check: 복사하지 않고 사본이 정본과 같은지만 본다. 다르면 exit 1.
// 위 훅들이 조용히 덮어써서 커밋된 사본이 뒤처져도 드러나지 않았다(#382) — CI 정적 검사가 쓴다.
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url)); // api/scripts

// 동기화 대상: [정본 파일명, api 사본 경로]
const TARGETS = [
  ['faqData.ts', '../src/lib/faqData.ts'],
  ['fiscalYear.ts', '../src/lib/fiscalYear.ts'],
  ['categoryGroupKey.ts', '../src/lib/categoryGroupKey.ts'],
  ['ageBand.ts', '../src/lib/ageBand.ts'],
  ['miniMarkdown.ts', '../src/lib/miniMarkdown.ts'],
];

if (process.argv.includes('--check')) {
  // 체크아웃 설정에 따라 줄바꿈만 다를 수 있다 — 내용만 비교한다.
  const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : null);
  const stale = TARGETS.filter(([name, destRel]) => {
    const src = read(resolve(here, '../../shared', name));
    return src === null || src !== read(resolve(here, destRel));
  });
  for (const [name, destRel] of stale) {
    console.error(`[sync-faq] ${destRel.replace('../', 'api/')} 가 정본 shared/${name} 과 다릅니다.`);
  }
  if (stale.length > 0) {
    console.error('[sync-faq] `node api/scripts/sync-faq.mjs`를 실행하고 바뀐 사본을 함께 커밋하세요.');
    process.exit(1);
  }
  console.log(`[sync-faq] 사본 ${TARGETS.length}개가 정본과 같습니다.`);
  process.exit(0);
}

for (const [name, destRel] of TARGETS) {
  const src = resolve(here, '../../shared', name);
  const dest = resolve(here, destRel);

  if (existsSync(src)) {
    copyFileSync(src, dest);
    console.log(`[sync-faq] shared/${name} → ${destRel.replace('../', 'api/')} 동기화 완료`);
  } else if (existsSync(dest)) {
    // ../shared 미접근 컨텍스트(Docker 빌드 등): 커밋된 사본을 그대로 사용하고 건너뛴다.
    console.warn(`[sync-faq] 정본(shared/${name}) 미접근 — 기존 사본을 사용하고 동기화를 건너뜁니다(Docker 빌드 컨텍스트 등).`);
  } else {
    console.error(`[sync-faq] 정본과 사본이 모두 없습니다. shared/${name}를 확인하세요.`);
    process.exit(1);
  }
}
