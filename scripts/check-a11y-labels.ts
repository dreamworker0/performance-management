/**
 * 아이콘 전용 버튼·링크의 접근 이름(accessible name) 검사.
 *
 * 스크린 리더가 "버튼"으로만 읽는 컨트롤을 찾는다. 텍스트 없이 아이콘만 담은
 * <button>/<a>에 aria-label·title·aria-labelledby가 없으면 위반이다.
 *
 * eslint-plugin-jsx-a11y를 쓰지 않는 이유: 6.10.2가 아직 ESLint 10 peer를 선언하지 않아
 * --legacy-peer-deps 없이는 설치되지 않는다(강제 설치하면 npm ci가 깨진다).
 * 플러그인이 ESLint 10을 지원하면 이 스크립트를 걷어내고 그쪽으로 옮기는 게 낫다.
 *
 * 사용법: npx tsx scripts/check-a11y-labels.ts
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

const ROOT = join(import.meta.dirname, '..');
const SCAN_DIR = join(ROOT, 'src', 'components');

interface Violation {
  file: string;
  line: number;
  tag: string;
  snippet: string;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.tsx')) out.push(p);
  }
  return out;
}

/**
 * 여는 태그의 끝(자체 속성의 '>' 위치)을 찾는다.
 * 속성 값의 문자열·중괄호 표현식 안에 있는 '>'는 건너뛴다 (예: viewBox="0 0 24 24", () => x).
 */
function findTagEnd(src: string, from: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = from; i < src.length; i++) {
    const c = src[i]!;
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') { depth++; continue; }
    if (c === '}') { depth--; continue; }
    if (c === '>' && depth === 0) return i;
  }
  return -1;
}

/** 같은 태그의 중첩을 세면서 닫는 태그 위치를 찾는다. */
function findClosingTag(src: string, from: number, tag: string): number {
  const open = new RegExp(`<${tag}[\\s>]`, 'g');
  const close = new RegExp(`</${tag}>`, 'g');
  let depth = 1;
  let i = from;
  while (i < src.length) {
    open.lastIndex = i;
    close.lastIndex = i;
    const o = open.exec(src);
    const c = close.exec(src);
    if (!c) return -1;
    if (o && o.index < c.index) { depth++; i = o.index + 1; continue; }
    depth--;
    if (depth === 0) return c.index;
    i = c.index + 1;
  }
  return -1;
}

/**
 * 본문에서 태그를 걷어낸다. 속성 값의 문자열·표현식 안에 있는 '<'·'>'에 속지 않도록
 * findTagEnd와 같은 방식으로 태그 경계를 찾는다.
 */
function stripTags(body: string): string {
  let out = '';
  let i = 0;
  while (i < body.length) {
    if (body[i] === '<') {
      const end = findTagEnd(body, i);
      if (end === -1) break;
      out += ' ';
      i = end + 1;
      continue;
    }
    out += body[i];
    i++;
  }
  return out;
}

/**
 * 본문에 사람이 읽을 수 있는 라벨이 있는지 판단한다.
 *
 * 태그를 걷어내면 남는 것은 텍스트 노드와 중괄호 표현식의 내용이다. 그 안에서
 *  1) 한글 — 이 앱의 사용자 문구는 전부 한글이라 가장 확실한 신호다
 *     (식별자·className은 ASCII라 섞이지 않는다)
 *  2) 글자가 든 문자열 리터럴 — 영문 라벨('OK') 대응
 *  3) 자식으로 넘긴 값 — {title}, {label}, {children}, {n.name}
 * 중 하나라도 있으면 접근 이름이 있다고 본다.
 *
 * 조건부 라벨({loading ? '확인 중...' : '새로고침'})과 프래그먼트 안의 텍스트도
 * 이 방식이면 함께 걸린다.
 */
function hasAccessibleText(body: string): boolean {
  const cleaned = body.replace(/\{\/\*[\s\S]*?\*\/\}/g, ' '); // JSX 주석 제거
  const text = stripTags(cleaned);

  if (/[가-힣]/.test(text)) return true;
  if (/['"`][^'"`]*[A-Za-z][^'"`]*['"`]/.test(text)) return true;
  if (/\{\s*[A-Za-z_$][\w$.]*\s*\}/.test(text)) return true;

  return false;
}

function checkFile(file: string): Violation[] {
  const src = readFileSync(file, 'utf8');
  const out: Violation[] = [];

  for (const tag of ['button', 'a'] as const) {
    const opener = new RegExp(`<${tag}[\\s>]`, 'g');
    let m: RegExpExecArray | null;
    while ((m = opener.exec(src)) !== null) {
      const tagEnd = findTagEnd(src, m.index);
      if (tagEnd === -1) continue;
      const attrs = src.slice(m.index, tagEnd);

      // 자체 종료 태그는 본문이 없으므로 라벨이 반드시 속성에 있어야 한다
      const selfClosing = src[tagEnd - 1] === '/';
      const bodyStart = tagEnd + 1;
      const bodyEnd = selfClosing ? bodyStart : findClosingTag(src, bodyStart, tag);
      const body = selfClosing || bodyEnd === -1 ? '' : src.slice(bodyStart, bodyEnd);

      const hasAttrLabel = /\baria-label\b|\baria-labelledby\b|\btitle\s*=/.test(attrs);
      if (hasAttrLabel) continue;
      if (hasAccessibleText(body)) continue;

      // 아이콘(svg 또는 PascalCase 컴포넌트)만 들어 있는 경우만 문제로 본다.
      // 완전히 빈 컨트롤은 다른 종류의 문제이므로 여기서 다루지 않는다.
      if (!/<(svg|[A-Z]\w*)/.test(body)) continue;

      out.push({
        file: relative(ROOT, file),
        line: src.slice(0, m.index).split('\n').length,
        tag,
        snippet: attrs.replace(/\s+/g, ' ').slice(0, 80),
      });
    }
  }
  return out;
}

const violations = walk(SCAN_DIR).flatMap(checkFile);

if (violations.length > 0) {
  console.error(`\n❌ 접근 이름이 없는 아이콘 전용 컨트롤 ${violations.length}건\n`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}  <${v.tag}>  ${v.snippet}`);
  }
  console.error(
    '\n스크린 리더가 "버튼"으로만 읽습니다. aria-label을 추가하세요.\n' +
      '  예: <button aria-label="닫기" onClick={onClose}><CloseIcon /></button>\n',
  );
  process.exit(1);
}

console.log('✅ 아이콘 전용 컨트롤에 모두 접근 이름이 있습니다.');

// ── 2) <label> ↔ 입력 연결 래칫 ──────────────────────────────────
//
// 스크린 리더가 필드 이름을 읽으려면 label과 입력이 이어져 있어야 한다. 방법은 둘이다:
//   (a) <label htmlFor={id}> + <input id={id}>
//   (b) <label> 안에 입력을 넣기 (암묵 연결)
// 둘 다 아닌 label은 그냥 옆에 놓인 글씨라 아무 역할도 하지 않는다.
//
// 한 번에 다 고칠 수 없으므로 래칫으로 잡는다 — 늘어나면 CI가 막고, 줄이면 상한을 낮춘다.
// 새 폼은 src/components/common/Field.tsx를 쓰면 자동으로 이어진다.
const ORPHAN_LABEL_LIMIT = 60; // 실측 2026-09-03. 줄일 때마다 함께 낮춘다.

interface OrphanLabel {
  file: string;
  line: number;
  snippet: string;
}

function findOrphanLabels(file: string): OrphanLabel[] {
  const src = readFileSync(file, 'utf8');
  const out: OrphanLabel[] = [];

  const opener = /<label[\s>]/g;
  let m: RegExpExecArray | null;
  while ((m = opener.exec(src)) !== null) {
    const tagEnd = findTagEnd(src, m.index);
    if (tagEnd === -1) continue;
    const attrs = src.slice(m.index, tagEnd);
    if (/\bhtmlFor\b/.test(attrs)) continue;

    const bodyEnd = findClosingTag(src, tagEnd + 1, 'label');
    const body = bodyEnd === -1 ? '' : src.slice(tagEnd + 1, bodyEnd);
    // 입력을 감싸고 있으면 암묵 연결 — 정상이다.
    if (/<(input|select|textarea)[\s/>]/.test(body)) continue;

    out.push({
      file: relative(ROOT, file),
      line: src.slice(0, m.index).split('\n').length,
      snippet: body.replace(/\s+/g, ' ').trim().slice(0, 40),
    });
  }
  return out;
}

const orphans = walk(SCAN_DIR).flatMap(findOrphanLabels);

if (orphans.length > ORPHAN_LABEL_LIMIT) {
  console.error(
    `\n❌ 입력과 이어지지 않은 <label>이 ${orphans.length}건 — 상한 ${ORPHAN_LABEL_LIMIT}건을 넘었습니다\n`,
  );
  for (const o of orphans.slice(0, 20)) {
    console.error(`  ${o.file}:${o.line}  ${o.snippet}`);
  }
  if (orphans.length > 20) console.error(`  … 외 ${orphans.length - 20}건`);
  console.error(
    '\nsrc/components/common/Field.tsx를 쓰면 label과 입력이 자동으로 이어집니다.\n' +
      '  <Field label="이름">{(id) => <input id={id} … />}</Field>\n',
  );
  process.exit(1);
}

if (orphans.length < ORPHAN_LABEL_LIMIT) {
  console.log(
    `✅ 미연결 <label> ${orphans.length}건 (상한 ${ORPHAN_LABEL_LIMIT}) — ` +
      `scripts/check-a11y-labels.ts의 ORPHAN_LABEL_LIMIT을 ${orphans.length}로 낮춰 주세요.`,
  );
} else {
  console.log(`✅ 미연결 <label> ${orphans.length}건 (상한 ${ORPHAN_LABEL_LIMIT})`);
}

