import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { recordAudit, AuditAction } from '../services/auditLogService.js';
import { prisma } from '../lib/prisma.js';
import { requireAnyPagePermission, scopeCategoriesForRole, type AuthenticatedRequest } from '../middleware/auth.js';
import type { Request, Response, NextFunction } from 'express';
import { DateParam } from '../lib/dateParam.js';
import { assertStatsScope, MAX_EXPORT_RECORDS } from '../lib/statsGuard.js';

const router = Router();

// CSV는 실적 화면 또는 이용자 화면에서 내려받는다 — 둘 중 하나의 read면 허용.
// (clients 라우터의 /export와 같은 기준)
router.use(requireAnyPagePermission(['records', 'read'], ['clients', 'read']));

// 내보내기 쿼리 검증 — 날짜는 YYYY-MM-DD, 잘못된 날짜는 400으로 차단 (lib/dateParam.ts 공용)
const DateStr = DateParam;
// 기간은 필수다. 예전에는 생략 가능해서 기관의 전 기간 실적이 관계 5개와 함께
// 통째로 메모리에 올라왔다 — 저장소에서 가장 큰 단일 조회 위험이었다.
const ExportQuerySchema = z.object({
  from: DateStr,
  to: DateStr,
  categoryId: z.string().min(1).optional(),
});

// 엑셀은 =·+·-·@·탭·CR로 시작하는 셀을 수식으로 실행한다. 비고·이름은 사용자가 적는 값이라
// 앞에 작은따옴표를 붙여 텍스트로 만든다(OWASP CSV Injection). 빈 값 자리표시 '-'는 수식이 아니다.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

// CSV 특수 기호 이스케이프 헬퍼
function escapeCSV(val: unknown): string {
  if (val === null || val === undefined) return '';
  let str = String(val);
  if (str !== '-' && FORMULA_PREFIX.test(str)) str = `'${str}`;
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    str = '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

// ── 실적 CSV 내보내기 ─────────────────────────────────────────────
router.get('/performance.csv', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const parsed = ExportQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: '내보낼 기간(from·to)을 YYYY-MM-DD 형식으로 지정해주세요.' });
      return;
    }
    const { from, to, categoryId } = parsed.data;

    // 날짜 및 카테고리 필터링 조건 구축
    const where: Prisma.PerformanceRecordWhereInput = {
      organizationId: r.organizationId,
    };

    // 역할 스코프: instructor·teamLeader는 담당 사업(leaf)의 실적만 내보낼 수 있다.
    // 목록 조회(getPerformanceRecordsList)와 동일한 규칙을 적용해 CSV로 담당 밖
    // 이용자 실명·이용자번호가 유출되는 것을 막는다. admin 이상은 scope가 비어 전체 허용.
    const scope = await scopeCategoriesForRole(r.organizationId, r.role, r.uid, undefined, r.teamId);
    if (scope.id) {
      where.categoryId = scope.id as Prisma.StringFilter;
    }

    where.date = { gte: new Date(from), lte: new Date(to) };

    if (categoryId) {
      // 카테고리가 지정된 경우 하위 노드까지 다 가져올 수 있도록 descendant 조회
      const selectedCategory = await prisma.category.findFirst({
        where: { id: categoryId, organizationId: r.organizationId },
      });
      if (selectedCategory) {
        where.category = {
          path: { startsWith: selectedCategory.path },
        };
      }
    }

    // 조회 전에 규모를 먼저 센다. 넘치면 CSV를 만들다 인스턴스가 죽는 대신
    // 범위를 좁히라고 안내한다(lib/statsGuard.ts).
    await assertStatsScope(where as Record<string, unknown>, MAX_EXPORT_RECORDS);

    const records = await prisma.performanceRecord.findMany({
      where,
      include: {
        category: { select: { path: true, name: true } },
        client: { select: { name: true, clientNumber: true } },
        participant: { select: { name: true, email: true } },
        partner: { select: { name: true } },
        createdBy: { select: { name: true } },
      },
      orderBy: [{ date: 'desc' }, { session: 'asc' }],
    });

    // CSV 헤더
    const headers = [
      '날짜',
      '회차',
      '사업분류(경로)',
      '실적유형',
      '참여자/대상',
      '인원수(단체/집계)',
      '유료여부',
      '작성자',
      '비고(note)',
    ];

    const csvRows = [headers.map(escapeCSV).join(',')];

    for (const rec of records) {
      let targetName = '-';
      let countText = '-';

      if (rec.recordType === 'INDIVIDUAL' || rec.recordType === 'ATTENDANCE') {
        targetName = rec.client ? `${rec.client.name}(${rec.client.clientNumber})` : '-';
      } else if (rec.recordType === 'STAFF') {
        targetName = rec.participant ? `${rec.participant.name}(직원)` : '-';
      } else if (rec.recordType === 'PARTNER') {
        targetName = rec.partner ? `${rec.partner.name}(단체)` : '-';
        countText = String(rec.headCount ?? 0);
      } else if (rec.recordType === 'AGGREGATE') {
        targetName = '단순집계';
        const freeMale = rec.freeMaleCount ?? 0;
        const freeFemale = rec.freeFemaleCount ?? 0;
        const paidMale = rec.paidMaleCount ?? 0;
        const paidFemale = rec.paidFemaleCount ?? 0;
        countText = `무료(남:${freeMale}/여:${freeFemale}), 유료(남:${paidMale}/여:${paidFemale})`;
      }

      const row = [
        rec.date.toISOString().slice(0, 10),
        `${rec.session}회차`,
        rec.category.path,
        rec.recordType,
        targetName,
        countText,
        rec.isPaid ? '유료' : '무료',
        rec.createdBy.name,
        rec.note || '',
      ];

      csvRows.push(row.map(escapeCSV).join(','));
    }

    // 본 작업(조회)이 끝난 뒤에 남긴다. 기록 실패는 내보내기를 막지 않는다.
    // 이용자 실명·이용자번호가 나가는 경로다 — metadata 에는 범위만 남기고 값은 남기지 않는다.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.PERFORMANCE_EXPORT,
      actorUid: r.uid,
      targetType: 'PerformanceRecord',
      targetCount: records.length,
      metadata: {
        format: 'csv',
        from,
        to,
        scope: categoryId ? 'category' : 'all',
        ...(categoryId ? { categoryId } : {}),
      },
    });

    // Excel 한글 깨짐 방지 UTF-8 BOM 추가 (\ufeff)
    const csvContent = '\ufeff' + csvRows.join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=performance_records_${new Date().toISOString().slice(0, 10)}.csv`);
    res.status(200).send(csvContent);

  } catch (err) { next(err); }
});

export default router;
