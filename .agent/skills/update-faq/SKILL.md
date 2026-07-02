---
name: update-faq
description: FAQ(자주 하는 질문) 추가·수정 시 문체 일관성을 유지하고 단일 정본(shared/faqData.ts) 편집 규칙을 따르는 패턴 가이드.
---

# FAQ 업데이트 가이드 (update-faq)

이 스킬은 "자주 하는 질문(FAQ)에 ~를 추가해 줘", "FAQ 내용을 바꿔줘"와 같은 요청을 수행할 때 반드시 참고해야 하는 지침이다.

## 1. 문체 및 작성 규칙

FAQ는 사용자가 직접 읽는 안내서이므로 친절하고 전문적인 어조를 유지한다.

- **기본 톤앤매너**: "해요체"를 기본으로 하되 지나치게 딱딱하지 않게 작성한다. (예: "~이에요", "~해 주세요", "네! ~가능해요.")
- **시각적 요소 사용**: 설명이 복잡하면 가독성을 위해 이모지를 적극 활용한다.
  - 긍정/강조: `네!`, `💡`
  - 절차/순서: `①`, `②`, `③`
  - 주의사항: `⚠️`, `💡`(참조)
- **응답 구조**: `answer` 필드는 문자열 배열(`string[]`)로 작성하며, 한 문장 혹은 한 단락(절차 등)이 끝날 때마다 새 배열 요소로 분리해 코드 가독성과 프론트엔드 줄바꿈 처리를 돕는다.

## 2. 파일 동기화 규칙 (매우 중요)

FAQ 데이터는 프론트엔드·Cloud Functions·Cloud Run API 세 곳에서 쓰이지만, **정본은 단 하나**다. 예전처럼 여러 사본을 수동으로 맞출 필요가 없다.

**편집 대상은 오직 `shared/faqData.ts`(정본) 하나다.**

나머지는 자동/재-export로 연결된다:
- `src/lib/faqData.ts` (프론트엔드) — `shared/faqData.ts`를 **re-export**만 함. 편집 불필요.
- `functions/src/faqData.ts` (Cloud Functions) — `shared/faqData.ts`를 **re-export**만 함. 편집 불필요.
- `api/src/lib/faqData.ts` (Cloud Run API) — Docker 빌드 컨텍스트가 `api/`로 한정돼 `shared`를 참조할 수 없어 **사본**을 둔다. 이 사본은 `api/scripts/sync-faq.mjs`가 **자동 생성**한다(api의 `predev`/`prebuild`/`pretest` 훅에서 실행 → `npm run api:dev`·빌드·테스트 시 정본과 항상 일치). **직접 수정 금지** — 정본을 덮어써서 드리프트만 만든다.

> 즉, FAQ를 고칠 때는 `shared/faqData.ts`만 편집하면 프론트·Functions는 즉시 반영되고, api 사본은 다음 dev/build/test 때 자동 동기화된다. api 사본을 수동으로 만지지 않는다.

## 3. 데이터 구조 명세

추가되는 데이터는 `shared/faqData.ts`의 `FAQItem` 인터페이스를 정확히 따른다.

```typescript
export interface FAQItem {
    id: string;       // 고유 질문 식별자(케밥 케이스). URL 해시 딥링크 등에 사용. 예: "who-can-edit-records"
    question: string; // 사용자 입장에서 작성한 질문. 예: "실적을 잘못 등록했는데 수정할 수 있나요?"
    answer: string[]; // 절차/단락별로 나눈 문자열 배열.
}
```

`FAQ_ITEMS` 배열에 항목을 추가/수정한다. (AI 챗봇 프롬프트에 쓰이는 `buildFaqPromptText`도 같은 파일에서 이 배열을 읽으므로, 정본만 고치면 함께 반영된다.)

**[작성 예시]**
```typescript
{
    id: "who-can-edit-records",
    question: "다른 직원이 등록한 실적을 관리자가 수정할 수 있나요?",
    answer: [
        "네! 기관관리자는 소속 직원이 등록한 실적을 조회하고 수정하거나 삭제할 수 있어요.",
        "다만 실적은 통계·보고서의 근거 자료이니, 꼭 필요한 경우에만 신중하게 수정해 주세요.",
        "일반 직원은 본인이 등록한 실적만 수정할 수 있답니다."
    ],
}
```

## 4. 완료 및 배포 확인

파일 수정이 끝나면 코드가 안전하게 작동하는지 점검하고, 필요 시 배포 경로를 안내한다.

1. **로컬 검증**:
   - `npm run lint`, `npm run type-check`로 오류 점검.
   - (선택) `npm run api:dev` 또는 api 테스트를 한 번 돌리면 `sync-faq.mjs`가 api 사본을 정본과 맞춰준다.
2. **배포**:
   - **1차 경로(권장)**: `git push origin master` — CI 검증 후 Hosting·Functions·Rules가 자동 배포된다. 상세·모니터링·롤백은 [../../workflows/push-deploy.md](../../workflows/push-deploy.md).
   - 통합 수동 배포가 필요하면 `/deploy` 스킬(= [../../workflows/deploy.md](../../workflows/deploy.md), Hosting + Cloud Run + Functions)을 제안한다.
   - FAQ 변경은 프론트엔드(Hosting)·Functions·api 사본 모두에 영향을 주지만, 위 경로들이 세 곳을 함께 배포하므로 개별 배포를 나눌 필요는 없다.
