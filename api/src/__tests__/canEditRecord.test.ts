import { describe, it, expect } from 'vitest';
import { canEditRecord } from '../middleware/auth.js';
import type { AuthenticatedRequest, Role } from '../middleware/auth.js';

// AuthenticatedRequest는 Express Request 확장 — 테스트에서 필요한 필드만 채운 stub.
function makeReq(role: Role, uid: string, organizationId: string | null = 'org1') {
  return { role, uid, organizationId } as AuthenticatedRequest;
}

describe('canEditRecord', () => {
  describe('관리 역할(superAdmin/admin/teamLeader)', () => {
    it('superAdmin은 타인이 작성한 실적도 수정 가능', () => {
      expect(canEditRecord({ createdById: 'other' }, makeReq('superAdmin', 'me'))).toBe(true);
    });

    it('admin은 타인이 작성한 실적도 수정 가능', () => {
      expect(canEditRecord({ createdById: 'other' }, makeReq('admin', 'me'))).toBe(true);
    });

    it('teamLeader는 타인이 작성한 실적도 수정 가능', () => {
      expect(canEditRecord({ createdById: 'other' }, makeReq('teamLeader', 'me'))).toBe(true);
    });
  });

  describe('일반 역할(employee/instructor)', () => {
    it('employee는 본인이 작성한 실적만 수정 가능', () => {
      expect(canEditRecord({ createdById: 'me' }, makeReq('employee', 'me'))).toBe(true);
    });

    it('employee는 타인이 작성한 실적을 수정 불가', () => {
      expect(canEditRecord({ createdById: 'other' }, makeReq('employee', 'me'))).toBe(false);
    });

    it('instructor는 본인이 작성한 실적만 수정 가능', () => {
      expect(canEditRecord({ createdById: 'me' }, makeReq('instructor', 'me'))).toBe(true);
    });

    it('instructor는 타인이 작성한 실적을 수정 불가 — 다른 instructor가 만든 것도 거부', () => {
      expect(canEditRecord({ createdById: 'other-instructor' }, makeReq('instructor', 'me'))).toBe(false);
    });
  });

  describe('경계값', () => {
    it('createdById가 빈 문자열이면 uid와 불일치 — false', () => {
      expect(canEditRecord({ createdById: '' }, makeReq('employee', 'me'))).toBe(false);
    });

    it('대소문자가 다른 uid는 불일치 — false (Firebase uid는 대소문자 구분)', () => {
      expect(canEditRecord({ createdById: 'ME' }, makeReq('employee', 'me'))).toBe(false);
    });
  });
});
