/**
 * 출석 체크 화면의 상태 계산 — 순수 함수만 모았다.
 *
 * 이 화면은 세 갈래 정보를 겹쳐서 하나의 체크 상태를 만든다.
 *   1) 등록 명단(Enrollment)      — 누가 후보인가
 *   2) 서버에 저장된 출석 기록      — 이미 체크된 사람
 *   3) 오프라인 큐의 임시 보관 출석 — 아직 서버로 못 간 체크
 *
 * 셋을 섞는 규칙이 컴포넌트 안에 흩어져 있어서 눈으로만 확인할 수 있었다.
 * 여기로 빼고 단위 테스트를 붙인다 — 오프라인은 재현이 어려운 경로라 특히 그렇다.
 */
import type { PerformanceDraft } from '../store/useOfflineQueueStore';

/** 체크 상태 값: record.id(서버 저장) · 'pending'(저장 전 체크) · null(미출석) */
export type CheckState = Map<string, string | null>;

interface EnrollmentLike {
  clientId: string;
  client: { name: string };
}

interface RecordLike {
  id: string;
  clientId?: string | null;
}

/**
 * 명단과 기존 기록으로 초기 체크 상태를 만든다.
 * 명단에 없는 사람의 기록도 반영한다 — 명단에서 빠진 뒤에도 그날 출석은 사실이다.
 */
export function buildInitialChecked(enrollments: EnrollmentLike[], records: RecordLike[]): CheckState {
  const map: CheckState = new Map();
  for (const e of enrollments) map.set(e.clientId, null);
  for (const r of records) if (r.clientId) map.set(r.clientId, r.id);
  return map;
}

/**
 * 오프라인 큐에서 이 수업·이 날짜의 출석 드래프트만 골라 clientId → draftId로 만든다.
 * 다른 수업·다른 날짜·다른 실적 유형의 드래프트가 섞이면 엉뚱한 사람이 '대기'로 보인다.
 */
export function pickQueuedByClient(
  queue: PerformanceDraft[],
  categoryId: string,
  date: string,
): Map<string, string> {
  const m = new Map<string, string>();
  for (const d of queue) {
    if (d.recordType === 'ATTENDANCE' && d.categoryId === categoryId && d.date === date && d.clientId) {
      m.set(d.clientId, d.id);
    }
  }
  return m;
}

/**
 * 화면에 보일 출석 인원수.
 * 체크맵에서 센 뒤, 아직 체크맵에 반영되지 않은 큐 대기분을 더한다.
 * 큐 대기분이 이미 체크맵에도 있으면 두 번 세지 않는다.
 */
export function countChecked(checked: CheckState, queuedByClient: Map<string, string>): number {
  const fromMap = [...checked.values()].filter((v) => v !== null).length;
  const overlay = [...queuedByClient.keys()].filter((id) => (checked.get(id) ?? null) === null).length;
  return fromMap + overlay;
}

export interface SavePlan<E extends EnrollmentLike, R extends RecordLike> {
  /** 새로 저장할 출석 */
  toAdd: Array<{ clientId: string; clientName: string }>;
  /** 취소할(삭제할) 기존 출석 기록 */
  toDelete: R[];
  /** 사용하지 않지만 제네릭 추론을 위해 남긴다 */
  _enrollment?: E;
}

/**
 * 저장 버튼이 눌렸을 때 무엇을 보내고 무엇을 지울지 계산한다.
 *
 * 큐에 이미 대기 중인 사람은 추가 대상에서 뺀다 — 같은 출석이 두 번 큐잉되면
 * 연결 복구 시 중복 등록된다.
 */
export function planAttendanceSave<E extends EnrollmentLike, R extends RecordLike>(input: {
  enrollments: E[];
  existingRecords: R[];
  checked: CheckState;
  initialCheckedIds: Set<string>;
  queuedByClient: Map<string, string>;
}): SavePlan<E, R> {
  const { enrollments, existingRecords, checked, initialCheckedIds, queuedByClient } = input;

  const toAdd = enrollments
    .filter(
      (e) =>
        checked.get(e.clientId) !== null &&
        !initialCheckedIds.has(e.clientId) &&
        !queuedByClient.has(e.clientId),
    )
    .map((e) => ({ clientId: e.clientId, clientName: e.client.name }));

  const toDelete = existingRecords.filter((r) => r.clientId && checked.get(r.clientId) === null);

  return { toAdd, toDelete };
}

/** 저장 결과 안내 문구. 추가·취소가 섞일 수 있어 분기가 넷이다. */
export function saveSummaryMessage(added: number, deleted: number): string {
  if (added > 0 && deleted > 0) return `${added}명 추가, ${deleted}명 취소`;
  if (added > 0) return `${added}명 출석 체크 완료`;
  if (deleted > 0) return `${deleted}명 출석 취소`;
  return '저장 완료';
}
