---
name: dashboard-ui-pattern
description: 실적 통계 대시보드·차트 컴포넌트를 추가/수정할 때 지켜야 할 레이아웃 구조, 데이터 패칭 경계, 필터 컨트롤, 다크모드 통일 패턴. 차트 색상·인코딩 선택은 dataviz 스킬로 위임.
---

# 실적 통계 대시보드 & 차트 UI 패턴

실적 통계 대시보드의 일관된 UX·심미성을 위한 레이아웃/구성 가이드다. 통계·차트·데이터 시각화 컴포넌트를 추가하거나 수정할 때 이 패턴을 따른다.
차트는 [recharts](../../../package.json)(`^3.9.0`)를 쓰고, 데이터는 [src/lib/api/statistics.ts](../../../src/lib/api/statistics.ts) 함수로 가져온다.

> **색상 팔레트·인코딩(색 대응·연속/발산 스케일·범례·축)** 결정은 내장 **`dataviz` 스킬**을 먼저 읽고 따른다.
> 이 스킬은 **이 프로젝트의 대시보드 레이아웃·구성·데이터 경계**를 다룬다 (겹치지 않음).

## 1. 컴포넌트 구조 분류 (실제 구조)
실적 통계는 3계층으로 모듈화한다. 실제 예시: [src/components/admin/StatisticsDashboard.tsx](../../../src/components/admin/StatisticsDashboard.tsx) + [src/components/admin/statistics/](../../../src/components/admin/statistics).
- **파사드(`StatisticsDashboard.tsx`)**: 기간(startDate/endDate)·탭(사업분류별/이용자별/나이대별/그래프) 관리, 사업 트리 로딩, 엑셀 내보내기.
- **탭 컨테이너(`CategoryStatsTab`·`ClientStatsTab`·`AgeStatsTab`·`GraphStatsTab`)**: 목적별 데이터 패칭·필터 상태·로딩/빈 상태 제어.
- **프리젠테이셔널 위젯**: 순수 표시 컴포넌트. `GraphStatsTab.tsx`의 `Card`, `StatCard`, `DonutWithLegend`, `GenderBarList`, `ProgressList`가 대표 예. recharts 래퍼(`PieChart/Pie/Cell/ResponsiveContainer/Tooltip`)는 이 계층에 둔다.

> 다른 영역 대시보드도 같은 구조를 따른다: 직원용 [TodayDashboard.tsx](../../../src/components/employee/TodayDashboard.tsx), 슈퍼관리자 [OperationsDashboard.tsx](../../../src/components/superAdmin/OperationsDashboard.tsx)(+ [operations/charts.tsx](../../../src/components/superAdmin/operations/charts.tsx)).

## 2. 디자인 일관성 (색상과 툴팁)
### 색상
- 색상 팔레트·인코딩 원칙은 **`dataviz` 스킬**을 따른다.
- 이 프로젝트의 관용: `GraphStatsTab.tsx` 상단의 `C` 객체(`male`/`female`/`unknown`/`paid`/`free` + 12색 `palette` 배열)를 재사용해 화면 간 색을 통일한다. 성별·유료무료처럼 의미가 고정된 축은 **항상 같은 색**을 매핑한다(여=핑크, 남=파랑 등).
- 위젯 배경·테두리는 Tailwind 테마 토큰(`glass-card`, `surface-*`, `primary-*`)을 쓰고 하드코딩 색을 피한다.

### Recharts 툴팁 포맷
- 호버 시 관련 Metric이 모두 보이도록 구성한다. 커스텀 툴팁 컴포넌트로 다크모드 대비를 직접 제어한다(실적 도메인 단위는 **명 / 회 / %**).

```tsx
// GraphStatsTab.tsx의 DonutTooltip 패턴 — 실적 도메인 단위(명)
function DonutTooltip({ active, payload }: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number }>;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="rounded-xl border border-surface-200 dark:border-surface-700 bg-white/95 dark:bg-surface-800/95 px-3 py-2 shadow-lg text-xs">
      <span className="text-surface-700 dark:text-surface-200">
        {p.name}: <b>{(p.value ?? 0).toLocaleString()}명</b>
      </span>
    </div>
  );
}
```
- 인원=`명`, 세션·횟수=`회`, 비율=`%`. `value.toLocaleString()`으로 천단위 구분.

## 3. 필터 및 데이터 경계
- **기간 필터**: 파사드(`StatisticsDashboard`)에서 관리해 모든 탭이 공유한다.
- **사업(카테고리) 필터**: 좌측 사이드바 트리 체크박스(`CategoryTreeView`)로 leaf를 선택, 상단에 집계 단계(groupDepth) 버튼을 둔다. "내 담당 사업만" 같은 스코프 토글은 사이드바 상단.
- **데이터 필터링·패칭은 탭 컨테이너에서** 한다 (프리젠테이셔널 위젯이 아님). 예: `GraphStatsTab`의 `PerformanceGraphs`가 선택된 `categoryIds`·기간으로 `getPerformanceOverview(...)`를 호출하고, 위젯에는 계산된 데이터만 내려준다.
- 패칭에는 `cancelled` 플래그로 경합을 막고, `loading`/빈 상태("해당 기간·사업에 실적이 없습니다.")를 반드시 처리한다.

## 4. 다크모드 & 성능
- **다크모드 필수 대비**: 위젯 배경은 테마 시스템(`surface-*`, `dark:` 변형)을 따르고, 라이트/다크 양쪽에서 글씨색 대비를 확인한다. 커스텀 툴팁·범례 색도 다크에서 검증.
- **애니메이션**: recharts 기본 애니메이션을 유지한다. 단 렌더 부하가 큰 대형 차트에서 병목이면 그때 조정한다.
- 무거운 내보내기(xlsx 등)는 동적 import로 별도 청크 분리(파사드 `handleExportExcel` 참고).
