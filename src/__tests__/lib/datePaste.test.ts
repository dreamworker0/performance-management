import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ClipboardEvent } from 'react';

vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));

import toast from 'react-hot-toast';
import { datePasteHandler, parsePastedDate } from '../../lib/datePaste';

describe('parsePastedDate', () => {
  it.each([
    '2026-12-05', '2026.12.05', '2026. 12. 5.', '2026/12/5', '20261205', '2026년 12월 5일',
    ' 2026-12-05\r\n', '2026-12-05(토)', '2026.12.05 (토)', '2026년 12월 5일 토요일', '2026-12-05 00:00:00',
  ])('%j → 2026-12-05', (raw) => {
    expect(parsePastedDate(raw)).toBe('2026-12-05');
  });

  it.each(['', '홍길동', '12월 5일', '26.12.05', '2026-02-30', '2026-13-01', '2026-12', '202612050'])(
    '%j 는 짐작하지 않는다',
    (raw) => { expect(parsePastedDate(raw)).toBeNull(); },
  );
});

describe('datePasteHandler', () => {
  beforeEach(() => vi.clearAllMocks());
  const paste = (text: string) => {
    const setDate = vi.fn();
    const preventDefault = vi.fn();
    datePasteHandler(setDate)({
      clipboardData: { getData: () => text }, preventDefault,
    } as unknown as ClipboardEvent<HTMLInputElement>);
    return { setDate, preventDefault };
  };

  it('알아본 날짜를 넣는다', () => {
    const { setDate, preventDefault } = paste('2026.12.25');
    expect(setDate).toHaveBeenCalledWith('2026-12-25');
    expect(preventDefault).toHaveBeenCalled();
  });

  it('못 알아보면 원래 값을 두고 이유를 알린다', () => {
    const { setDate } = paste('다음 주');
    expect(setDate).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });
});
