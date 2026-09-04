import { describe, it, expect } from 'vitest';
import {
  buildInitialChecked,
  pickQueuedByClient,
  countChecked,
  planAttendanceSave,
  saveSummaryMessage,
} from '../../lib/attendanceMerge';
import type { PerformanceDraft } from '../../store/useOfflineQueueStore';

const enr = (clientId: string, name = clientId) => ({ clientId, client: { name } });
const rec = (id: string, clientId: string) => ({ id, clientId });

function draft(over: Partial<PerformanceDraft>): PerformanceDraft {
  return {
    id: 'd1',
    recordType: 'ATTENDANCE',
    categoryId: 'cat-1',
    date: '2026-03-01',
    clientId: 'c1',
    ...over,
  } as PerformanceDraft;
}

describe('buildInitialChecked', () => {
  it('명단은 미출석(null), 기록이 있는 사람은 record.id로 채운다', () => {
    const m = buildInitialChecked([enr('c1'), enr('c2')], [rec('r9', 'c2')]);
    expect(m.get('c1')).toBeNull();
    expect(m.get('c2')).toBe('r9');
  });

  it('명단에서 빠진 사람의 기록도 반영한다 — 그날 출석은 사실이다', () => {
    const m = buildInitialChecked([enr('c1')], [rec('r9', 'c9')]);
    expect(m.get('c9')).toBe('r9');
  });

  it('clientId 없는 기록은 무시한다', () => {
    const m = buildInitialChecked([enr('c1')], [{ id: 'r1', clientId: null }]);
    expect(m.size).toBe(1);
  });
});

describe('pickQueuedByClient', () => {
  const queue = [
    draft({ id: 'd-ok', clientId: 'c1' }),
    draft({ id: 'd-other-cat', clientId: 'c2', categoryId: 'cat-2' }),
    draft({ id: 'd-other-date', clientId: 'c3', date: '2026-03-02' }),
    draft({ id: 'd-other-type', clientId: 'c4', recordType: 'INDIVIDUAL' }),
    draft({ id: 'd-no-client', clientId: undefined }),
  ];

  it('같은 수업·같은 날짜의 출석 드래프트만 고른다', () => {
    const m = pickQueuedByClient(queue, 'cat-1', '2026-03-01');
    expect([...m.entries()]).toEqual([['c1', 'd-ok']]);
  });

  it('다른 수업·날짜·유형이 섞여도 새어 나오지 않는다', () => {
    // 엉뚱한 사람이 '대기'로 보이면 강사가 이미 체크했다고 착각한다.
    const m = pickQueuedByClient(queue, 'cat-1', '2026-03-01');
    for (const id of ['c2', 'c3', 'c4']) expect(m.has(id)).toBe(false);
  });

  it('큐가 비면 빈 맵이다', () => {
    expect(pickQueuedByClient([], 'cat-1', '2026-03-01').size).toBe(0);
  });
});

describe('countChecked', () => {
  it('체크맵의 출석 인원을 센다', () => {
    const checked = new Map([['c1', 'r1'], ['c2', null], ['c3', 'pending']]);
    expect(countChecked(checked, new Map())).toBe(2);
  });

  it('아직 체크맵에 없는 큐 대기분을 더한다', () => {
    const checked = new Map<string, string | null>([['c1', null], ['c2', null]]);
    expect(countChecked(checked, new Map([['c1', 'd1']]))).toBe(1);
  });

  it('큐 대기분이 체크맵에도 반영돼 있으면 두 번 세지 않는다', () => {
    const checked = new Map<string, string | null>([['c1', 'pending']]);
    expect(countChecked(checked, new Map([['c1', 'd1']]))).toBe(1);
  });
});

describe('planAttendanceSave', () => {
  const base = {
    enrollments: [enr('c1'), enr('c2', '이철수'), enr('c3')],
    existingRecords: [rec('r2', 'c2')],
    initialCheckedIds: new Set(['c2']),
    queuedByClient: new Map<string, string>(),
  };

  it('새로 체크한 사람만 추가 대상이다', () => {
    const checked = new Map<string, string | null>([['c1', 'pending'], ['c2', 'r2'], ['c3', null]]);
    const { toAdd, toDelete } = planAttendanceSave({ ...base, checked });
    expect(toAdd).toEqual([{ clientId: 'c1', clientName: 'c1' }]);
    expect(toDelete).toHaveLength(0);
  });

  it('체크를 푼 기존 기록은 삭제 대상이다', () => {
    const checked = new Map<string, string | null>([['c1', null], ['c2', null], ['c3', null]]);
    const { toAdd, toDelete } = planAttendanceSave({ ...base, checked });
    expect(toAdd).toHaveLength(0);
    expect(toDelete.map((r) => r.id)).toEqual(['r2']);
  });

  it('큐에 이미 대기 중인 사람은 추가하지 않는다 — 중복 등록 방지', () => {
    // 이 가드가 없으면 연결 복구 시 같은 출석이 두 번 들어간다.
    const checked = new Map<string, string | null>([['c1', 'pending'], ['c2', 'r2'], ['c3', null]]);
    const { toAdd } = planAttendanceSave({
      ...base,
      checked,
      queuedByClient: new Map([['c1', 'd1']]),
    });
    expect(toAdd).toHaveLength(0);
  });

  it('추가와 취소가 같이 있어도 각각 잡아낸다', () => {
    const checked = new Map<string, string | null>([['c1', 'pending'], ['c2', null], ['c3', 'pending']]);
    const { toAdd, toDelete } = planAttendanceSave({ ...base, checked });
    expect(toAdd.map((a) => a.clientId)).toEqual(['c1', 'c3']);
    expect(toDelete.map((r) => r.id)).toEqual(['r2']);
  });
});

describe('saveSummaryMessage', () => {
  it.each([
    [2, 1, '2명 추가, 1명 취소'],
    [3, 0, '3명 출석 체크 완료'],
    [0, 2, '2명 출석 취소'],
    [0, 0, '저장 완료'],
  ])('added=%i deleted=%i → %s', (added, deleted, expected) => {
    expect(saveSummaryMessage(added, deleted)).toBe(expected);
  });
});
