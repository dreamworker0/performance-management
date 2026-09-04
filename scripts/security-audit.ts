#!/usr/bin/env node
/**
 * 보안 감사 스크립트 — 취약점을 심각도별로 세어 리포트하고 게이트를 판정한다.
 * 실행: npm run audit
 *
 * 면제(exemption) 규칙과 판정 로직은 scripts/lib/auditExemptions.ts에 있다.
 * 면제된 항목은 리포트에 항상 출력되고, 만료일이 지나면 자동으로 다시 게이트를 막는다.
 *
 * ## 소스가 둘인 이유
 * 1차는 `npm audit`, 2차는 OSV.dev(scripts/lib/osvAudit.ts)다.
 *
 * 이 게이트는 fail-closed다 — 확인하지 못하면 막는다. 옳은 설계지만, 판정 근거가
 * npm advisories 엔드포인트 하나뿐이던 동안에는 그 엔드포인트의 장애가 곧 배포 불능이었다.
 * 2026-09-03에 실제로 그렇게 됐다: npm이 몇 시간 오르내리는 동안 pre-push 훅·CI·배포가
 * 모두 같은 곳을 보느라 배포가 네 번 막혔다. 취약점이 있어서가 아니라 확인이 안 돼서였다.
 *
 * "취약점을 찾았다"와 "확인할 수 없었다"는 전혀 다른 상황인데 코드가 똑같이 취급했다.
 * 이제 1차가 닿지 않으면 2차로 넘어가고, **둘 다 실패할 때만** fail-closed로 떨어진다.
 * 어느 소스로 판정했는지는 리포트에 항상 표시한다 — 조용히 갈아타면 안 된다.
 */
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
    EXEMPTIONS,
    splitExemptions,
    resolveExemptedPackages,
    countBySeverity,
    type AuditCounts,
    type AuditVuln,
} from './lib/auditExemptions';
import {
    auditViaOsv,
    collectLockfilePackages,
    type OsvBatchResponse,
    type OsvFetchDeps,
    type OsvVuln,
    type PackageRef,
} from './lib/osvAudit';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const TODAY = new Date().toISOString().slice(0, 10);
const { active: ACTIVE_EXEMPTIONS, expired: EXPIRED_EXEMPTIONS } = splitExemptions(EXEMPTIONS, TODAY);
const ACTIVE_GHSA = ACTIVE_EXEMPTIONS.map((e) => e.ghsa);

/** audit JSON에서 심각도 집계 — 면제 규칙을 반영하고 면제 내역을 출력한다. */
function tally(rawJson: string): AuditCounts {
    const audit = JSON.parse(rawJson);
    return tallyVulns(audit.vulnerabilities || {});
}

/** 소스와 무관하게 같은 모양의 vulnerabilities 맵을 받아 집계한다(npm audit·OSV 공용). */
function tallyVulns(vulns: Record<string, AuditVuln>): AuditCounts {
    const exempted = resolveExemptedPackages(vulns, ACTIVE_GHSA);
    const { counts, exemptedPackages } = countBySeverity(vulns, exempted);

    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    if (total === 0 && exemptedPackages.length === 0) {
        console.log('   ✅ 취약점 없음');
    } else {
        if (counts.critical > 0) console.log(`   🔴 Critical: ${counts.critical}`);
        if (counts.high > 0) console.log(`   🟠 High: ${counts.high}`);
        if (counts.moderate > 0) console.log(`   🟡 Moderate: ${counts.moderate}`);
        if (counts.low > 0) console.log(`   🟢 Low: ${counts.low}`);
        if (exemptedPackages.length > 0) {
            console.log(`   ⚪ 면제: ${exemptedPackages.join(', ')}`);
        }
    }

    return counts;
}

// npm audit는 의존성 트리를 레지스트리로 보내 조회한다 — 순수 로컬 작업이 아니라
// 네트워크 상태를 탄다. 30초로 잡아 뒀더니 배포 워크플로에서 두 번 연속 ETIMEDOUT으로
// 죽었다. 그 잡은 감사 전에 npm ci를 세 번(root·functions·api) 돌려서 같은 러너의
// 레지스트리 응답이 느려진 상태였다. CI의 보안 감사 잡은 npm ci 한 번 뒤 바로 돌려
// 통과했다 — 취약점 문제가 아니라 여유 시간 문제였다.
//
// 게이트는 fail-closed 그대로 둔다. 타임아웃만 현실적인 값으로 올리고 한 번 재시도한다.
// 60초로 잡는 이유 — 건강한 npm은 5초면 끝난다. 그보다 오래 끄는 건 레지스트리가
// 아픈 상태이고, 그때는 기다리는 것보다 OSV로 넘어가는 편이 빠르고 확실하다.
// 120초로 뒀더니 디렉토리 셋에서 최대 12분이 걸려 CI 보안 감사 잡(10분)이 취소됐다.
const AUDIT_TIMEOUT_MS = 60_000;
const AUDIT_RETRIES = 1;

/** 한 디렉토리라도 대체 소스로 판정했는지 — 마지막 요약에 표시한다. */
let usedFallback = false;

// npm이 아예 응답하지 않는다고 한 번 확인되면 남은 디렉토리에서는 시도하지 않는다.
// 디렉토리가 셋이라 그냥 두면 재시도 포함 240초씩, 12분을 버리고 나서야 대체 소스로 간다.
// 타임아웃은 "레지스트리가 죽었다"는 신호이지 디렉토리별로 달라지는 성질이 아니다.
let npmUnreachable = false;

function isTimeout(err: unknown): boolean {
    const e = err as { code?: string; signal?: string } | null;
    return e?.code === 'ETIMEDOUT' || e?.signal === 'SIGTERM';
}

/** 1차 소스. 결과 JSON 문자열을 돌려주고, 닿지 못하면 null(2차로 넘어간다). */
function tryNpmAudit(dir: string): string | null {
    for (let attempt = 0; attempt <= AUDIT_RETRIES; attempt += 1) {
        try {
            return execSync('npm audit --json', {
                cwd: dir,
                encoding: 'utf-8',
                timeout: AUDIT_TIMEOUT_MS,
                stdio: ['pipe', 'pipe', 'ignore']
            });
        } catch (err: unknown) {
            // npm audit는 취약점을 찾으면 비정상 종료 코드를 낸다 — 이때 stdout에 결과가 있다.
            const stdout = (err as { stdout?: string } | null)?.stdout;
            if (stdout) return stdout;

            // 타임아웃만 재시도한다. 다른 실패는 반복해도 결과가 같다.
            if (isTimeout(err) && attempt < AUDIT_RETRIES) {
                console.warn(`   ⏳ npm audit 타임아웃 — 재시도 ${attempt + 1}/${AUDIT_RETRIES}`);
                continue;
            }
            if (isTimeout(err)) npmUnreachable = true;
            const message = err instanceof Error ? err.message : String(err);
            console.warn(`   ⚠️  npm audit 실패: ${message.slice(0, 120)}`);
            return null;
        }
    }
    return null;
}

// ── 2차 소스: OSV.dev ────────────────────────────────────────────
// 요청 하나가 오래 매달리지 않게 각각 타임아웃을 건다. 여기서 오래 끌면 1차가 죽었을 때
// 게이트가 더 느려지기만 한다.
const OSV_TIMEOUT_MS = 30_000;

async function osvJson<T>(url: string, init?: RequestInit): Promise<T | null> {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(OSV_TIMEOUT_MS) });
    if (!res.ok) return null;
    return (await res.json()) as T;
}

const osvDeps: OsvFetchDeps = {
    async postBatch(packages: PackageRef[]) {
        const body = JSON.stringify({
            queries: packages.map((p) => ({
                package: { name: p.name, ecosystem: 'npm' },
                version: p.version,
            })),
        });
        const res = await osvJson<OsvBatchResponse>('https://api.osv.dev/v1/querybatch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        });
        if (!res) throw new Error('OSV querybatch 응답이 정상이 아니다');
        return res;
    },
    async getVuln(id: string) {
        return osvJson<OsvVuln>(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`);
    },
};

/** 2차 소스. 성공하면 npm audit과 같은 모양의 맵, 닿지 못하면 null. */
async function tryOsvAudit(dir: string): Promise<Record<string, AuditVuln> | null> {
    try {
        const lock = JSON.parse(readFileSync(resolve(dir, 'package-lock.json'), 'utf-8'));
        const packages = collectLockfilePackages(lock);
        if (packages.length === 0) {
            console.warn('   ⚠️  package-lock.json에서 패키지를 읽지 못했다');
            return null;
        }

        const { vulns, unknownSeverity, skippedNonGhsa } = await auditViaOsv(packages, osvDeps);

        // 대체 경로로 판정했다는 사실과 그 한계를 숨기지 않는다.
        if (unknownSeverity.length > 0) {
            console.warn(`   ⚠️  심각도 미상 권고를 high로 집계: ${unknownSeverity.join(', ')}`);
        }
        if (skippedNonGhsa.length > 0) {
            console.log(`   ℹ️  GHSA가 아니라 게이트에서 제외: ${skippedNonGhsa.length}건`);
        }
        return vulns;
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`   ⚠️  OSV 조회 실패: ${message.slice(0, 120)}`);
        return null;
    }
}

async function runAudit(dir: string, label: string): Promise<AuditCounts> {
    console.log(`\n🔍 ${label} 보안 감사 (${dir})`);
    console.log('─'.repeat(50));

    if (npmUnreachable) {
        console.log('   ⏭  npm 레지스트리가 앞서 응답하지 않았다 — 곧바로 대체 소스로 간다');
    } else {
        const raw = tryNpmAudit(dir);
        if (raw !== null) {
            try {
                return tally(raw);
            } catch {
                console.warn('   ⚠️  npm audit 결과를 해석하지 못했다 — OSV로 넘어간다');
            }
        }
    }

    console.log('   ↪ 대체 소스(OSV.dev)로 판정한다');
    const vulns = await tryOsvAudit(dir);
    if (vulns !== null) {
        usedFallback = true;
        return tallyVulns(vulns);
    }

    // 두 소스가 모두 닿지 않았다. 취약점 0건으로 삼키면 게이트가 무력화된다 — fail-closed.
    console.error('   🚨 npm audit·OSV 모두 실패 (fail-closed) — 취약점 여부를 판정할 수 없다');
    process.exit(1);
}

console.log('🛡️  보안 감사 리포트');
console.log('═'.repeat(50));

const frontendCounts = await runAudit(ROOT, '프론트엔드');
const functionsCounts = await runAudit(resolve(ROOT, 'functions'), 'Cloud Functions');
const apiCounts = await runAudit(resolve(ROOT, 'api'), 'Cloud Run API');

console.log('\n' + '═'.repeat(50));

// 대체 소스로 판정했다면 요약에도 남긴다. 게이트 판정(Critical·High)은 두 소스가 같지만
// 숫자를 그대로 비교하면 어긋나 보인다 — 이유를 적어 두지 않으면 다음 사람이 헛디딘다.
if (usedFallback) {
    console.log('\n↪ 일부 디렉토리는 npm audit이 닿지 않아 OSV.dev로 판정했다 (GHSA 기준).');
    console.log('  npm audit은 취약 패키지에 더해 그것을 경유하는 의존 패키지까지 세지만');
    console.log('  OSV는 직접 취약한 패키지만 센다. 같은 트리라도 총계가 작게 나온다 —');
    console.log('  게이트 판정(Critical·High 유무)은 같다.');
}

// 면제 내역을 항상 드러낸다 — 조용히 잊히면 면제가 아니라 구멍이 된다.
if (ACTIVE_EXEMPTIONS.length > 0) {
    console.log('\n⚪ 적용 중인 면제 (scripts/lib/auditExemptions.ts)');
    for (const e of ACTIVE_EXEMPTIONS) {
        console.log(`   - ${e.ghsa} (${e.package}) — ${e.expires}까지`);
    }
}
if (EXPIRED_EXEMPTIONS.length > 0) {
    console.log('\n⏰ 만료된 면제 — 재검토 필요 (이제 게이트에 다시 반영됨)');
    for (const e of EXPIRED_EXEMPTIONS) {
        console.log(`   - ${e.ghsa} (${e.package}) — ${e.expires} 만료`);
    }
}

const totalCritical = frontendCounts.critical + functionsCounts.critical + apiCounts.critical;
const totalHigh = frontendCounts.high + functionsCounts.high + apiCounts.high;
const totalModerate = frontendCounts.moderate + functionsCounts.moderate + apiCounts.moderate;

if (totalCritical > 0) {
    console.log(`\n🚨 Critical 취약점 ${totalCritical}개 발견! 즉시 조치 필요`);
    process.exit(1);
} else if (totalHigh > 0) {
    // High도 게이트 실패 — 업그레이드는 breaking change 검증 후 별도 PR로 처리한다.
    console.log(`\n🚨 High 취약점 ${totalHigh}개 발견! 조치 전까지 게이트 실패 처리`);
    process.exit(1);
} else if (totalModerate > 0) {
    console.log(`\n⚠️  Moderate 취약점 ${totalModerate}개 — 백로그로 관리 (게이트 통과)`);
} else {
    console.log('\n✅ 심각한 취약점 없음');
}
