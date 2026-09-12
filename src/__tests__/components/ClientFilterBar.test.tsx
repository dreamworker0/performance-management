/**
 * ClientFilterBar — 2026-09-06 현장 제보 두 가지.
 *
 *  1. "행정동 전체 스크롤이 너무 길어서 스크롤보다는 직접 타이핑하여 검색하는 기능"
 *  2. "연령별 조회 기능 추가" (0~9세 / 10대 / … / 70대이상)
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import ClientFilterBar from '../../components/admin/ClientFilterBar';
import type { AdminDistrict, IncomeBracket } from '../../types/master';

// 검색칸은 항목이 일정 수를 넘을 때만 뜬다(SearchableSelect의 searchThreshold).
// 제보가 나온 상황 자체가 '목록이 길다'이므로 픽스처도 그 규모로 둔다.
const DISTRICTS = [
  { id: 'd1', name: '장안1동' },
  { id: 'd2', name: '장안2동' },
  { id: 'd3', name: '답십리1동' },
  { id: 'd4', name: '전농1동' },
  { id: 'd5', name: '답십리2동' },
  { id: 'd6', name: '전농2동' },
  { id: 'd7', name: '제기동' },
  { id: 'd8', name: '청량리동' },
  { id: 'd9', name: '회기동' },
  { id: 'd10', name: '휘경1동' },
] as AdminDistrict[];

const INCOMES = [{ id: 'i1', name: '일반' }] as IncomeBracket[];

function setup(filters: Parameters<typeof ClientFilterBar>[0]['filters'] = {}) {
  const applyFilter = vi.fn();
  const clearFilters = vi.fn();
  render(
    <ClientFilterBar
      filters={filters}
      applyFilter={applyFilter}
      clearFilters={clearFilters}
      districts={DISTRICTS}
      incomes={INCOMES}
    />,
  );
  return { applyFilter, clearFilters };
}

describe('행정동 — 타이핑으로 좁힌다', () => {
  it('열면 검색칸이 있고, 타이핑하면 목록이 줄어든다', () => {
    setup();

    fireEvent.click(screen.getByRole('button', { name: /행정동/ }));

    const search = screen.getByPlaceholderText('행정동 검색');
    fireEvent.change(search, { target: { value: '장안' } });

    const list = screen.getByRole('listbox');
    expect(within(list).getByText('장안1동')).toBeInTheDocument();
    expect(within(list).getByText('장안2동')).toBeInTheDocument();
    // 제보의 핵심 — 안 맞는 것은 사라져야 스크롤이 짧아진다.
    expect(within(list).queryByText('답십리1동')).not.toBeInTheDocument();
  });

  it('키워드로 좁힌 뒤 고르면 그 행정동으로 필터가 걸린다', () => {
    const { applyFilter } = setup();

    fireEvent.click(screen.getByRole('button', { name: /행정동/ }));
    fireEvent.change(screen.getByPlaceholderText('행정동 검색'), { target: { value: '전농' } });
    fireEvent.click(within(screen.getByRole('listbox')).getByText('전농1동'));

    expect(applyFilter).toHaveBeenCalledWith('adminDistrictId', 'd4');
  });
});

describe('연령대 필터', () => {
  it('요청받은 8구간을 그대로 제공한다', () => {
    setup();

    const select = screen.getByLabelText('연령대');
    const labels = within(select).getAllByRole('option').map((o) => o.textContent);

    expect(labels).toEqual([
      '연령대 전체',
      '0~9세', '10대', '20대', '30대', '40대', '50대', '60대', '70대 이상',
      // 마지막 항목은 연령대가 아니다 — 나이를 다루는 칸이 하나여서 여기 함께 있다(아래 describe).
      '생년월일 없음',
    ]);
  });

  it('고르면 그 구간으로 필터가 걸린다', () => {
    const { applyFilter } = setup();

    fireEvent.change(screen.getByLabelText('연령대'), { target: { value: '40-49' } });

    expect(applyFilter).toHaveBeenCalledWith('ageBand', '40-49');
  });

  it('"전체"로 되돌리면 조건을 뺀다', () => {
    const { applyFilter } = setup({ ageBand: '40-49' });

    fireEvent.change(screen.getByLabelText('연령대'), { target: { value: '' } });

    expect(applyFilter).toHaveBeenCalledWith('ageBand', undefined);
  });

  it('고른 연령대가 칩으로 남고 하나만 해제할 수 있다', () => {
    const { applyFilter } = setup({ ageBand: '70+', gender: 'female' });

    // 셀렉트의 선택지와 칩 두 곳에 같은 글자가 있으므로 칩(해제 버튼이 딸린 쪽)을 본다.
    fireEvent.click(screen.getByRole('button', { name: '70대 이상 필터 해제' }));

    expect(applyFilter).toHaveBeenCalledWith('ageBand', undefined);
  });
});

/**
 * 생년월일 없음 — 2026-09-09.
 *
 * 달력에 없는 생년월일이 500을 만들던 동안(운영 Sentry PERFORMANCE-MANAGEMENT-API-9 / -A)
 * 중복 확인은 조용히 실패하고 이용자만 만들어졌다. 그렇게 생년월일이 빈 이용자가 남았는데,
 * 찾을 방법이 없었다 — 연령대 필터는 생년월일 범위 조건이라 값이 없는 사람은 구조적으로 빠진다.
 *
 * 나이를 다루는 칸이 하나여야 한다("40대"이면서 "생년월일 없음"일 수는 없다).
 * 그래서 연령대 select 안에 넣고, 값은 'none'을 쓴다.
 */
describe('생년월일 없음 — 나이 칸에서 함께 고른다', () => {
  it('연령대 목록에 "생년월일 없음"이 있다', () => {
    setup();

    const select = screen.getByLabelText('연령대');
    expect(within(select).getByRole('option', { name: '생년월일 없음' })).toBeInTheDocument();
  });

  it('고르면 ageBand=none으로 필터가 걸린다', () => {
    const { applyFilter } = setup();

    fireEvent.change(screen.getByLabelText('연령대'), { target: { value: 'none' } });

    expect(applyFilter).toHaveBeenCalledWith('ageBand', 'none');
  });

  it('걸려 있으면 칸에 그대로 남고 칩으로도 보인다', () => {
    setup({ ageBand: 'none' });

    expect(screen.getByLabelText('연령대')).toHaveValue('none');
    expect(screen.getByRole('button', { name: '생년월일 없음 필터 해제' })).toBeInTheDocument();
  });

  it('칩으로 해제할 수 있다', () => {
    const { applyFilter } = setup({ ageBand: 'none' });

    fireEvent.click(screen.getByRole('button', { name: '생년월일 없음 필터 해제' }));

    expect(applyFilter).toHaveBeenCalledWith('ageBand', undefined);
  });
});

/**
 * 2026-09-12 현장 제보: "행정동 전체의 상자 높이가 다른 항목과 다르다".
 *
 * 원인은 상자가 두 겹이었던 것이다. ClientFilterBar가 넘긴 상자 스타일(min-h-[44px]
 * ·padding·border)을 SearchableSelect가 바깥 래퍼 div에 붙이고, 그 안의 트리거
 * 버튼이 자기 border·padding을 또 그렸다. 나머지 넷은 <select> 하나뿐이라
 * 행정동만 높아졌다.
 */
describe('필터 다섯 칸의 상자 모양', () => {
  /** 다섯 칸이 공유해야 하는 상자 클래스 — ClientFilterBar의 SELECT_BASE와 같은 값. */
  const BOX_CLASSES = ['min-h-[44px]', 'px-3', 'py-2.5', 'rounded-lg', 'border'];

  it('행정동 트리거가 나머지 select와 같은 상자 클래스를 갖는다', () => {
    setup();

    const trigger = screen.getByRole('button', { name: /행정동/ });
    const ageSelect = screen.getByLabelText('연령대');

    for (const cls of BOX_CLASSES) {
      expect(ageSelect.className).toContain(cls);
      expect(trigger.className).toContain(cls);
    }
  });

  it('상자가 두 겹으로 그려지지 않는다 — 바깥 래퍼는 위치만 잡는다', () => {
    setup();

    const trigger = screen.getByRole('button', { name: /행정동/ });
    const wrapper = trigger.parentElement!;

    // 래퍼가 자기 테두리·높이를 갖고 있으면 안쪽 버튼과 이중으로 보인다.
    for (const cls of ['min-h-[44px]', 'px-3', 'py-2.5', 'border']) {
      expect(wrapper.className).not.toContain(cls);
    }
  });

  it('필터가 걸리면 강조 테두리가 트리거에 붙는다', () => {
    setup({ adminDistrictId: 'd1' });

    const trigger = screen.getByRole('button', { name: /행정동/ });
    expect(trigger.className).toContain('border-primary-500');
  });
});
