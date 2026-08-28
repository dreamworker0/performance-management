import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ClientBulkUploadModal from '../../components/admin/ClientBulkUploadModal';
import type { useClientBulkUpload } from '../../hooks/useClientBulkUpload';

// 토스트 — 안내 문구만 확인하면 되므로 스토어까지 끌어오지 않고 모킹한다.
const mockShowToast = vi.fn();
vi.mock('../../hooks/useToast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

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
    expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('엑셀'), 'error');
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
