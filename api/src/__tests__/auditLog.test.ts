import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * 감사 로그 계약 테스트.
 *
 * 지키려는 것 셋:
 *  1. 5개 고위험 행위마다 정확한 action 으로 기록이 남는다.
 *  2. **기록 실패가 본 작업을 막지 않는다** — 감사 로그를 못 남겼다고 실적 삭제가
 *     실패하면 사용자는 영문을 모른 채 막힌다. recordAudit 은 throw 하지 않는다.
 *  3. **PII 원문이 metadata 에 들어가지 않는다** — 감사 로그가 두 번째 유출 경로가
 *     되면 안 된다. 특히 이용자 내보내기·일괄 등록처럼 개인정보를 다루는 경로.
 */

const createMock = vi.fn();

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    auditLog: {
      create: (args: unknown) => createMock(args),
    },
  },
}));

const { recordAudit, AuditAction } = await import('../services/auditLogService.js');

beforeEach(() => {
  createMock.mockReset();
  createMock.mockResolvedValue({ id: 'audit-1' });
});

describe('recordAudit — 5개 고위험 행위', () => {
  it.each([
    ['PERFORMANCE_BULK_DELETE', '실적 일괄 삭제'],
    ['CLIENT_PII_EXPORT', '이용자 개인정보 내보내기'],
    ['USER_ROLE_CHANGE', '사용자 권한 변경'],
    ['ORGANIZATION_DECISION', '기관 승인·거절'],
    ['CLIENT_BULK_CREATE', '이용자 일괄 등록'],
    ['PERFORMANCE_EXPORT', '실적 내보내기'],
    ['CLIENT_DELETE', '이용자 영구 삭제'],
    ['NOTICE_DELETE', '보낸 공지 삭제'],
  ])('%s (%s) 를 기록한다', async (action) => {
    await recordAudit({
      organizationId: 'org-1',
      action: action as keyof typeof AuditAction,
      actorUid: 'uid-1',
    });

    expect(createMock).toHaveBeenCalledTimes(1);
    const arg = createMock.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(arg.data.action).toBe(action);
    expect(arg.data.actorUid).toBe('uid-1');
    expect(arg.data.organizationId).toBe('org-1');
  });

  it('AuditAction 은 9개뿐이다 — 범위를 좁게 유지한다', () => {
    // 늘리려면 의도적으로 이 테스트를 고쳐야 한다. 무심코 넓히면 노이즈가 늘고
    // 정작 봐야 할 행위가 묻힌다.
    //
    // CLIENT_MERGE 는 2026-09-06 에 늘렸다. 중복 이용자 병합은 실적·상담·등록명단을
    // 다른 이용자로 옮기고 중복 실적을 지운 뒤 원본을 종결하는 **되돌리기 어려운**
    // 행위다 — 나중에 "이 사람 실적이 왜 저쪽에 있지"를 되짚으려면 기록이 필요하다.
    //
    // CLIENT_DELETE 는 2026-09-12 보안 감사에서 늘렸다. 이용자 영구 삭제는 이용자·
    // 프로필과 소프트 삭제된 실적까지 실제로 지우는데 기록이 없었다 — 덜 위험한
    // 내보내기·일괄 등록·병합은 모두 남기고 있었으니 일관성도 맞지 않았다.
    // 탈취된 관리자 계정이나 내부자가 지웠을 때 무엇이 사라졌는지 되짚을 수단이다.
    //
    // PERFORMANCE_EXPORT 는 2026-09-16 에 늘렸다. 실적 엑셀에는 이용자 이름·이용자번호가
    // 줄줄이 들어가는데, 덜 위험한 이용자 목록 내보내기(CLIENT_PII_EXPORT)는 남기면서
    // 이쪽은 아무 기록이 없었다. 여기에는 **사유**도 함께 받는다.
    //
    // ORGANIZATION_PURGE 는 2026-10-05 에 늘렸다. 기관 영구 삭제가 purgedAt 표시만 하던 것을
    // 실제 데이터 파기로 바꾸면서 되돌릴 수 없는 행위가 됐다 — 누가 어느 기관을 파기했고
    // 표별로 몇 건이 사라졌는지 남긴다(organizationPurgeService).
    //
    // PARTNER_MERGE 는 2026-10-10 에 늘렸다(사용자 확정). 단체에 유형을 여러 개 붙이게 되면서
    // 유형마다 따로 등록해 둔 같은 단체를 합치는 기능이 생겼다. 실적을 다른 단체로 옮기고 원본을
    // 지우는 되돌리기 어려운 행위라 이용자 병합(CLIENT_MERGE)과 같은 기준으로 남긴다.
    //
    // CLIENT_DETAIL_VIEW 는 2026-12-12 에 늘렸다(사용자 확정). 휴대폰 직원 화면에 "이용자 찾기"
    // 탭이 생겨 직원이 상세(연락처·주소 원문)를 여는 길이 넓어졌다. 목록에서는 가리는 연락처가
    // 상세에서 풀리므로, 관리자가 아닌 사람이 연 것만 남긴다(routes/clients.ts GET /:id).
    //
    // NOTICE_DELETE 는 2026-12-25 에 늘렸다(사용자 요청). 보낸 공지를 지우면 모든 직원의 공지 목록·
    // 알림에서 함께 사라지고 되돌릴 수 없다. 제목·내용은 이용자 이름이 섞일 수 있어 남기지 않는다.
    expect(Object.keys(AuditAction).sort()).toEqual([
      'CLIENT_BULK_CREATE',
      'CLIENT_DELETE',
      'CLIENT_DETAIL_VIEW',
      'CLIENT_MERGE',
      'CLIENT_PII_EXPORT',
      'NOTICE_DELETE',
      'ORGANIZATION_DECISION',
      'ORGANIZATION_PURGE',
      'PARTNER_MERGE',
      'PERFORMANCE_BULK_DELETE',
      'PERFORMANCE_EXPORT',
      'USER_ROLE_CHANGE',
    ]);
  });
});

describe('recordAudit — 기록 실패가 본 작업을 막지 않는다', () => {
  it('DB 쓰기가 실패해도 throw 하지 않는다', async () => {
    createMock.mockRejectedValue(new Error('DB 연결 끊김'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      recordAudit({
        organizationId: 'org-1',
        action: AuditAction.PERFORMANCE_BULK_DELETE,
        actorUid: 'uid-1',
      }),
    ).resolves.toBeUndefined();

    // 조용히 사라지지는 않는다 — 에러 로그는 남는다.
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('감사 테이블이 아예 없어도(P2021) 삼킨다', async () => {
    // 마이그레이션 적용 전에 새 코드가 배포되는 순간이 실제로 존재한다
    // (additive 는 migrate_only → deploy_only 순서라 정상 경로에선 없지만,
    //  롤백 중이나 순서가 어긋나면 생긴다).
    createMock.mockRejectedValue(Object.assign(new Error('table does not exist'), { code: 'P2021' }));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      recordAudit({ organizationId: null, action: AuditAction.CLIENT_PII_EXPORT, actorUid: 'u' }),
    ).resolves.toBeUndefined();

    spy.mockRestore();
  });
});

describe('recordAudit — 선택 필드 처리', () => {
  it('슈퍼관리자 행위는 organizationId 가 null 이다', async () => {
    await recordAudit({
      organizationId: null,
      action: AuditAction.ORGANIZATION_DECISION,
      actorUid: 'sa-1',
      targetType: 'Organization',
      targetId: 'org-9',
      metadata: { decision: 'approved' },
    });

    const arg = createMock.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(arg.data.organizationId).toBeNull();
    expect(arg.data.targetId).toBe('org-9');
    expect(arg.data.metadata).toEqual({ decision: 'approved' });
  });

  it('생략한 필드는 null 로 저장된다 (undefined 가 새어 나가지 않는다)', async () => {
    await recordAudit({
      organizationId: 'org-1',
      action: AuditAction.CLIENT_BULK_CREATE,
      actorUid: 'uid-1',
    });

    const arg = createMock.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(arg.data.actorName).toBeNull();
    expect(arg.data.actorEmail).toBeNull();
    expect(arg.data.targetType).toBeNull();
    expect(arg.data.targetId).toBeNull();
    expect(arg.data.targetCount).toBeNull();
  });
});

describe('감사 로그가 새 PII 유출 경로가 되지 않는다', () => {
  /**
   * 라우트가 넘기는 metadata 에 개인정보 이름이 섞이지 않는지 소스에서 확인한다.
   * 값 자체를 런타임에 검사할 수는 없으므로(무엇이 PII 인지 알 수 없다),
   * **호출부가 PII 필드 이름을 metadata 에 쓰지 않는다**는 계약을 정적으로 고정한다.
   */
  it('recordAudit 호출부의 metadata 에 PII 필드명이 없다', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join, resolve } = await import('node:path');
    const { fileURLToPath } = await import('node:url');

    const SRC = resolve(fileURLToPath(new URL('..', import.meta.url)));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir)) {
        const p = join(dir, e);
        if (statSync(p).isDirectory()) {
          if (e !== '__tests__') walk(p);
        } else if (e.endsWith('.ts')) files.push(p);
      }
    };
    walk(SRC);

    // 이용자·직원 개인정보 필드 이름 — 이것들이 metadata 에 담기면 감사 로그가
    // 암호화되지 않은 두 번째 사본이 된다.
    const PII_KEYS = /\b(phone|address|birthDate|email|clientName|applicantEmail|applicantPhone)\s*:/;

    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/recordAudit\(\{[\s\S]*?\n\s*\}\);/g)) {
        const block = m[0];
        const meta = block.match(/metadata:\s*\{[\s\S]*?\}/);
        if (meta && PII_KEYS.test(meta[0])) {
          offenders.push(`${f.split(/[\\/]/).slice(-2).join('/')}: ${meta[0].replace(/\s+/g, ' ')}`);
        }
      }
    }

    expect(offenders, `metadata 에 PII 필드명이 있다:\n${offenders.join('\n')}`).toEqual([]);
  });
});
