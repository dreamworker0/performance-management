import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SearchableSelect from '../../components/common/SearchableSelect';

// 사업이 수백 개인 화면을 상정한다 — 검색 없이는 스크롤만 하다 끝난다.
const OPTIONS = [
  { id: 'c1', label: '연중노노케어', sublabel: '/재가복지팀/노노케어' },
  { id: 'c2', label: '주민공개강좌', sublabel: '/답십리전농동팀/공간개방사업' },
  { id: 'c3', label: '평가회', sublabel: '/답십리전농동팀/1인가구 커뮤니티' },
  { id: 'c4', label: '기초반', sublabel: '/교육팀/컴퓨터교실' },
  { id: 'c5', label: '건강검진', sublabel: '/의료팀/검진사업' },
  { id: 'c6', label: '고충처리위원회', sublabel: '/운영팀/위원회' },
  { id: 'c7', label: '기관방문', sublabel: '/운영팀/대외협력' },
  { id: 'c8', label: '정기모임', sublabel: '/재가복지팀/모임' },
  { id: 'c9', label: '캠페인', sublabel: '/홍보팀/캠페인' },
];

describe('SearchableSelect', () => {
  const onChange = vi.fn();

  beforeEach(() => {
    onChange.mockClear();
  });

  function open() {
    fireEvent.click(screen.getByLabelText('사업 선택'));
  }

  it('선택된 값이 없으면 전체 항목 라벨을 보여준다', () => {
    render(
      <SearchableSelect
        value=""
        onChange={onChange}
        options={OPTIONS}
        emptyOptionLabel="전체 사업"
        aria-label="사업 선택"
      />,
    );
    expect(screen.getByLabelText('사업 선택')).toHaveTextContent('전체 사업');
  });

  it('선택된 사업의 이름을 보여준다', () => {
    render(
      <SearchableSelect
        value="c2"
        onChange={onChange}
        options={OPTIONS}
        emptyOptionLabel="전체 사업"
        aria-label="사업 선택"
      />,
    );
    expect(screen.getByLabelText('사업 선택')).toHaveTextContent('주민공개강좌');
  });

  it('사업명으로 검색해 목록을 좁힌다', () => {
    render(
      <SearchableSelect
        value=""
        onChange={onChange}
        options={OPTIONS}
        emptyOptionLabel="전체 사업"
        placeholder="사업명·팀으로 검색"
        aria-label="사업 선택"
      />,
    );
    open();
    fireEvent.change(screen.getByPlaceholderText('사업명·팀으로 검색'), {
      target: { value: '노노' },
    });

    const opts = screen.getAllByRole('option');
    expect(opts).toHaveLength(1);
    expect(opts[0]).toHaveTextContent('연중노노케어');
  });

  it('상위 경로(팀 이름)로도 검색된다', () => {
    render(
      <SearchableSelect
        value=""
        onChange={onChange}
        options={OPTIONS}
        emptyOptionLabel="전체 사업"
        placeholder="사업명·팀으로 검색"
        aria-label="사업 선택"
      />,
    );
    open();
    fireEvent.change(screen.getByPlaceholderText('사업명·팀으로 검색'), {
      target: { value: '답십리' },
    });

    const opts = screen.getAllByRole('option');
    expect(opts).toHaveLength(2);
    expect(opts.map((o) => o.textContent)).toEqual([
      expect.stringContaining('주민공개강좌'),
      expect.stringContaining('평가회'),
    ]);
  });

  it('항목을 고르면 id를 넘기고 닫힌다', () => {
    render(
      <SearchableSelect
        value=""
        onChange={onChange}
        options={OPTIONS}
        emptyOptionLabel="전체 사업"
        placeholder="사업명·팀으로 검색"
        aria-label="사업 선택"
      />,
    );
    open();
    fireEvent.click(screen.getByText('평가회'));

    expect(onChange).toHaveBeenCalledWith('c3');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('전체 항목을 고르면 빈 값을 넘긴다', () => {
    render(
      <SearchableSelect
        value="c3"
        onChange={onChange}
        options={OPTIONS}
        emptyOptionLabel="전체 사업"
        aria-label="사업 선택"
      />,
    );
    open();
    fireEvent.click(screen.getByText('전체 사업'));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('검색 결과가 없으면 안내를 보여준다', () => {
    render(
      <SearchableSelect
        value=""
        onChange={onChange}
        options={OPTIONS}
        emptyOptionLabel="전체 사업"
        placeholder="사업명·팀으로 검색"
        aria-label="사업 선택"
      />,
    );
    open();
    fireEvent.change(screen.getByPlaceholderText('사업명·팀으로 검색'), {
      target: { value: '없는사업명' },
    });
    expect(screen.getByText('검색 결과가 없습니다.')).toBeInTheDocument();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('항목이 적으면 검색칸을 띄우지 않는다', () => {
    render(
      <SearchableSelect
        value=""
        onChange={onChange}
        options={OPTIONS.slice(0, 2)}
        placeholder="검색"
        aria-label="사업 선택"
      />,
    );
    open();
    expect(screen.queryByPlaceholderText('검색')).toBeNull();
  });
});
