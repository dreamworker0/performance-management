// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
    EXEMPTIONS,
    splitExemptions,
    resolveExemptedPackages,
    countBySeverity,
    type AuditVuln,
} from '../../../scripts/lib/auditExemptions';

// GHSA 권고를 흉내낸 via 객체
function advisory(ghsa: string) {
    return { url: `https://github.com/advisories/${ghsa}` };
}

describe('auditExemptions', () => {
    describe('splitExemptions — 만료 처리', () => {
        const rules = [
            { ghsa: 'GHSA-aaaa-aaaa-aaaa', package: 'p1', reason: 'r', expires: '2026-12-31' },
            { ghsa: 'GHSA-bbbb-bbbb-bbbb', package: 'p2', reason: 'r', expires: '2026-01-01' },
        ];

        it('만료일이 지난 면제는 active에서 빠진다', () => {
            const { active, expired } = splitExemptions(rules, '2026-08-06');
            expect(active.map((e) => e.ghsa)).toEqual(['GHSA-aaaa-aaaa-aaaa']);
            expect(expired.map((e) => e.ghsa)).toEqual(['GHSA-bbbb-bbbb-bbbb']);
        });

        it('만료일 당일은 아직 유효하다', () => {
            const { active } = splitExemptions(rules, '2026-01-01');
            expect(active.map((e) => e.ghsa)).toContain('GHSA-bbbb-bbbb-bbbb');
        });
    });

    describe('resolveExemptedPackages', () => {
        it('직접 권고가 면제 GHSA면 그 패키지는 면제된다', () => {
            const vulns: Record<string, AuditVuln> = {
                'react-router': { severity: 'high', via: [advisory('GHSA-qwww-vcr4-c8h2')] },
            };
            const exempted = resolveExemptedPackages(vulns, ['GHSA-qwww-vcr4-c8h2']);
            expect(exempted.has('react-router')).toBe(true);
        });

        it('면제 목록에 없는 GHSA는 면제되지 않는다', () => {
            const vulns: Record<string, AuditVuln> = {
                undici: { severity: 'high', via: [advisory('GHSA-8xcm-r25x-g524')] },
            };
            const exempted = resolveExemptedPackages(vulns, ['GHSA-qwww-vcr4-c8h2']);
            expect(exempted.size).toBe(0);
        });

        it('권고가 여러 건이고 일부만 면제면 면제하지 않는다 (fail-closed)', () => {
            const vulns: Record<string, AuditVuln> = {
                mixed: {
                    severity: 'high',
                    via: [advisory('GHSA-qwww-vcr4-c8h2'), advisory('GHSA-zzzz-zzzz-zzzz')],
                },
            };
            const exempted = resolveExemptedPackages(vulns, ['GHSA-qwww-vcr4-c8h2']);
            expect(exempted.has('mixed')).toBe(false);
        });

        it('면제된 패키지만 경유해 취약한 패키지도 면제된다 (전이)', () => {
            const vulns: Record<string, AuditVuln> = {
                'react-router': { severity: 'high', via: [advisory('GHSA-qwww-vcr4-c8h2')] },
                'react-router-dom': { severity: 'high', via: ['react-router'] },
            };
            const exempted = resolveExemptedPackages(vulns, ['GHSA-qwww-vcr4-c8h2']);
            expect(exempted.has('react-router-dom')).toBe(true);
        });

        it('면제되지 않은 패키지를 경유하면 전이 면제도 안 된다', () => {
            const vulns: Record<string, AuditVuln> = {
                'react-router': { severity: 'high', via: [advisory('GHSA-qwww-vcr4-c8h2')] },
                other: { severity: 'high', via: [advisory('GHSA-zzzz-zzzz-zzzz')] },
                consumer: { severity: 'high', via: ['react-router', 'other'] },
            };
            const exempted = resolveExemptedPackages(vulns, ['GHSA-qwww-vcr4-c8h2']);
            expect(exempted.has('consumer')).toBe(false);
        });

        it('via가 비어 있으면 근거를 알 수 없으므로 면제하지 않는다', () => {
            const vulns: Record<string, AuditVuln> = { mystery: { severity: 'high', via: [] } };
            const exempted = resolveExemptedPackages(vulns, ['GHSA-qwww-vcr4-c8h2']);
            expect(exempted.size).toBe(0);
        });

        it('활성 면제가 없으면 아무것도 면제하지 않는다 (만료 후 게이트 복귀)', () => {
            const vulns: Record<string, AuditVuln> = {
                'react-router': { severity: 'high', via: [advisory('GHSA-qwww-vcr4-c8h2')] },
            };
            expect(resolveExemptedPackages(vulns, []).size).toBe(0);
        });
    });

    describe('countBySeverity', () => {
        const vulns: Record<string, AuditVuln> = {
            'react-router': { severity: 'high', via: [advisory('GHSA-qwww-vcr4-c8h2')] },
            'react-router-dom': { severity: 'high', via: ['react-router'] },
            undici: { severity: 'high', via: [advisory('GHSA-8xcm-r25x-g524')] },
            esbuild: { severity: 'moderate', via: [advisory('GHSA-moderate-1')] },
        };

        it('면제된 패키지는 카운트에서 빠지고 목록으로 보고된다', () => {
            const exempted = resolveExemptedPackages(vulns, ['GHSA-qwww-vcr4-c8h2']);
            const { counts, exemptedPackages } = countBySeverity(vulns, exempted);

            expect(counts.high).toBe(1); // undici만 남음
            expect(counts.moderate).toBe(1);
            expect(exemptedPackages.sort()).toEqual(['react-router', 'react-router-dom']);
        });

        it('면제가 없으면 전부 카운트된다', () => {
            const { counts, exemptedPackages } = countBySeverity(vulns, new Set());
            expect(counts.high).toBe(3);
            expect(exemptedPackages).toEqual([]);
        });
    });

    describe('EXEMPTIONS 항목 규칙', () => {
        it('모든 면제는 GHSA 식별자·근거·만료일을 갖는다', () => {
            for (const e of EXEMPTIONS) {
                expect(e.ghsa).toMatch(/^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/);
                expect(e.reason.length).toBeGreaterThan(20); // 한 줄 근거로는 불충분
                expect(e.expires).toMatch(/^\d{4}-\d{2}-\d{2}$/);
                expect(e.package.length).toBeGreaterThan(0);
            }
        });

        it('면제 기간은 1년을 넘기지 않는다 (재검토 강제)', () => {
            const limit = new Date();
            limit.setFullYear(limit.getFullYear() + 1);
            const limitStr = limit.toISOString().slice(0, 10);
            for (const e of EXEMPTIONS) {
                expect(e.expires <= limitStr).toBe(true);
            }
        });
    });
});
