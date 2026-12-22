/**
 * ClientDetailPanel — 메모 표시
 *
 * 등록·수정 화면에는 메모 입력란이 있는데 조회 화면에는 없었다(2026-09-11 현장 제보).
 * 적어 둔 메모를 다시 보려면 '정보 수정'을 눌러야 했다 — 읽기만 하려는 사람이
 * 편집 모드로 들어가야 하는 상태였다.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ClientDetailPanel from '../../components/admin/ClientDetailPanel';
import type { ClientDetail, ProfileUpdateInput } from '../../types/client';

function makeDetail(note: string | null): ClientDetail {
  return {
    id: 'c1',
    clientNumber: 'A1B2C3D4',
    name: '홍길동',
    status: 'active',
    closedAt: null,
    closureReason: null,
    createdAt: '2026-08-26T00:00:00.000Z',
    updatedAt: '2026-08-26T00:00:00.000Z',
    profile: {
      clientId: 'c1',
      gender: 'male',
      birthDate: '1962-09-21',
      phone: '010-0000-0000',
      address: '인천광역시 미추홀구 주안로 100',
      adminDistrictId: null,
      incomeBracketId: null,
      note,
      extraValues: null,
      adminDistrict: null,
      incomeBracket: null,
    },
    statusChanges: [],
  };
}

function renderPanel(
  overrides: Partial<React.ComponentProps<typeof ClientDetailPanel>> = {},
) {
  const props: React.ComponentProps<typeof ClientDetailPanel> = {
    selectedId: 'c1',
    setSelectedId: vi.fn(),
    detail: makeDetail('기초수급 신청 안내 완료'),
    detailLoading: false,
    showClientNumber: true,
    isTeamLeader: false,
    extraFields: [],
    editMode: 'none',
    form: {} as ProfileUpdateInput,
    setForm: vi.fn(),
    savingProfile: false,
    enterEdit: vi.fn(),
    cancelEdit: vi.fn(),
    handleProfileSave: vi.fn(),
    nameDraft: '홍길동',
    setNameDraft: vi.fn(),
    incomes: [],
    lookingUpDistrict: false,
    handleLookupDistrict: vi.fn(),
    handleToggleStatus: vi.fn(),
    handleDelete: vi.fn(),
    ...overrides,
  };
  return render(<ClientDetailPanel {...props} />);
}

describe('ClientDetailPanel 메모', () => {
  it('조회 모드에서 메모 내용을 보여준다', () => {
    renderPanel();
    expect(screen.getByText('메모')).toBeInTheDocument();
    expect(screen.getByText('기초수급 신청 안내 완료')).toBeInTheDocument();
  });

  it('메모가 비어 있어도 메모 항목 자체는 보여준다', () => {
    renderPanel({ detail: makeDetail(null) });
    expect(screen.getByText('메모')).toBeInTheDocument();
  });

  it('여러 줄 메모의 줄바꿈을 유지한다', () => {
    renderPanel({ detail: makeDetail('1차 상담: 완료\n2차 상담: 예정') });
    const el = screen.getByText(/1차 상담: 완료/);
    expect(el).toHaveClass('whitespace-pre-wrap');
  });

  it('편집 모드에서는 메모 입력란이 하나만 뜬다', () => {
    renderPanel({ editMode: 'edit', form: { note: '기존 메모' } });
    const boxes = screen.getAllByRole('textbox').filter((e) => e.tagName === 'TEXTAREA');
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toHaveValue('기존 메모');
  });
});

// 이름은 화면에 글자로만 그려져서 '정보 수정'을 눌러도 고칠 수 없었다(2026-10-21 현장 요청).
describe('ClientDetailPanel 이름 수정', () => {
  it('조회 모드에서는 이름 입력칸이 없다', () => {
    renderPanel();
    expect(screen.queryByLabelText('이름')).not.toBeInTheDocument();
    expect(screen.getByText('홍길동')).toBeInTheDocument();
  });

  it('편집 모드에서는 이름을 입력칸으로 고칠 수 있다', () => {
    const setNameDraft = vi.fn();
    renderPanel({ editMode: 'edit', nameDraft: '홍길동', setNameDraft });

    const input = screen.getByLabelText('이름');
    expect(input).toHaveValue('홍길동');
    fireEvent.change(input, { target: { value: '홍길순' } });
    expect(setNameDraft).toHaveBeenCalledWith('홍길순');
  });
});
