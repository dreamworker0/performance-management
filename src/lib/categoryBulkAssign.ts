/**
 * 사업 일괄 업로드·등록의 담당 지정 규칙.
 *
 * 두 가지가 합쳐진다.
 *  1) 팀명 자동 매칭 — 1단계(팀명) 칸이 마스터 '팀' 이름과 같으면 그 팀을 담당팀으로 넣는다.
 *  2) 모달에서 고른 담당팀·담당자 — 파일·표의 모든 행에 똑같이 적용한다.
 */

export interface AssignTeamOption {
  id: string;
  name: string;
}

export interface CategoryBulkAssignInput {
  /** 팀명 자동 매칭 사용 여부 */
  autoMatchTeam: boolean;
  /** 마스터에 등록된 팀 목록 */
  teams: AssignTeamOption[];
  /** 모달에서 고른 담당팀 — 모든 행에 적용 */
  teamIds: string[];
  /** 모달에서 고른 개인 담당자 — 모든 행에 적용 */
  userIds: string[];
}

export interface CategoryBulkAssignResult {
  assignedTeamIds?: string[];
  assignedUserIds?: string[];
  /** 팀명 자동 매칭으로 팀이 붙었는지 — 결과 안내에 쓴다. */
  autoMatched: boolean;
}

/** 이름 비교용 정규화 — 앞뒤 공백과 사이 공백 차이는 같은 이름으로 본다. */
export function normalizeTeamName(raw: string): string {
  return raw.replace(/\s+/g, '').trim();
}

/** 1단계 이름과 같은 이름의 팀을 찾는다. 없으면 null. */
export function matchTeamByName(
  firstLevelName: string,
  teams: AssignTeamOption[],
): AssignTeamOption | null {
  const key = normalizeTeamName(firstLevelName);
  if (!key) return null;
  return teams.find((t) => normalizeTeamName(t.name) === key) ?? null;
}

/**
 * 행 하나에 붙일 담당팀·담당자를 정한다.
 * 자동 매칭된 팀은 모달에서 고른 팀에 더해진다(중복 제거).
 * 붙일 것이 없으면 필드를 아예 만들지 않는다 — 서버가 기존 값을 건드리지 않도록.
 */
export function resolveRowAssignees(
  firstLevelName: string,
  input: CategoryBulkAssignInput,
): CategoryBulkAssignResult {
  const matched = input.autoMatchTeam ? matchTeamByName(firstLevelName, input.teams) : null;
  const teamIds = [...input.teamIds];
  if (matched && !teamIds.includes(matched.id)) teamIds.push(matched.id);

  const result: CategoryBulkAssignResult = { autoMatched: !!matched };
  if (teamIds.length > 0) result.assignedTeamIds = teamIds;
  if (input.userIds.length > 0) result.assignedUserIds = [...input.userIds];
  return result;
}
