// 실적 엑셀 일괄 등록 — 동명이인 확인 규칙(순수 함수).
//
// 현장에서는 이름이 같은 이용자를 '홍길동A'·'홍길동B'처럼 끝글자로 나눠 등록하지만, 실적 엑셀에는
// 그 끝글자가 빠지거나 다르게 적혀 온다. 예전에는 이런 행 때문에 파일 전체가 "찾을 수 없습니다"·
// "N명입니다"로 거절됐다. 이제 이름 하나당 한 번 "누구인가요?"를 묻고, 고른 사람은 이용자번호로 보낸다.
//
// 사람을 자동으로 고르는 경우는 두 가지뿐이다.
//   1. 후보가 이름이 정확히 같은 한 명뿐일 때 — 예전과 같다(묻지 않음).
//   2. 엑셀의 생년월일로 후보가 한 명으로 가려질 때.
// 나머지는 사람이 고른다. 이름이 정확히 같은 한 명이 있으면 미리 골라 두기만 한다.

import type { ParsedRow } from './recordBulkParse';
import type { BulkNameCandidate, BulkNameCandidateResult } from '../../lib/api/performance';

/** "이 중에 없음" — 그 행들은 등록하지 않는다. */
export const NONE_OF_THESE = '__none__';

export interface NameQuestion {
  /** 답을 담는 키 — 이름과 엑셀 생년월일 조합. */
  key: string;
  name: string;
  birthDate: string | null;
  rowIndexes: number[];
  candidates: BulkNameCandidate[];
  /** 이름이 정확히 같은 사람이 한 명이면 그 사람의 이용자번호. */
  preselect: string | null;
}

export interface NameQuestionSet {
  /** 묻지 않고 정한 행 — rowIndex → 이용자번호. */
  autoResolved: Record<number, string>;
  questions: NameQuestion[];
}

/** 화면에 같게 보이는 이름은 같게 본다(서버 nameKey와 같은 규칙). */
function compact(name: string): string {
  return name.normalize('NFC').replace(/[\s\u200B-\u200D\uFEFF]/g, '');
}

/**
 * 엑셀 이름에 이미 구분 글자(A·B·숫자)가 붙어 있는가 — '홍길동A'·'홍길동 2'·'홍길동(1)'.
 * 서버 clientMatch.baseNameKey와 같은 규칙이다. 구분 글자까지 정확히 적었고 그 이름이 한 명뿐이면
 * 묻지 않는다(현장에서 이미 구분해 적은 것이므로). 질문은 끝글자가 빠졌거나 다를 때만 남는다.
 */
const DISAMBIGUATION_SUFFIX = /^(.*[가-힣])[-_.(]?[A-Za-z0-9]{1,3}\)?$/;
function hasDisambiguationSuffix(name: string): boolean {
  const m = DISAMBIGUATION_SUFFIX.exec(compact(name.normalize('NFKC')));
  return !!m && m[1]!.length >= 2;
}

function needsLookup(r: ParsedRow): r is ParsedRow & { clientName: string } {
  return !r.error && !r.clientNumber && !!r.clientName;
}

/** 후보를 물어볼 이름 — 이용자번호 없이 이름만 있는 정상 행. */
export function namesToCheck(rows: ParsedRow[]): string[] {
  return Array.from(new Set(rows.filter(needsLookup).map((r) => r.clientName.trim())));
}

export function buildNameQuestions(rows: ParsedRow[], results: BulkNameCandidateResult[]): NameQuestionSet {
  const byName = new Map(results.map((res) => [res.name.trim(), res.candidates]));
  const autoResolved: Record<number, string> = {};
  const questions = new Map<string, NameQuestion>();

  for (const r of rows) {
    if (!needsLookup(r)) continue;
    const name = r.clientName.trim();
    const all = byName.get(name) ?? [];
    if (all.length === 0) continue; // 서버가 "찾을 수 없습니다"로 알린다

    let candidates = all;
    const birthDate = r.clientBirthDate || null;
    if (birthDate) {
      const narrowed = all.filter((c) => c.birthDate === birthDate);
      if (narrowed.length === 1) { autoResolved[r.rowIndex] = narrowed[0]!.clientNumber; continue; }
      if (narrowed.length === 0) continue; // 생년월일이 틀렸다 — 서버가 오류로 알린다
      candidates = narrowed;
    }

    const exact = candidates.filter((c) => compact(c.name) === compact(name));
    // 예전과 같은 경우 — 이름이 정확히 같은 사람이 단 한 명이고 다른 후보가 없다.
    if (candidates.length === 1 && exact.length === 1) continue;
    // 엑셀에 구분 글자까지 정확히 적었다 — '홍길동A'라고 썼으면 홍길동A다.
    if (exact.length === 1 && hasDisambiguationSuffix(name)) continue;

    const key = `${name}|${birthDate ?? ''}`;
    const q = questions.get(key);
    if (q) { q.rowIndexes.push(r.rowIndex); continue; }
    questions.set(key, {
      key,
      name,
      birthDate,
      rowIndexes: [r.rowIndex],
      candidates,
      preselect: exact.length === 1 ? exact[0]!.clientNumber : null,
    });
  }

  return { autoResolved, questions: Array.from(questions.values()) };
}

/** 처음 답 — 미리 골라 둘 사람이 있으면 그 사람. */
export function initialAnswers(set: NameQuestionSet): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const q of set.questions) if (q.preselect) answers[q.key] = q.preselect;
  return answers;
}

/** 아직 답하지 않은 질문 수. */
export function unansweredCount(set: NameQuestionSet, answers: Record<string, string>): number {
  return set.questions.filter((q) => !answers[q.key]).length;
}

/** "이 중에 없음"으로 빠질 행 수. */
export function excludedRowCount(set: NameQuestionSet, answers: Record<string, string>): number {
  return set.questions
    .filter((q) => answers[q.key] === NONE_OF_THESE)
    .reduce((sum, q) => sum + q.rowIndexes.length, 0);
}

/** 답을 행에 반영한다 — 고른 사람은 이용자번호로, "이 중에 없음" 행은 뺀다. */
export function applyNameAnswers(
  rows: ParsedRow[],
  set: NameQuestionSet,
  answers: Record<string, string>,
): { rows: ParsedRow[]; excluded: number } {
  const chosen = new Map<number, string>();
  for (const [rowIndex, clientNumber] of Object.entries(set.autoResolved)) chosen.set(Number(rowIndex), clientNumber);
  for (const q of set.questions) {
    const answer = answers[q.key];
    if (answer) for (const rowIndex of q.rowIndexes) chosen.set(rowIndex, answer);
  }

  let excluded = 0;
  const out: ParsedRow[] = [];
  for (const r of rows) {
    const answer = chosen.get(r.rowIndex);
    if (answer === NONE_OF_THESE) { excluded += 1; continue; }
    out.push(answer ? { ...r, clientNumber: answer } : r);
  }
  return { rows: out, excluded };
}
