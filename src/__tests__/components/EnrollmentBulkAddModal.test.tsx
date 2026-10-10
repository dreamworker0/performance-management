import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import EnrollmentBulkAddModal from '../../components/admin/EnrollmentBulkAddModal';
import type { ClientListItem } from '../../types/client';
import type { Enrollment } from '../../types/performance';
import { useConfirmStore } from '../../store/useConfirmStore';
import { unsavedLabels, useUnsavedStore } from '../../hooks/useUnsavedGuard';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

// 명단 맞춤은 연락처 없는 전용 목록(roster-lite)을 쓴다 — 공용 목록은 연락처를 복호화한다.
const mockGetRoster = vi.fn();
vi.mock('../../lib/api/clients', () => ({
  getClientsRosterLite: (...a: unknown[]) => mockGetRoster(...a),
}));

// 기관의 "검색 결과 표시 항목" 설정 — 테스트마다 바꿔 끼운다.
let mockOrg: { clientSearchFields?: unknown } | null = { clientSearchFields: ['birthDate'] };
vi.mock('../../hooks/useMyOrganization', () => ({
  useMyOrganization: () => ({ organization: mockOrg }),
}));

const mockAddEnrollments = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  addEnrollments: (...a: unknown[]) => mockAddEnrollments(...a),
}));

function client(id: string, name: string, clientNumber: string, birthDate: string | null): ClientListItem {
  return {
    id, clientNumber, name, status: 'active', closedAt: null, createdAt: '',
    profile: { gender: null, birthDate, phone: null },
  } as ClientListItem;
}

const CLIENTS = [
  client('c-1', '권민지', 'GYWD-78BR', '1986-12-15'),
  client('c-2', '권민지', 'Q4D6-YK6V', '1990-11-11'),
  client('c-3', '김유빈', 'KRM9-U74S', '2001-05-02'),
];

const ENROLLED: Enrollment[] = [
  { id: 'e-1', categoryId: 'cat-1', clientId: 'c-3', defaultIsPaid: null, note: null, createdAt: '', client: { id: 'c-3', clientNumber: 'KRM9-U74S', name: '김유빈' } } as Enrollment,
];

function renderModal(enrollments: Enrollment[] = []) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(
    <EnrollmentBulkAddModal
      open
      categoryId="cat-1"
      categoryName="(봉사자)기초교육"
      enrollments={enrollments}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );
  return { onSaved, onClose };
}

async function paste(text: string) {
  const box = await screen.findByLabelText('명단 붙여넣기');
  await waitFor(() => expect(box).toBeEnabled());
  fireEvent.change(box, { target: { value: text } });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockOrg = { clientSearchFields: ['birthDate'] };
  mockGetRoster.mockResolvedValue({ clients: CLIENTS, total: CLIENTS.length, truncated: false });
  mockAddEnrollments.mockResolvedValue({ added: 1, requested: 1 });
});

// 한 명씩 검색해 체크하던 것을, 엑셀에 이미 있는 명단을 붙여넣어 끝내게 한다.
describe('EnrollmentBulkAddModal', () => {
  it('명부가 상한에서 잘렸으면 "찾을 수 없음"을 믿지 말라고 알린다', async () => {
    mockGetRoster.mockResolvedValue({ clients: CLIENTS, total: 6000, truncated: true });
    renderModal();
    expect(await screen.findByText(/이용자가 많아 일부만 불러왔습니다/)).toBeInTheDocument();
  });

  it('붙여넣은 이름을 이용자와 맞춰 미리 보여준다', async () => {
    renderModal();
    await paste('김유빈');

    // "등록 대상"은 안내 문구·요약·상태 칸에 함께 나오므로 행 내용으로 확인한다.
    expect(await screen.findByText('김유빈 (KRM9-U74S)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1명 등록' })).toBeEnabled();
  });

  it('동명이인은 고르기 전까지 등록 대상에서 빼고 이유를 적는다', async () => {
    renderModal();
    await paste('권민지');

    expect(await screen.findByText(/동명이인 — 아래에서 골라 주세요 \(2명\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '등록' })).toBeDisabled();
  });

  // 생년월일·이용자번호를 외우지 못해 다시 찾아봐야 했다 — 실적 입력처럼 후보를 보고 고른다.
  it('동명이인은 후보(이용자번호·생년월일)를 보고 그 자리에서 고를 수 있다', async () => {
    renderModal();
    await paste('권민지');

    const pick = await screen.findByLabelText('1번째 줄 권민지 — 누구인지 고르기');
    const options = Array.from(pick.querySelectorAll('option')).map((o) => o.textContent);
    expect(options).toEqual([
      '누구인지 고르세요',
      '권민지 (GYWD-78BR) · 1986-12-15',
      '권민지 (Q4D6-YK6V) · 1990-11-11',
    ]);

    fireEvent.change(pick, { target: { value: 'c-2' } });
    fireEvent.click(screen.getByRole('button', { name: '1명 등록' }));

    await waitFor(() => expect(mockAddEnrollments).toHaveBeenCalledWith({
      categoryId: 'cat-1',
      clientIds: ['c-2'],
    }));
  });

  it('같은 사람을 다른 줄에서 이미 골랐다면 두 번 올리지 않는다', async () => {
    renderModal();
    await paste('권민지\tQ4D6-YK6V\n권민지');

    fireEvent.change(await screen.findByLabelText('2번째 줄 권민지 — 누구인지 고르기'), { target: { value: 'c-2' } });

    expect(screen.getByRole('button', { name: '1명 등록' })).toBeEnabled();
  });

  // 2026-10-10 현장 제보 — 동명이인을 고르고 다음 사람을 적으면 고른 것이 풀려 있었다.
  // 글을 한 글자만 고쳐도 선택을 통째로 비웠기 때문이다. 손대지 않은 줄의 선택은 남긴다.
  it('다음 줄을 이어 적어도 앞 줄에서 고른 사람은 그대로 남는다', async () => {
    renderModal();
    await paste('권민지');
    fireEvent.change(await screen.findByLabelText('1번째 줄 권민지 — 누구인지 고르기'), { target: { value: 'c-2' } });

    await paste('권민지\n김유빈');

    expect(screen.getByLabelText('1번째 줄 권민지 — 누구인지 고르기')).toHaveValue('c-2');
    fireEvent.click(screen.getByRole('button', { name: '2명 등록' }));
    await waitFor(() => expect(mockAddEnrollments).toHaveBeenCalledWith({
      categoryId: 'cat-1',
      clientIds: ['c-3', 'c-2'],
    }));
  });

  it('위에 줄을 끼워 넣어 줄 번호가 밀려도 고른 사람은 따라간다', async () => {
    renderModal();
    await paste('권민지');
    fireEvent.change(await screen.findByLabelText('1번째 줄 권민지 — 누구인지 고르기'), { target: { value: 'c-2' } });

    await paste('김유빈\n권민지');

    expect(screen.getByLabelText('2번째 줄 권민지 — 누구인지 고르기')).toHaveValue('c-2');
  });

  // 고친 줄의 선택까지 남기면 다른 사람으로 잘못 올라갈 수 있다.
  it('고른 줄 자체를 고치면 그 줄의 선택은 지운다', async () => {
    renderModal();
    await paste('권민지');
    fireEvent.change(await screen.findByLabelText('1번째 줄 권민지 — 누구인지 고르기'), { target: { value: 'c-1' } });
    expect(screen.getByRole('button', { name: '1명 등록' })).toBeEnabled();

    await paste('권민지, ZZZZ-9999');
    expect(screen.getByLabelText('1번째 줄 권민지 — 누구인지 고르기')).toHaveValue('');
    expect(screen.getByRole('button', { name: '등록' })).toBeDisabled();
  });

  // 2026-10-10 현장 제보 — "권민지, 1986"은 맞춰지는데 "권민지, 1986-12-16"은 찾을 수 없다고 나왔다.
  // 동명이인 중 생년월일이 맞는 사람이 없으면 막다른 길 대신 후보를 보여주고 고르게 한다.
  it('생년월일이 맞는 동명이인이 없으면 이유를 적고 후보에서 고르게 한다', async () => {
    renderModal();
    await paste('권민지, 1986-12-16');

    expect(await screen.findByText(/생년월일이 맞는 사람 없음/)).toBeInTheDocument();
    const pick = screen.getByLabelText('1번째 줄 권민지 — 누구인지 고르기');
    fireEvent.change(pick, { target: { value: 'c-1' } });
    expect(screen.getByRole('button', { name: '1명 등록' })).toBeEnabled();
  });

  // 실무자는 이용자번호보다 생년월일로 "그 사람이 맞는지"를 가늠한다.
  it('맞춰진 이용자 옆에 기관의 "검색 결과 표시 항목"을 함께 보여준다', async () => {
    mockOrg = { clientSearchFields: ['gender', 'birthDate'] };
    mockGetRoster.mockResolvedValue({
      clients: [{ ...CLIENTS[2]!, profile: { gender: 'female', birthDate: '2001-05-02' } }],
      total: 1,
      truncated: false,
    });
    renderModal();
    await paste('김유빈');

    expect(await screen.findByText('여 · 2001-05-02')).toBeInTheDocument();
  });

  it('표시 항목에 보여줄 값이 없으면 생년월일로 대신한다', async () => {
    mockOrg = { clientSearchFields: ['phone'] }; // 명단용 목록에는 연락처가 없다
    renderModal();
    await paste('김유빈');

    expect(await screen.findByText('2001-05-02')).toBeInTheDocument();
  });

  it('입력 예시는 실제 이용자가 아닌 가상의 이름을 쓴다', async () => {
    renderModal();
    const box = await screen.findByLabelText('명단 붙여넣기');
    expect(box.getAttribute('placeholder')).toContain('홍길동');
    for (const c of CLIENTS) expect(box.getAttribute('placeholder')).not.toContain(c.name);
  });

  it('이용자번호를 같이 적으면 동명이인도 등록된다', async () => {
    renderModal();
    await paste('권민지\tQ4D6-YK6V');

    expect(await screen.findByText('권민지 (Q4D6-YK6V)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '1명 등록' }));

    await waitFor(() => expect(mockAddEnrollments).toHaveBeenCalledWith({
      categoryId: 'cat-1',
      clientIds: ['c-2'],
    }));
  });

  it('이미 명단에 있는 사람은 다시 올리지 않는다', async () => {
    renderModal(ENROLLED);
    await paste('김유빈');

    expect(await screen.findByText('이미 명단에 있음')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '등록' })).toBeDisabled();
  });

  it('명부에 없는 이름은 그 줄을 짚어 준다', async () => {
    renderModal();
    await paste('김유빈\n홍길동');

    expect(await screen.findByText('이용자를 찾을 수 없음')).toBeInTheDocument();
    // 나머지 정상 줄은 그대로 올릴 수 있다.
    expect(screen.getByRole('button', { name: '1명 등록' })).toBeEnabled();
  });

  it('등록하면 명단을 다시 불러오고 창을 닫는다', async () => {
    const { onSaved, onClose } = renderModal();
    await paste('김유빈');

    fireEvent.click(screen.getByRole('button', { name: '1명 등록' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
  });

  it('이용자 명부는 한 번만 받아 로컬에서 맞춘다', async () => {
    renderModal();
    await paste('김유빈\n권민지\n홍길동');

    await screen.findByText('김유빈 (KRM9-U74S)');
    // 이름마다 검색 요청을 보내면 수십 건이 줄줄이 나간다.
    expect(mockGetRoster).toHaveBeenCalledTimes(1);
    expect(mockGetRoster).toHaveBeenCalledWith({ status: 'active' });
  });
});

// 붙여넣은 명단이 배경 클릭 한 번으로 사라지면 엑셀에서 다시 찾아 복사해 와야 한다.
describe('EnrollmentBulkAddModal 붙여넣은 명단 지키기', () => {
    beforeEach(() => {
        useUnsavedStore.setState({ sources: new Map() });
        useConfirmStore.setState({ open: false, options: { message: '' }, resolveCallback: null });
    });

    it('아무것도 붙여넣지 않았으면 묻지 않고 닫는다', async () => {
        const { onClose } = renderModal();
        await screen.findByLabelText('명단 붙여넣기');

        fireEvent.click(screen.getByRole('button', { name: '취소' }));

        expect(onClose).toHaveBeenCalled();
        expect(useConfirmStore.getState().open).toBe(false);
    });

    it('붙여넣은 것이 있으면 닫기 전에 묻는다', async () => {
        const { onClose } = renderModal();
        await paste('김유빈\n권민지');

        expect(unsavedLabels()).toEqual(['명단 일괄 등록']);
        fireEvent.click(screen.getByRole('button', { name: '취소' }));

        expect(useConfirmStore.getState().open).toBe(true);
        expect(onClose).not.toHaveBeenCalled();
    });
});
