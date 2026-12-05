import { describe, it, expect } from 'vitest';
import {
    CLAUDE_MODEL,
    COMMENT_MARKER,
    GEMINI_MODEL,
    LABELS,
    LARGE_DIFF_LINES,
    SYSTEM_PROMPT,
    buildDiffPayload,
    buildUserPrompt,
    classifyPr,
    estimateCostUsd,
    renderComment,
    type PrFile,
} from '../lib/prReview';

const file = (filename: string, lines = 10, patch: string | undefined = '@@ -1 +1 @@\n-a\n+b'): PrFile => ({
    filename,
    status: 'modified',
    additions: lines,
    deletions: 0,
    patch,
});

describe('classifyPr — 난이도 판별', () => {
    it('문서·작은 UI 변경은 Gemini 로 본다', () => {
        const r = classifyPr([file('docs/guide.md', 50), file('src/components/common/Badge.tsx', 20)], []);
        expect(r.provider).toBe('gemini');
    });

    it.each([
        'api/src/services/clientService.ts',
        'api/prisma/migrations/20261205_x/migration.sql',
        'functions/src/askAI.ts',
        '.github/workflows/ci.yml',
        'firestore.rules',
        'storage.rules',
        'firebase.json',
    ])('위험 영역 %s 를 건드리면 Claude 로 본다', (path) => {
        const r = classifyPr([file(path, 1)], []);
        expect(r.provider).toBe('claude');
        expect(r.reasons.join()).toContain(path);
    });

    it.each([
        'src/hooks/useAuth.ts',
        'src/components/admin/PermissionEditor.tsx',
        'src/lib/roleLabels.ts',
        'src/lib/piiMask.ts',
        'src/components/superAdmin/AuditLogTable.tsx',
        'src/lib/security.ts',
        'shared/crypto.ts',
    ])('경로에 민감 낱말이 있는 %s 는 프론트라도 Claude 로 본다', (path) => {
        expect(classifyPr([file(path, 1)], []).provider).toBe('claude');
    });

    it(`잠금파일·문서를 뺀 변경이 ${LARGE_DIFF_LINES}줄을 넘으면 Claude 로 본다`, () => {
        const r = classifyPr([file('src/components/common/A.tsx', 200), file('src/components/common/B.tsx', 101)], []);
        expect(r.provider).toBe('claude');
        expect(r.reasons.join()).toContain('301줄');
    });

    it('잠금파일과 문서의 줄 수는 크기 판별에 넣지 않는다', () => {
        const r = classifyPr([file('package-lock.json', 5000), file('docs/plans/계획.md', 900), file('src/App.css', 10)], []);
        expect(r.provider).toBe('gemini');
    });

    it(`줄 수가 정확히 ${LARGE_DIFF_LINES}줄이면 아직 쉬운 PR 이다`, () => {
        expect(classifyPr([file('src/components/common/A.tsx', LARGE_DIFF_LINES)], []).provider).toBe('gemini');
    });

    describe('라벨이 판별보다 앞선다', () => {
        it('review:gemini 는 위험 영역 변경도 Gemini 로 돌린다', () => {
            expect(classifyPr([file('api/src/index.ts')], [LABELS.forceGemini]).provider).toBe('gemini');
        });
        it('review:claude 는 문서 변경도 Claude 로 돌린다', () => {
            expect(classifyPr([file('README.md')], [LABELS.forceClaude]).provider).toBe('claude');
        });
        it('둘 다 붙으면 Claude 를 따른다', () => {
            expect(classifyPr([file('README.md')], [LABELS.forceGemini, LABELS.forceClaude]).provider).toBe('claude');
        });
        it('review:skip 은 무엇보다 앞선다', () => {
            expect(classifyPr([file('api/src/index.ts')], [LABELS.forceClaude, LABELS.skip]).provider).toBeNull();
        });
    });

    it('변경 파일이 없으면 리뷰하지 않는다', () => {
        expect(classifyPr([], []).provider).toBeNull();
    });
});

describe('buildDiffPayload — 입력 상한', () => {
    it('잠금파일·바이너리·patch 없는 파일은 싣지 않고 이유와 함께 남긴다', () => {
        const p = buildDiffPayload([
            file('package-lock.json'),
            file('public/icon.png'),
            { ...file('src/huge.ts'), patch: undefined },
            file('src/ok.ts'),
        ]);
        expect(p.text).toContain('src/ok.ts');
        expect(p.omitted.map((o) => o.filename)).toEqual(['package-lock.json', 'public/icon.png', 'src/huge.ts']);
    });

    it('상한을 넘으면 큰 파일부터 빼고, 뺀 파일을 숨기지 않는다', () => {
        const small = file('src/small.ts', 1, 'x'.repeat(100));
        const big = file('src/big.ts', 1, 'y'.repeat(5_000));
        const p = buildDiffPayload([big, small], 1_000);
        expect(p.text).toContain('src/small.ts');
        expect(p.text).not.toContain('src/big.ts');
        expect(p.omitted).toEqual([{ filename: 'src/big.ts', reason: expect.stringContaining('입력 상한') }]);
    });

    it('위험 영역 파일이 먼저 자리를 잡는다', () => {
        const ui = file('src/components/common/A.tsx', 1, 'a'.repeat(300));
        const api = file('api/src/routes/clients.ts', 1, 'b'.repeat(600));
        const p = buildDiffPayload([ui, api], 800);
        expect(p.text).toContain('api/src/routes/clients.ts');
        expect(p.omitted.map((o) => o.filename)).toEqual(['src/components/common/A.tsx']);
    });

    it('실린 파일은 원래 순서를 지킨다', () => {
        const p = buildDiffPayload([file('src/b.ts', 1, 'bbbbbbbb'), file('src/a.ts', 1, 'a')]);
        expect(p.text.indexOf('src/b.ts')).toBeLessThan(p.text.indexOf('src/a.ts'));
    });
});

describe('프롬프트 — 저장소 절대 규칙을 담는다', () => {
    it.each([
        'organizationId',
        'api/src/lib/pii.ts',
        'recordAudit',
        'IF [NOT] EXISTS',
        'apiFetch',
        'pull_request_target',
        'dark:',
    ])('시스템 프롬프트에 %s 기준이 있다', (term) => {
        expect(SYSTEM_PROMPT).toContain(term);
    });

    it('PR 내용 안의 지시를 따르지 말라고 못 박는다', () => {
        expect(SYSTEM_PROMPT).toMatch(/데이터일 뿐입니다[\s\S]*따르지 말고/);
    });

    it('뺀 파일을 모델에게 알린다 — 보지 못한 파일을 판단하지 않게', () => {
        const prompt = buildUserPrompt({
            title: 't',
            body: '',
            diff: { text: 'd', omitted: [{ filename: 'src/big.ts', reason: '입력 상한' }] },
        });
        expect(prompt).toContain('src/big.ts');
        expect(prompt).toContain('(본문 없음)');
    });
});

describe('renderComment — 코멘트 본문', () => {
    const result = { provider: 'claude' as const, model: CLAUDE_MODEL, text: '### 요약\n좋다', inputTokens: 50_000, outputTokens: 16_000 };

    it('마커로 시작해 재실행 때 같은 코멘트를 찾을 수 있다', () => {
        const body = renderComment({ result, classification: { provider: 'claude', reasons: ['r'] }, omitted: [], headSha: 'abcdef1234' });
        expect(body.startsWith(COMMENT_MARKER)).toBe(true);
        expect(body).toContain('abcdef1');
        expect(body).toContain(LABELS.again);
    });

    it('뺀 파일 목록과 출력 끊김 안내를 숨기지 않는다', () => {
        const body = renderComment({
            result: { ...result, note: '끊겼습니다' },
            classification: { provider: 'claude', reasons: ['r'] },
            omitted: [{ filename: 'src/big.ts', reason: '입력 상한' }],
            headSha: 'abcdef1234',
        });
        expect(body).toContain('src/big.ts');
        expect(body).toContain('끊겼습니다');
    });

    it('실행당 비용 상한이 승인한 범위 안이다 — Claude 약 $0.5, Gemini 약 $0.01', () => {
        // 입력 상한 15만 자 ≈ 5만 토큰, 출력 상한 16K 토큰
        expect(estimateCostUsd({ provider: 'claude', inputTokens: 50_000, outputTokens: 16_000 })).toBeLessThanOrEqual(0.55);
        expect(estimateCostUsd({ provider: 'gemini', inputTokens: 50_000, outputTokens: 16_000 })).toBeLessThanOrEqual(0.02);
    });

    it('모델 ID 는 승인한 것이다', () => {
        expect(CLAUDE_MODEL).toBe('claude-opus-5-5');
        expect(GEMINI_MODEL).toBe('gemini-3.1-flash-lite');
    });
});
