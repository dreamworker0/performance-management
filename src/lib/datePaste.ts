import type { ClipboardEvent } from 'react';
import toast from 'react-hot-toast';

/**
 * 붙여넣은 글자를 'YYYY-MM-DD'로 바꾼다. 날짜로 알아볼 수 없으면 null.
 *
 * 받는 표기: 2026-12-25 · 2026.12.25 · 2026. 12. 25. · 2026/12/25 · 20261225 · 2026년 12월 25일
 * 뒤에 붙은 요일 "(금)"과 엑셀 시각 "00:00:00"은 버린다. 연도가 없거나 두 자리면 짐작하지 않는다.
 */
export function parsePastedDate(raw: string): string | null {
  const v = raw
    .trim()
    .replace(/\s*\(?[일월화수목금토](요일)?\)?$/, (tail) => (/[(요]/.test(tail) ? '' : tail))
    .replace(/\s+\d{1,2}:\d{2}(:\d{2})?$/, '')
    .trim();
  const m =
    v.match(/^(\d{4})(\d{2})(\d{2})$/) ??
    v.match(/^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\s*\.?$/) ??
    v.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일$/);
  if (!m) return null;

  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // 2월 30일처럼 없는 날짜는 Date가 다음 달로 넘긴다 — 되돌려 보아 다르면 버린다.
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * `<input type="date">`의 onPaste. 브라우저의 날짜 칸은 연·월·일이 나뉘어 있어
 * 복사한 날짜를 통째로 붙여넣을 수 없다(2026-12-25 의견 C-2).
 */
export function datePasteHandler(setDate: (value: string) => void) {
  return (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text.trim()) return;
    e.preventDefault();
    const parsed = parsePastedDate(text);
    if (parsed) setDate(parsed);
    else toast.error('날짜로 알아볼 수 없습니다. 2026-12-25처럼 연도까지 적힌 날짜를 붙여넣어 주세요.');
  };
}
