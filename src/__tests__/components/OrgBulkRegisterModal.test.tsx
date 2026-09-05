import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import OrgBulkRegisterModal from '../../components/superAdmin/OrgBulkRegisterModal';

// react-hot-toast 모킹 — 기본 export 는 함수이면서 .success/.error 를 갖는다.
// vi.hoisted 로 감싼다 — vi.mock 은 파일 맨 위로 끌어올려지므로 일반 const 는
// 팩토리가 도는 시점에 아직 초기화 전이다(TDZ). 이전 useToast 목은 팩토리가 값을
// 즉시 읽지 않고 호출 시점에 읽어서 우연히 피해 가던 형태였다.
const mockToast = vi.hoisted(() =>
    Object.assign(vi.fn(), {
        success: vi.fn(),
        error: vi.fn(),
        dismiss: vi.fn(),
    }),
);
vi.mock('react-hot-toast', () => ({ default: mockToast }));

// 훅이 import 시점에 끌어오는 것들 — 렌더에는 쓰이지 않는다.
vi.mock('../../lib/firebase', () => ({ auth: { currentUser: null } }));
vi.mock('../../lib/api/organizations', () => ({ createOrganization: vi.fn() }));

function renderModal() {
  const onClose = vi.fn();
  render(<OrgBulkRegisterModal open onClose={onClose} onCreated={vi.fn()} />);
  return { onClose };
}

// 이 모달은 오랫동안 fixed inset-0으로 직접 만든 껍데기라 Escape·포커스 트랩·
// 포커스 복원이 없었다. common/Modal로 옮기면서 그 계약을 여기에 고정한다.
describe('OrgBulkRegisterModal 접근성', () => {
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
    expect(dialog).toHaveAccessibleName(/단체 일괄 등록/);
  });
});
