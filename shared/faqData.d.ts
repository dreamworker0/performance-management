/**
 * faqData — 자주 하는 질문 데이터 (프론트엔드 + Cloud Functions 공용 정본)
 *
 * 이 파일이 유일한 정본(Single Source of Truth)입니다.
 * functions/src/faqData.ts 는 functions 빌드 전에 이 파일에서 자동 복사됩니다.
 * → FAQ 수정 시 이 파일만 편집하세요.
 */
export interface FAQItem {
    id: string;
    question: string;
    answer: string[];
}
export declare const FAQ_ITEMS: FAQItem[];
/**
 * FAQ 데이터를 Gemini 프롬프트용 텍스트로 변환
 */
export declare function buildFaqPromptText(): string;
//# sourceMappingURL=faqData.d.ts.map