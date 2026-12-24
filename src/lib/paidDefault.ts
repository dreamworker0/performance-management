export type PaidSelectValue = 'null' | 'true' | 'false';

/** 사업에 정해 둔 유료/무료를 실적 입력 칸의 처음 값으로 바꾼다. 안 정했으면 비워 둔다. */
export function paidSelectValue(isPaid: boolean | null | undefined): PaidSelectValue {
  return isPaid === true ? 'true' : isPaid === false ? 'false' : 'null';
}
