/**
 * 같은 단계의 사업 분류 노드 두 개를 하나로 합친다 (예: 대분류 "서비스제공사업" → "서비스제공팀").
 *
 * 실행 (기본은 dry-run — 아무것도 바꾸지 않고 계획만 출력한다):
 *   cd api && npx tsx scripts/merge-category-nodes.ts --from=서비스제공사업 --into=서비스제공팀
 *   cd api && npx tsx scripts/merge-category-nodes.ts --from=... --into=... --org=<id> --year=2026 --apply
 *
 * 왜 이 스크립트가 필요한가: 화면에서 이름만 바꾸면 같은 경로가 둘이 되어 409로 막힌다
 * (routes/categories.ts PATCH). 합치려면 하위 항목을 옮기고 빈 껍데기를 지워야 하는데,
 * 그 기능은 화면에 없다.
 *
 * 안전성:
 * - 실적(performance_records)은 사업 ID로 붙어 있다. 하위 항목을 옮기는 것만으로는
 *   실적이 한 건도 움직이지 않는다 — 경로 문자열(path)만 다시 쓰인다.
 * - 양쪽에 **같은 이름의 사업(leaf)** 이 있을 때만 실적 이관이 필요해지고, 그때는
 *   부분 UNIQUE 인덱스(perf_individual_unique 등) 때문에 중복이 충돌할 수 있다.
 *   그래서 기본은 거부하고, --allow-record-move 를 줘야 진행한다.
 * - 적용 전에 백업을 떠 둔다:  gh workflow run pg-backup.yml
 */
import { pathToFileURL } from 'node:url';
import { prisma } from '../src/lib/prisma.js';

interface Args {
  from: string;
  into: string;
  organizationId?: string;
  year?: number;
  apply: boolean;
  allowRecordMove: boolean;
}

function parseArgs(): Args {
  const out: Partial<Args> = { apply: false, allowRecordMove: false };
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--from=')) out.from = arg.slice('--from='.length);
    else if (arg.startsWith('--into=')) out.into = arg.slice('--into='.length);
    else if (arg.startsWith('--org=')) out.organizationId = arg.slice('--org='.length);
    else if (arg.startsWith('--year=')) out.year = parseInt(arg.slice('--year='.length), 10);
    else if (arg === '--apply') out.apply = true;
    else if (arg === '--allow-record-move') out.allowRecordMove = true;
    else throw new Error(`알 수 없는 인자: ${arg}`);
  }
  if (!out.from || !out.into) throw new Error('--from=<옮길 이름> --into=<받을 이름> 가 필요합니다.');
  if (out.from === out.into) throw new Error('--from 과 --into 가 같습니다.');
  return out as Args;
}

interface Node {
  id: string;
  parentId: string | null;
  name: string;
  level: number;
  path: string;
  isLeaf: boolean;
}

interface Move { id: string; name: string; oldPath: string; newPath: string; newParentId: string }
interface LeafConflict { fromId: string; intoId: string; fromPath: string; intoPath: string }
interface StructConflict { fromPath: string; reason: string }

interface Plan {
  moves: Move[];
  leafConflicts: LeafConflict[];
  structConflicts: StructConflict[];
  /** 자식을 모두 넘긴 뒤 지워질 껍데기 노드 (깊은 것부터) */
  deletes: Node[];
}

/**
 * from 트리를 into 트리에 겹쳐 놓는 계획을 만든다.
 * 이름이 겹치지 않는 가지는 통째로 옮기고, 겹치면 한 단계 더 내려가 재귀한다.
 */
export function buildPlan(fromNode: Node, intoNode: Node, childrenOf: Map<string, Node[]>): Plan {
  const plan: Plan = { moves: [], leafConflicts: [], structConflicts: [], deletes: [] };

  function walk(from: Node, into: Node) {
    const intoChildren = childrenOf.get(into.id) ?? [];
    for (const child of childrenOf.get(from.id) ?? []) {
      const twin = intoChildren.find((c) => c.name === child.name);
      if (!twin) {
        // 받는 쪽에 같은 이름이 없다 → 가지째 그대로 옮긴다 (자손은 path 접두사만 갈린다)
        plan.moves.push({
          id: child.id,
          name: child.name,
          oldPath: child.path,
          newPath: `${into.path}/${child.name}`,
          newParentId: into.id,
        });
      } else if (child.isLeaf !== twin.isLeaf) {
        // 한쪽은 사업(leaf), 한쪽은 상위 단계 — 구조가 달라 자동으로 합칠 수 없다
        plan.structConflicts.push({
          fromPath: child.path,
          reason: `받는 쪽 ${twin.path} 은(는) ${twin.isLeaf ? '사업(leaf)' : '상위 단계'}인데 옮길 쪽은 ${child.isLeaf ? '사업(leaf)' : '상위 단계'}다`,
        });
      } else if (child.isLeaf) {
        // 사업끼리 이름이 같다 → 실적을 옮겨야 한다
        plan.leafConflicts.push({ fromId: child.id, intoId: twin.id, fromPath: child.path, intoPath: twin.path });
      } else {
        walk(child, twin);
      }
    }
    // 후위 순회 — 자식을 다 처리한 뒤 껍데기를 지운다
    plan.deletes.push(from);
  }

  walk(fromNode, intoNode);
  return plan;
}

/** 실적 이관 시 부분 UNIQUE 인덱스에 걸릴 행을 미리 찾는다. */
async function findRecordDuplicates(organizationId: string, fromId: string, intoId: string) {
  const [fromRows, intoRows] = await Promise.all([
    prisma.performanceRecord.findMany({
      where: { organizationId, categoryId: fromId },
      select: { id: true, recordType: true, clientId: true, partnerId: true, participantUserId: true, date: true, session: true },
    }),
    prisma.performanceRecord.findMany({
      where: { organizationId, categoryId: intoId },
      select: { recordType: true, clientId: true, partnerId: true, participantUserId: true, date: true, session: true },
    }),
  ]);
  const keyOf = (r: { recordType: string; clientId: string | null; partnerId: string | null; participantUserId: string | null; date: Date; session: number }) => {
    const d = r.date.toISOString().slice(0, 10);
    if (r.recordType === 'INDIVIDUAL' || r.recordType === 'ATTENDANCE') return r.clientId ? `C|${r.clientId}|${d}|${r.session}` : null;
    if (r.recordType === 'PARTNER') return r.partnerId ? `P|${r.partnerId}|${d}|${r.session}` : null;
    if (r.recordType === 'STAFF') return r.participantUserId ? `S|${r.participantUserId}|${d}|${r.session}` : null;
    return null; // AGGREGATE 는 유일성 제약 없음
  };
  const intoKeys = new Set(intoRows.map(keyOf).filter((k): k is string => k !== null));
  const dups = fromRows.filter((r) => { const k = keyOf(r); return k !== null && intoKeys.has(k); });
  return { total: fromRows.length, dups: dups.length };
}

async function main() {
  const args = parseArgs();

  // 접속 대상 식별 — 자격증명은 절대 출력하지 않는다
  try {
    const u = new URL(process.env.DATABASE_URL ?? '');
    console.log(`접속 대상: host=${u.hostname.split('.')[0]}… db=${u.pathname.replace(/^\//, '')}`);
  } catch { console.log('접속 대상: DATABASE_URL 미설정/파싱 실패'); }
  console.log(`전체 실적 행: ${await prisma.performanceRecord.count()}  (운영이면 수천 건, 개발 브랜치면 0)\n`);

  const named = await prisma.category.findMany({
    where: {
      name: { in: [args.from, args.into] },
      ...(args.organizationId ? { organizationId: args.organizationId } : {}),
      ...(args.year ? { fiscalYear: args.year } : {}),
    },
    select: { id: true, organizationId: true, fiscalYear: true, name: true, level: true },
  });
  if (named.length === 0) { console.log('해당 이름의 항목이 없습니다.'); return; }

  const orgs = await prisma.organization.findMany({
    where: { id: { in: Array.from(new Set(named.map((n) => n.organizationId))) } },
    select: { id: true, name: true },
  });
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));

  const scopes = Array.from(new Set(named.map((n) => `${n.organizationId}|${n.fiscalYear}`)))
    .map((k) => { const [orgId, y] = k.split('|') as [string, string]; return { orgId, year: parseInt(y, 10) }; })
    .sort((a, b) => a.orgId.localeCompare(b.orgId) || a.year - b.year);

  if (args.apply && (!args.organizationId || !args.year)) {
    throw new Error('--apply 에는 --org= 와 --year= 를 반드시 지정해야 합니다 (여러 기관·연도를 한 번에 바꾸지 않는다).');
  }
  if (args.apply && scopes.length !== 1) {
    throw new Error(`--apply 대상이 ${scopes.length}개로 좁혀지지 않았습니다.`);
  }

  for (const { orgId, year } of scopes) {
    // --apply 에 그대로 복사해 넣을 수 있도록 기관 ID를 인자 형태로 찍는다.
    // (아래 FROM/INTO 줄의 id= 는 분류 노드 ID다 — 혼동하면 대상 0건으로 조용히 끝난다)
    console.log(`━━━ ${orgName.get(orgId) ?? '?'} · ${year}년도  --org=${orgId} --year=${year} ━━━`);

    const all: Node[] = await prisma.category.findMany({
      where: { organizationId: orgId, fiscalYear: year },
      select: { id: true, parentId: true, name: true, level: true, path: true, isLeaf: true },
      orderBy: { path: 'asc' },
    });
    const childrenOf = new Map<string, Node[]>();
    for (const n of all) {
      if (!n.parentId) continue;
      const list = childrenOf.get(n.parentId) ?? [];
      list.push(n);
      childrenOf.set(n.parentId, list);
    }

    const fromCands = all.filter((n) => n.name === args.from);
    const intoCands = all.filter((n) => n.name === args.into);
    if (fromCands.length !== 1 || intoCands.length !== 1) {
      console.log(`  대상이 유일하지 않다 — "${args.from}" ${fromCands.length}개 / "${args.into}" ${intoCands.length}개. 건너뜀\n`);
      continue;
    }
    const fromNode = fromCands[0]!;
    const intoNode = intoCands[0]!;
    if (fromNode.level !== intoNode.level) {
      console.log(`  ⚠️ 단계가 다르다 (${fromNode.level} vs ${intoNode.level}). 건너뜀\n`);
      continue;
    }
    console.log(`  FROM ${fromNode.path} (level ${fromNode.level}, id=${fromNode.id})`);
    console.log(`  INTO ${intoNode.path} (level ${intoNode.level}, id=${intoNode.id})\n`);

    const plan = buildPlan(fromNode, intoNode, childrenOf);

    // 옮겨질 가지에 걸린 실적·명단 건수 (참고용 — 이 실적들은 실제로 움직이지 않는다)
    const movedSubtreeLeafIds = all
      .filter((n) => plan.moves.some((m) => n.path === m.oldPath || n.path.startsWith(m.oldPath + '/')) && n.isLeaf)
      .map((n) => n.id);
    const [movedRecords, movedEnrollments] = await Promise.all([
      movedSubtreeLeafIds.length ? prisma.performanceRecord.count({ where: { organizationId: orgId, categoryId: { in: movedSubtreeLeafIds } } }) : 0,
      movedSubtreeLeafIds.length ? prisma.programEnrollment.count({ where: { organizationId: orgId, categoryId: { in: movedSubtreeLeafIds } } }) : 0,
    ]);

    console.log(`  [옮길 가지] ${plan.moves.length}개 · 그 아래 사업 ${movedSubtreeLeafIds.length}개 · 실적 ${movedRecords}건 · 출석 명단 ${movedEnrollments}건`);
    for (const m of plan.moves) console.log(`    ${m.oldPath}\n      → ${m.newPath}`);
    if (plan.moves.length === 0) console.log('    (없음)');

    if (plan.structConflicts.length > 0) {
      console.log(`\n  [구조 충돌] ${plan.structConflicts.length}건 — 자동 병합 불가, 사람이 판단해야 한다`);
      for (const c of plan.structConflicts) console.log(`    ${c.fromPath} : ${c.reason}`);
    }

    if (plan.leafConflicts.length > 0) {
      console.log(`\n  [사업 이름 충돌] ${plan.leafConflicts.length}건 — 실적을 옮겨야 한다`);
      for (const c of plan.leafConflicts) {
        const { total, dups } = await findRecordDuplicates(orgId, c.fromId, c.intoId);
        console.log(`    ${c.fromPath}  →  ${c.intoPath}`);
        console.log(`      옮길 실적 ${total}건, 그중 중복으로 충돌할 행 ${dups}건${dups > 0 ? '  ← 이건 수작업 확인이 필요하다' : ''}`);
      }
    }

    console.log(`\n  [삭제될 껍데기] ${plan.deletes.length}개`);
    for (const d of plan.deletes) console.log(`    ${d.path}`);

    // 받는 쪽이 사업(leaf)인데 자식을 얻으면, 실적이 붙은 노드가 상위 단계로 바뀌어 트리가 깨진다.
    const intoWouldBecomeParent = intoNode.isLeaf && plan.moves.length > 0;
    if (intoWouldBecomeParent) {
      console.log(`  ⚠️ 받는 쪽 ${intoNode.path} 이(가) 사업(leaf)인데 하위 항목을 받게 된다 — 이 경우는 사람이 판단해야 한다.`);
    }

    const blocked = plan.structConflicts.length > 0 || intoWouldBecomeParent || (plan.leafConflicts.length > 0 && !args.allowRecordMove);
    console.log('');
    if (!args.apply) {
      console.log(blocked
        ? '  → dry-run. 충돌이 있어 --apply 만으로는 진행되지 않는다 (위 목록을 먼저 정리하거나 --allow-record-move 필요).'
        : '  → dry-run. 이대로 좋으면 --org=… --year=… --apply 를 붙여 다시 실행한다.');
      continue;
    }
    if (blocked) throw new Error('충돌이 있어 중단한다. 위 목록을 확인하라.');

    // ── 실제 적용 ────────────────────────────────────────────────
    await prisma.$transaction(async (tx) => {
      // 1) 겹치지 않는 가지를 옮긴다 — 노드 자신 + 자손 path 접두사 교체
      for (const m of plan.moves) {
        await tx.category.update({
          where: { id: m.id },
          data: { parentId: m.newParentId, path: m.newPath },
        });
        // ⚠️ oldPath.length + 1 은 Prisma가 bigint로 바인딩한다. Postgres에
        // substring(varchar, bigint) 오버로드가 없어 ::int 캐스트가 없으면 42883이 난다.
        await tx.$executeRaw`
          UPDATE categories
          SET path = ${m.newPath} || SUBSTRING(path FROM ${m.oldPath.length + 1}::int)
          WHERE "organizationId" = ${orgId}
            AND "fiscalYear" = ${year}
            AND path LIKE ${m.oldPath + '/%'}
        `;
      }

      // 2) 이름이 같은 사업끼리는 실적·명단을 살아남는 쪽으로 옮긴다
      for (const c of plan.leafConflicts) {
        await tx.performanceRecord.updateMany({
          where: { organizationId: orgId, categoryId: c.fromId },
          data: { categoryId: c.intoId },
        });
        await tx.programEnrollment.updateMany({
          where: { organizationId: orgId, categoryId: c.fromId },
          data: { categoryId: c.intoId },
        });
        await tx.category.delete({ where: { id: c.fromId } });
      }

      // 3) 자식을 다 넘긴 껍데기를 깊은 것부터 지운다.
      //    계획이 어긋나 자식이 남아 있으면 지우지 않고 트랜잭션을 되돌린다 —
      //    FK로 어차피 막히지만, 무엇이 남았는지 이름으로 알려 주는 편이 진단에 낫다.
      for (const d of plan.deletes) {
        const left = await tx.category.count({ where: { parentId: d.id } });
        if (left > 0) throw new Error(`${d.path} 아래에 항목이 ${left}개 남아 있어 지울 수 없다 — 전체를 되돌린다.`);
        await tx.category.delete({ where: { id: d.id } });
      }

      // 4) 받는 쪽이 자식을 얻었다면 leaf 플래그를 내린다
      if (plan.moves.length > 0) {
        await tx.category.update({ where: { id: intoNode.id }, data: { isLeaf: false } });
      }
    });

    console.log('  ✅ 적용 완료.');
    const after = await prisma.category.findMany({
      where: { organizationId: orgId, fiscalYear: year, path: { startsWith: intoNode.path } },
      select: { path: true, isLeaf: true },
      orderBy: { path: 'asc' },
    });
    console.log(`\n  [병합 후 ${intoNode.path}] 노드 ${after.length}개`);
    for (const n of after) console.log(`    ${n.path}${n.isLeaf ? '  ←사업' : ''}`);
    const leftover = await prisma.category.count({ where: { organizationId: orgId, fiscalYear: year, name: args.from } });
    console.log(`\n  "${args.from}" 잔여 노드: ${leftover}개 (0이어야 한다)`);
  }
}

// 직접 실행할 때만 돈다 — buildPlan 을 import 해서 계획 로직만 검증할 수 있게 둔다.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((e) => { console.error('실패:', e instanceof Error ? e.message : e); process.exitCode = 1; })
    .finally(() => prisma.$disconnect());
}
