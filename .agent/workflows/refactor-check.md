# 🔍 리팩토링 검사 및 진단 워크플로우 (`/refactor-check`)

이 워크플로우는 프로젝트가 지속적으로 커지는 과정에서 소스 코드 파일(특히 React 컴포넌트)이 비대해지며 발생하는 스파게티 코드를 예방하기 위해, 거대 파일을 자동으로 탐색하고 아키텍처 분리 시나리오를 자율 진단하는 절차를 정의합니다.

---

## 📋 검사 및 리팩토링 실행 절차

### 1단계: 거대 파일 자동 탐색 및 용량 스캔 — **Explore 서브 에이전트 위임**
거대 파일 스캔 + 진단(2단계)은 메인 컨텍스트를 보존하기 위해 **`Explore` 서브 에이전트**(read-only)에 위임한다. 메인 스레드는 보고서만 받는다.

* **위임 프롬프트 템플릿**:
  ```
  Agent(subagent_type: "Explore", description: "거대 컴포넌트 진단",
        prompt: "src/components 하위의 모든 .tsx/.ts 파일에서 500줄 넘는 파일을 줄 수 내림차순으로 나열.
                 상위 5개 각각에 대해 (a) useState 개수, (b) 인라인 <Dialog>/<Modal> 블록 수,
                 (c) 200줄 넘는 JSX 세그먼트 개수를 보고. 700줄 초과(D20 위반)은 별도 표시.
                 350단어 이하로 표 형태로 보고.")
  ```
* **fallback (서브 에이전트 미사용 환경)**: 메인 스레드에서 직접 실행
  ```bash
  find src/components -type f \( -name "*.tsx" -o -name "*.ts" \) -exec wc -l {} + | sort -rn | head -10
  ```

### 2단계: 코드 밀집도 및 역할 분석 (God Component 감지)
1단계의 Explore 서브 에이전트가 동시에 수행한다. 메인 스레드에서 다시 파일을 열지 않는다 (컨텍스트 보존). 진단 체크포인트:
1. **상태(State) 개수 및 API 함수 혼재**: `useState` 10개 이상 또는 API 호출 비즈니스 로직 함수 3개 이상 → Custom Hook 분리 대상
2. **인라인 모달(Modal) 및 다이얼로그**: `<Dialog>`/`<Modal>` 래퍼가 메인 JSX 내 수십 줄씩 포함 → Sub-Modal/Forms 추출 대상
3. **단순 프레젠테이션 반복**: 카드 레이아웃 등이 200줄 이상 인라인 → Presentation Helper 추출 대상

### 3단계: 리팩토링 시나리오 제안 — **Plan 서브 에이전트 위임 (선택)**
분리 작업이 복잡한 단일 파일(예: 1,500줄 이상)일 경우, **`Plan` 서브 에이전트**에 분리 설계를 위임한다. 단순한 케이스는 메인 스레드에서 바로 작성한다.

* **Plan 위임 기준**: 파일이 1,200줄 이상 + 진단 체크포인트 3개 중 2개 이상 해당
* **위임 프롬프트 템플릿**:
  ```
  Agent(subagent_type: "Plan", description: "{FileName} 3-layer 분리 설계",
        prompt: "{경로}의 {줄수}줄 거대 컴포넌트를 refactoring-guideline 스킬의 3-layer 모델
                 (hooks/서브 모달/Helpers)로 분리하는 단계별 계획. 어떤 useState/함수를 어느 훅으로
                 이동할지, 어떤 JSX 블록을 어느 컴포넌트로 추출할지 구체적으로 명시. Props 인터페이스
                 포함. Helpers에 React Refresh 비활성화 주석 필수.")
  ```

진단·계획이 완료되면 사용자에게 다음과 같은 **"리팩토링 권고 제안서"**를 작성하여 보고합니다.

```markdown
# 📊 리팩토링 진단 보고서

### 🚨 감지된 거대 컴포넌트
1. `src/components/admin/{FileName}.tsx` — **{LineCount}줄** ({Size}KB)

### 💡 분리 시나리오 권장안
* **비즈니스 로직 훅**: `src/hooks/use{FeatureName}.ts`로 API 상태와 이벤트 핸들러 분리
* **서브 모달**: `src/components/admin/{SubModalName}.tsx`로 등록/수정 모달 분리
* **서브 헬퍼**: `src/components/admin/{HelperName}Helpers.tsx`로 프레젠테이션 UI 분리
```

### 4단계: 린트 및 최종 프로덕션 빌드 유효성 검증
리팩토링 분리 작업을 실행한 후에는 반드시 다음 3종의 프리플라이트 자동 교정 루프를 순서대로 통과하는지 에이전트가 자체적으로 검증해야 합니다.

1. **린트 검사**: `npm run lint` 실행 결과 에러나 미사용 변수가 전혀 없는지 확인
2. **타입 컴파일 검사**: `npx tsc --noEmit`이 정상 통과되는지 확인
3. **프로덕션 빌드**: `npm run build` 결과 번들링 예산(JS 3.0MB / CSS 150KB)을 충족하는지 최종 체크
