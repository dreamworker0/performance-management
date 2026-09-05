---
name: refactoring-guideline
description: 거대 단일 React 컴포넌트(God Component)를 예방하고 3-Layer 아키텍처(hooks/서브 모달/Helpers)로 안전하게 분리하는 모범 리팩토링 가이드. 사용자가 "리팩토링", "거대 파일 분리", "God Component", "700줄 넘는다", "파일이 너무 커요" 등을 요청할 때 발동한다.
---

# 🏗️ 거대 컴포넌트 리팩토링 가이드 (D20 규칙)

이 가이드는 프로젝트 내 파일 크기가 700줄(CI 게이트 임계)을 넘어가는 단일 React 컴포넌트 파일을 방지하고, 이를 안전하게 분할하여 코드 가독성과 유지보수성을 극대화하기 위한 표준 패턴을 정의합니다.

---

## 🎯 3-Layer 아키텍처 분리 모델

대형 컴포넌트는 항상 다음의 세 가지 레이어로 의무 분할합니다.

```mermaid
graph TD
    A[Main Manager Component - e.g., ClientManager] -->|1. State & Functions| B[Custom Hooks - e.g., useClientManager]
    A -->|2. Form & Interaction| C[Sub-Modal/Forms - e.g., ClientCreateModal]
    A -->|3. Presentation UI| D[Helper Presentation - e.g., ClientDetailHelpers]
```

### 1. 비즈니스 로직 레이어 (`hooks/`)
* **목적**: API 호출, 상태(State) 선언, 이벤트 핸들러 비즈니스 로직 전담
* **규칙**: UI 마크업(JSX)을 일절 포함하지 않고 순수 자바스크립트/타입스크립트 로직만 보관
* **예시**: `useClientManager.ts`, `useEmployeeManager.ts`

### 2. 서브 모달 및 폼 레이어 (`components/admin/`)
* **목적**: 신규 등록, 정보 수정, 대량 업로드 등 **별개의 모달 또는 복잡한 대형 폼**을 담당
* **규칙**: 메인 파일에서 `useState(showModal)`을 인라인 마크업으로 들고 있지 말고, 독립된 파일로 완전히 추출하여 컴포넌트화
* **예시**: `ClientCreateModal.tsx`, `CategoryBulkRegisterModal.tsx`

### 3. 프레젠테이션 헬퍼 레이어 (`components/admin/`)
* **목적**: 섹션 래퍼, 정보 노출용 읽기전용 필드, 단순 카드 등 상세 패널에서 반복되는 프레젠테이션 성격의 컴포넌트 보관
* **규칙**: 파일명 끝에 `Helpers.tsx` 접미사를 붙이며, React Refresh 경고 방지를 위해 맨 상단에 `/* eslint-disable react-refresh/only-export-components */` 주석을 의무 추가
* **예시**: `ClientDetailHelpers.tsx`, `CategoryTreeHelpers.tsx`

---

## 🚀 단계별 리팩토링 절차

1. **사전 분석**: 대상 파일에서 비즈니스 로직(API 호출, 상태값)과 UI 렌더링(JSX)의 경계를 파악합니다.
2. **비즈니스 로직 추출**: 상태 값과 핸들러 함수들을 커스텀 훅(`use{Feature}.ts`)으로 추출합니다.
3. **독립 모달 분리**: 모달 내부에서 쓰이는 독립 폼을 서브 파일로 추출하고 Props로 세터(Setter)나 성공 콜백(`onSaved`, `onClose`)을 전달합니다.
4. **프레젠테이션 헬퍼 추출**: 반복되는 읽기전용 태그, 공통 CSS 클래스 묶음들을 `{Feature}Helpers.tsx`에 모읍니다.
5. **검증**: `npm run lint` 및 `npx tsc --noEmit`를 차례로 실행해 에러가 없는지 최종 확인합니다.

---

## ⚠️ 분리 시 주의사항 (Over-engineering 방지)

> [!WARNING]
> * **N/A 판단**: 파일 크기가 500줄 이하로 작고, 단순하며, 하나의 화면에서만 단독으로 쓰이는 UI 요소(예: 인라인 페이지네이션, 특화 폼)는 억지로 공통 컴포넌트나 파일로 분리하지 않고 인라인을 유지합니다. 
> * 과도한 추상화는 오히려 추적 및 코드 파악에 방해가 되므로 실용주의적(Pragmatic)으로 판단합니다.
