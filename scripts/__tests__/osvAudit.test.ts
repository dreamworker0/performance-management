import { describe, it, expect } from 'vitest';
import {
    collectLockfilePackages,
    isRegistryResolved,
    mapOsvSeverity,
    buildVulnRecord,
    auditViaOsv,
    chunk,
    OSV_BATCH_SIZE,
    type OsvVuln,
    type PackageRef,
} from '../lib/osvAudit';
import { resolveExemptedPackages, countBySeverity } from '../lib/auditExemptions';

describe('collectLockfilePackages', () => {
    it('packages 경로에서 이름과 버전을 뽑는다', () => {
        const lock = {
            packages: {
                '': { name: 'root', version: '1.0.0' },
                'node_modules/react': { version: '19.0.0' },
                'node_modules/@sentry/node': { version: '10.70.0' },
            },
        };
        expect(collectLockfilePackages(lock)).toEqual([
            { name: 'react', version: '19.0.0' },
            { name: '@sentry/node', version: '10.70.0' },
        ]);
    });

    it('중첩 node_modules는 마지막 구간을 이름으로 삼는다', () => {
        const lock = {
            packages: {
                'node_modules/a/node_modules/@scope/b': { version: '2.0.0' },
            },
        };
        expect(collectLockfilePackages(lock)).toEqual([{ name: '@scope/b', version: '2.0.0' }]);
    });

    it('루트·링크·버전 없는 항목은 뺀다', () => {
        const lock = {
            packages: {
                '': { version: '1.0.0' },
                'node_modules/linked': { version: '1.0.0', link: true },
                'node_modules/noversion': { resolved: 'x' },
                'node_modules/ok': { version: '3.0.0' },
            },
        };
        expect(collectLockfilePackages(lock)).toEqual([{ name: 'ok', version: '3.0.0' }]);
    });

    it('같은 이름·버전이 여러 경로에 있어도 한 번만 담는다', () => {
        const lock = {
            packages: {
                'node_modules/dup': { version: '1.0.0' },
                'node_modules/a/node_modules/dup': { version: '1.0.0' },
                'node_modules/b/node_modules/dup': { version: '2.0.0' },
            },
        };
        expect(collectLockfilePackages(lock)).toEqual([
            { name: 'dup', version: '1.0.0' },
            { name: 'dup', version: '2.0.0' },
        ]);
    });

    it('packages가 없으면 빈 배열이다', () => {
        expect(collectLockfilePackages({})).toEqual([]);
        expect(collectLockfilePackages(null)).toEqual([]);
    });

    it('레지스트리 밖에서 설치된 의존성은 뺀다', () => {
        // 실제 사례: xlsx는 SheetJS 자체 CDN에서 온다. GitHub 권고의 영향 범위가
        // "전 버전"으로 남아 있어(레지스트리에 수정본이 없다) 그대로 물으면 High가 뜨는데,
        // npm audit은 이런 의존성을 아예 조회하지 않는다. 범위를 맞춰야 판정이 일치한다.
        const lock = {
            packages: {
                'node_modules/xlsx': {
                    version: '0.20.3',
                    resolved: 'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz',
                },
                'node_modules/react': {
                    version: '19.0.0',
                    resolved: 'https://registry.npmjs.org/react/-/react-19.0.0.tgz',
                },
            },
        };
        expect(collectLockfilePackages(lock)).toEqual([{ name: 'react', version: '19.0.0' }]);
    });
});

describe('isRegistryResolved', () => {
    it('레지스트리와 흔한 미러는 통과시킨다', () => {
        expect(isRegistryResolved('https://registry.npmjs.org/react/-/react-19.0.0.tgz')).toBe(true);
        expect(isRegistryResolved('https://registry.yarnpkg.com/x/-/x-1.0.0.tgz')).toBe(true);
        expect(isRegistryResolved('https://registry.npmmirror.com/x/-/x-1.0.0.tgz')).toBe(true);
    });

    it('resolved가 없으면 레지스트리로 본다 — 구형 lockfile·번들 의존성', () => {
        expect(isRegistryResolved(undefined)).toBe(true);
        expect(isRegistryResolved('')).toBe(true);
    });

    it('CDN·git·file은 뺀다', () => {
        expect(isRegistryResolved('https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz')).toBe(false);
        expect(isRegistryResolved('git+ssh://git@github.com/o/r.git#abc')).toBe(false);
        expect(isRegistryResolved('file:../local-pkg')).toBe(false);
        expect(isRegistryResolved('https://github.com/o/r/archive/v1.tgz')).toBe(false);
    });
});

describe('mapOsvSeverity', () => {
    it.each([
        ['CRITICAL', 'critical'],
        ['HIGH', 'high'],
        ['MODERATE', 'moderate'],
        ['MEDIUM', 'moderate'],
        ['LOW', 'low'],
    ])('%s → %s', (label, expected) => {
        expect(mapOsvSeverity({ id: 'GHSA-x', database_specific: { severity: label } })).toBe(expected);
    });

    it('심각도가 없거나 모르는 값이면 null이다', () => {
        expect(mapOsvSeverity({ id: 'GHSA-x' })).toBeNull();
        expect(mapOsvSeverity({ id: 'GHSA-x', database_specific: {} })).toBeNull();
        expect(mapOsvSeverity({ id: 'GHSA-x', database_specific: { severity: '이상한값' } })).toBeNull();
    });
});

describe('buildVulnRecord', () => {
    const detail = (id: string, severity?: string, withdrawn?: string): OsvVuln => ({
        id,
        ...(severity ? { database_specific: { severity } } : {}),
        ...(withdrawn ? { withdrawn } : {}),
    });

    it('npm audit과 같은 모양으로 만든다', () => {
        const { vulns } = buildVulnRecord(
            new Map([['react-router', ['GHSA-aaaa-bbbb-cccc']]]),
            new Map([['GHSA-aaaa-bbbb-cccc', detail('GHSA-aaaa-bbbb-cccc', 'HIGH')]]),
        );
        expect(vulns).toEqual({
            'react-router': {
                severity: 'high',
                via: [{ url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' }],
            },
        });
    });

    it('한 패키지에 권고가 여럿이면 가장 높은 심각도를 쓴다', () => {
        const { vulns } = buildVulnRecord(
            new Map([['pkg', ['GHSA-low', 'GHSA-crit', 'GHSA-mod']]]),
            new Map([
                ['GHSA-low', detail('GHSA-low', 'LOW')],
                ['GHSA-crit', detail('GHSA-crit', 'CRITICAL')],
                ['GHSA-mod', detail('GHSA-mod', 'MODERATE')],
            ]),
        );
        expect(vulns.pkg.severity).toBe('critical');
        expect(vulns.pkg.via).toHaveLength(3);
    });

    it('철회된 권고는 세지 않는다', () => {
        const { vulns } = buildVulnRecord(
            new Map([['pkg', ['GHSA-gone']]]),
            new Map([['GHSA-gone', detail('GHSA-gone', 'CRITICAL', '2026-01-01T00:00:00Z')]]),
        );
        expect(vulns).toEqual({});
    });

    it('심각도를 모르는 GHSA는 high로 세고 이름을 남긴다', () => {
        // 낮게 봐주면 게이트에 구멍이 난다 — fail-closed.
        const { vulns, unknownSeverity } = buildVulnRecord(
            new Map([['pkg', ['GHSA-mystery']]]),
            new Map([['GHSA-mystery', detail('GHSA-mystery')]]),
        );
        expect(vulns.pkg.severity).toBe('high');
        expect(unknownSeverity).toEqual(['GHSA-mystery']);
    });

    it('상세를 아예 못 받은 GHSA도 high로 센다', () => {
        const { vulns, unknownSeverity } = buildVulnRecord(
            new Map([['pkg', ['GHSA-missing']]]),
            new Map(),
        );
        expect(vulns.pkg.severity).toBe('high');
        expect(unknownSeverity).toEqual(['GHSA-missing']);
    });

    it('GHSA가 아닌 항목은 게이트에서 빼고 따로 보고한다', () => {
        // OSV는 npm audit보다 넓다. 그대로 세면 대체 경로가 본 경로보다 엄격해져서
        // 같은 커밋이 npm 상태에 따라 통과했다 막혔다 한다.
        const { vulns, skippedNonGhsa } = buildVulnRecord(
            new Map([['pkg', ['CVE-2026-0001', 'PYSEC-2026-1']]]),
            new Map(),
        );
        expect(vulns).toEqual({});
        expect(skippedNonGhsa).toEqual(['CVE-2026-0001', 'PYSEC-2026-1']);
    });
});

describe('면제 규칙이 OSV 결과에도 그대로 걸린다', () => {
    // 두 소스가 같은 모양을 내놓는 것이 이 설계의 핵심이다. 모양이 어긋나면
    // npm이 죽었을 때만 면제가 풀려 배포가 막힌다 — 가장 나쁜 순간에.
    it('면제된 GHSA는 OSV 경로에서도 집계에서 빠진다', () => {
        const { vulns } = buildVulnRecord(
            new Map([
                ['react-router', ['GHSA-qwww-vcr4-c8h2']],
                ['other-pkg', ['GHSA-real-issue']],
            ]),
            new Map([
                ['GHSA-qwww-vcr4-c8h2', { id: 'GHSA-qwww-vcr4-c8h2', database_specific: { severity: 'HIGH' } }],
                ['GHSA-real-issue', { id: 'GHSA-real-issue', database_specific: { severity: 'HIGH' } }],
            ]),
        );

        const exempted = resolveExemptedPackages(vulns, ['GHSA-qwww-vcr4-c8h2']);
        const { counts, exemptedPackages } = countBySeverity(vulns, exempted);

        expect(exemptedPackages).toEqual(['react-router']);
        expect(counts.high).toBe(1); // other-pkg만 남는다
    });
});

describe('auditViaOsv', () => {
    function makeDeps(
        vulnsByName: Record<string, string[]>,
        details: Record<string, OsvVuln> = {},
    ) {
        const batches: PackageRef[][] = [];
        const detailCalls: string[] = [];
        return {
            batches,
            detailCalls,
            deps: {
                async postBatch(packages: PackageRef[]) {
                    batches.push(packages);
                    return {
                        results: packages.map((p) => ({
                            vulns: (vulnsByName[p.name] ?? []).map((id) => ({ id })),
                        })),
                    };
                },
                async getVuln(id: string) {
                    detailCalls.push(id);
                    return details[id] ?? null;
                },
            },
        };
    }

    it('취약한 패키지만 결과에 담는다', async () => {
        const { deps } = makeDeps(
            { bad: ['GHSA-1111-2222-3333'] },
            { 'GHSA-1111-2222-3333': { id: 'GHSA-1111-2222-3333', database_specific: { severity: 'MODERATE' } } },
        );
        const out = await auditViaOsv(
            [{ name: 'good', version: '1.0.0' }, { name: 'bad', version: '2.0.0' }],
            deps,
        );
        expect(Object.keys(out.vulns)).toEqual(['bad']);
        expect(out.vulns.bad.severity).toBe('moderate');
    });

    it('질의를 OSV_BATCH_SIZE 단위로 쪼개 보낸다', async () => {
        const packages = Array.from({ length: OSV_BATCH_SIZE + 3 }, (_, i) => ({
            name: `p${i}`,
            version: '1.0.0',
        }));
        const { deps, batches } = makeDeps({});
        await auditViaOsv(packages, deps);
        expect(batches).toHaveLength(2);
        expect(batches[0]).toHaveLength(OSV_BATCH_SIZE);
        expect(batches[1]).toHaveLength(3);
    });

    it('같은 권고를 여러 패키지가 물어도 상세는 한 번만 받는다', async () => {
        const { deps, detailCalls } = makeDeps(
            { a: ['GHSA-shared'], b: ['GHSA-shared'] },
            { 'GHSA-shared': { id: 'GHSA-shared', database_specific: { severity: 'LOW' } } },
        );
        await auditViaOsv([{ name: 'a', version: '1.0.0' }, { name: 'b', version: '1.0.0' }], deps);
        expect(detailCalls).toEqual(['GHSA-shared']);
    });

    it('GHSA가 아닌 권고는 상세를 받지 않는다 — 게이트 대상이 아니다', async () => {
        const { deps, detailCalls } = makeDeps({ a: ['CVE-2026-9999'] });
        const out = await auditViaOsv([{ name: 'a', version: '1.0.0' }], deps);
        expect(detailCalls).toEqual([]);
        expect(out.skippedNonGhsa).toEqual(['CVE-2026-9999']);
    });

    it('같은 패키지가 버전 여럿으로 설치돼 있으면 권고를 합친다', async () => {
        const { deps } = makeDeps(
            { dup: ['GHSA-x'] },
            { 'GHSA-x': { id: 'GHSA-x', database_specific: { severity: 'HIGH' } } },
        );
        const out = await auditViaOsv(
            [{ name: 'dup', version: '1.0.0' }, { name: 'dup', version: '2.0.0' }],
            deps,
        );
        expect(out.vulns.dup.via).toHaveLength(1);
    });
});

describe('chunk', () => {
    it('크기대로 자른다', () => {
        expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    });

    it('빈 배열은 빈 결과다', () => {
        expect(chunk([], 10)).toEqual([]);
    });

    it('크기가 0 이하면 던진다 — 무한 루프 방지', () => {
        expect(() => chunk([1], 0)).toThrow();
    });
});
