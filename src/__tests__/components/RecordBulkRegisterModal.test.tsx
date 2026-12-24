import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import RecordBulkRegisterModal from '../../components/admin/RecordBulkRegisterModal';
import type { CategoryNode } from '../../types/category';
import { useConfirmStore } from '../../store/useConfirmStore';
import { useUnsavedStore, unsavedLabels } from '../../hooks/useUnsavedGuard';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

vi.mock('../../lib/api/performance', () => ({
  createBulkAggregate: vi.fn(),
  createBulkIndividual: vi.fn(),
  createBulkPartner: vi.fn(),
}));

// 이름 자동완성 — 실제 검색(디바운스·요청)은 useClientSearch가 맡고 그쪽에 테스트가 있다.
// 여기서는 "고르면 번호·생년월일이 채워지는가"만 본다.
const searchResults = vi.hoisted(() => ({ current: [] as unknown[] }));
vi.mock('../../hooks/useClientSearch', () => ({
  useClientSearch: (term: string) => ({
    results: term.trim() ? searchResults.current : [],
    searching: false,
  }),
}));

const 김영자들 = [
  { id: 'c-1', clientNumber: '0001', name: '김영자', status: 'active', closedAt: null, createdAt: '', profile: { gender: 'female', birthDate: '1950-03-15', phone: null } },
  { id: 'c-2', clientNumber: '0002', name: '김영자', status: 'active', closedAt: null, createdAt: '', profile: { gender: 'female', birthDate: '1948-11-02', phone: null } },
];

const CATEGORIES = [
  { id: 'c1', name: '한글교실', isLeaf: true, isActive: true },
] as unknown as CategoryNode[];

function renderModal() {
  const onClose = vi.fn();
  render(<RecordBulkRegisterModal open onClose={onClose} categories={CATEGORIES} />);
  return { onClose };
}

// fixed inset-0으로 직접 만든 껍데기였다 — Escape·포커스 트랩·포커스 복원·
// 배경 스크롤 잠금이 없었다. common/Modal로 옮기면서 계약을 고정한다.
describe('RecordBulkRegisterModal 접근성', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('Escape로 닫힌다', () => {
    const { onClose } = renderModal();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('열리면 표의 첫 입력 요소로 포커스가 간다', () => {
    renderModal();
    act(() => { vi.advanceTimersByTime(60); });

    const first = document.querySelector<HTMLElement>('table select, table input');
    expect(first).not.toBeNull();
    expect(document.activeElement).toBe(first);
  });

  it('dialog 역할과 제목 연결을 갖는다', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName(/실적 일괄 등록/);
  });
});

// 드롭다운(select)에는 붙여넣기가 닿지 않는다 — 엑셀에서 유료여부 열만 복사해
// 그 칸에 그대로 넣을 수 있어야 한다.
describe('RecordBulkRegisterModal 유료/무료 칸', () => {
  function paidCells() {
    return screen.getAllByLabelText('유료/무료') as HTMLInputElement[];
  }

  it('드롭다운이 아니라 입력칸이다', () => {
    renderModal();
    expect(paidCells()[0]!.tagName).toBe('INPUT');
    expect(paidCells()[0]!.getAttribute('list')).toBe('record-bulk-paid-options');
  });

  it('그 칸에 붙여넣으면 아래 행까지 채워진다', () => {
    renderModal();
    fireEvent.paste(paidCells()[0]!, { clipboardData: { getData: () => '무료\n유료\n무료' } });

    expect(paidCells().slice(0, 3).map((el) => el.value)).toEqual(['무료', '유료', '무료']);
  });

  it('칸을 벗어나면 O·free 같은 표기를 유료/무료로 맞춘다', () => {
    renderModal();
    const cell = paidCells()[0]!;
    fireEvent.change(cell, { target: { value: 'free' } });
    fireEvent.blur(cell);

    expect(paidCells()[0]!.value).toBe('무료');
  });
});

// 동명이인이면 이름만으로는 서버가 누구인지 가리지 못해 저장이 통째로 막힌다.
// 표에서 바로 고르고, 고른 사람의 번호·생년월일이 그 행에 들어가야 한다.
describe('RecordBulkRegisterModal 이름 자동완성', () => {
  beforeEach(() => { searchResults.current = 김영자들; });

  function nameCell() {
    return screen.getAllByPlaceholderText('이름')[0] as HTMLInputElement;
  }

  it('이름을 치면 동명이인이 생년월일·번호와 함께 뜬다', () => {
    renderModal();
    fireEvent.change(nameCell(), { target: { value: '김영자' } });

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent('1950-03-15');
    expect(options[1]).toHaveTextContent('1948-11-02');
  });

  it('고르면 이용자번호와 생년월일이 그 행에 채워진다', () => {
    renderModal();
    fireEvent.change(nameCell(), { target: { value: '김영자' } });
    fireEvent.mouseDown(screen.getAllByRole('option')[1]!);

    expect(nameCell().value).toBe('김영자');
    expect((screen.getAllByPlaceholderText('번호')[0] as HTMLInputElement).value).toBe('0002');
    expect(document.querySelectorAll<HTMLInputElement>('input[type="date"]')[1]!.value).toBe('1948-11-02');
    expect(screen.queryByRole('option')).toBeNull(); // 고르면 목록은 닫힌다
  });

  it('위아래 키로 옮기고 Enter로 고를 수 있다', () => {
    renderModal();
    const cell = nameCell();
    fireEvent.change(cell, { target: { value: '김영자' } });
    fireEvent.keyDown(cell, { key: 'ArrowDown' });
    fireEvent.keyDown(cell, { key: 'ArrowDown' });
    fireEvent.keyDown(cell, { key: 'Enter' });

    expect((screen.getAllByPlaceholderText('번호')[0] as HTMLInputElement).value).toBe('0002');
  });

  it('Escape는 목록만 닫고 모달은 그대로 둔다', () => {
    const { onClose } = renderModal();
    const cell = nameCell();
    fireEvent.change(cell, { target: { value: '김영자' } });
    fireEvent.keyDown(cell, { key: 'Escape' });

    expect(screen.queryByRole('option')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(cell.value).toBe('김영자'); // 적던 글자는 남는다
  });

  it('목록은 입력 중인 행에만 뜬다', () => {
    renderModal();
    fireEvent.change(nameCell(), { target: { value: '김영자' } });

    // 세부사업명·유료/무료 칸도 list가 붙어 있어 combobox로 잡힌다 — 이름 칸만 본다.
    const nameCells = screen.getAllByPlaceholderText('이름');
    expect(nameCells[0]).toHaveAttribute('aria-expanded', 'true');
    expect(nameCells[1]).toHaveAttribute('aria-expanded', 'false');
  });
});

// 이 표는 1,600행을 붙여넣는 곳이다. 배경을 한 번 잘못 클릭해 통째로 사라지면
// 되돌릴 방법이 없다 — 다시 치는 것밖에.
describe('RecordBulkRegisterModal 적어 둔 표 지키기', () => {
  beforeEach(() => {
    useUnsavedStore.setState({ sources: new Map() });
    useConfirmStore.setState({ open: false, options: { message: '' }, resolveCallback: null });
  });

  function typeNote(text: string) {
    fireEvent.change(screen.getAllByPlaceholderText('활동')[0]!, { target: { value: text } });
  }

  it('빈 표는 묻지 않고 닫는다 — 사라질 것이 없다', () => {
    const { onClose } = renderModal();

    fireEvent.click(screen.getByRole('button', { name: '취소' }));

    expect(onClose).toHaveBeenCalled();
    expect(useConfirmStore.getState().open).toBe(false);
  });

  it('쳐 놓은 것이 있으면 닫기 전에 묻고, 답하기 전에는 닫지 않는다', () => {
    const { onClose } = renderModal();
    typeNote('한글교실 1회차');

    fireEvent.click(screen.getByRole('button', { name: '취소' }));

    expect(useConfirmStore.getState().open).toBe(true);
    expect(useConfirmStore.getState().options.message).toContain('실적 일괄 등록');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('"계속 입력"을 고르면 적은 것이 그대로 남는다', async () => {
    const { onClose } = renderModal();
    typeNote('한글교실 1회차');
    fireEvent.click(screen.getByRole('button', { name: '취소' }));

    await act(async () => { useConfirmStore.getState().handleCancel(); });

    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getAllByPlaceholderText('활동')[0] as HTMLInputElement).value).toBe('한글교실 1회차');
  });

  it('입력 중이면 다른 메뉴로 옮길 때도 경고가 나가게 등록한다', () => {
    renderModal();
    expect(unsavedLabels()).toEqual([]);

    typeNote('한글교실 1회차');

    expect(unsavedLabels()).toEqual(['실적 일괄 등록']);
  });
});

describe('RecordBulkRegisterModal — 날짜 한 칸 붙여넣기', () => {
  it('한 칸만 복사한 날짜도 그 칸에 들어간다', () => {
    renderModal();
    const inputs = document.querySelectorAll<HTMLInputElement>('table input[type="date"]');
    fireEvent.paste(inputs[0]!, { clipboardData: { getData: () => '2026.12.25' } });

    const after = document.querySelectorAll<HTMLInputElement>('table input[type="date"]');
    expect(after[0]!.value).toBe('2026-12-25');
    expect(after[1]!.value).toBe('');
  });
});
