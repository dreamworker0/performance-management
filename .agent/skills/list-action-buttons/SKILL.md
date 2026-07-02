---
name: list-action-buttons
description: 리스트와 테이블 행 내의 수정 및 삭제 액션 버튼을 일관되고 세련되게 다듬는 프리미엄 UI 디자인 가이드
---

# 🤖 리스트/테이블 액션 버튼 디자인 표준 가이드 (Premium Action Buttons)

이 가이드는 리스트 행이나 테이블 행 내에 배치되는 **수정** 및 **삭제** 버튼의 라이트/다크 모드 명도 대비(가시성)를 보장하고, 사용자에게 일관성 있고 고품격인 시각적 피드백을 전달하기 위해 설계되었습니다.

> 화면 **헤더의 주/보조 액션 버튼**(신규 등록·일괄 업로드 등)과 좌측 목록+우측 상세 패널 레이아웃 전반은 [detail-panel-pattern §0](../detail-panel-pattern/SKILL.md) 참조. 이 문서는 **목록/테이블 행 내부의 수정·삭제 액션 버튼**에 집중한다.

---

## 1. 디자인 철학 (Design Principle)

1. **텍스트 단독 노출 지양**: 아이콘만 단독으로 있거나 글씨만 있는 경우 명도 대비가 낮을 때 쉽게 묻힙니다.
2. **소프트 HSL 틴트 배경 활용**: 단일 텍스트 컬러 대신, 배경에 부드러운 반투명 색상 칩을 깔아 다크 모드와 라이트 모드 모두에서 텍스트와 완벽한 명도 대비를 이루게 만듭니다.
3. **일관된 마이크로 아이콘 결합**: 콤팩트하고 명확한 SVG 아이콘(선 두께 `strokeWidth={2.5}`)을 텍스트와 1.5배의 간격(`gap-1.5`)으로 배치하여 세련미를 돋보이게 합니다.

---

## 2. 표준 스타일 가이드 (CSS/Tailwind 표준)

### 2.1 수정 (Edit) 버튼 표준 규격
수정, 상세 등 주 액션이 아닌 **보조 관리자 액션**의 표준 칩 스타일입니다.

* **Tailwind Class**: 
  `inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-primary-50 text-primary-700 hover:bg-primary-100 dark:bg-primary-900/20 dark:text-primary-300 dark:hover:bg-primary-900/40 transition-colors`
* **마이크로 연필 아이콘 (SVG)**:
  ```tsx
  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" />
  </svg>
  ```

---

### 2.2 삭제/취소 (Delete) 버튼 표준 규격
데이터 파괴 또는 가입 취소 등 **위험도가 따르는 파괴적 액션**의 표준 칩 스타일입니다.

* **Tailwind Class**: 
  `inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/20 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors`
* **마이크로 휴지통 아이콘 (SVG)**:
  ```tsx
  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
  </svg>
  ```

---

## 3. 적용 예시 (React 예제)

```tsx
<div className="flex items-center gap-1.5">
    {/* 수정 버튼 */}
    <button
        onClick={handleEdit}
        className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-primary-50 text-primary-700 hover:bg-primary-100 dark:bg-primary-900/20 dark:text-primary-300 dark:hover:bg-primary-900/40 transition-colors"
    >
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" />
        </svg>
        수정
    </button>
    
    {/* 삭제 버튼 */}
    <button
        onClick={handleDelete}
        className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/20 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors"
    >
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
        </svg>
        삭제
    </button>
</div>
```

---

## 4. 자율적 점검 체크리스트
* [ ] 수정/삭제 버튼이 텍스트 단독 또는 아이콘 단독으로만 표현되지 않았는가?
* [ ] 라이트 모드 대비 `text-primary-700`, `text-red-700`을 준수했는가?
* [ ] 다크 모드 틴트 색상 `text-primary-300`, `text-red-300`을 정확히 활용했는가?
* [ ] 마이크로 SVG 아이콘의 선 두께(`strokeWidth={2.5}`)를 정확히 설정했는가?
