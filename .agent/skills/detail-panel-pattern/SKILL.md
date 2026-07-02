---
name: detail-panel-pattern
description: 좌측 목록 + 우측 상세 패널 레이아웃을 새로 만들거나 손볼 때 따라야 하는 시각 패턴. 이용자 관리·직원 관리 화면을 기준으로 통일.
---

# 우측 상세 패널 디자인 패턴

좌측에 목록, 우측 sticky 패널에 선택된 항목의 상세 정보를 보여주는 관리 화면은 모두 이 패턴을 따른다. 기준 구현은 [src/components/admin/ClientManager.tsx](../../../src/components/admin/ClientManager.tsx) (이용자 관리)와 [src/components/admin/EmployeeManager.tsx](../../../src/components/admin/EmployeeManager.tsx) (직원 관리)다.

새 관리 화면을 만들거나 기존 패널을 수정할 때 **이 문서의 클래스 조합과 구조를 그대로 복사**해서 쓴다. 패널마다 다른 곡률·테두리·shadow를 쓰지 않는다.

## 0. 헤더 우측 액션 버튼

화면 제목 우측에 두는 "신규 등록 / 일괄 업로드 / 부서 관리" 같은 액션 버튼은 **반드시 아래 두 종류만** 사용한다. `btn-primary`, `btn-secondary` 같은 유틸 클래스나 `rounded-lg`/`rounded-xl` 변형은 쓰지 않는다 — 화면마다 곡률이 어긋난다.

### 보조 버튼 (secondary — 회색 + 테두리)

목록 위 영역에 함께 놓이는 비-주력 액션. 아이콘은 텍스트 왼쪽에 `w-4 h-4`.

```tsx
<button
  onClick={...}
  className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
>
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">...</svg>
  일괄 업로드
</button>
```

### 주 버튼 (primary — 파란 배경)

화면의 핵심 액션 1개. 라벨은 **`+ 라벨` 텍스트**로 (별도 plus SVG를 두지 않는다 — 라인 두께·정렬이 어긋난다).

```tsx
<button
  onClick={...}
  className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
>
  + 신규 등록
</button>
```

### 배치

```tsx
<div className="flex items-center justify-between">
  <div className="flex items-center gap-2">
    <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">○○ 관리</h1>
    <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
      전체: {count}명
    </span>
  </div>
  <div className="flex items-center gap-2">
    {/* 보조 버튼들 → 주 버튼 순서 (왼쪽에서 오른쪽으로) */}
    <button className="inline-flex items-center gap-1.5 px-4 py-2 ...">보조</button>
    <button className="px-4 py-2 bg-primary-600 ...">+ 주 액션</button>
  </div>
</div>
```

규칙:
- 버튼은 `gap-2`로 묶고 **주 버튼이 항상 가장 오른쪽**
- 보조 버튼은 0개 이상 가능, 주 버튼은 0~1개
- 위험 액션(삭제 등)은 헤더에 두지 않는다. 상세 패널 하단 또는 항목별 위치로

> 목록 행/항목별 **수정·삭제 액션 버튼**(칩 스타일)의 표준은 [list-action-buttons](../list-action-buttons/SKILL.md) 참조.

## 1. 좌우 레이아웃

```tsx
<div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
  <div>{/* 좌측 목록 */}</div>
  <aside className="lg:sticky lg:top-4 lg:self-start">
    {/* 우측 상세 패널 (아래 3가지 상태) */}
  </aside>
</div>
```

우측 패널은 `lg:sticky lg:top-4 lg:self-start`로 스크롤 따라가게 둔다. 모바일에선 단일 컬럼.

## 2. 패널의 세 가지 상태

### 2-1. 빈 상태 (선택된 항목 없음)

```tsx
<div className="border border-dashed border-surface-300 dark:border-surface-700 rounded-lg p-8 text-center min-h-[400px] flex flex-col items-center justify-center">
  <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
    <svg className="w-8 h-8 text-surface-400" ... />
  </div>
  <p className="text-sm font-medium text-surface-700 dark:text-surface-300">○○ 정보</p>
  <p className="text-xs text-surface-500 mt-1">왼쪽 목록에서 ○○을(를) 선택하면<br />상세 정보가 표시됩니다</p>
</div>
```

- `border-dashed` + `rounded-lg`, **`rounded-2xl`이나 glass 효과 사용 금지**
- `min-h-[400px]`로 높이 확보해 빈 상태/패널 본체 높이를 비슷하게

### 2-2. 로딩 상태 (선택은 됐는데 데이터 fetch 중)

```tsx
<div className="border border-surface-200 dark:border-surface-700 rounded-lg p-6 min-h-[400px] flex items-center justify-center">
  <p className="text-sm text-surface-500">불러오는 중...</p>
</div>
```

로딩이 없는 경우(이미 목록 객체로 충분) 생략 가능.

### 2-3. 패널 본체

```tsx
<div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
  {/* 헤더 */}
  <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
    <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">○○ 정보</p>
    <button onClick={close} className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200" title="닫기">×</button>
  </div>

  {/* 본문 */}
  <div className="p-4 space-y-5 max-h-[calc(100vh-180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
    {/* 프로필 헤더 / 섹션들 / 액션 버튼 */}
  </div>
</div>
```

폼이 필요하면 외곽 `<div>`를 `<form onSubmit={...}>`으로 교체하고 클래스는 그대로. 절대 `glass-card`, `animate-scale-in`, `shadow-xl` 같은 효과를 덧붙이지 않는다.

## 3. 프로필 헤더 (아바타 + 이름 + 액션 버튼)

```tsx
<div className="flex flex-col items-center text-center">
  <div className="w-20 h-20 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-2xl font-medium text-surface-700 dark:text-surface-200">
    {/* 이니셜 또는 이모지 */}
  </div>
  <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
    {name}
  </p>
  {subText && (
    <p className="font-mono text-xs text-surface-500 mt-0.5">{subText}</p>
  )}

  {/* 통합 액션 버튼 */}
  <div className="mt-3 w-full flex justify-end">
    {editMode ? (
      <div className="flex gap-2">
        <button onClick={cancel} className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded font-medium transition-colors">취소</button>
        <button onClick={save} className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded font-medium transition-colors">저장</button>
      </div>
    ) : (
      <button onClick={enterEdit} className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded font-medium flex items-center gap-1.5 transition-colors">
        ✎ 정보 수정
      </button>
    )}
  </div>
</div>
```

규칙:
- 아바타는 `w-20 h-20 rounded-full`. 배경은 도메인에 따라 `bg-surface-200`(이니셜) 또는 `bg-primary-100`(이모지) 사용. 그 외 색은 쓰지 않는다.
- 액션 버튼은 **헤더가 아니라 프로필 영역 우측 하단**에 둔다. 헤더의 우측에는 닫기 `×`만.
- 편집 아이콘만 따로 두지 말고 `✎ 정보 수정` 라벨이 보이는 버튼으로.

## 4. 섹션 헬퍼 (Section / InfoRow / EditField)

파일마다 같은 헬퍼를 로컬로 정의한다 (공통 추출은 굳이 하지 않는다 — 사용처가 늘면 그때 추출).

```tsx
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">{title}</p>
      {children}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-surface-500 mb-0.5">{label}</p>
      <div className="text-sm text-surface-900 dark:text-surface-100">{value}</div>
    </div>
  );
}

function EditField({ label, children, colSpan }: { label: string; children: React.ReactNode; colSpan?: boolean }) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-1">{label}</p>
      {children}
    </div>
  );
}
```

배치는 항상 `grid grid-cols-2 gap-3`. 짧은 값(연락처·상태 등)은 한 칸, 긴 값(주소·메모 등)은 `colSpan`으로 두 칸.

```tsx
<Section title="기본 정보">
  {editMode ? (
    <div className="grid grid-cols-2 gap-3">
      <EditField label="연락처" colSpan>
        <input className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100" />
      </EditField>
    </div>
  ) : (
    <div className="grid grid-cols-2 gap-3">
      <InfoRow label="연락처" value={phone || '-'} />
      <InfoRow label="소속" value={team || '-'} />
    </div>
  )}
</Section>
```

조회 모드의 값은 절대 별도 박스(`bg-surface-50/50 rounded-xl px-3 py-2`)로 감싸지 않는다. 라벨 + 텍스트만.

## 5. 입력 컨트롤 통일 스타일

편집 모드에서 input/select/textarea는 공통 클래스를 쓴다:

```
w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded
bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100
```

`.input` 유틸리티 클래스 또는 `appearance-none + 배경 이미지 화살표` 같은 트릭은 이 패널에서 쓰지 않는다 — 같은 화면 안에서 두 가지 입력 스타일이 섞이는 걸 막기 위해.

## 6. 패널 하단 액션 버튼

상태 변경(종결, 재활성화)·삭제 같은 액션은 본문 마지막에 전체 폭 버튼으로 둔다:

```tsx
<button className="w-full px-3 py-2 text-sm font-medium rounded bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100">
  종결 처리
</button>
<button className="w-full px-3 py-2 text-sm font-medium rounded border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20">
  영구 삭제
</button>
```

- 1차 액션: surface 회색 또는 primary
- 위험 액션: red 톤의 `border` + `text-red-700`. 빨간 배경(`bg-red-600`)을 디폴트로 쓰지 않는다.

## 7. 금지 목록 (피해야 할 것)

- `glass-card`, `backdrop-blur-md`, `animate-scale-in`, `rounded-2xl`, `shadow-xl` — 이 패턴에서는 사용 금지
- 헤더 안에 편집 아이콘만 따로 두는 구성 — 액션은 프로필 영역 우측에
- 각 정보 항목을 별도 `bg-surface-50` 박스로 감싸는 것
- `<hr>`로 섹션을 나누는 것 — 섹션은 `Section` 제목과 `space-y-5`만으로 충분
- 단일 컬럼 정보 나열 — 짧은 값은 2열 grid로

## 8. 적용 체크리스트

새 상세 패널을 만든 뒤 PR 올리기 전에 확인:

- [ ] 빈 상태, (선택 시) 로딩 상태, 본체 세 가지가 모두 `rounded-lg` + `border-surface-*` 톤으로 통일됐다
- [ ] 헤더 우측에는 닫기 `×`만, 편집/저장은 프로필 우측 하단
- [ ] 아바타는 `w-20 h-20 rounded-full`, 이름은 `text-base font-semibold mt-2`
- [ ] 정보 영역은 2열 grid + `Section` / `InfoRow` / `EditField` 헬퍼
- [ ] 조회 모드의 값은 박스 없이 텍스트로만
- [ ] 입력 컨트롤은 6장의 공통 클래스 사용
- [ ] 위험 액션은 빨간 border + 빨간 텍스트
