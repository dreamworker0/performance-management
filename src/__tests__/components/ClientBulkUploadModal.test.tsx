import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import ClientBulkUploadModal from '../../components/admin/ClientBulkUploadModal';
import type { useClientBulkUpload } from '../../hooks/useClientBulkUpload';

// 토스트 — 안내 문구만 확인하면 되므로 스토어까지 끌어오지 않고 모킹한다.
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

// 현재 데이터 포함 템플릿용 API — 렌더에는 쓰이지 않지만 import 시점에 필요하다.
vi.mock('../../lib/api/clients', () => ({
  getClientsForExport: vi.fn().mockResolvedValue([]),
}));

type BulkUpload = ReturnType<typeof useClientBulkUpload>;

const mockHandleBulkUpload = vi.fn();

function makeBulkUpload(overrides: Partial<BulkUpload> = {}): BulkUpload {
  return {
    showBulk: true,
    setShowBulk: vi.fn(),
    bulkStep: 'upload',
    setBulkStep: vi.fn(),
    bulkUploading: false,
    bulkSubmitting: false,
    bulkProgress: null,
    bulkRows: [],
    bulkIssues: [],
    bulkPreview: null,
    bulkResult: null,
    dbDecisions: {},
    setDbDecisions: vi.fn(),
    groupDecisions: {},
    setGroupDecisions: vi.fn(),
    fileInputRef: { current: null },
    resetBulk: vi.fn(),
    handleBulkUpload: mockHandleBulkUpload,
    handleBulkConfirm: vi.fn(),
    ...overrides,
  } as BulkUpload;
}

function renderModal(overrides: Partial<BulkUpload> = {}) {
  render(
    <ClientBulkUploadModal
      bulkUpload={makeBulkUpload(overrides)}
      policy="AUTO"
      extraFields={[]}
    />,
  );
  const zone = screen.getByTestId('client-bulk-dropzone');
  return { zone };
}

function makeFile(name: string) {
  return new File(['dummy'], name, { type: 'application/vnd.ms-excel' });
}

function drop(zone: HTMLElement, files: File[]) {
  fireEvent.drop(zone, { dataTransfer: { files, types: ['Files'] } });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ClientBulkUploadModal — 엑셀 파일 끌어다 놓기', () => {
  it('엑셀 파일을 놓으면 업로드가 시작된다', () => {
    const { zone } = renderModal();
    const file = makeFile('이용자명단.xlsx');

    drop(zone, [file]);

    expect(mockHandleBulkUpload).toHaveBeenCalledWith(file);
  });

  it('.xls 파일도 받는다', () => {
    const { zone } = renderModal();
    const file = makeFile('이용자명단.xls');

    drop(zone, [file]);

    expect(mockHandleBulkUpload).toHaveBeenCalledWith(file);
  });

  it('엑셀이 아닌 파일은 받지 않고 안내한다', () => {
    const { zone } = renderModal();

    drop(zone, [makeFile('명단.csv')]);

    expect(mockHandleBulkUpload).not.toHaveBeenCalled();
    expect(mockToast.error).toHaveBeenCalledWith(expect.stringContaining('엑셀'));
  });

  it('파일을 끌고 오는 동안 안내 문구가 바뀐다', () => {
    const { zone } = renderModal();

    fireEvent.dragOver(zone, { dataTransfer: { files: [], types: ['Files'] } });
    expect(screen.getByText('여기에 놓으세요')).toBeInTheDocument();

    fireEvent.dragLeave(zone, { dataTransfer: { files: [], types: ['Files'] } });
    expect(screen.queryByText('여기에 놓으세요')).not.toBeInTheDocument();
  });

  it('업로드 중에는 놓아도 다시 업로드하지 않는다', () => {
    const { zone } = renderModal({ bulkUploading: true });

    drop(zone, [makeFile('이용자명단.xlsx')]);

    expect(mockHandleBulkUpload).not.toHaveBeenCalled();
  });
});

// fixed inset-0으로 직접 만든 껍데기였다 — Escape·포커스 트랩·포커스 복원·
// 배경 스크롤 잠금이 없었다. common/Modal로 옮기면서 계약을 고정한다.
describe('ClientBulkUploadModal 접근성', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('Escape로 닫힌다', () => {
    const setShowBulk = vi.fn();
    const resetBulk = vi.fn();
    renderModal({ setShowBulk, resetBulk });

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(setShowBulk).toHaveBeenCalledWith(false);
    expect(resetBulk).toHaveBeenCalled();
  });

  it('업로드·저장 중에는 Escape로 닫히지 않는다', () => {
    const setShowBulk = vi.fn();
    renderModal({ setShowBulk, bulkSubmitting: true });

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(setShowBulk).not.toHaveBeenCalled();
  });

  it('열리면 첫 동작 버튼(빈 틀 다운로드)으로 포커스가 간다', () => {
    // 숨은 file input이 DOM상 먼저라 기본 휴리스틱으로는 그쪽이 잡힌다.
    renderModal();
    act(() => { vi.advanceTimersByTime(60); });

    expect(document.activeElement).toBe(screen.getByRole('button', { name: /빈 틀/ }));
  });

  it('dialog 역할과 제목 연결을 갖는다', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName(/이용자 일괄 등록/);
  });
});
