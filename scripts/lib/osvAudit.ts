// npm audit이 닿지 않을 때 쓰는 대체 취약점 조회 — OSV.dev.
//
// 왜 필요한가
//   보안 감사 게이트는 fail-closed다(scripts/security-audit.ts). 옳은 설계지만, 지금까지
//   판정 근거가 npm의 advisories 엔드포인트 **하나뿐**이었다. 2026-09-03 npm 장애 때
//   그 엔드포인트만 몇 시간 오르내렸고, pre-push 훅·CI·배포가 전부 같은 곳을 보기 때문에
//   배포가 네 번 막혔다. 취약점이 발견돼서가 아니라 "확인할 수 없어서"였다.
//
//   그 둘은 전혀 다른 상황인데 코드가 똑같이 취급하고 있었다. 이 모듈은 두 번째 소스를
//   붙여 "확인할 수 없음"을 드물게 만든다. 게이트를 약하게 만들지 않는다 — 두 소스가
//   **모두** 실패할 때만 fail-closed로 떨어진다.
//
// 왜 OSV.dev인가
//   npm 레지스트리와 완전히 독립된 인프라(Google 운영)이고, GitHub Advisory Database를
//   그대로 싣는다. npm audit도 같은 GHSA를 근거로 삼으므로 판정 기준이 어긋나지 않는다.
//   실제로 npm 엔드포인트가 죽어 있던 시각에 OSV는 1.4초에 응답했다.
//
// 판정 범위를 GHSA로 좁히는 이유
//   OSV는 npm audit보다 넓은 데이터(CVE·PYSEC 등)를 담는다. 그대로 세면 대체 경로가
//   본 경로보다 엄격해져서, 같은 커밋이 npm 상태에 따라 통과했다 막혔다 한다.
//   그래서 GHSA만 게이트에 반영하고 나머지는 리포트에만 남긴다.

import type { AuditVuln, Severity } from './auditExemptions';

export interface PackageRef {
    name: string;
    version: string;
}

/** OSV 취약점 객체 — 우리가 보는 필드만. */
export interface OsvVuln {
    id: string;
    withdrawn?: string;
    database_specific?: { severity?: string };
}

/** querybatch 응답 — 질의 순서와 results 순서가 1:1로 대응한다. */
export interface OsvBatchResponse {
    results: Array<{ vulns?: Array<{ id: string }> }>;
}

/** OSV querybatch 한 번에 보낼 수 있는 질의 수 상한. */
export const OSV_BATCH_SIZE = 500;

/**
 * npm 레지스트리(또는 그 미러)에서 설치된 의존성인지.
 *
 * 레지스트리 밖에서 온 패키지를 OSV에 물으면 안 되는 이유 — 이 저장소의 xlsx가 실례다.
 * SheetJS는 npm을 떠나 자체 CDN(cdn.sheetjs.com)으로 옮겼고, 그래서 GitHub 권고
 * GHSA-5pgg-2g8v-p4x9·GHSA-4r6h-8v6p-xvw6의 영향 범위가 `introduced: 0`에 fixed 없이,
 * 즉 "전 버전 영향"으로 남아 있다. 레지스트리에 수정본이 올라온 적이 없어서다.
 * 실제로는 우리가 쓰는 0.20.3이 두 권고 모두의 수정본인데, 이름+버전으로 물으면
 * OSV는 High 2건을 돌려준다.
 *
 * npm audit은 이런 의존성을 애초에 조회 대상에서 뺀다(레지스트리 신원이 없다).
 * 대체 소스도 같은 범위를 봐야 판정이 소스에 따라 달라지지 않는다 — 그게 이 함수의 목적이다.
 * resolved가 없으면 레지스트리로 본다(구형 lockfile·번들 의존성).
 */
export function isRegistryResolved(resolved: unknown): boolean {
    if (typeof resolved !== 'string' || resolved === '') return true;
    let url: URL;
    try {
        url = new URL(resolved);
    } catch {
        return false; // file:·git+ssh: 등 — 레지스트리가 아니다
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    // registry.npmjs.org 및 흔한 미러(registry.yarnpkg.com·registry.npmmirror.com 등)
    return url.host === 'registry.npmjs.org' || url.host.startsWith('registry.');
}

/**
 * package-lock.json(v2·v3)에서 (이름, 버전) 목록을 뽑는다.
 *
 * packages 맵의 키는 "node_modules/react", "node_modules/@scope/pkg",
 * "node_modules/a/node_modules/b" 같은 경로다. 이름은 마지막 "node_modules/" 뒤 전부다.
 * 루트 항목("")과 워크스페이스 링크(link: true), 버전 없는 항목,
 * 레지스트리 밖에서 설치된 항목은 뺀다.
 * 같은 (이름, 버전)이 여러 경로에 중복으로 설치돼 있으면 한 번만 담는다.
 */
export function collectLockfilePackages(lock: unknown): PackageRef[] {
    const packages = (lock as { packages?: Record<string, unknown> } | null)?.packages;
    if (!packages || typeof packages !== 'object') return [];

    const seen = new Set<string>();
    const out: PackageRef[] = [];

    for (const [path, rawEntry] of Object.entries(packages)) {
        if (path === '') continue; // 루트 프로젝트 자신

        const entry = rawEntry as { version?: unknown; link?: unknown; resolved?: unknown } | null;
        const version = entry?.version;
        if (typeof version !== 'string' || version === '') continue;
        if (entry?.link === true) continue; // 워크스페이스 심볼릭 링크
        if (!isRegistryResolved(entry?.resolved)) continue; // 레지스트리 밖 — npm audit도 뺀다

        const marker = 'node_modules/';
        const idx = path.lastIndexOf(marker);
        if (idx === -1) continue;
        const name = path.slice(idx + marker.length);
        if (name === '') continue;

        const key = `${name}@${version}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ name, version });
    }

    return out;
}

const SEVERITY_BY_LABEL: Record<string, Severity> = {
    CRITICAL: 'critical',
    HIGH: 'high',
    MODERATE: 'moderate',
    MEDIUM: 'moderate',
    LOW: 'low',
};

/**
 * OSV 취약점의 심각도를 우리 등급으로 옮긴다.
 * GitHub이 검수한 권고는 database_specific.severity를 싣는다. 없으면 null —
 * 호출부가 fail-closed 쪽(high)으로 올려 세고 리포트에 이름을 남긴다.
 */
export function mapOsvSeverity(vuln: OsvVuln): Severity | null {
    const label = vuln.database_specific?.severity;
    if (typeof label !== 'string') return null;
    return SEVERITY_BY_LABEL[label.toUpperCase()] ?? null;
}

export interface OsvVulnRecord {
    /** npm audit의 vulnerabilities와 같은 모양 — 면제 판정 로직을 그대로 재사용한다. */
    vulns: Record<string, AuditVuln>;
    /** GHSA인데 심각도를 못 읽은 것 — high로 세고 여기에 이름을 남긴다. */
    unknownSeverity: string[];
    /** GHSA가 아니라 게이트에서 뺀 것 — 리포트용. */
    skippedNonGhsa: string[];
}

/**
 * 패키지별 취약점 ID 목록과 ID별 상세를 합쳐 npm audit과 같은 모양으로 만든다.
 *
 * via에 GHSA 주소를 넣는 이유: resolveExemptedPackages가 via[].url에서 GHSA를 찾아
 * 면제를 판정한다. 같은 모양으로 만들어 두면 면제 규칙이 두 소스에 똑같이 적용된다.
 *
 * 한 패키지에 권고가 여럿이면 가장 높은 심각도를 그 패키지의 등급으로 삼는다
 * (npm audit도 같은 방식이다).
 */
export function buildVulnRecord(
    pkgToVulnIds: Map<string, string[]>,
    vulnById: Map<string, OsvVuln>,
): OsvVulnRecord {
    const order: Severity[] = ['low', 'moderate', 'high', 'critical'];
    const vulns: Record<string, AuditVuln> = {};
    const unknownSeverity: string[] = [];
    const skippedNonGhsa: string[] = [];

    for (const [pkg, ids] of pkgToVulnIds) {
        let worst: Severity | null = null;
        const via: Array<{ url: string }> = [];

        for (const id of ids) {
            if (!id.startsWith('GHSA-')) {
                if (!skippedNonGhsa.includes(id)) skippedNonGhsa.push(id);
                continue;
            }
            const detail = vulnById.get(id);
            if (detail?.withdrawn) continue; // 철회된 권고는 세지 않는다

            let severity = detail ? mapOsvSeverity(detail) : null;
            if (severity === null) {
                // 심각도를 모르면 낮게 봐주지 않는다 — fail-closed.
                severity = 'high';
                if (!unknownSeverity.includes(id)) unknownSeverity.push(id);
            }

            via.push({ url: `https://github.com/advisories/${id}` });
            if (worst === null || order.indexOf(severity) > order.indexOf(worst)) {
                worst = severity;
            }
        }

        if (worst !== null) {
            vulns[pkg] = { severity: worst, via };
        }
    }

    return { vulns, unknownSeverity, skippedNonGhsa };
}

/** 질의 목록을 OSV_BATCH_SIZE 단위로 자른다. */
export function chunk<T>(items: T[], size: number): T[][] {
    if (size <= 0) throw new Error('chunk size must be positive');
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
}

/** 네트워크 호출을 주입받는다 — 조립 로직을 실제 통신 없이 검증하기 위해서다. */
export interface OsvFetchDeps {
    /** querybatch 한 묶음. results는 질의 순서와 1:1로 대응해야 한다. */
    postBatch(packages: PackageRef[]): Promise<OsvBatchResponse>;
    /** 권고 상세. 못 받으면 null — 호출부가 fail-closed로 high 처리한다. */
    getVuln(id: string): Promise<OsvVuln | null>;
}

/**
 * OSV로 취약점을 조회해 npm audit과 같은 모양으로 돌려준다.
 *
 * 상세 조회는 querybatch가 찾아낸 **서로 다른 권고 수**만큼만 한다. 패키지가 수백 개라도
 * 실제 권고는 수십 개 수준이라 요청이 폭증하지 않는다.
 */
export async function auditViaOsv(
    packages: PackageRef[],
    deps: OsvFetchDeps,
): Promise<OsvVulnRecord> {
    const pkgToVulnIds = new Map<string, string[]>();
    const allIds = new Set<string>();

    for (const batch of chunk(packages, OSV_BATCH_SIZE)) {
        const res = await deps.postBatch(batch);
        const results = res?.results ?? [];

        batch.forEach((pkg, i) => {
            const ids = (results[i]?.vulns ?? []).map((v) => v.id);
            if (ids.length === 0) return;

            // 같은 패키지가 버전 여럿으로 설치돼 있으면 권고를 합친다.
            const merged = new Set(pkgToVulnIds.get(pkg.name) ?? []);
            for (const id of ids) {
                merged.add(id);
                allIds.add(id);
            }
            pkgToVulnIds.set(pkg.name, [...merged]);
        });
    }

    const vulnById = new Map<string, OsvVuln>();
    for (const id of allIds) {
        if (!id.startsWith('GHSA-')) continue; // 게이트 대상이 아니라 상세를 받을 이유가 없다
        const detail = await deps.getVuln(id);
        if (detail) vulnById.set(id, detail);
    }

    return buildVulnRecord(pkgToVulnIds, vulnById);
}
