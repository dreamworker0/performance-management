/**
 * ClientFilterBar — 이용자 목록 항목별 필터
 *
 * 행정동·연령대·성별·소득구분·상태를 각각 고르면 AND로 누적된다. 고른 조건은 아래 칩으로
 * 남아 하나씩 해제할 수 있다. 서버 필터라 페이지를 넘겨도 조건이 유지된다.
 * 주소·연락처는 암호문 저장이라 필터 대상이 아니다(행정동 마스터로 대신 고른다).
 *
 * 2026-09-06 현장 제보 두 가지를 반영했다.
 *  · 행정동 목록이 길어 스크롤만 하다 끝났다 → 타이핑으로 좁히는 SearchableSelect.
 *  · 연령대로 뽑고 싶다 → 연령대 필터 신설(만 나이, 서버가 생년월일 범위로 거른다).
 */
import type { ClientFilters } from './hooks/useClientManager';
import type { AdminDistrict, IncomeBracket } from '../../types/master';
import { GENDER_LABEL } from '../../types/client';
import type { Gender } from '../../types/client';
import SearchableSelect from '../common/SearchableSelect';
import { AGE_BANDS, AGE_FILTER_NONE, ageBandLabelOf, type ClientAgeFilter } from '../../../shared/ageBand';

interface ClientFilterBarProps {
  filters: ClientFilters;
  applyFilter: <K extends keyof ClientFilters>(key: K, value: ClientFilters[K]) => void;
  clearFilters: () => void;
  districts: AdminDistrict[];
  incomes: IncomeBracket[];
}

/** 나이 칸의 마지막 항목. 칩 라벨과 같은 문구를 쓴다. */
const AGE_FILTER_NONE_LABEL = '생년월일 없음';

const SELECT_BASE =
  'w-full min-h-[44px] px-3 py-2.5 rounded-lg border bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100';

function selectClass(active: boolean) {
  return `${SELECT_BASE} ${
    active
      ? 'border-primary-500 dark:border-primary-500 font-medium'
      : 'border-surface-300 dark:border-surface-600'
  }`;
}

export default function ClientFilterBar({
  filters,
  applyFilter,
  clearFilters,
  districts,
  incomes,
}: ClientFilterBarProps) {
  // 칩에 보여줄 라벨 — 마스터 목록에서 이름을 되찾는다.
  const chips: { key: keyof ClientFilters; label: string }[] = [];
  if (filters.adminDistrictId) {
    const name = districts.find((d) => d.id === filters.adminDistrictId)?.name ?? '행정동';
    chips.push({ key: 'adminDistrictId', label: name });
  }
  if (filters.ageBand) {
    chips.push({
      key: 'ageBand',
      label:
        filters.ageBand === AGE_FILTER_NONE
          ? AGE_FILTER_NONE_LABEL
          : ageBandLabelOf(filters.ageBand),
    });
  }
  if (filters.gender) chips.push({ key: 'gender', label: GENDER_LABEL[filters.gender] });
  if (filters.incomeBracketId) {
    const name = incomes.find((i) => i.id === filters.incomeBracketId)?.name ?? '소득구분';
    chips.push({ key: 'incomeBracketId', label: name });
  }
  if (filters.status) {
    chips.push({ key: 'status', label: filters.status === 'active' ? '활성' : '종결' });
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {/* 행정동은 기관에 따라 수십 개가 되어 기본 select 로는 스크롤만 하게 된다.
            타이핑으로 좁히는 공용 컴포넌트를 쓴다(사업 선택에서 쓰던 것과 같다). */}
        <div>
          <SearchableSelect
            value={filters.adminDistrictId ?? ''}
            onChange={(v) => applyFilter('adminDistrictId', v || undefined)}
            options={districts.map((d) => ({ id: d.id, label: d.name }))}
            emptyOptionLabel="행정동 전체"
            placeholder="행정동 검색"
            aria-label="행정동"
            className={selectClass(!!filters.adminDistrictId)}
          />
        </div>

        <div>
          <label className="sr-only" htmlFor="filter-age-band">연령대</label>
          <select
            id="filter-age-band"
            value={filters.ageBand ?? ''}
            onChange={(e) =>
              applyFilter('ageBand', (e.target.value || undefined) as ClientAgeFilter | undefined)
            }
            className={selectClass(!!filters.ageBand)}
          >
            <option value="">연령대 전체</option>
            {AGE_BANDS.map((b) => (
              <option key={b.value} value={b.value}>{b.label}</option>
            ))}
            {/* 연령대와 같은 칸에 두는 이유: "40대"이면서 "생년월일 없음"일 수는 없다.
                생년월일이 빈 이용자를 찾는 유일한 수단이다(범위 필터로는 절대 안 걸린다). */}
            <option value={AGE_FILTER_NONE}>{AGE_FILTER_NONE_LABEL}</option>
          </select>
        </div>

        <div>
          <label className="sr-only" htmlFor="filter-gender">성별</label>
          <select
            id="filter-gender"
            value={filters.gender ?? ''}
            onChange={(e) => applyFilter('gender', (e.target.value || undefined) as Gender | undefined)}
            className={selectClass(!!filters.gender)}
          >
            <option value="">성별 전체</option>
            <option value="male">남</option>
            <option value="female">여</option>
            <option value="other">기타</option>
          </select>
        </div>

        <div>
          <label className="sr-only" htmlFor="filter-income">소득구분</label>
          <select
            id="filter-income"
            value={filters.incomeBracketId ?? ''}
            onChange={(e) => applyFilter('incomeBracketId', e.target.value || undefined)}
            className={selectClass(!!filters.incomeBracketId)}
          >
            <option value="">소득구분 전체</option>
            {incomes.map((i) => (
              <option key={i.id} value={i.id}>{i.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="sr-only" htmlFor="filter-status">상태</label>
          <select
            id="filter-status"
            value={filters.status ?? ''}
            onChange={(e) =>
              applyFilter('status', (e.target.value || undefined) as 'active' | 'closed' | undefined)
            }
            className={selectClass(!!filters.status)}
          >
            <option value="">상태 전체</option>
            <option value="active">활성</option>
            <option value="closed">종결</option>
          </select>
        </div>
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full text-xs font-medium border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300"
            >
              {chip.label}
              <button
                type="button"
                onClick={() => applyFilter(chip.key, undefined)}
                aria-label={`${chip.label} 필터 해제`}
                className="w-5 h-5 flex items-center justify-center rounded-full hover:bg-primary-100 dark:hover:bg-primary-800/50 text-sm leading-none"
              >
                ×
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs text-surface-500 hover:text-surface-700 dark:hover:text-surface-300 underline underline-offset-2 px-1 py-1"
          >
            필터 초기화
          </button>
        </div>
      )}
    </div>
  );
}
