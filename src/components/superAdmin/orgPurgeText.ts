/**
 * 기관 영구 삭제(파기) 확인창 문구.
 *
 * 되돌릴 수 없는 작업이라 "무엇이 몇 건 사라지는지"와 "무엇은 남는지"를 함께 보여준다.
 * 남는 것은 서버 organizationPurgeService 의 결정(D1~D4)과 같다.
 */
import type { OrganizationPurgePreview } from '../../lib/api/organizations';

const LABELS: Array<[keyof OrganizationPurgePreview['counts'], string]> = [
  ['clients', '이용자(프로필 포함)'],
  ['performanceRecords', '실적(삭제된 실적 포함)'],
  ['counselingRecords', '상담 기록'],
  ['programEnrollments', '출석부 명단'],
  ['categories', '사업'],
  ['partnerOrganizations', '단체'],
  ['teams', '팀'],
];

export function describePurgePreview(p: OrganizationPurgePreview): string {
  const fmt = (n: number) => n.toLocaleString('ko-KR');
  const lines = LABELS
    .map(([key, label]) => `· ${label} ${fmt(p.counts[key])}건`);
  return [
    `${p.name} 기관의 데이터를 파기합니다. 되돌릴 수 없습니다.`,
    '',
    '지워지는 것',
    ...lines,
    '· 마스터 데이터·실적 변경 이력, 급식 운영일지·사진, 증빙서류',
    '',
    '남는 것',
    `· 직원 계정 ${fmt(p.members)}명 — 소속만 풀립니다`,
    '· 기관 이름, 결제 기록(5년), 감사 로그(2년)',
    '',
    '실수로 지운 경우 복구할 수 있는 수단은 최근 90일치 DB 백업뿐입니다.',
  ].join('\n');
}
