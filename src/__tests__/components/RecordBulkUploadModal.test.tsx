import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import RecordBulkUploadModal from '../../components/admin/RecordBulkUploadModal';
import type { CategoryNode } from '../../types/category';
import toast from 'react-hot-toast';

// vi.mock은 파일 최상단으로 끌어올려지므로 팩토리 안에서 변수를 만든다.
vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('../../lib/api/performance', () => ({
  createBulkIndividual: vi.fn(),
  createBulkAggregate: vi.fn(),
  createBulkPartner: vi.fn(),
}));

// 엑셀 파싱 — 드롭한 파일이 파서까지 닿았는지만 확인하면 되므로 최소 행을 돌려준다.
vi.mock('xlsx', () => ({
  read: vi.fn().mockReturnValue({ SheetNames: ['S'], Sheets: { S: {} } }),
  utils: {
    sheet_to_json: vi.fn().mockReturnValue([
      { 세부사업명: '한글교실', 날짜: '2026-08-01', 회차: '1', 이름: '홍길동', 유료여부: '무료' },
    ]),
    aoa_to_sheet: vi.fn(),
    book_new: vi.fn(),
    book_append_sheet: vi.fn(),
  },
  writeFile: vi.fn(),
}));

const categories = [
  { id: 'c1', name: '한글교실', isLeaf: true, isActive: true, fiscalYear: 2026 },
] as unknown as CategoryNode[];

function renderModal() {
  render(<RecordBulkUploadModal open onClose={vi.fn()} categories={categories} />);
  return screen.getByTestId('record-bulk-dropzone');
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

describe('RecordBulkUploadModal — 엑셀 파일 끌어다 놓기', () => {
  it('엑셀 파일을 놓으면 파일명과 행 수가 표시된다', async () => {
    const zone = renderModal();

    drop(zone, [makeFile('실적명단.xlsx')]);

    expect(await screen.findByText(/실적명단\.xlsx/)).toBeInTheDocument();
  });

  it('엑셀이 아닌 파일은 받지 않고 안내한다', async () => {
    const zone = renderModal();

    drop(zone, [makeFile('실적명단.csv')]);

    await waitFor(() =>
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith(expect.stringContaining('엑셀')),
    );
    expect(screen.queryByText(/실적명단\.csv/)).not.toBeInTheDocument();
  });

  it('오류 행이 여러 개면 한 건만이 아니라 전부 보여준다', async () => {
    const XLSX = await import('xlsx');
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 세부사업명: '없는사업A', 날짜: '2026-08-01', 이름: '홍길동' },
      { 세부사업명: '한글교실', 날짜: '2026-08-01', 이름: '김철수' },
      { 세부사업명: '없는사업B', 날짜: '2026-08-01', 이름: '이영희' },
    ] as never);
    const zone = renderModal();

    drop(zone, [makeFile('실적명단.xlsx')]);

    const list = await screen.findByTestId('record-bulk-error-list');
    expect(list.querySelectorAll('li')).toHaveLength(2);
    expect(list).toHaveTextContent('2행');
    expect(list).toHaveTextContent('4행');
  });

  it('파일을 끌고 오는 동안 안내 문구가 바뀐다', () => {
    const zone = renderModal();

    fireEvent.dragOver(zone, { dataTransfer: { files: [], types: ['Files'] } });
    expect(screen.getByText('여기에 놓으세요')).toBeInTheDocument();

    fireEvent.dragLeave(zone, { dataTransfer: { files: [], types: ['Files'] } });
    expect(screen.queryByText('여기에 놓으세요')).not.toBeInTheDocument();
  });
});
