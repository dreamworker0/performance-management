// npm audit 결과에 적용할 취약점 면제(exemption) 규칙과 판정 로직.
//
// 왜 필요한가: `npm audit`은 권고가 이 앱의 코드 경로에 해당하는지 구분하지 못한다.
// 수정본이 아직 없는 "해당 없는" High가 하나 걸리면 pre-push 게이트가 배포 경로 전체를
// 영구히 막아버린다. 그래서 판단을 기록으로 남기고 한시적으로 면제하는 장치를 둔다.
//
// 게이트를 무력화하지 않기 위한 규칙:
//  - 면제는 반드시 GHSA 단위로 좁힌다 (패키지 통째·심각도 통째 면제 금지)
//  - 근거(reason)와 만료일(expires)을 함께 남긴다
//  - 만료일이 지나면 자동으로 다시 게이트를 막는다 (재검토 강제, 최대 1년)
//  - 면제된 항목은 리포트에 항상 출력해 조용히 사라지지 않게 한다
//  - 판정 근거를 알 수 없으면 면제하지 않는다 (fail-closed)

export interface Exemption {
    /** GHSA 식별자 (예: GHSA-qwww-vcr4-c8h2) */
    ghsa: string;
    /** 대상 패키지 — 기록용 */
    package: string;
    /** 면제 근거: 왜 이 앱에 해당하지 않는지, 정상 수정이 왜 불가한지 */
    reason: string;
    /** 만료일 YYYY-MM-DD — 이 날짜까지 유효, 지나면 다시 게이트가 막는다 */
    expires: string;
}

export const EXEMPTIONS: Exemption[] = [
    {
        ghsa: 'GHSA-qwww-vcr4-c8h2',
        package: 'react-router / react-router-dom',
        reason:
            'RSC 모드 CSRF 우회 권고. 이 앱은 BrowserRouter 기반 클라이언트 SPA로 RSC 모드와 '
            + '데이터 라우터 loader/action을 쓰지 않아 취약 코드 경로가 존재하지 않는다(라우터 사용처 '
            + 'src/appEntry.tsx·src/lightEntry.tsx, 29개 파일 모두 react-router-dom 선언적 API만 사용). '
            + '정상 수정도 불가: react-router-dom은 7.18.2가 최신이라 전진 수정본이 없고(패치본은 코어 '
            + 'react-router 8.3.0뿐), npm이 권하는 7.11.0 다운그레이드는 마이너 7개 회귀를 유발한다. '
            + 'react-router-dom에 패치된 7.x가 나오면 즉시 올리고 이 면제를 제거한다.',
        expires: '2026-11-30',
    },
];

export type Severity = 'critical' | 'high' | 'moderate' | 'low';

export interface AuditCounts {
    critical: number;
    high: number;
    moderate: number;
    low: number;
}

/** `npm audit --json`의 vulnerabilities 항목 (필요한 필드만) */
export interface AuditVuln {
    severity?: string;
    /** 문자열이면 경유 패키지 이름, 객체면 권고 자체 */
    via?: Array<string | { url?: string }>;
}

/** 면제 규칙을 기준일로 유효/만료로 나눈다. 만료일 당일은 아직 유효하다. */
export function splitExemptions(exemptions: Exemption[], today: string) {
    return {
        active: exemptions.filter((e) => e.expires >= today),
        expired: exemptions.filter((e) => e.expires < today),
    };
}

/**
 * 면제 대상 패키지 집합을 구한다.
 * - 직접 권고(via의 객체 항목)가 **전부** 면제 GHSA인 패키지는 면제한다.
 * - 면제된 패키지만 경유해 취약해진 패키지도 면제한다(전이). 더 늘지 않을 때까지 반복한다.
 * - via가 비어 있으면 근거를 알 수 없으므로 면제하지 않는다.
 */
export function resolveExemptedPackages(
    vulns: Record<string, AuditVuln>,
    activeGhsa: string[],
): Set<string> {
    const exempted = new Set<string>();
    if (activeGhsa.length === 0) return exempted;

    let changed = true;
    while (changed) {
        changed = false;
        for (const [pkg, info] of Object.entries(vulns)) {
            if (exempted.has(pkg)) continue;

            const via = info.via ?? [];
            if (via.length === 0) continue; // fail-closed

            const covered = via.every((v) =>
                typeof v === 'string'
                    ? exempted.has(v)
                    : activeGhsa.some((ghsa) => (v.url ?? '').includes(ghsa)),
            );

            if (covered) {
                exempted.add(pkg);
                changed = true;
            }
        }
    }

    return exempted;
}

/** 면제된 패키지를 제외하고 심각도별로 센다. 면제된 목록도 함께 돌려준다(리포트용). */
export function countBySeverity(
    vulns: Record<string, AuditVuln>,
    exempted: Set<string>,
): { counts: AuditCounts; exemptedPackages: string[] } {
    const counts: AuditCounts = { critical: 0, high: 0, moderate: 0, low: 0 };
    const exemptedPackages: string[] = [];

    for (const [pkg, info] of Object.entries(vulns)) {
        if (exempted.has(pkg)) {
            exemptedPackages.push(pkg);
            continue;
        }
        const severity = (info.severity ?? 'low') as Severity;
        if (counts[severity] !== undefined) counts[severity]++;
    }

    return { counts, exemptedPackages };
}
