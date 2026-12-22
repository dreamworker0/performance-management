/**
 * askAI — AI에게 물어보기 Cloud Function
 *
 * FAQ 데이터 + 사용 설명서를 컨텍스트로 활용하여
 * Gemini flash-lite로 사용자 질문에 답변한다.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineString } from "firebase-functions/params";
import { GoogleGenAI } from "@google/genai";
import { buildFaqPromptText } from "./faqData";
import { checkRateLimitByUid } from "./rateLimit";

const geminiApiKey = defineString("GEMINI_API_KEY");

/** askAI 하루 상한 — 사람별·기관별. */
const ASK_AI_DAILY_PER_USER = 30;
const ASK_AI_DAILY_PER_ORG = 300;

/**
 * 사용 설명서 요약 텍스트 (manualSections.ts의 핵심 내용을 축약)
 * Cloud Function에서는 프론트엔드 모듈을 직접 import할 수 없으므로 텍스트로 관리
 */
const MANUAL_SUMMARY = `
[사용 설명서 요약 — 관리자 기능]
- 통계 대시보드: 사업·이용자·실적 현황을 한눈에 확인, 기간/사업별 집계
- 직원 관리: 초대 코드로 직원 합류, 통합 목록(활성/대기/비활성), 역할 5단계(관리자/팀장/직원/강사/영양사), 부서·팀 배정, 메뉴 권한 설정
- 이용자 관리: 이용자 등록/수정, 프로필 커스텀 필드, 일괄 업로드, 종결/재활성화
- 사업(관항목) 관리: 카테고리 트리(대분류~세부사업), 회계연도별 관리, 담당자·담당 팀 지정
- 실적 관리: 5유형 통합 입력(개별/출석부/집계/단체협력/직원대상), 엑셀 내보내기
- 출석부: 사업별 등록 명단 기반 출석 체크
- 단체 관리: 협력 단체 등록, 단체 실적 집계
- 상담 관리: 상담 기록 등록·조회
- 설정: 이메일/전화번호 수정, 결재 라인 설정, 공휴일 관리, 직책별 권한 기본값

[사용 설명서 요약 — 직원 기능]
- 홈: 오늘 입력할 실적, 담당 사업 바로가기
- 실적 입력: 개별/출석부/집계 실적 입력, 고유번호증 등 문서 OCR
- 내 기록: 본인이 입력한 실적 조회·수정
- 통계: 본인·담당 사업 실적 통계 확인
- 설정: 다크 모드, 글자 크기, 알림
- 앱 설치: 홈 화면에 아이콘 추가 (PWA)
`;

export const askAI = onCall(
    {
        region: "asia-northeast3",
        timeoutSeconds: 30,
        memory: "256MiB",
        enforceAppCheck: false,
        cors: true,
    },
    async (request) => {
        // 인증 확인
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        // 기관 소속자와 슈퍼관리자만 — 로그인만으로 열려 있어 계정을 늘려 Gemini 비용을 키울 수 있었다.
        // 화면(AskAIModal)은 관리자·직원 레이아웃 안에만 있어 정상 사용자는 항상 orgId가 있다.
        const token = request.auth.token as { orgId?: unknown; role?: unknown };
        if (!token.orgId && token.role !== "superAdmin") {
            throw new HttpsError("permission-denied", "기관에 소속된 사용자만 사용할 수 있습니다.");
        }

        const uid = request.auth.uid;
        const question = (request.data as { question?: string })?.question?.trim();

        if (!question) {
            throw new HttpsError("invalid-argument", "질문을 입력해주세요.");
        }

        if (question.length > 500) {
            throw new HttpsError("invalid-argument", "질문은 500자 이내로 입력해주세요.");
        }

        // Rate limit: 1분에 5회
        await checkRateLimitByUid("askAI", uid, 5, 60);

        // 하루 상한 — 분당 제한만으로는 하루 종일 돌리면 사람당 7,200회까지 Gemini를 부를 수 있었다.
        // 사람별 30회, 기관별 300회. 하루 경계는 UTC 자정(한국 시간 오전 9시)이다.
        // 순서는 사람 → 기관이다. 기관을 먼저 세면 자기 한도를 다 쓴 사람이 계속 누를 때마다
        // 기관 카운터만 올라가 혼자서 기관 몫 300회를 소진할 수 있다(2026-12-15 PR 리뷰 제안을 검토하고 유지).
        try {
            await checkRateLimitByUid("askAIDaily", uid, ASK_AI_DAILY_PER_USER, 86400);
            if (typeof token.orgId === "string" && token.orgId) {
                await checkRateLimitByUid("askAIOrgDaily", token.orgId, ASK_AI_DAILY_PER_ORG, 86400);
            }
        } catch (err) {
            if (err instanceof HttpsError && err.code === "resource-exhausted") {
                throw new HttpsError(
                    "resource-exhausted",
                    "오늘 쓸 수 있는 AI 질문 횟수를 다 썼습니다. 내일 오전 9시 이후 다시 시도하시거나 FAQ를 확인해주세요."
                );
            }
            throw err;
        }

        try {
            const faqText = buildFaqPromptText();

            const prompt = `당신은 '실적관리 프로그램' 앱의 AI 도우미입니다.
사용자의 질문에 친절하고 정확하게 답변해주세요.

[중요 규칙]
1. 아래 FAQ 데이터와 사용 설명서를 기반으로만 답변하세요.
2. 모르는 내용이면 "죄송합니다, 정확한 답변이 어렵습니다. '건의하기'를 통해 개발자에게 직접 문의해주세요."라고 안내하세요.
3. 답변은 2~4문장으로 간결하게 작성하세요.
4. 존댓말을 사용하세요.
5. 기술 전문 용어(PWA, API 등)는 쉬운 말로 바꿔주세요.
6. 답변의 맨 마지막에는 **반드시** 아래 형식 그대로 안내 문구를 추가하세요. FAQ 토큰을 문장 안에 섞지 마세요.
   - 관련 FAQ가 있을 때 (정확히 이 형식을 따르세요):
     자세한 내용은 아래 링크를 참고하세요.
     FAQ[faq_id]
   - 관련 FAQ가 여러 개일 때도 한 줄씩 나열하세요:
     자세한 내용은 아래 링크를 참고하세요.
     FAQ[faq_id_1]
     FAQ[faq_id_2]
   - 관련 FAQ가 없다면: "자세한 내용은 FAQ를 참고해주세요."
7. 절대 허위 정보를 만들어내지 마세요.

[자주 하는 질문(FAQ)]
${faqText}

${MANUAL_SUMMARY}

[사용자 질문]
"${question}"

답변:`;

            const ai = new GoogleGenAI({ apiKey: geminiApiKey.value() });
            const response = await ai.models.generateContent({
                model: "gemini-3.1-flash-lite",
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                config: {
                    maxOutputTokens: 500,
                    temperature: 0.3,
                },
            });

            const answer = response.text?.trim() || "죄송합니다, 답변을 생성하지 못했습니다. '건의하기'를 통해 개발자에게 직접 문의해주세요.";

            return { answer };
        } catch (err: unknown) {
            // Rate limit 에러는 그대로 전파
            if (err instanceof HttpsError) throw err;

            const error = err as Error;
            console.error("[askAI] 오류:", error.message);
            throw new HttpsError("internal", "답변 생성 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.");
        }
    }
);
