import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import type { Request, Response, NextFunction } from 'express';
import {
  importCategoryRows,
  listTeamsForImport,
  createTeamForImport,
  type CategoryImportRow,
} from '../services/importService.js';
import { createPreRegisteredBatch } from '../services/preRegisteredService.js';

const router = Router();

// 경량 CSV 파서 (RFC 4180 준수, 쉼표/큰따옴표/줄바꿈 완벽 지원)
function parseCSV(text: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [];
  let col = '';
  let inQuotes = false;

  const normalizedText = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < normalizedText.length; i++) {
    const char = normalizedText[i];
    const nextChar = normalizedText[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        col += '"';
        i++; // 이중 따옴표 건너뜀
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      row.push(col.trim());
      col = '';
    } else if (char === '\n' && !inQuotes) {
      row.push(col.trim());
      if (row.length > 0 && !(row.length === 1 && row[0] === '')) {
        result.push(row);
      }
      row = [];
      col = '';
    } else {
      col += char;
    }
  }

  if (col !== '' || row.length > 0) {
    row.push(col.trim());
    result.push(row);
  }

  return result;
}

const ImportBodySchema = z.object({
  csvText: z.string(),
  dryRun: z.boolean().default(true),
  year: z.number().int().min(2000).max(2100).optional(),
});

// ── 카테고리(관항목) CSV 임포트 ──────────────────────────────────
// CSV 컬럼: 대분류, 중분류, 소분류, 세목, 유료여부(유료/무료), 내부사업여부(Y/N)
router.post('/categories', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { csvText, dryRun, year: bodyYear } = ImportBodySchema.parse(req.body);
    const year = bodyYear ?? (req.query.year ? parseInt(req.query.year as string, 10) : new Date().getFullYear());
    const rows = parseCSV(csvText);

    if (rows.length < 2) {
      res.status(400).json({ error: '데이터가 비어있거나 헤더만 존재합니다.' });
      return;
    }

    const dataRows = rows.slice(1);

    const errors: Array<{ row: number; reason: string }> = [];
    const validRows: CategoryImportRow[] = [];

    for (let i = 0; i < dataRows.length; i++) {
      const row = dataRows[i]!;
      const rowNo = i + 2; // 1-based index + header offset

      const 대 = row[0]?.trim() || '';
      const 중 = row[1]?.trim() || '';
      const 소 = row[2]?.trim() || '';
      const 세 = row[3]?.trim() || '';
      const 유료 = row[4]?.trim() || '';

      if (!대) {
        errors.push({ row: rowNo, reason: '대분류가 비어있습니다.' });
        continue;
      }

      // 분류 계층 path 생성
      const path: string[] = [대];
      if (중) path.push(중);
      if (소) path.push(소);
      if (세) path.push(세);

      // 4단계 깊이 정책 확인 (최대 4단계)
      if (path.length > 4) {
        errors.push({ row: rowNo, reason: '분류가 4단계를 초과할 수 없습니다.' });
        continue;
      }

      let isPaid: boolean | null = null;
      if (유료 === '유료') isPaid = true;
      else if (유료 === '무료') isPaid = false;

      validRows.push({
        row: rowNo,
        path,
        isPaid,
      });
    }

    if (dryRun) {
      res.json({
        success: errors.length === 0,
        totalRows: dataRows.length,
        validCount: validRows.length,
        errorCount: errors.length,
        errors,
      });
      return;
    }

    // 실제 등록 프로세스 (트랜잭션)
    const createdCount = await importCategoryRows(r.organizationId, year, validRows);

    res.json({
      success: true,
      createdCount,
    });

  } catch (err) { next(err); }
});

// ── 직원(User) CSV 임포트 ─────────────────────────────────────────
// CSV 컬럼: 이름, 이메일, 전화번호, 부서명, 역할(admin/employee/instructor)
router.post('/users', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { csvText, dryRun } = ImportBodySchema.parse(req.body);
    const rows = parseCSV(csvText);

    if (rows.length < 2) {
      res.status(400).json({ error: '데이터가 비어있거나 헤더만 존재합니다.' });
      return;
    }

    const dataRows = rows.slice(1);
    const errors: Array<{ row: number; reason: string }> = [];
    const validRows: Array<{
      row: number;
      name: string;
      email: string;
      phone: string | null;
      teamName: string | null;
      role: 'admin' | 'teamLeader' | 'employee' | 'instructor';
    }> = [];

    // 부서(Team) 사전 매칭용 로드
    const teams = await listTeamsForImport(r.organizationId);
    const teamByName = new Map(teams.map((t) => [t.name.trim(), t.id]));

    for (let i = 0; i < dataRows.length; i++) {
      const row = dataRows[i]!;
      const rowNo = i + 2;

      const name = row[0]?.trim() || '';
      const email = row[1]?.trim() || '';
      const phone = row[2]?.trim() || null;
      const teamName = row[3]?.trim() || null;
      const roleStr = row[4]?.trim() || 'employee';

      if (!name) {
        errors.push({ row: rowNo, reason: '이름이 비어있습니다.' });
        continue;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.push({ row: rowNo, reason: '유효한 이메일이 아닙니다.' });
        continue;
      }
      // PG 칸 길이(name 50·email 255) — Firestore 때는 제한이 없어 넘쳐도 들어갔다.
      if (name.length > 50) {
        errors.push({ row: rowNo, reason: '이름은 50자 이내여야 합니다.' });
        continue;
      }
      if (email.length > 255) {
        errors.push({ row: rowNo, reason: '이메일이 너무 깁니다.' });
        continue;
      }

      let role: 'admin' | 'teamLeader' | 'employee' | 'instructor' = 'employee';
      if (roleStr === 'admin' || roleStr === '관리자') role = 'admin';
      else if (roleStr === 'teamLeader' || roleStr === '팀장') role = 'teamLeader';
      else if (roleStr === 'instructor' || roleStr === '강사') role = 'instructor';

      validRows.push({
        row: rowNo,
        name,
        email: email.toLowerCase(),
        phone,
        teamName,
        role,
      });
    }

    if (dryRun) {
      res.json({
        success: errors.length === 0,
        totalRows: dataRows.length,
        validCount: validRows.length,
        errorCount: errors.length,
        errors,
      });
      return;
    }

    // 실제 등록 — 사전 등록(PG, 2026-10-14 Firestore에서 이관) + 없는 부서/팀은 만든다.
    // 역할 칸은 저장하지 않는다: 가입 때 역할은 신청자 여부로 정해져 예전에도 아무도 읽지 않았다.
    const toInsert: Array<{ name: string; email: string; teamId: string | null }> = [];
    for (const item of validRows) {
      let teamId: string | null = null;
      if (item.teamName) {
        let tid = teamByName.get(item.teamName);
        if (!tid) {
          // 존재하지 않는 팀은 실시간 생성
          const newTeam = await createTeamForImport(r.organizationId, item.teamName);
          tid = newTeam.id;
          teamByName.set(item.teamName, tid);
        }
        teamId = tid;
      }

      toInsert.push({ name: item.name, email: item.email, teamId });
    }

    const { inserted, skippedDuplicates } = await createPreRegisteredBatch(r.organizationId, toInsert);

    res.json({
      success: true,
      preRegisteredCount: inserted,
      // 이미 사전 등록됐거나 CSV 안에서 겹친 이메일
      skippedDuplicateCount: skippedDuplicates,
    });

  } catch (err) { next(err); }
});

export default router;
