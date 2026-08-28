import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { CategoryNode, CategoryTreeItem } from '../../types/category';
import type { ApiUser } from '../../lib/api/users';
import type { MasterItem } from '../../types/master';

const mockToastError = vi.fn();
vi.mock('react-hot-toast', () => ({
  default: { error: (...a: unknown[]) => mockToastError(...a), success: vi.fn() },
}));

import {
  sanitizeName,
  suggestionsForLevel,
  findInTree,
  assigneeLabelsOf,
  categoryRowGridTemplate,
  FlatRow,
  NumberField,
  ReadOnlyField,
  ComboInput,
  TeamPicker,
  AssigneePicker,
  Modal,
  CreateForm,
  FullCreateForm,
  LEVEL_CHIP_STYLE,
} from '../../components/admin/CategoryTreeHelpers';

// ── 픽스처 ──────────────────────────────────────────────
function node(partial: Partial<CategoryNode> & { id: string; name: string; level: number; path: string }): CategoryNode {
  return {
    organizationId: 'org1',
    fiscalYear: 2026,
    parentId: null,
    isLeaf: false,
    isActive: true,
    targetCount: null,
    targetUniquePeople: null,
    targetTotalPeople: null,
    isPaid: null,
    assignedUserIds: [],
    assignedTeamIds: [],
    instructorUserIds: [],
    sessionLabels: [],
    extraFieldsDef: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    ...partial,
  };
}

beforeEach(() => vi.clearAllMocks());

describe('sanitizeName', () => {
  it("'/'가 없으면 원본을 그대로 돌려주고 토스트를 띄우지 않는다", () => {
    expect(sanitizeName('교육사업')).toBe('교육사업');
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("'/'를 제거하고 안내 토스트를 띄운다", () => {
    expect(sanitizeName('교육/사업')).toBe('교육사업');
    expect(mockToastError).toHaveBeenCalledTimes(1);
  });
});

describe('suggestionsForLevel', () => {
  const flat = [
    node({ id: 'a', name: '교육', level: 1, path: '/교육' }),
    node({ id: 'b', name: '복지', level: 1, path: '/복지' }),
    node({ id: 'c', name: '평생교육', level: 2, path: '/교육/평생교육' }),
    node({ id: 'd', name: '주간보호', level: 2, path: '/복지/주간보호' }),
  ];

  it('상위 단계가 모두 채워지면 해당 부모 아래 후보만 반환한다', () => {
    // level 2, names=['교육'] → '/교육' 부모의 자식만
    expect(suggestionsForLevel(flat, ['교육'], 2)).toEqual(['평생교육']);
  });

  it('상위 단계가 비면 같은 레벨 전체 후보를 정렬해 반환한다', () => {
    // 1단계 후보 전체 (가나다 정렬)
    expect(suggestionsForLevel(flat, [], 1)).toEqual(['교육', '복지']);
  });

  it('중복 이름은 하나로 합친다', () => {
    const dup = [
      node({ id: 'x', name: '공통', level: 1, path: '/공통' }),
      node({ id: 'y', name: '공통', level: 1, path: '/공통2' }),
    ];
    expect(suggestionsForLevel(dup, [], 1)).toEqual(['공통']);
  });
});

describe('findInTree', () => {
  const tree: CategoryTreeItem[] = [
    {
      ...node({ id: 'root', name: '루트', level: 1, path: '/루트' }),
      children: [
        { ...node({ id: 'child', name: '자식', level: 2, path: '/루트/자식' }), children: [] },
      ],
    } as CategoryTreeItem,
  ];

  it('중첩된 노드를 id로 찾는다', () => {
    expect(findInTree(tree, 'child')?.name).toBe('자식');
    expect(findInTree(tree, 'root')?.name).toBe('루트');
  });

  it('없는 id는 null', () => {
    expect(findInTree(tree, 'nope')).toBeNull();
  });
});

describe('LEVEL_CHIP_STYLE', () => {
  it('1~5단계 스타일이 정의돼 있다', () => {
    for (let i = 1; i <= 5; i++) expect(LEVEL_CHIP_STYLE[i]).toBeTruthy();
  });
});

describe('FlatRow', () => {
  // 노드명은 경로 마지막 파트와 겹치지 않게(중복 매치 방지) 별도 이름을 준다.
  const n = node({ id: 'n1', name: '한글교실반', level: 3, path: '/교육/평생교육/한글교실', isActive: true });

  it('선택 클릭 시 onSelect 호출, 경로 파트를 렌더한다', () => {
    const onSelect = vi.fn();
    render(
      <ul>
        <FlatRow node={n} selectedId={null} onSelect={onSelect} maxLevel={3} />
      </ul>,
    );
    expect(screen.getByText('한글교실반')).toBeInTheDocument();
    expect(screen.getByText('평생교육')).toBeInTheDocument(); // 경로 파트
    expect(screen.getByText('활성')).toBeInTheDocument();
    fireEvent.click(screen.getByText('한글교실반'));
    expect(onSelect).toHaveBeenCalledWith('n1');
  });

  it('비활성 노드는 비활성 배지', () => {
    render(
      <ul>
        <FlatRow node={{ ...n, isActive: false }} selectedId={null} onSelect={vi.fn()} maxLevel={3} />
      </ul>,
    );
    expect(screen.getByText('비활성')).toBeInTheDocument();
  });

  it('selectable이면 체크박스가 나오고 토글 콜백을 호출한다', () => {
    const onToggle = vi.fn();
    render(
      <ul>
        <FlatRow node={n} selectedId={null} onSelect={vi.fn()} maxLevel={3} selectable checked={false} onToggleCheck={onToggle} />
      </ul>,
    );
    fireEvent.click(screen.getByLabelText('한글교실반 선택'));
    expect(onToggle).toHaveBeenCalledWith('n1');
  });

  it('담당이 없으면 "담당 없음" 배지를 보여준다', () => {
    render(
      <ul>
        <FlatRow
          node={n}
          selectedId={null}
          onSelect={vi.fn()}
          maxLevel={3}
          assignee={{ labels: [], unassigned: true }}
        />
      </ul>,
    );
    // 담당은 예전에 우측 패널을 열어야만 보였다 — 목록에서 바로 보이는지 확인
    // "미지정"은 지정 안 해도 괜찮다는 뜻으로 읽혀 오해를 샀다.
    expect(screen.queryByText('미지정')).not.toBeInTheDocument();
    expect(screen.getByText('담당 없음')).toBeInTheDocument();
  });

  it('담당이 셋을 넘으면 앞 2개와 +N을 보여주고 전체는 title에 담는다', () => {
    render(
      <ul>
        <FlatRow
          node={n}
          selectedId={null}
          onSelect={vi.fn()}
          maxLevel={3}
          assignee={{ labels: ['김복지', '박행복', '복지1팀 (팀)', '이강사 (강사)'], unassigned: false }}
        />
      </ul>,
    );
    expect(screen.getByText(/김복지, 박행복/)).toBeInTheDocument();
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByTitle('김복지, 박행복, 복지1팀 (팀), 이강사 (강사)')).toBeInTheDocument();
    expect(screen.queryByText('담당 없음')).not.toBeInTheDocument();
  });

  it('담당 정보를 안 넘기면 담당 열은 비워 둔다', () => {
    render(
      <ul>
        <FlatRow node={n} selectedId={null} onSelect={vi.fn()} maxLevel={3} />
      </ul>,
    );
    expect(screen.queryByText('담당 없음')).not.toBeInTheDocument();
  });
});

describe('assigneeLabelsOf', () => {
  const members = new Map([['u1', '김복지'], ['u2', '이강사']]);
  const teams = new Map([['t1', '복지1팀']]);

  it('셋 다 비면 미지정', () => {
    const r = assigneeLabelsOf({ assignedUserIds: [], assignedTeamIds: [], instructorUserIds: [] }, members, teams);
    expect(r).toEqual({ labels: [], unassigned: true });
  });

  it('개인·팀·강사를 구분해 라벨을 만든다', () => {
    const r = assigneeLabelsOf(
      { assignedUserIds: ['u1'], assignedTeamIds: ['t1'], instructorUserIds: ['u2'] },
      members,
      teams,
    );
    expect(r.unassigned).toBe(false);
    expect(r.labels).toEqual(['김복지', '복지1팀 (팀)', '이강사 (강사)']);
  });

  it('강사만 지정돼도 미지정이 아니다', () => {
    // 강사 배정(출석부에서 지정)도 담당으로 취급한다 — 서버 스코프 판정과 같은 기준
    const r = assigneeLabelsOf({ assignedUserIds: [], assignedTeamIds: [], instructorUserIds: ['u2'] }, members, teams);
    expect(r.unassigned).toBe(false);
    expect(r.labels).toEqual(['이강사 (강사)']);
  });

  it('이름을 못 찾은 ID는 cuid를 노출하지 않는다', () => {
    const r = assigneeLabelsOf({ assignedUserIds: ['ckzz9'], assignedTeamIds: [], instructorUserIds: [] }, members, teams);
    expect(r.labels).toEqual(['이름 미확인']);
  });
});

describe('categoryRowGridTemplate', () => {
  it('단계 수만큼 열을 만들고 이름·담당·상태 열을 붙인다', () => {
    expect(categoryRowGridTemplate(3, false)).toBe('1fr 1fr 1fr 1.2fr 1.2fr 70px');
  });

  it('선택 가능하면 체크박스 열이 앞에 붙는다', () => {
    expect(categoryRowGridTemplate(2, true)).toBe('32px 1fr 1fr 1.2fr 1.2fr 70px');
  });
});

describe('NumberField / ReadOnlyField', () => {
  it('NumberField는 입력 변경을 전달한다', () => {
    const onChange = vi.fn();
    render(<NumberField label="목표" value="3" onChange={onChange} />);
    expect(screen.getByText('목표')).toBeInTheDocument();
    const input = screen.getByRole('spinbutton') as HTMLInputElement;
    expect(input.value).toBe('3');
    fireEvent.change(input, { target: { value: '5' } });
    expect(onChange).toHaveBeenCalledWith('5');
  });

  it('ReadOnlyField는 라벨과 값을 렌더한다', () => {
    render(<ReadOnlyField label="경로" value="/교육/한글" />);
    expect(screen.getByText('경로')).toBeInTheDocument();
    expect(screen.getByText('/교육/한글')).toBeInTheDocument();
  });
});

describe('ComboInput', () => {
  it('옵션이 없으면 텍스트 입력 모드로 시작한다', () => {
    const onChange = vi.fn();
    render(<ComboInput value="" onChange={onChange} options={[]} placeholder="입력" />);
    const input = screen.getByPlaceholderText('입력');
    fireEvent.change(input, { target: { value: '새이름' } });
    expect(onChange).toHaveBeenCalledWith('새이름');
  });

  it('옵션이 있으면 select 모드로 시작하고 선택을 전달한다', () => {
    const onChange = vi.fn();
    render(<ComboInput value="" onChange={onChange} options={['교육', '복지']} />);
    const select = screen.getByRole('combobox');
    fireEvent.change(select, { target: { value: '복지' } });
    expect(onChange).toHaveBeenCalledWith('복지');
  });

  it('select에서 "직접 입력"을 고르면 입력 모드로 전환한다', () => {
    const onChange = vi.fn();
    render(<ComboInput value="" onChange={onChange} options={['교육']} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '__new__' } });
    // 입력 모드로 전환되면 '목록' 버튼이 나온다
    expect(screen.getByTitle('기존 목록에서 선택')).toBeInTheDocument();
  });

  it('값이 옵션에 없으면 입력 모드로 시작한다', () => {
    render(<ComboInput value="기타" onChange={vi.fn()} options={['교육']} />);
    expect(screen.getByTitle('기존 목록에서 선택')).toBeInTheDocument();
  });
});

describe('TeamPicker', () => {
  const teams: MasterItem[] = [
    { id: 't1', organizationId: 'org1', name: '1팀' },
    { id: 't2', organizationId: 'org1', name: '2팀' },
  ];

  it('팀 클릭으로 선택/해제를 토글한다', () => {
    const onChange = vi.fn();
    render(<TeamPicker teams={teams} selectedIds={[]} onChange={onChange} />);
    fireEvent.click(screen.getByText('1팀'));
    expect(onChange).toHaveBeenCalledWith(['t1']);
  });

  it('이미 선택된 팀 클릭 시 해제', () => {
    const onChange = vi.fn();
    render(<TeamPicker teams={teams} selectedIds={['t1']} onChange={onChange} />);
    fireEvent.click(screen.getByText('1팀'));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('팀이 없으면 안내 문구', () => {
    render(<TeamPicker teams={[]} selectedIds={[]} onChange={vi.fn()} />);
    expect(screen.getByText('등록된 팀이 없습니다.')).toBeInTheDocument();
  });
});

describe('AssigneePicker', () => {
  const users: ApiUser[] = [
    { id: 'u1', email: 'a@x.com', name: '김철수', role: 'employee', organizationId: 'org1', theme: null, teamId: null, phone: null, status: 'active', disabledAt: null, createdAt: '2026-01-01' },
    { id: 'u2', email: 'b@x.com', name: '이영희', role: 'employee', organizationId: 'org1', theme: null, teamId: null, phone: null, status: 'active', disabledAt: null, createdAt: '2026-01-01' },
  ];

  it('선택된 담당자를 칩으로 보여준다', () => {
    render(<AssigneePicker users={users} selectedIds={['u1']} onChange={vi.fn()} />);
    expect(screen.getByText('김철수')).toBeInTheDocument();
  });

  it('검색 입력 후 제안 클릭으로 담당자를 추가한다', () => {
    const onChange = vi.fn();
    render(<AssigneePicker users={users} selectedIds={[]} onChange={onChange} />);
    const input = screen.getByPlaceholderText('이름 또는 이메일 검색');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '이영' } });
    fireEvent.mouseDown(screen.getByText('이영희'));
    expect(onChange).toHaveBeenCalledWith(['u2']);
  });

  it('Enter 키로 활성 제안을 추가한다', () => {
    const onChange = vi.fn();
    render(<AssigneePicker users={users} selectedIds={[]} onChange={onChange} />);
    const input = screen.getByPlaceholderText('이름 또는 이메일 검색');
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    // 정렬상 첫 제안은 '김철수'
    expect(onChange).toHaveBeenCalledWith(['u1']);
  });

  it('칩의 제거 버튼으로 담당자를 뺀다', () => {
    const onChange = vi.fn();
    render(<AssigneePicker users={users} selectedIds={['u1', 'u2']} onChange={onChange} />);
    // 김철수 칩 안의 제거 버튼 (버튼 두 개 중 첫 번째)
    const buttons = screen.getAllByRole('button');
    fireEvent.click(buttons[0]);
    expect(onChange).toHaveBeenCalledWith(['u2']);
  });
});

describe('Modal', () => {
  it('배경 클릭 시 onClose, 내부 클릭은 전파 안 함', () => {
    const onClose = vi.fn();
    render(
      <Modal title="제목" subtitle="부제" onClose={onClose}>
        <p>본문</p>
      </Modal>,
    );
    expect(screen.getByText('제목')).toBeInTheDocument();
    expect(screen.getByText('부제')).toBeInTheDocument();
    fireEvent.click(screen.getByText('본문'));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('CreateForm', () => {
  it('제출 시 onSubmit, 입력값은 sanitize된다', () => {
    const onSubmit = vi.fn();
    const onChange = vi.fn();
    render(
      <CreateForm label="대분류" value="교육" onChange={onChange} onSubmit={onSubmit} onCancel={vi.fn()} submitting={false} />,
    );
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '교육/센터' } });
    expect(onChange).toHaveBeenCalledWith('교육센터'); // '/' 제거됨
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('submitting이면 버튼이 "등록 중..."으로 비활성화', () => {
    render(<CreateForm label="대분류" value="" onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} submitting />);
    const btn = screen.getByRole('button', { name: '등록 중...' });
    expect(btn).toBeDisabled();
  });
});

describe('FullCreateForm', () => {
  const flat = [node({ id: 'a', name: '교육', level: 1, path: '/교육' })];

  it('입력 후 제출하면 names·meta payload를 전달한다', () => {
    const onSubmit = vi.fn();
    render(
      <FullCreateForm
        levelLabels={['대분류', '중분류']}
        flatNodes={flat}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
        submitting={false}
      />,
    );
    // 1단계는 옵션(교육)이 있어 select, "직접 입력"으로 전환해 텍스트 입력
    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[0], { target: { value: '__new__' } });
    const textboxes = screen.getAllByRole('textbox');
    fireEvent.change(textboxes[0], { target: { value: '신규사업' } });

    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const payload = onSubmit.mock.calls[0][0];
    expect(payload.names[0]).toBe('신규사업');
    expect(payload.meta.isActive).toBe(true);
    expect(payload.meta.isPaid).toBe('null');
  });

  it('유료/무료 select와 목표 필드를 반영한다', () => {
    const onSubmit = vi.fn();
    render(
      <FullCreateForm levelLabels={['대분류']} flatNodes={[]} onSubmit={onSubmit} onCancel={vi.fn()} submitting={false} />,
    );
    // 유료/무료 select (옵션 없는 1단계라 이름은 텍스트 입력)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '사업' } });
    fireEvent.change(screen.getByDisplayValue('무관'), { target: { value: 'true' } });
    // 목표 회수/실인원/연인원 순서의 첫 spinbutton = 목표 회수
    fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '10' } });

    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    const payload = onSubmit.mock.calls[0][0];
    expect(payload.meta.isPaid).toBe('true');
    expect(payload.meta.targetCount).toBe('10');
  });

  it('취소 버튼은 onCancel을 호출한다', () => {
    const onCancel = vi.fn();
    render(<FullCreateForm levelLabels={['대분류']} flatNodes={[]} onSubmit={vi.fn()} onCancel={onCancel} submitting={false} />);
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
