/**
 * ClientCreateModal — 생년월일 필수 규칙
 *
 * 이름만 넣고 저장하면 중복 확인이 돌지 않아 같은 사람이 계속 쌓였다(2026-09-08 현장 제보).
 * 중복 확인은 이름+생년월일로 걸리므로, 생년월일 없이는 등록 자체를 막는다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import ClientCreateModal from '../../components/admin/ClientCreateModal';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

const mockCreateClient = vi.fn();
const mockCheckDuplicate = vi.fn();
const mockUpdateProfile = vi.fn();
vi.mock('../../lib/api/clients', () => ({
  createClient: (...args: unknown[]) => mockCreateClient(...args),
  checkDuplicateClient: (...args: unknown[]) => mockCheckDuplicate(...args),
  updateClientProfile: (...args: unknown[]) => mockUpdateProfile(...args),
}));

vi.mock('../../lib/api/addressLookup', () => ({
  lookupAdminDistrict: vi.fn(),
}));

const mockConfirm = vi.fn();
vi.mock('../../hooks/useConfirm', () => ({
  useConfirm: () => ({ confirm: mockConfirm }),
}));

function renderModal(
  overrides: Partial<React.ComponentProps<typeof ClientCreateModal>> = {},
) {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const props = {
    open: true,
    onClose,
    onCreated,
    policy: 'AUTO' as const,
    incomes: [],
    extraFields: [],
    ...overrides,
  };
  const utils = render(<ClientCreateModal {...props} />);
  return { ...utils, onClose, onCreated };
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: '등록' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateClient.mockResolvedValue({ id: 'c1', clientNumber: 'A1B2C3D4', name: '홍길동' });
  mockCheckDuplicate.mockResolvedValue({ duplicates: [] });
  mockUpdateProfile.mockResolvedValue(undefined);
  mockConfirm.mockResolvedValue(true);
});

describe('ClientCreateModal — 생년월일 필수', () => {
  it('생년월일 필드에 필수 표시가 붙는다', () => {
    renderModal();
    const birth = screen.getByLabelText('생년월일');
    const marks = birth.closest('div')?.parentElement?.querySelectorAll('[title="필수 항목"]');
    expect(marks && marks.length).toBe(1);
  });

  it('이름만 넣고 저장하면 등록하지 않고 생년월일을 요구한다', async () => {
    renderModal();
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '홍길동' } });
    submit();

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('생년월일을 입력해주세요.');
    });
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(mockCheckDuplicate).not.toHaveBeenCalled();
  });

  it('생년월일이 8자리에 못 미치면 등록하지 않는다', async () => {
    renderModal();
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText('생년월일'), { target: { value: '196209' } });
    submit();

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('생년월일 8자리를 모두 입력해주세요. (예: 19620921)');
    });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  // 2026-09-09 운영 Sentry(PERFORMANCE-MANAGEMENT-API-9 / -A)에 찍힌 실제 흐름:
  // 8자리를 다 채웠지만 달력에 없는 날짜라 중복 확인(findMany)과 프로필 저장(upsert)이
  // 나란히 500이 났다. 중복 확인 실패는 등록을 막지 않으므로 결과는 이용자만 생기고
  // 생년월일은 비는 것 — 이 모달이 막으려던 그 상태다. 서버에 보내기 전에 끊는다.
  it('8자리를 채워도 달력에 없는 날짜면 서버를 부르지 않는다', async () => {
    renderModal();
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '동대문구지역사회보장협의체' } });
    fireEvent.change(screen.getByLabelText('생년월일'), { target: { value: '00000000' } });
    submit();

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('달력에 없는 날짜입니다. 생년월일을 다시 확인해주세요.');
    });
    expect(mockCheckDuplicate).not.toHaveBeenCalled();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('연도가 어긋난 값도 막는다 — 1900년부터 오늘까지', async () => {
    renderModal();
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText('생년월일'), { target: { value: '00210921' } });
    submit();

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        '생년월일을 다시 확인해주세요. 1900년부터 오늘까지만 입력할 수 있습니다.',
      );
    });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('이름이 비면 생년월일보다 이름을 먼저 요구한다', async () => {
    renderModal();
    submit();

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('이름을 입력해주세요.');
    });
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('이름+생년월일이 있으면 중복 확인을 거쳐 등록한다', async () => {
    const { onCreated } = renderModal();
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText('생년월일'), { target: { value: '19620921' } });
    submit();

    await waitFor(() => expect(mockCreateClient).toHaveBeenCalled());
    expect(mockCheckDuplicate).toHaveBeenCalledWith({
      name: '홍길동',
      birthDate: '1962-09-21',
      phone: null,
    });
    expect(mockUpdateProfile).toHaveBeenCalledWith('c1', { birthDate: '1962-09-21' });
    expect(onCreated).toHaveBeenCalledWith('c1');
  });

  it('중복이 있으면 확인을 받고, 취소하면 등록하지 않는다', async () => {
    mockCheckDuplicate.mockResolvedValue({
      duplicates: [
        { id: 'c0', name: '홍길동', clientNumber: 'Z9Y8X7', status: 'active', phone: null, phoneMatches: false },
      ],
    });
    mockConfirm.mockResolvedValue(false);
    renderModal();
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '홍길동' } });
    fireEvent.change(screen.getByLabelText('생년월일'), { target: { value: '19620921' } });
    submit();

    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});
