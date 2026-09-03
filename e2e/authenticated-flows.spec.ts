/**
 * 로그인 후 핵심 흐름 — 실적관리 도메인.
 *
 * 지금까지 E2E 55건이 전부 비로그인 표면이었다. 이 파일이 처음으로 인증 뒤를 지난다.
 *
 * ## 범위: 브라우저 UI가 아니라 API 레벨이다
 * 앱의 유일한 로그인 경로가 Google 팝업이라 브라우저 세션을 안정적으로 만들 수 없다
 * (e2e/auth.setup.ts 주석 참고). 그래서 실제 서버·실제 DB를 상대로 흐름을 검증하되,
 * DOM은 지나지 않는다. 화면 렌더는 기존 RTL 테스트가, 서버 계약은 여기가 맡는다.
 * 브라우저 UI 로그인 자동화는 후속 과제로 e2e/README.md에 적어 뒀다.
 *
 * ## 전제
 * E2E_API_BASE가 없으면 전부 skip된다. 실행 절차는 e2e/README.md.
 */
import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { readToken, type AccountLabel } from './support/accounts';

const API_BASE = process.env.E2E_API_BASE;

test.describe('로그인 후 핵심 흐름', () => {
    test.skip(!API_BASE, 'E2E_API_BASE 미설정 — 로컬 API·테스트 DB가 필요하다');

    /** 해당 역할의 토큰을 단 API 컨텍스트를 만든다. */
    async function contextFor(label: AccountLabel): Promise<APIRequestContext> {
        return playwrightRequest.newContext({
            baseURL: API_BASE,
            extraHTTPHeaders: {
                Authorization: `Bearer ${readToken(label)}`,
                'Content-Type': 'application/json',
            },
        });
    }

    test('관리자가 이용자를 등록하고 목록에서 검색해 찾는다', async () => {
        const api = await contextFor('admin');
        // 반복 실행해도 서로 부딪히지 않도록 이름에 고유 접미사를 붙인다.
        const suffix = Date.now().toString().slice(-6);
        const name = `E2E검색대상${suffix}`;

        const created = await api.post('/api/clients', { data: { name } });
        expect(created.status(), await created.text()).toBe(201);
        const client = (await created.json()) as { id: string; name: string };
        expect(client.name).toBe(name);

        const found = await api.get(`/api/clients?search=${encodeURIComponent(name)}`);
        expect(found.status()).toBe(200);
        const body = (await found.json()) as { clients?: { id: string }[] } | { id: string }[];
        const rows = Array.isArray(body) ? body : (body.clients ?? []);
        expect(rows.map((r) => r.id)).toContain(client.id);

        // 뒷정리 — 다음 실행에 쓰레기를 남기지 않는다.
        await api.delete(`/api/clients/${client.id}`);
        await api.dispose();
    });

    test('직원이 개별 실적을 입력하고 목록에서 확인한다', async () => {
        const admin = await contextFor('admin');
        const employee = await contextFor('employee');

        // 시드가 만든 leaf 사업과 이용자를 쓴다(api/src/lib/seed.ts).
        const cats = await admin.get('/api/categories');
        expect(cats.status()).toBe(200);
        const leaf = ((await cats.json()) as { id: string; isLeaf: boolean }[]).find((c) => c.isLeaf);
        expect(leaf, '시드 leaf 사업이 있어야 한다 — npm run db:seed').toBeTruthy();

        const clientsRes = await admin.get('/api/clients?search=E2E-0001');
        const clientsBody = (await clientsRes.json()) as { clients?: { id: string }[] } | { id: string }[];
        const seedClient = (Array.isArray(clientsBody) ? clientsBody : clientsBody.clients ?? [])[0];
        expect(seedClient, '시드 이용자가 있어야 한다 — npm run db:seed').toBeTruthy();

        // 같은 (이용자·사업·날짜·회차)는 부분 UNIQUE 인덱스에 걸리므로 회차를 흩뜨린다.
        const session = Math.floor(Math.random() * 100000);
        const date = '2026-03-02';

        const created = await employee.post('/api/performance-records', {
            data: {
                recordType: 'INDIVIDUAL',
                categoryId: leaf!.id,
                clientId: seedClient!.id,
                date,
                session,
            },
        });
        expect(created.status(), await created.text()).toBe(201);
        const record = (await created.json()) as { id: string };

        const list = await employee.get(`/api/performance-records?from=${date}&to=${date}`);
        expect(list.status()).toBe(200);
        const rows = (await list.json()) as { id: string }[];
        expect(rows.map((r) => r.id)).toContain(record.id);

        await employee.delete(`/api/performance-records/${record.id}`);
        await admin.dispose();
        await employee.dispose();
    });

    // 2026-09-03 감사에서 닫은 페이지 권한 게이트의 회귀 방어.
    // 영양사는 기본 권한이 dashboard 하나뿐이라 실적·상담·내보내기·통계가 전부 막혀야 한다.
    // 프론트는 /admin/* 진입 자체를 막지만(App.tsx allowedRoles), 서버가 스스로 거절하는지를
    // 여기서 확인한다 — 게이트가 사라져도 화면 테스트로는 드러나지 않기 때문이다.
    test('권한 없는 역할(영양사)은 실적 API에 닿지 못한다', async () => {
        const api = await contextFor('nutritionist');

        const blocked = [
            { method: 'get' as const, path: '/api/performance-records' },
            { method: 'get' as const, path: '/api/counseling' },
            { method: 'get' as const, path: '/api/exports/performance.csv?from=2026-01-01&to=2026-12-31' },
            { method: 'get' as const, path: '/api/statistics/by-category?from=2026-01-01&to=2026-12-31' },
        ];

        for (const { method, path } of blocked) {
            const res = await api[method](path);
            expect(res.status(), `${method.toUpperCase()} ${path}`).toBe(403);
        }

        // 대시보드 통계는 모든 역할의 착지 화면이 쓰므로 열려 있어야 한다(과잉 차단 방지).
        const dashboard = await api.get('/api/statistics/performance-overview?from=2026-01-01&to=2026-12-31');
        expect(dashboard.status()).toBe(200);

        await api.dispose();
    });
});
