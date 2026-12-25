import { describe, it, expect } from 'vitest';
import { parseRecordsFilter, unsetPaidRecordsPath } from '../../lib/recordsLink';

const parse = (path: string) => parseRecordsFilter(new URL(path, 'http://localhost').searchParams);

describe('recordsLink', () => {
  it('만든 주소를 그대로 읽는다', () => {
    expect(parse(unsetPaidRecordsPath('2026-03-01', '2026-03-31')))
      .toEqual({ from: '2026-03-01', to: '2026-03-31', unsetPaidOnly: true });
  });

  it.each(['/admin/records', '/admin/records?paid=unset', '/admin/records?from=2026-02-30&to=2026-03-01', '/admin/records?from=2026-03-31&to=2026-03-01'])(
    '%s 는 조건으로 쓰지 않는다',
    (path) => { expect(parse(path)).toBeNull(); },
  );
});
