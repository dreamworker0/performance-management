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

  it('동명이인은 등록 대상에서 빼고 이유를 적는다', async () => {
    renderModal();
    await paste('권민지');

    expect(await screen.findByText(/동명이인 — 이용자번호나 생년월일 필요 \(2명\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '등록' })).toBeDisabled();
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
