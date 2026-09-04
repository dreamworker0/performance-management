import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import CategoryBulkRegisterModal from '../../components/admin/CategoryBulkRegisterModal';

// react-hot-toast 모킹 — default가 호출 가능하며 .error/.success 메서드를 가진다.
vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

// 카테고리 API 모킹 — bulkCreateCategories만 사용
const mockBulkCreate = vi.fn();
vi.mock('../../lib/api/categories', () => ({
  bulkCreateCategories: (...args: unknown[]) => mockBulkCreate(...args),
}));

// 담당 지정 블록이 쓰는 목록 — 팀 하나(대분류 이름과 같은 이름)와 직원 하나.
vi.mock('../../lib/api/master', () => ({
  getMasterItems: vi.fn().mockResolvedValue([
    { id: 't1', organizationId: 'o1', name: '교육사업팀' },
  ]),
}));
vi.mock('../../lib/api/users', () => ({
  getUsers: vi.fn().mockResolvedValue([
    {
      id: 'u1',
      uid: 'u1',
      name: '김직원',
      email: 'staff@example.com',
      organizationId: 'o1',
      status: 'active',
      role: 'employee',
    },
  ]),
}));

const LEVELS = ['대분류', '중분류', '소분류'];

function renderModal(overrides: Partial<React.ComponentProps<typeof CategoryBulkRegisterModal>> = {}) {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const props = {
    open: true,
    onClose,
    onCreated,
    levelLabels: LEVELS,
    year: 2026,
    ...overrides,
  };
  const utils = render(<CategoryBulkRegisterModal {...props} />);
  return { ...utils, onClose, onCreated };
}

// 붙여넣기 이벤트 헬퍼 — jsdom에서 clipboardData.getData를 통해 텍스트 주입
function firePaste(el: Element, text: string) {
  fireEvent.paste(el, { clipboardData: { getData: () => text } });
}

const okResult = {
  totalRows: 1,
  successCount: 1,
  skippedCount: 0,
  updatedCount: 0,
  failedCount: 0,
  pathNodesCreated: 1,
  success: [{ row: 1, id: 'c1', name: '테스트사업', path: '테스트사업', action: 'create' as const }],
  failed: [],
};

describe('CategoryBulkRegisterModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBulkCreate.mockResolvedValue(okResult);
  });

  it('open=false면 아무것도 렌더링하지 않는다', () => {
    const { container } = renderModal({ open: false });
    expect(container).toBeEmptyDOMElement();
  });

  it('open=true면 제목·단계 라벨·기본 20행을 렌더링한다', () => {
    renderModal();
    expect(screen.getByText('사업 일괄 등록')).toBeInTheDocument();
    // 각 단계 라벨은 헤더(th)와 20개 입력칸(placeholder)로 나타난다
    expect(screen.getAllByPlaceholderText('대분류')).toHaveLength(20);
    expect(screen.getAllByPlaceholderText('중분류')).toHaveLength(20);
    expect(screen.getAllByPlaceholderText('소분류')).toHaveLength(20);
  });

  it('탭/줄바꿈 그리드를 붙여넣으면 이름 열에 걸쳐 여러 행이 채워진다', () => {
    renderModal();
    const firstNameInput = screen.getAllByPlaceholderText('대분류')[0];
    firePaste(firstNameInput, '가\t나\t다\n라\t마\t바');

    const l1 = screen.getAllByPlaceholderText('대분류');
    const l2 = screen.getAllByPlaceholderText('중분류');
    const l3 = screen.getAllByPlaceholderText('소분류');
    expect(l1[0]).toHaveValue('가');
    expect(l2[0]).toHaveValue('나');
    expect(l3[0]).toHaveValue('다');
    expect(l1[1]).toHaveValue('라');
    expect(l2[1]).toHaveValue('마');
    expect(l3[1]).toHaveValue('바');
  });

  it('붙여넣기가 메타(숫자) 열까지 매핑되고 숫자가 아닌 값은 normalizeNumber로 비워진다', () => {
    renderModal();
    const firstNameInput = screen.getAllByPlaceholderText('대분류')[0];
    // 이름3칸 + 목표회수/실인원/연인원. 마지막 셀 'x'는 숫자가 아니라 무시된다.
    firePaste(firstNameInput, '사업A\t\t\t10\t20\tx');

    expect(screen.getAllByPlaceholderText('대분류')[0]).toHaveValue('사업A');
    const nums = screen.getAllByRole('spinbutton'); // 행별 3개 숫자 입력
    expect(nums[0]).toHaveValue(10); // 목표 회수
    expect(nums[1]).toHaveValue(20); // 목표 실인원
    expect(nums[2]).toHaveValue(null); // 목표 연인원 — 'x'는 무시
  });

  it('붙여넣은 그리드가 기존 행 수를 넘으면 행이 자동 확장된다', () => {
    renderModal();
    const firstNameInput = screen.getAllByPlaceholderText('대분류')[0];
    const text = Array.from({ length: 25 }, (_, i) => `사업${i}\t중${i}`).join('\n');
    firePaste(firstNameInput, text);
    expect(screen.getAllByPlaceholderText('대분류')).toHaveLength(25);
  });

  it("이름에 '/'를 입력하면 제거하고 경고 토스트를 띄운다", () => {
    renderModal();
    const input = screen.getAllByPlaceholderText('대분류')[0];
    fireEvent.change(input, { target: { value: 'a/b/c' } });
    expect(input).toHaveValue('abc');
    expect(toast.error).toHaveBeenCalledWith(
      "이름에 '/'는 사용할 수 없습니다.",
      expect.objectContaining({ id: 'category-name-slash' }),
    );
  });

  it('입력 칸 5개 추가 버튼이 행을 5개 늘린다', () => {
    renderModal();
    fireEvent.click(screen.getByText('입력 칸 5개 추가'));
    expect(screen.getAllByPlaceholderText('대분류')).toHaveLength(25);
  });

  it('행 삭제 버튼이 해당 행을 제거한다', () => {
    renderModal();
    const delButtons = screen.getAllByLabelText('행 삭제');
    expect(delButtons).toHaveLength(20);
    fireEvent.click(delButtons[0]);
    expect(screen.getAllByLabelText('행 삭제')).toHaveLength(19);
  });

  it('입력이 없으면 일괄 저장 버튼이 비활성화되어 API를 호출하지 않는다', () => {
    renderModal();
    const submit = screen.getByRole('button', { name: /일괄 저장/ });
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(mockBulkCreate).not.toHaveBeenCalled();
  });

  it('유효한 행이 있으면 bulkCreateCategories를 payload·연도와 함께 호출하고 완료 후 콜백을 호출한다', async () => {
    const { onClose, onCreated } = renderModal();
    fireEvent.change(screen.getAllByPlaceholderText('대분류')[0], {
      target: { value: '테스트사업' },
    });

    const submit = screen.getByRole('button', { name: /일괄 저장/ });
    await waitFor(() => expect(submit).not.toBeDisabled());
    fireEvent.click(submit);

    await waitFor(() => {
      expect(mockBulkCreate).toHaveBeenCalledWith([{ names: ['테스트사업'] }], 2026);
    });
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(okResult));
    expect(onClose).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('1건 신규');
  });

  it('저장 결과가 모두 실패면 실패 토스트를 노출한다', async () => {
    mockBulkCreate.mockResolvedValueOnce({
      totalRows: 1,
      successCount: 0,
      skippedCount: 0,
      updatedCount: 0,
      failedCount: 1,
      pathNodesCreated: 0,
      success: [],
      failed: [{ row: 1, name: '테스트사업', reason: '중간 단계 누락' }],
    });
    renderModal();
    fireEvent.change(screen.getAllByPlaceholderText('대분류')[0], {
      target: { value: '테스트사업' },
    });
    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('등록된 사업이 없습니다.');
    });
    expect(toast.error).toHaveBeenCalledWith('행 1 "테스트사업": 중간 단계 누락');
  });

  it('API가 예외를 던지면 에러 메시지를 토스트로 보여준다', async () => {
    mockBulkCreate.mockRejectedValueOnce(new Error('일괄 등록에 실패했습니다.'));
    const { onClose } = renderModal();
    fireEvent.change(screen.getAllByPlaceholderText('대분류')[0], {
      target: { value: '테스트사업' },
    });
    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('일괄 등록에 실패했습니다.');
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('취소 버튼을 누르면 onClose를 호출한다', () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('CategoryBulkRegisterModal — 담당 지정', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBulkCreate.mockResolvedValue(okResult);
  });

  it('팀명 자동 매칭을 켜면 같은 이름의 팀이 담당팀으로 들어간다', async () => {
    renderModal();
    // 팀 목록 로딩을 기다린다.
    await screen.findByRole('button', { name: '교육사업팀' });

    fireEvent.click(screen.getByRole('checkbox', { name: /같은 이름의 팀을 담당팀으로 지정/ }));

    fireEvent.change(screen.getAllByPlaceholderText('대분류')[0]!, {
      target: { value: '교육사업팀' },
    });
    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(mockBulkCreate).toHaveBeenCalled());
    const rows = mockBulkCreate.mock.calls[0]?.[0] as Array<{ assignedTeamIds?: string[] }>;
    expect(rows[0]?.assignedTeamIds).toEqual(['t1']);
  });

  it('고른 담당팀·담당자는 모든 행에 들어간다', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('button', { name: '교육사업팀' }));

    fireEvent.change(screen.getAllByPlaceholderText('대분류')[0]!, {
      target: { value: '복지사업' },
    });
    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(mockBulkCreate).toHaveBeenCalled());
    const rows = mockBulkCreate.mock.calls[0]?.[0] as Array<{ assignedTeamIds?: string[] }>;
    expect(rows[0]?.assignedTeamIds).toEqual(['t1']);
  });

  it('아무것도 고르지 않으면 담당 필드를 보내지 않는다', async () => {
    renderModal();
    await screen.findByRole('button', { name: '교육사업팀' });

    fireEvent.change(screen.getAllByPlaceholderText('대분류')[0]!, {
      target: { value: '복지사업' },
    });
    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(mockBulkCreate).toHaveBeenCalled());
    const rows = mockBulkCreate.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(rows[0]).not.toHaveProperty('assignedTeamIds');
    expect(rows[0]).not.toHaveProperty('assignedUserIds');
  });
});

// 이 모달은 fixed inset-0으로 직접 만든 껍데기였다 — Escape·포커스 트랩·포커스 복원·
// 배경 스크롤 잠금이 전부 없었다. common/Modal로 옮기면서 계약을 여기에 고정한다.
describe('CategoryBulkRegisterModal 접근성', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('Escape로 닫힌다', () => {
    const { onClose } = renderModal();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('열리면 첫 입력 칸으로 포커스가 간다', () => {
    renderModal();
    act(() => { vi.advanceTimersByTime(60); });

    const first = document.querySelector<HTMLInputElement>('table input');
    expect(first).not.toBeNull();
    expect(document.activeElement).toBe(first);
  });

  it('dialog 역할과 제목 연결을 갖는다', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName(/사업 일괄 등록/);
  });
});
