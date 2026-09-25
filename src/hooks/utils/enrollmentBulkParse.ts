/**
 * 명단 일괄 등록 — 붙여넣은 줄을 이용자와 맞추는 순수 로직.
 *
 * 화면(EnrollmentBulkAddModal)에서 분리해 단위 테스트를 쉽게 한다.
 * recordBulkParse·clientBulkParse와 같은 취지다.
 */
import { parseBirthDate } from './clientBulkParse';
import type { ClientListItem } from '../../types/client';

/** 맞추는 데 필요한 칸만 — 공용 목록(ClientListItem)과 명단 전용 목록 둘 다 들어온다. */
export type RosterMatchClient = Pick<ClientListItem, 'id' | 'name' | 'clientNumber'> & {
  profile: { birthDate: string | null } | null;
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
}

export const STATUS_LABEL: Record<RowStatus, string> = {
  ok: '등록 대상',
  enrolled: '이미 명단에 있음',
  notFound: '이용자를 찾을 수 없음',
  ambiguous: '동명이인 — 이용자번호나 생년월일 필요',
};

/**
 * 한 줄을 이름·이용자번호·생년월일로 가른다.
 *
 * 탭(엑셀 복사)·쉼표 어느 쪽으로 붙여도 받는다. 칸이 하나면 이름으로 본다.
 * 순서는 안내와 같게 이름 → 이용자번호 → 생년월일이지만, 날짜로 읽히는 칸은
 * 위치와 무관하게 생년월일로 본다 — 두 칸만 붙여넣는 경우가 잦다.
 */
export function splitEnrollmentLine(raw: string): { name: string; clientNumber: string; birthDate: string } {
  const cells = raw.split(/\t|,/).map((c) => c.trim()).filter((c) => c !== '');
  let name = '';
  let clientNumber = '';
  let birthDate = '';

  for (const cell of cells) {
    const asDate = parseBirthDate(cell);
    if (asDate && !birthDate) { birthDate = asDate; continue; }
    if (!name) { name = cell; continue; }
    if (!clientNumber) { clientNumber = cell; continue; }
  }
  return { name, clientNumber, birthDate };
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
    const { name, clientNumber, birthDate } = splitEnrollmentLine(raw);
    const base = { lineNo: i + 1, raw: raw.trim(), name, clientNumber, birthDate };

    let found: RosterMatchClient | undefined;
    let matchCount = 0;

    if (clientNumber) {
      found = byNumber.get(clientNumber);
      matchCount = found ? 1 : 0;
    } else if (name) {
      const matches = byName.get(name) ?? [];
      matchCount = matches.length;
      if (matches.length === 1) {
        found = matches[0];
      } else if (matches.length > 1 && birthDate) {
        const narrowed = matches.filter((c) => c.profile?.birthDate?.slice(0, 10) === birthDate);
        matchCount = narrowed.length;
        if (narrowed.length === 1) found = narrowed[0];
      }
    }

    if (!found) {
      out.push({ ...base, status: matchCount > 1 ? 'ambiguous' : 'notFound', matchCount });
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
