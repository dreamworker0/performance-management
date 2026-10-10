/**
 * 명단 일괄 등록 — 붙여넣은 줄을 이용자와 맞추는 순수 로직.
 *
 * 화면(EnrollmentBulkAddModal)에서 분리해 단위 테스트를 쉽게 한다.
 * recordBulkParse·clientBulkParse와 같은 취지다.
 */
import { parseBirthDate } from './clientBulkParse';
import type { ClientListItem, Gender } from '../../types/client';

/** 맞추는 데 필요한 칸만 — 공용 목록(ClientListItem)과 명단 전용 목록 둘 다 들어온다. */
export type RosterMatchClient = Pick<ClientListItem, 'id' | 'name' | 'clientNumber'> & {
  /** 성별·행정동은 표시용(기관의 "검색 결과 표시 항목") — 맞추는 데는 쓰지 않는다. */
  profile: {
    birthDate: string | null;
    gender?: Gender | null;
    adminDistrict?: { name: string } | null;
  } | null;
};

export type RowStatus = 'ok' | 'enrolled' | 'notFound' | 'ambiguous';

export interface ParsedLine {
  lineNo: number;
  raw: string;
  name: string;
  clientNumber: string;
  birthDate: string;
  status: RowStatus;
  client?: RosterMatchClient;
  /** ambiguous일 때 몇 명이 걸렸는지 */
  matchCount?: number;
  /** ambiguous일 때 고를 수 있는 후보 — 화면에서 그 자리에서 고르게 한다 */
  candidates?: RosterMatchClient[];
  /** 동명이인 중 적은 생년월일과 맞는 사람이 없어 후보를 넓혀 보여주는 줄 */
  birthMismatch?: boolean;
}

export const STATUS_LABEL: Record<RowStatus, string> = {
  ok: '등록 대상',
  enrolled: '이미 명단에 있음',
  notFound: '이용자를 찾을 수 없음',
  ambiguous: '동명이인 — 아래에서 골라 주세요',
};

/**
 * 한 줄을 이름·이용자번호·생년월일로 가른다.
 *
 * 탭(엑셀 복사)·쉼표 어느 쪽으로 붙여도 받는다. 칸이 하나면 이름으로 본다.
 * 순서는 안내와 같게 이름 → 이용자번호 → 생년월일이지만, 날짜로 읽히는 칸은
 * 위치와 무관하게 생년월일로 본다 — 두 칸만 붙여넣는 경우가 잦다.
 */
export function splitEnrollmentLine(
  raw: string,
): { name: string; clientNumber: string; birthDate: string; birthYear: string } {
  // 한글 입력기로 치면 전각 쉼표(，)가 들어오기도 한다.
  const cells = raw.split(/[\t,，]/).map((c) => c.trim()).filter((c) => c !== '');
  let name = '';
  let clientNumber = '';
  let birthDate = '';
  let birthYear = '';

  for (const cell of cells) {
    const asDate = parseBirthDate(cell);
    if (asDate && !birthDate) { birthDate = asDate; continue; }
    // 생년월일을 다 외우지 못하니 출생연도 네 자리도 받는다. 이용자번호와 헷갈리지 않게 19xx·20xx만.
    if (!birthYear && /^(19|20)\d{2}$/.test(cell)) { birthYear = cell; continue; }
    if (!name) { name = cell; continue; }
    if (!clientNumber) { clientNumber = cell; continue; }
  }
  return { name, clientNumber, birthDate, birthYear };
}

/** 붙여넣은 글을 이용자 목록과 맞춘다. 순수 함수 — 화면 없이 검증한다. */
export function matchEnrollmentLines(
  text: string,
  clients: RosterMatchClient[],
  enrolledIds: Set<string>,
): ParsedLine[] {
  const byNumber = new Map<string, RosterMatchClient>();
  const byName = new Map<string, RosterMatchClient[]>();
  for (const c of clients) {
    if (c.clientNumber) byNumber.set(c.clientNumber.trim(), c);
    const list = byName.get(c.name.trim());
    if (list) list.push(c);
    else byName.set(c.name.trim(), [c]);
  }

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: ParsedLine[] = [];
  // 같은 사람을 두 줄에 적었을 때 둘 다 "등록 대상"으로 세지 않는다.
  const seen = new Set<string>();

  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const { name, clientNumber, birthDate, birthYear } = splitEnrollmentLine(raw);
    const base = { lineNo: i + 1, raw: raw.trim(), name, clientNumber, birthDate };

    let found: RosterMatchClient | undefined;
    let matchCount = 0;
    let candidates: RosterMatchClient[] = [];
    let birthMismatch = false;

    if (clientNumber) {
      found = byNumber.get(clientNumber);
      matchCount = found ? 1 : 0;
    }
    // 이용자번호가 없거나 틀렸으면 이름으로 찾는다 — 번호 오타 하나로 "찾을 수 없음"이 되지 않게.
    if (!found && name) {
      const matches = byName.get(name) ?? [];
      matchCount = matches.length;
      candidates = matches;
      if (matches.length === 1) {
        found = matches[0];
      } else if (matches.length > 1 && (birthDate || birthYear)) {
        const narrowed = matches.filter((c) => {
          const bd = c.profile?.birthDate?.slice(0, 10) ?? '';
          return birthDate ? bd === birthDate : bd.startsWith(birthYear);
        });
        if (narrowed.length > 0) {
          matchCount = narrowed.length;
          candidates = narrowed;
          if (narrowed.length === 1) found = narrowed[0];
        } else {
          // 생년월일이 맞는 사람이 없다 — 잘못 적었거나 명부 값이 하루 밀려 있다
          // (2026-07-24 이전 엑셀 업로드는 생년월일을 하루 앞당겨 저장했다).
          // "찾을 수 없음"으로 막지 않고, 같은 해 사람(없으면 동명이인 전부)을 보여주고 고르게 한다.
          // 저절로 맞추지는 않는다 — 날짜가 다른 사람을 누구인지 모르는 채 올리지 않는다.
          const year = (birthDate || birthYear).slice(0, 4);
          const sameYear = matches.filter((c) => (c.profile?.birthDate ?? '').startsWith(year));
          candidates = sameYear.length > 0 ? sameYear : matches;
          matchCount = candidates.length;
          birthMismatch = true;
        }
      }
    }

    if (!found) {
      if (birthMismatch) {
        out.push({ ...base, status: 'ambiguous', matchCount, candidates, birthMismatch });
      } else if (matchCount > 1) {
        out.push({ ...base, status: 'ambiguous', matchCount, candidates });
      } else {
        out.push({ ...base, status: 'notFound', matchCount });
      }
      return;
    }
    if (enrolledIds.has(found.id) || seen.has(found.id)) {
      out.push({ ...base, status: 'enrolled', client: found });
      return;
    }
    seen.add(found.id);
    out.push({ ...base, status: 'ok', client: found });
  });

  return out;
}
