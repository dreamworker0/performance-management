#!/usr/bin/env node
/**
 * 보안 감사 스크립트 — npm audit 결과를 파싱하여 심각도별 리포트 출력
 * 실행: npm run audit
 *
 * 면제(exemption) 규칙과 판정 로직은 scripts/lib/auditExemptions.ts에 있다.
 * 면제된 항목은 리포트에 항상 출력되고, 만료일이 지나면 자동으로 다시 게이트를 막는다.
 */
import { execSync } from 'child_process';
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

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const TODAY = new Date().toISOString().slice(0, 10);
const { active: ACTIVE_EXEMPTIONS, expired: EXPIRED_EXEMPTIONS } = splitExemptions(EXEMPTIONS, TODAY);
const ACTIVE_GHSA = ACTIVE_EXEMPTIONS.map((e) => e.ghsa);

/** audit JSON에서 심각도 집계 — 면제 규칙을 반영하고 면제 내역을 출력한다. */
function tally(rawJson: string): AuditCounts {
    const audit = JSON.parse(rawJson);
    const vulns: Record<string, AuditVuln> = audit.vulnerabilities || {};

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
const AUDIT_TIMEOUT_MS = 120_000;
const AUDIT_RETRIES = 1;

function isTimeout(err: unknown): boolean {
    const e = err as { code?: string; signal?: string } | null;
    return e?.code === 'ETIMEDOUT' || e?.signal === 'SIGTERM';
}

function runAudit(dir: string, label: string): AuditCounts {
    console.log(`\n🔍 ${label} 보안 감사 (${dir})`);
    console.log('─'.repeat(50));

    for (let attempt = 0; attempt <= AUDIT_RETRIES; attempt += 1) {
        try {
            const result = execSync('npm audit --json', {
                cwd: dir,
                encoding: 'utf-8',
                timeout: AUDIT_TIMEOUT_MS,
                stdio: ['pipe', 'pipe', 'ignore']
            });

            return tally(result);
        } catch (err: unknown) {
            // npm audit는 취약점을 찾으면 비정상 종료 코드를 낸다 — 이때 stdout에 결과가 있다.
            const errorObj = err as { stdout?: string } | null;
            if (errorObj?.stdout) {
                try {
                    return tally(errorObj.stdout);
                } catch {
                    // stdout이 있는데 파싱이 안 되면 재시도해도 같다 — 아래 fail-closed로 간다.
                }
            }

            // 타임아웃만 재시도한다. 다른 실패는 반복해도 결과가 같다.
            if (isTimeout(err) && attempt < AUDIT_RETRIES) {
                console.warn(`   ⏳ audit 타임아웃 — 재시도 ${attempt + 1}/${AUDIT_RETRIES}`);
                continue;
            }

            // 감사 자체가 실패했는데 취약점 0건으로 삼키면 게이트가 무력화된다 — fail-closed.
            const errorMessage = err instanceof Error ? err.message : String(err);
            console.error('   🚨 audit 실행 실패 (fail-closed):', errorMessage.slice(0, 200));
            process.exit(1);
        }
    }

    // 도달 불가 — 루프는 반환하거나 process.exit로 끝난다. 타입 검사를 위해 둔다.
    process.exit(1);
}

console.log('🛡️  보안 감사 리포트');
console.log('═'.repeat(50));

const frontendCounts = runAudit(ROOT, '프론트엔드');
const functionsCounts = runAudit(resolve(ROOT, 'functions'), 'Cloud Functions');
const apiCounts = runAudit(resolve(ROOT, 'api'), 'Cloud Run API');

console.log('\n' + '═'.repeat(50));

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
