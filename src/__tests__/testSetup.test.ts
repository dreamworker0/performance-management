import { describe, it, expect } from 'vitest';
import { getConfig } from '@testing-library/react';

/**
 * 테스트 공용 설정(setup.ts) 계약.
 *
 * 2026-10-14 master CI 에서 usePartnerManager "초기 로딩 후 단체 목록과 유형을 로드한다"가
 * waitFor 시간 초과로 실패했다(로컬에서는 200ms 안팎). 셀프호스티드 러너 3대가 한 PC 를
 * 같이 쓰는 탓에 파일의 첫 렌더가 2.3초까지 늘어났는데, waitFor·findBy* 의 기본 제한은
 * 1초다. 테스트 전체 제한(testTimeout 20초)은 같은 이유로 이미 늘려 두었지만 waitFor 는
 * 그 값을 따르지 않는다.
 */
describe('테스트 공용 설정', () => {
  it('waitFor·findBy* 대기 제한이 공유 러너 부하를 견딜 만큼 넉넉하다', () => {
    expect(getConfig().asyncUtilTimeout).toBeGreaterThanOrEqual(5000);
  });

  it('대기 제한은 테스트 전체 제한(20초)보다 짧다 — 실패가 waitFor 에서 드러나야 원인이 보인다', () => {
    expect(getConfig().asyncUtilTimeout).toBeLessThan(20000);
  });
});
