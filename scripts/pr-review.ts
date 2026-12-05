// PR 자동 리뷰 실행기 — .github/workflows/pr-review.yml 이 부른다.
// 판별·프롬프트·코멘트 본문은 scripts/lib/prReview.ts(순수 로직, 테스트 있음)에 있다.
//
// 동작
//   1. PR 과 변경 파일을 GitHub API 로 읽는다(체크아웃한 코드는 실행 외에는 보지 않는다).
//   2. 라벨·경로·줄 수로 Claude/Gemini 를 고른다.
//   3. 고른 쪽의 API 키가 없으면 **조용히 건너뛴다**(exit 0) — 키를 등록하기 전에도 PR 이 빨개지지 않게.
//   4. 리뷰를 받아 마커가 달린 코멘트 하나를 만들거나 덮어쓴다.
//
// 로컬에서 시험: GITHUB_TOKEN=$(gh auth token) GITHUB_REPOSITORY=owner/repo PR_NUMBER=123 DRY_RUN=1 npx tsx scripts/pr-review.ts
//   DRY_RUN=1 이면 모델을 부르지 않고 판별 결과와 입력 크기만 출력한다.
import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import {
    CLAUDE_MODEL,
    COMMENT_MARKER,
    GEMINI_MODEL,
    LABELS,
    MAX_OUTPUT_TOKENS,
    SYSTEM_PROMPT,
    buildDiffPayload,
    buildUserPrompt,
    classifyPr,
    renderComment,
    type PrFile,
    type Provider,
    type ReviewResult,
} from './lib/prReview';

const env = (name: string): string => process.env[name]?.trim() ?? '';

const token = env('GITHUB_TOKEN');
const repo = env('GITHUB_REPOSITORY');
const prNumber = Number(env('PR_NUMBER'));
const dryRun = env('DRY_RUN') === '1';

/** GitHub 코멘트 본문 상한은 65,536자다 */
const MAX_COMMENT_CHARS = 60_000;

async function gh<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
        ...init,
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            ...(init.body ? { 'Content-Type': 'application/json' } : {}),
            ...init.headers,
        },
    });
    if (!res.ok) throw new Error(`GitHub API ${init.method ?? 'GET'} ${path} → ${res.status} ${await res.text()}`);
    return (res.status === 204 ? undefined : await res.json()) as T;
}

interface PullRequest {
    title: string;
    body: string | null;
    draft: boolean;
    head: { sha: string };
    labels: { name: string }[];
}

async function listFiles(): Promise<PrFile[]> {
    const files: PrFile[] = [];
    // GitHub 는 PR 당 최대 3,000개 파일까지 준다(페이지당 100개).
    for (let page = 1; page <= 30; page++) {
        const batch = await gh<PrFile[]>(`/pulls/${prNumber}/files?per_page=100&page=${page}`);
        files.push(...batch);
        if (batch.length < 100) break;
    }
    return files;
}

async function reviewWithClaude(apiKey: string, userPrompt: string): Promise<ReviewResult> {
    const client = new Anthropic({ apiKey });
    // 스트리밍으로 받는다 — 출력 상한이 커서 비스트리밍 요청은 HTTP 타임아웃에 걸릴 수 있다.
    // fallbacks: 'default' — 보안 관련 diff 를 안전 분류기가 거절하면 서버가 다른 모델로 이어 받는다.
    const message = await client.beta.messages
        .stream({
            model: CLAUDE_MODEL,
            max_tokens: MAX_OUTPUT_TOKENS,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            // Opus 5.5 는 생각을 끌 수 없다. 깊이는 effort 로만 조절하고, 생각 토큰도 max_tokens 안에서 쓴다.
            output_config: { effort: 'medium' },
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: userPrompt }],
        })
        .finalMessage();

    const text = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    let note: string | undefined;
    if (message.stop_reason === 'refusal') note = '모델이 이 PR 리뷰를 거절했습니다. 사람이 직접 검토해 주세요.';
    else if (message.stop_reason === 'max_tokens') note = `출력 상한(${MAX_OUTPUT_TOKENS.toLocaleString('en-US')} 토큰)에 걸려 리뷰가 중간에 끊겼습니다.`;

    const u = message.usage;
    return {
        provider: 'claude',
        model: message.model,
        text: text || '(리뷰 본문이 비어 있습니다)',
        inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
        outputTokens: u.output_tokens,
        note,
    };
}

async function reviewWithGemini(apiKey: string, userPrompt: string): Promise<ReviewResult> {
    const ai = new GoogleGenAI({ apiKey });
    const res = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: userPrompt,
        config: { systemInstruction: SYSTEM_PROMPT, maxOutputTokens: MAX_OUTPUT_TOKENS },
    });
    const finish = res.candidates?.[0]?.finishReason;
    let note: string | undefined;
    if (finish === 'MAX_TOKENS') note = `출력 상한(${MAX_OUTPUT_TOKENS.toLocaleString('en-US')} 토큰)에 걸려 리뷰가 중간에 끊겼습니다.`;
    else if (finish && finish !== 'STOP') note = `모델 응답이 비정상 종료됐습니다(${finish}). 사람이 직접 검토해 주세요.`;

    const u = res.usageMetadata;
    return {
        provider: 'gemini',
        model: GEMINI_MODEL,
        text: res.text?.trim() || '(리뷰 본문이 비어 있습니다)',
        inputTokens: u?.promptTokenCount ?? 0,
        outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
        note,
    };
}

async function upsertComment(body: string): Promise<void> {
    const comments: { id: number; body?: string; user?: { type?: string } }[] = [];
    for (let page = 1; page <= 10; page++) {
        const batch = await gh<typeof comments>(`/issues/${prNumber}/comments?per_page=100&page=${page}`);
        comments.push(...batch);
        if (batch.length < 100) break;
    }
    // 봇이 단 마커 코멘트만 덮어쓴다 — 사람이 마커를 인용한 코멘트를 지우지 않게.
    const prev = comments.find((c) => c.user?.type === 'Bot' && c.body?.includes(COMMENT_MARKER));
    if (prev) {
        await gh(`/issues/comments/${prev.id}`, { method: 'PATCH', body: JSON.stringify({ body }) });
        console.log(`기존 리뷰 코멘트(${prev.id})를 갱신했다`);
    } else {
        await gh(`/issues/${prNumber}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
        console.log('리뷰 코멘트를 새로 달았다');
    }
}

async function main(): Promise<void> {
    if (!token || !repo || !Number.isInteger(prNumber) || prNumber <= 0) {
        throw new Error('GITHUB_TOKEN·GITHUB_REPOSITORY·PR_NUMBER 가 필요하다');
    }

    const pr = await gh<PullRequest>(`/pulls/${prNumber}`);
    const labels = pr.labels.map((l) => l.name);

    // 재요청 라벨은 먼저 뗀다 — 리뷰가 실패해도 다시 붙여 재시도할 수 있게.
    if (labels.includes(LABELS.again) && !dryRun) {
        await gh(`/issues/${prNumber}/labels/${encodeURIComponent(LABELS.again)}`, { method: 'DELETE' }).catch((e: unknown) =>
            console.log(`::warning::${LABELS.again} 라벨을 떼지 못했다: ${String(e)}`),
        );
    }

    if (pr.draft) {
        console.log('초안 PR — 준비 완료로 바뀌면 리뷰한다');
        return;
    }

    const files = await listFiles();
    const classification = classifyPr(files, labels);
    console.log(`판별: ${classification.provider ?? '건너뜀'} — ${classification.reasons.join(' / ')}`);
    if (!classification.provider) return;

    const provider: Provider = classification.provider;
    const keyName = provider === 'claude' ? 'ANTHROPIC_API_KEY' : 'GEMINI_API_KEY';
    const apiKey = env(keyName);

    const diff = buildDiffPayload(files);
    const userPrompt = buildUserPrompt({ title: pr.title, body: pr.body ?? '', diff });
    console.log(`입력: diff ${diff.text.length.toLocaleString('en-US')}자, 뺀 파일 ${diff.omitted.length}개`);

    if (dryRun) {
        console.log('DRY_RUN — 모델을 부르지 않는다');
        return;
    }
    if (!apiKey) {
        console.log(`::notice::${keyName} 시크릿이 없어 AI 리뷰를 건너뜁니다 (${provider} 리뷰 대상)`);
        return;
    }

    const result = provider === 'claude' ? await reviewWithClaude(apiKey, userPrompt) : await reviewWithGemini(apiKey, userPrompt);
    console.log(`리뷰 완료: ${result.model}, 입력 ${result.inputTokens} / 출력 ${result.outputTokens} 토큰`);

    let body = renderComment({ result, classification, omitted: diff.omitted, headSha: pr.head.sha });
    if (body.length > MAX_COMMENT_CHARS) body = `${body.slice(0, MAX_COMMENT_CHARS)}\n\n…(코멘트 길이 상한으로 잘렸습니다)`;
    await upsertComment(body);
}

main().catch((err: unknown) => {
    // 키·본문 같은 민감값은 오류 메시지에 싣지 않는다. SDK 오류는 상태 코드와 메시지만 담는다.
    console.log(`::error::AI 리뷰 실패 — ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
});
