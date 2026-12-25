import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    organization: {
      findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(),
      create: vi.fn(), update: vi.fn(), delete: vi.fn(),
    },
    user: { findMany: vi.fn() },
    // 영구 삭제(파기)가 지우는 표들 — 자세한 검증은 organizationPurge.test.ts
    ...Object.fromEntries(
      ['performanceRecord', 'counselingRecord', 'programEnrollment', 'clientStatusChange', 'client',
        'category', 'categoryYearPolicy', 'partnerOrganization', 'partnerType', 'adminDistrict',
        'incomeBracket', 'preRegisteredEmployee', 'team', 'performanceChangeLog', 'mealServiceLog', 'customHoliday', 'inAppNotification', 'orgNoticeRecipient', 'orgNotice']
        .map((m) => [m, { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) }]),
    ),
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    $transaction: vi.fn(),
  },
}));
const { setCustomUserClaims, revokeRefreshTokens } = vi.hoisted(() => ({
  setCustomUserClaims: vi.fn(),
  revokeRefreshTokens: vi.fn(),
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: { setCustomUserClaims, revokeRefreshTokens } }));

const mirrorOrgUpdate = vi.fn();
const mirrorOrgDelete = vi.fn();
const assignUniqueInviteCode = vi.fn();
vi.mock('../services/organizationService.js', () => ({
  mirrorOrgUpdate: (...args: unknown[]) => mirrorOrgUpdate(...args),
  mirrorOrgDelete: (...args: unknown[]) => mirrorOrgDelete(...args),
  assignUniqueInviteCode: (...args: unknown[]) => assignUniqueInviteCode(...args),
  generateInviteCode: () => 'GEN123',
}));

const removeUserFromOrg = vi.fn();
vi.mock('../services/userService.js', () => ({
  removeUserFromOrg: (...args: unknown[]) => removeUserFromOrg(...args),
}));

const storageSave = vi.fn();
vi.mock('firebase-admin/storage', () => ({
  getStorage: () => ({
    bucket: () => ({
      name: 'test-bucket',
      file: () => ({ save: storageSave }),
      deleteFiles: vi.fn().mockResolvedValue(undefined),
    }),
  }),
}));

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: () => ({
      where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }) }),
    }),
  }),
}));

import organizationsRouter, { createApplicationHandler, myApplicationHandler } from '../routes/organizations.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(auth: { uid: string; role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use((req, _res, next) => { Object.assign(req, auth); next(); });
  app.use('/api/organizations', organizationsRouter);
  app.use(errorHandler);
  return app;
}

// verifyToken 경로(신청) 전용 앱
// verifyToken이 넣어 주는 값 흉내 — 신청 이메일은 구글이 확인한 토큰 이메일로 고정된다.
function makeApplicantApp(uid: string, authEmail: string | null = 'apply@test.or.kr', authProvider = 'google.com') {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use((req, _res, next) => { Object.assign(req, { uid, authEmail, authProvider }); next(); });
  app.post('/api/organizations/applications', createApplicationHandler);
  app.get('/api/organizations/applications/mine', myApplicationHandler);
  app.use(errorHandler);
  return app;
}

const sa = { uid: 'sa1', role: 'superAdmin' as Role, organizationId: null };

const validApplication = {
  orgName: '새복지관',
  applicantName: '김신청',
  applicantEmail: 'apply@test.or.kr',
  applicantPhone: '010-1234-5678',
  message: '신청합니다',
  imageBase64: 'a'.repeat(200),
  imageMimeType: 'image/jpeg',
};

beforeEach(() => {
  vi.mocked(prisma.organization.findMany).mockReset();
  vi.mocked(prisma.organization.findFirst).mockReset();
  vi.mocked(prisma.organization.findUnique).mockReset();
  vi.mocked(prisma.organization.create).mockReset();
  vi.mocked(prisma.organization.update).mockReset();
  vi.mocked(prisma.organization.delete).mockReset();
  // 기관 삭제·복구가 소속 직원 클레임을 정리한다 — 직원이 없는 기관을 기본으로 둔다.
  vi.mocked(prisma.user.findMany).mockReset().mockResolvedValue([] as never);
  setCustomUserClaims.mockReset().mockResolvedValue(undefined);
  revokeRefreshTokens.mockReset().mockResolvedValue(undefined);
  mirrorOrgUpdate.mockReset().mockResolvedValue(undefined);
  mirrorOrgDelete.mockReset().mockResolvedValue(undefined);
  assignUniqueInviteCode.mockReset().mockResolvedValue('NEW123');
  removeUserFromOrg.mockReset().mockResolvedValue(true);
  storageSave.mockReset().mockResolvedValue(undefined);
});

describe('기관 신청 접수 — POST /organizations/applications', () => {
  it('PG 생성 + 서류 업로드 + FS 미러 생성(알림 트리거 발화)', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(null); // 중복 없음
    vi.mocked(prisma.organization.create).mockResolvedValueOnce({
      id: 'newOrg', name: '새복지관', createdAt: new Date(),
    } as never);
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({} as never);

    const res = await request(makeApplicantApp('applicant1'))
      .post('/api/organizations/applications')
      .send(validApplication);

    expect(res.status).toBe(201);
    // GEMINI_API_KEY가 없는 테스트 환경 → 자동 심사는 보류(수동 심사)로 끝난다
    expect(res.body).toMatchObject({ success: true, orgId: 'newOrg', status: 'pending' });
    const created = vi.mocked(prisma.organization.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created).toMatchObject({
      name: '새복지관', status: 'pending', applicantUid: 'applicant1', applicantEmail: 'apply@test.or.kr',
    });
    expect(storageSave).toHaveBeenCalledOnce();
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('newOrg', expect.objectContaining({ status: 'pending' }));
  });

  it('신청자 번호는 휴대폰만 받는다 — 유선·대표번호·빈 값·문자나 공백 섞인 값은 400, 신청 행을 만들지 않는다', async () => {
    // 승인 안내 등 카카오 알림톡이 applicantPhone 으로 간다(functions/src/sendManualApprovalAlimtalk.ts).
    // 발송 함수는 하이픈만 지우므로 공백이 섞인 번호도 막는다.
    for (const applicantPhone of ['02-1234-5678', '061-123-4567', '070-1234-5678', '1588-1234', '', '010-1234-567x', '010 1234 5678']) {
      const res = await request(makeApplicantApp('applicant1'))
        .post('/api/organizations/applications')
        .send({ ...validApplication, applicantPhone });
      expect(res.status, applicantPhone).toBe(400);
    }
    expect(prisma.organization.create).not.toHaveBeenCalled();
  });

  it('휴대폰 번호는 하이픈 유무·011 같은 옛 번호도 받는다', async () => {
    for (const applicantPhone of ['01012345678', '011-123-4567']) {
      vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(null);
      vi.mocked(prisma.organization.create).mockResolvedValueOnce({
        id: 'newOrg', name: '새복지관', createdAt: new Date(),
      } as never);
      vi.mocked(prisma.organization.update).mockResolvedValueOnce({} as never);
      const res = await request(makeApplicantApp('applicant1'))
        .post('/api/organizations/applications')
        .send({ ...validApplication, applicantPhone });
      expect(res.status, applicantPhone).toBe(201);
    }
  });

  it('동일 이메일 pending/approved 존재 시 409', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce({ id: 'exists' } as never);

    const res = await request(makeApplicantApp('applicant1'))
      .post('/api/organizations/applications')
      .send(validApplication);

    expect(res.status).toBe(409);
    expect(vi.mocked(prisma.organization.create)).not.toHaveBeenCalled();
  });

  // 2026-12-13 보안 점검 #3 — 신청서에 남의 주소를 적어 그 사람에게 메일을 보내게 하거나
  // 그 사람의 신청을 409로 막던 틈. 신청 이메일은 구글 토큰 이메일로 고정한다.
  it('body의 신청 이메일 대신 구글 토큰 이메일로 신청한다', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(null);
    vi.mocked(prisma.organization.create).mockResolvedValueOnce({ id: 'newOrg', createdAt: new Date() } as never);

    await request(makeApplicantApp('applicant1', 'Me@Google.test'))
      .post('/api/organizations/applications')
      .send({ ...validApplication, applicantEmail: 'victim@other.kr' });

    const dupWhere = vi.mocked(prisma.organization.findFirst).mock.calls[0][0]!.where as Record<string, unknown>;
    expect(dupWhere.applicantEmail).toBe('me@google.test');
    const created = vi.mocked(prisma.organization.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created.applicantEmail).toBe('me@google.test');
  });

  it('토큰에 이메일이 없거나 익명 로그인이면 403, 신청 행을 만들지 않는다', async () => {
    for (const app of [makeApplicantApp('applicant1', null), makeApplicantApp('applicant1', 'x@y.kr', 'anonymous')]) {
      const res = await request(app).post('/api/organizations/applications').send(validApplication);
      expect(res.status).toBe(403);
    }
    expect(vi.mocked(prisma.organization.create)).not.toHaveBeenCalled();
  });

  it('업로드 실패 시 신청 행을 롤백하고 500', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(null);
    vi.mocked(prisma.organization.create).mockResolvedValueOnce({ id: 'newOrg', createdAt: new Date() } as never);
    storageSave.mockRejectedValueOnce(new Error('storage down'));
    vi.mocked(prisma.organization.delete).mockResolvedValueOnce({} as never);

    const res = await request(makeApplicantApp('applicant1'))
      .post('/api/organizations/applications')
      .send(validApplication);

    expect(res.status).toBe(500);
    expect(vi.mocked(prisma.organization.delete)).toHaveBeenCalledWith({ where: { id: 'newOrg' } });
    expect(mirrorOrgUpdate).not.toHaveBeenCalled();
  });

  it('내 신청 상태 조회 — GET /applications/mine', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce({
      id: 'o1', name: '새복지관', status: 'pending',
    } as never);

    const res = await request(makeApplicantApp('applicant1')).get('/api/organizations/applications/mine');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('pending');
  });
});

describe('승인·거절 워크플로 (슈퍼관리자)', () => {
  it('승인: 초대코드 유일 발급 + FS 미러', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce({ id: 'o1' } as never);
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({
      id: 'o1', status: 'approved', inviteCode: 'NEW123',
    } as never);

    const res = await request(makeApp(sa)).patch('/api/organizations/o1/approve');

    expect(res.status).toBe(200);
    expect(assignUniqueInviteCode).toHaveBeenCalledWith('o1', expect.objectContaining({ status: 'approved' }));
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('o1', expect.objectContaining({
      status: 'approved', inviteCode: 'NEW123',
      // 수동 승인은 화면이 메일·알림톡을 직접 보낸다 — Functions가 또 보내지 않게 false
      autoApproved: false,
    }));
    expect(res.body.inviteCode).toBe('NEW123');
  });

  it('신청 접수: 이름이 교회면 자동 거절되고 응답에 rejected', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(null);
    vi.mocked(prisma.organization.create).mockResolvedValueOnce({
      id: 'newOrg', name: '사랑의교회', createdAt: new Date(),
    } as never);
    vi.mocked(prisma.organization.update).mockResolvedValue({ id: 'newOrg', status: 'rejected' } as never);

    const res = await request(makeApplicantApp('applicant1'))
      .post('/api/organizations/applications')
      .send({ ...validApplication, orgName: '사랑의교회' });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('rejected');
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('newOrg', expect.objectContaining({
      status: 'rejected', autoRejected: true,
    }));
  });

  it('거절: 사유 필수 + PG·미러 갱신', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'o1', status: 'rejected' } as never);

    const res = await request(makeApp(sa))
      .patch('/api/organizations/o1/reject')
      .send({ reason: '서류 미비' });

    expect(res.status).toBe(200);
    const data = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(data).toMatchObject({ status: 'rejected', rejectReason: '서류 미비' });
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('o1', expect.objectContaining({ status: 'rejected', autoRejected: false }));
  });

  it('거절 사유 누락은 400', async () => {
    const res = await request(makeApp(sa)).patch('/api/organizations/o1/reject').send({});
    expect(res.status).toBe(400);
  });

  it('신청 목록: superAdmin이 아니면 403', async () => {
    const res = await request(makeApp({ uid: 'a1', role: 'admin', organizationId: 'o1' }))
      .get('/api/organizations/applications');
    expect(res.status).toBe(403);
  });
});

describe('기관 삭제·복구·영구삭제 (슈퍼관리자)', () => {
  it('soft delete: status deleted + 미러', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'o1', status: 'deleted' } as never);

    const res = await request(makeApp(sa)).delete('/api/organizations/o1');

    expect(res.status).toBe(200);
    const data = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(data.status).toBe('deleted');
    expect(data.deletedAt).toBeInstanceOf(Date);
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('o1', expect.objectContaining({ status: 'deleted' }));
  });

  it('복구: approved 복귀 + 미러', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'o1', status: 'approved' } as never);

    const res = await request(makeApp(sa)).post('/api/organizations/o1/restore');

    expect(res.status).toBe(200);
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('o1', expect.objectContaining({ status: 'approved', deletedAt: null }));
  });

  // Storage 규칙은 PG가 아니라 클레임(orgId)을 본다. 삭제(유예) 기관 소속은 API에서는 무소속으로
  // 막히는데 클레임이 남아 급식 사진·기관 서류에 계속 닿았다(2026-10-17 권한 감사).
  it('soft delete: 소속 직원 클레임에서 기관을 지우고 세션을 회수한다 — superAdmin 은 역할 클레임을 지킨다', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'o1', status: 'deleted' } as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([
      { id: 'u1', role: 'employee', status: 'active' },
      { id: 'saMember', role: 'superAdmin', status: 'active' },
    ] as never);

    const res = await request(makeApp(sa)).delete('/api/organizations/o1');

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.user.findMany).mock.calls[0]![0]).toMatchObject({ where: { organizationId: 'o1' } });
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', {});
    expect(revokeRefreshTokens).toHaveBeenCalledWith('u1');
    expect(setCustomUserClaims).toHaveBeenCalledWith('saMember', { role: 'superAdmin', orgId: null });
    expect(revokeRefreshTokens).not.toHaveBeenCalledWith('saMember');
  });

  it('복구: 차단되지 않은 소속 직원의 역할·기관 클레임을 되돌린다', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'o1', status: 'approved' } as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([
      { id: 'u1', role: 'teamLeader', status: 'active' },
      { id: 'u2', role: 'employee', status: 'resigned' },
      { id: 'saMember', role: 'superAdmin', status: 'active' },
    ] as never);

    const res = await request(makeApp(sa)).post('/api/organizations/o1/restore');

    expect(res.status).toBe(200);
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { role: 'teamLeader', orgId: 'o1' });
    expect(setCustomUserClaims).toHaveBeenCalledWith('saMember', { role: 'superAdmin', orgId: 'o1' });
    // 퇴사자는 차단 때 비운 클레임을 그대로 둔다
    expect(setCustomUserClaims).not.toHaveBeenCalledWith('u2', expect.anything());
  });

  it('클레임 정리가 실패하면 500으로 알려 재시도하게 한다(기관 상태는 이미 바뀌었다)', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'o1', status: 'deleted' } as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u1', role: 'employee', status: 'active' }] as never);
    setCustomUserClaims.mockRejectedValueOnce(new Error('auth down'));

    const res = await request(makeApp(sa)).delete('/api/organizations/o1');

    // 500 본문은 errorHandler 가 일반 문구로 바꾼다 — 상태 코드로 재시도를 알린다.
    expect(res.status).toBe(500);
  });

  it('영구삭제: 멤버 전원 소속 해제 + purgedAt + 미러 문서 삭제', async () => {
    // 파기는 삭제(유예) 상태인 기관만 받는다.
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ id: 'o1', name: '기관', status: 'deleted', purgedAt: null } as never);
    vi.mocked(prisma.$transaction).mockImplementationOnce((cb: never) =>
      (cb as unknown as (tx: typeof prisma) => unknown)(prisma) as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u1' }, { id: 'u2' }] as never);
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'o1' } as never);

    const res = await request(makeApp(sa)).delete('/api/organizations/o1/permanent');

    expect(res.status).toBe(200);
    expect(removeUserFromOrg).toHaveBeenCalledTimes(2);
    const data = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(data.purgedAt).toBeInstanceOf(Date);
    expect(mirrorOrgDelete).toHaveBeenCalledWith('o1');
  });
});

describe('초대 코드 재발급·좌표', () => {
  it('admin은 자기 기관만 재발급 가능', async () => {
    const res = await request(makeApp({ uid: 'a1', role: 'admin', organizationId: 'org1' }))
      .post('/api/organizations/otherOrg/invite-code');
    expect(res.status).toBe(403);

    const ok = await request(makeApp({ uid: 'a1', role: 'admin', organizationId: 'org1' }))
      .post('/api/organizations/org1/invite-code');
    expect(ok.status).toBe(200);
    expect(ok.body.inviteCode).toBe('NEW123');
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('org1', { inviteCode: 'NEW123' });
  });

  it('좌표: 한반도 범위 밖은 400', async () => {
    const res = await request(makeApp(sa))
      .patch('/api/organizations/o1/coordinates')
      .send({ lat: 50, lng: 100 });
    expect(res.status).toBe(400);

    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'o1' } as never);
    const ok = await request(makeApp(sa))
      .patch('/api/organizations/o1/coordinates')
      .send({ lat: 37.5, lng: 127.0 });
    expect(ok.status).toBe(200);
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('o1', { lat: 37.5, lng: 127.0 });
  });
});
