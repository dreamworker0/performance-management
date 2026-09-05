/**
 * Cloud Functions 레퍼런스 문서가 실제 export 목록과 일치하는지 검사한다.
 *
 * 배경: 2026-09-05 2차 감사에서 docs/FUNCTIONS_REFERENCE.md 에 **코드에 없는 함수 14개**가
 * 문서화돼 있는 것을 발견했다(joinOrganization·setCustomClaims·autoVerifyDocument 등).
 * 가입 흐름이 Cloud Run 으로 이관되고 users 미러가 제거되면서 함수가 사라졌는데,
 * 문서는 그대로 남았다. 문서 마지막 갱신 2026-07-31 vs functions/src 2026-09-04.
 *
 * 기존 check-doc-links.ts 는 **파일 경로만** 본다. 문서가 존재하는 파일을 가리켜도
 * 그 안의 심볼이 사라진 것은 구조적으로 잡을 수 없다. 그래서 심볼 단위로 따로 본다.
 *
 * 에이전트가 그대로 따르는 지시서라 드리프트 비용이 크다 — 없는 함수를 호출하려 들거나,
 * 이미 이관된 도메인을 Functions 에서 다루려 한다.
 *
 * 정본은 functions/src/index.ts 다(CLAUDE.md 가 그렇게 못박고 있다).
 * 문서는 scripts/generate-functions-doc.ts 가 생성하므로, 불일치를 고칠 때는
 * **그 스크립트의 FUNCTIONS 배열을 고치고 재생성**한다. 문서를 직접 손대지 않는다.
 *
 * 사용법: npx tsx scripts/check-function-docs.ts
 */
import { readFileSync } from 'fs';
import { join, resolve } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const INDEX_PATH = join(ROOT, 'functions', 'src', 'index.ts');
const DOC_PATH = join(ROOT, 'docs', 'FUNCTIONS_REFERENCE.md');
const GENERATOR_PATH = join(ROOT, 'scripts', 'generate-functions-doc.ts');

/** functions/src/index.ts 의 `export { X } from '...'` — 배포되는 함수의 정본. */
function exportedFunctions(): Set<string> {
  const src = readFileSync(INDEX_PATH, 'utf8');
  const names = new Set<string>();
  for (const m of src.matchAll(/^export\s*\{\s*([^}]+)\s*\}\s*from\s*['"]/gm)) {
    for (const raw of m[1]!.split(',')) {
      // `X as Y` 형태면 노출되는 이름은 Y다.
      const name = raw.includes(' as ') ? raw.split(' as ')[1]! : raw;
      const trimmed = name.trim();
      if (trimmed) names.add(trimmed);
    }
  }
  return names;
}

/** 문서의 `### \`X\`` 표제 — 사람이 읽는 목록. */
function documentedFunctions(): Set<string> {
  const doc = readFileSync(DOC_PATH, 'utf8');
  const names = new Set<string>();
  for (const m of doc.matchAll(/^###\s+`([A-Za-z_$][\w$]*)`/gm)) {
    names.add(m[1]!);
  }
  return names;
}

/** 생성기 카탈로그의 `name: 'X'` — 문서를 만들어 내는 원천. */
function catalogFunctions(): Set<string> {
  const src = readFileSync(GENERATOR_PATH, 'utf8');
  const names = new Set<string>();
  for (const m of src.matchAll(/^\s*name:\s*'([A-Za-z_$][\w$]*)'/gm)) {
    names.add(m[1]!);
  }
  return names;
}

const exported = exportedFunctions();
const documented = documentedFunctions();
const catalog = catalogFunctions();

if (exported.size === 0) {
  console.error('❌ functions/src/index.ts 에서 export 를 하나도 찾지 못했습니다 — 검사 자체가 고장났습니다.');
  process.exit(1);
}

const sorted = (s: Iterable<string>) => [...s].sort();
const ghosts = sorted([...documented].filter((n) => !exported.has(n)));
const missing = sorted([...exported].filter((n) => !documented.has(n)));
const catalogGhosts = sorted([...catalog].filter((n) => !exported.has(n)));
const catalogMissing = sorted([...exported].filter((n) => !catalog.has(n)));

const problems: string[] = [];

if (ghosts.length > 0) {
  problems.push(
    `문서에는 있는데 코드에 없는 함수 ${ghosts.length}건 (유령):\n` +
      ghosts.map((n) => `    - ${n}`).join('\n'),
  );
}
if (missing.length > 0) {
  problems.push(
    `코드에는 있는데 문서에 없는 함수 ${missing.length}건 (누락):\n` +
      missing.map((n) => `    - ${n}`).join('\n'),
  );
}
if (catalogGhosts.length > 0) {
  problems.push(
    `생성기 카탈로그에는 있는데 코드에 없는 함수 ${catalogGhosts.length}건:\n` +
      catalogGhosts.map((n) => `    - ${n}`).join('\n'),
  );
}
if (catalogMissing.length > 0) {
  problems.push(
    `코드에는 있는데 생성기 카탈로그에 없는 함수 ${catalogMissing.length}건:\n` +
      catalogMissing.map((n) => `    - ${n}`).join('\n'),
  );
}

if (problems.length > 0) {
  console.error('\n❌ Cloud Functions 문서가 실제 export 와 어긋납니다\n');
  for (const p of problems) console.error(`  ${p}\n`);
  console.error(
    '정본은 functions/src/index.ts 입니다(CLAUDE.md).\n' +
      '고칠 때는 scripts/generate-functions-doc.ts 의 FUNCTIONS 배열을 맞춘 뒤 재생성하세요:\n' +
      '  npx tsx scripts/generate-functions-doc.ts\n' +
      '\n' +
      '문서를 직접 편집하면 다음 재생성에서 되돌아갑니다.\n',
  );
  process.exit(1);
}

console.log(`✅ Cloud Functions 문서가 실제 export ${exported.size}개와 일치합니다.`);
