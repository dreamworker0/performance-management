import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ClientSearchFieldsSettings from '../../components/admin/ClientSearchFieldsSettings';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

const mockUpdate = vi.fn();
vi.mock('../../lib/api/organizations', () => ({
  updateMyOrganization: (...args: unknown[]) => mockUpdate(...args),
}));

const mockRefresh = vi.fn();
// 실제 훅은 state를 돌려줘 렌더 사이에 참조가 유지된다 — 모킹도 같은 참조를 유지해야
// useEffect가 매 렌더 다시 돌지 않는다.
let org: { id: string; name: string; clientSearchFields: unknown } = {
  id: 'o1',
  name: '테스트기관',
  clientSearchFields: null,
};
function setOrgFields(fields: unknown) {
  org = { id: 'o1', name: '테스트기관', clientSearchFields: fields };
}
vi.mock('../../hooks/useMyOrganization', () => ({
  useMyOrganization: () => ({ organization: org, loading: false, refresh: mockRefresh }),
}));

function checkbox(label: string) {
  // 라벨 텍스트가 들어 있는 label 요소 안의 체크박스
  const labelEl = screen.getByText(label, { exact: false }).closest('label');
  return labelEl!.querySelector('input[type="checkbox"]') as HTMLInputElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  setOrgFields(null);
  mockUpdate.mockResolvedValue({});
});

describe('ClientSearchFieldsSettings', () => {
  it('미설정 기관은 기존 화면과 같은 조합이 체크돼 있다', () => {
    render(<ClientSearchFieldsSettings />);

    expect(checkbox('성별').checked).toBe(true);
    expect(checkbox('나이').checked).toBe(true);
    expect(checkbox('연락처').checked).toBe(true);
    expect(checkbox('생년월일').checked).toBe(false);
    expect(checkbox('행정동').checked).toBe(false);
  });

  it('3개를 고르면 나머지는 더 고를 수 없다', () => {
    render(<ClientSearchFieldsSettings />);

    expect(checkbox('생년월일').disabled).toBe(true);
    expect(checkbox('행정동').disabled).toBe(true);
    expect(screen.getByText(/최대 3개까지 고를 수 있습니다/)).toBeInTheDocument();

    // 하나를 해제하면 다시 고를 수 있다.
    fireEvent.click(checkbox('나이'));
    expect(checkbox('생년월일').disabled).toBe(false);
  });

  it('미리보기가 고른 항목을 표시 순서대로 보여준다', () => {
    setOrgFields(['phone', 'gender']);
    render(<ClientSearchFieldsSettings />);

    expect(screen.getByText('남 · 010-1234-5678')).toBeInTheDocument();
  });

  it('저장하면 고른 항목이 표시 순서로 전달된다', async () => {
    setOrgFields([]);
    render(<ClientSearchFieldsSettings />);

    fireEvent.click(checkbox('행정동'));
    fireEvent.click(checkbox('성별'));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({ clientSearchFields: ['gender', 'district'] }),
    );
  });

  it('바뀐 것이 없으면 저장 버튼이 눌리지 않는다', () => {
    render(<ClientSearchFieldsSettings />);

    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
  });
});
