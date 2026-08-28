// 사업 일괄 업로드·등록의 담당 지정 상태.
// 팀 목록·직원 목록을 한 번 불러와 두고, 행마다 붙일 담당을 계산해준다.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getUsers, type ApiUser } from '../lib/api/users';
import { getMasterItems } from '../lib/api/master';
import type { MasterItem } from '../types/master';
import { resolveRowAssignees, type CategoryBulkAssignResult } from '../lib/categoryBulkAssign';

export interface UseCategoryBulkAssignResult {
  teams: MasterItem[];
  users: ApiUser[];
  /** 1단계(팀명) 칸과 같은 이름의 팀을 담당팀으로 자동 지정 */
  autoMatchTeam: boolean;
  setAutoMatchTeam: (v: boolean) => void;
  /** 모든 행에 적용할 담당팀 */
  teamIds: string[];
  setTeamIds: (ids: string[]) => void;
  /** 모든 행에 적용할 개인 담당자 */
  userIds: string[];
  setUserIds: (ids: string[]) => void;
  /** 목록을 처음 필요로 할 때 호출 — 이미 불러왔으면 아무 일도 하지 않는다. */
  ensureLoaded: () => void;
  /** 행 하나에 붙일 담당 계산 */
  resolveRow: (firstLevelName: string) => CategoryBulkAssignResult;
  reset: () => void;
}

export function useCategoryBulkAssign(): UseCategoryBulkAssignResult {
  const [teams, setTeams] = useState<MasterItem[]>([]);
  const [users, setUsers] = useState<ApiUser[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [autoMatchTeam, setAutoMatchTeam] = useState(false);
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);

  const ensureLoaded = useCallback(() => setLoaded(true), []);

  useEffect(() => {
    if (!loaded) return;
    let alive = true;
    getMasterItems('teams')
      .then((rows) => { if (alive) setTeams(rows); })
      .catch(() => {});
    getUsers()
      .then((rows) => {
        if (alive) setUsers(rows.filter((u) => u.organizationId && u.status === 'active'));
      })
      .catch(() => toast.error('직원 목록을 불러오지 못했습니다.'));
    return () => { alive = false; };
  }, [loaded]);

  const resolveRow = useCallback(
    (firstLevelName: string) =>
      resolveRowAssignees(firstLevelName, { autoMatchTeam, teams, teamIds, userIds }),
    [autoMatchTeam, teams, teamIds, userIds],
  );

  const reset = useCallback(() => {
    setAutoMatchTeam(false);
    setTeamIds([]);
    setUserIds([]);
  }, []);

  return {
    teams,
    users,
    autoMatchTeam,
    setAutoMatchTeam,
    teamIds,
    setTeamIds,
    userIds,
    setUserIds,
    ensureLoaded,
    resolveRow,
    reset,
  };
}
