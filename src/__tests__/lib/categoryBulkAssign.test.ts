import { describe, it, expect } from 'vitest';
import {
  matchTeamByName,
  resolveRowAssignees,
  type CategoryBulkAssignInput,
} from '../../lib/categoryBulkAssign';

const TEAMS = [
  { id: 't1', name: '교육사업팀' },
  { id: 't2', name: '곁에있기과' },
];

const base: CategoryBulkAssignInput = {
  autoMatchTeam: false,
  teams: TEAMS,
  teamIds: [],
  userIds: [],
};

describe('matchTeamByName', () => {
  it('같은 이름의 팀을 찾는다', () => {
    expect(matchTeamByName('곁에있기과', TEAMS)?.id).toBe('t2');
  });

  it('앞뒤·사이 공백 차이는 같은 이름으로 본다', () => {
    expect(matchTeamByName('  교육 사업팀 ', TEAMS)?.id).toBe('t1');
  });

  it('없는 이름이나 빈 값이면 null', () => {
    expect(matchTeamByName('복지사업과', TEAMS)).toBeNull();
    expect(matchTeamByName('   ', TEAMS)).toBeNull();
  });
});

describe('resolveRowAssignees', () => {
  it('아무것도 안 골랐으면 담당 필드를 만들지 않는다', () => {
    expect(resolveRowAssignees('교육사업팀', base)).toEqual({ autoMatched: false });
  });

  it('자동 매칭을 켜면 팀명과 같은 팀이 담당팀이 된다', () => {
    const r = resolveRowAssignees('교육사업팀', { ...base, autoMatchTeam: true });
    expect(r.assignedTeamIds).toEqual(['t1']);
    expect(r.autoMatched).toBe(true);
  });

  it('자동 매칭을 켜도 이름이 안 맞으면 그대로 둔다', () => {
    const r = resolveRowAssignees('없는팀', { ...base, autoMatchTeam: true });
    expect(r.assignedTeamIds).toBeUndefined();
    expect(r.autoMatched).toBe(false);
  });

  it('모달에서 고른 담당팀·담당자는 모든 행에 적용된다', () => {
    const r = resolveRowAssignees('없는팀', { ...base, teamIds: ['t2'], userIds: ['u1'] });
    expect(r.assignedTeamIds).toEqual(['t2']);
    expect(r.assignedUserIds).toEqual(['u1']);
  });

  it('자동 매칭 팀과 고른 팀이 겹치면 한 번만 넣는다', () => {
    const r = resolveRowAssignees('교육사업팀', {
      ...base,
      autoMatchTeam: true,
      teamIds: ['t1', 't2'],
    });
    expect(r.assignedTeamIds).toEqual(['t1', 't2']);
  });

  it('자동 매칭 팀은 고른 팀에 더해진다', () => {
    const r = resolveRowAssignees('교육사업팀', { ...base, autoMatchTeam: true, teamIds: ['t2'] });
    expect(r.assignedTeamIds).toEqual(['t2', 't1']);
  });
});
