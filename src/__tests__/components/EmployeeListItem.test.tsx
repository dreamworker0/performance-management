// @vitest-environment jsdom
/**
 * EmployeeListItem — 가입 대기 행은 직원 상세 편집을 열지 않는다.
 *
 * Sentry JAVASCRIPT-REACT-67의 근본 원인:
 * 목록(unifiedList)은 PG 직원과 Firestore preRegistered 문서를 함께 보여주는데,
 * 클릭 핸들러에 memberStatus 조건이 없어 가입 대기 행도 상세 패널을 열었다.
 * 그 행의 original은 `pre as User` 캐스팅이라 id가 Firestore 문서 id이고,
 * 저장하면 PATCH /api/users/{Firestore문서ID} → PG에 없으니 404가 났다.
 *
 * 목록을 새로 불러와도 그 행은 Firestore에 실재하므로 그대로 돌아온다.
 * 따라서 애초에 열지 않는 것이 진짜 수정이다.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import EmployeeListItem from '../../components/admin/EmployeeListItem';

type MemberStatus = 'active' | 'pending' | 'disabled';

function makeMember(memberStatus: MemberStatus, id: string) {
  return {
    id,
    name: `${memberStatus}-이름`,
    email: `${id}@test.com`,
    role: memberStatus === 'pending' ? undefined : ('employee' as const),
    memberStatus,
    original: { id, name: `${memberStatus}-이름`, email: `${id}@test.com` },
  };
}

function renderItem(memberStatus: MemberStatus, onSelectEmployee = vi.fn()) {
  const member = makeMember(memberStatus, `${memberStatus}-1`);
  render(
    <EmployeeListItem
      // 테스트는 클릭 동작만 본다 — 나머지 props는 최소 스텁.
      member={member as never}
      selfUid="me"
      onDelete={vi.fn()}
      onChangeRole={vi.fn()}
      onDeletePreRegistered={vi.fn()}
      onRestore={vi.fn()}
      onSelectEmployee={onSelectEmployee}
      selectedEmployeeId={null}
      getEmoji={() => '🧑'}
    />,
  );
  return { member, onSelectEmployee };
}

describe('EmployeeListItem — 가입 대기 행 편집 차단', () => {
  it('가입 대기 행을 클릭해도 상세 편집을 열지 않는다', () => {
    const { onSelectEmployee } = renderItem('pending');

    fireEvent.click(screen.getByText('pending-이름'));

    expect(onSelectEmployee).not.toHaveBeenCalled();
  });

  it('활성 직원 행은 그대로 상세 편집을 연다', () => {
    const { onSelectEmployee } = renderItem('active');

    fireEvent.click(screen.getByText('active-이름'));

    expect(onSelectEmployee).toHaveBeenCalledTimes(1);
  });

  it('비활성 직원 행도 상세 편집을 연다', () => {
    // 비활성은 PG 사용자이므로 수정 대상이다 (재직 상태 복구 등).
    const { onSelectEmployee } = renderItem('disabled');

    fireEvent.click(screen.getByText('disabled-이름'));

    expect(onSelectEmployee).toHaveBeenCalledTimes(1);
  });

  it('가입 대기 행은 클릭 가능한 것처럼 보이지 않는다', () => {
    // cursor-pointer가 붙어 있으면 누르게 된다 — 눌러도 아무 일이 없는 것보다
    // 애초에 누를 수 있어 보이지 않는 편이 낫다.
    const { container } = render(
      <EmployeeListItem
        member={makeMember('pending', 'p1') as never}
        selfUid="me"
        onDelete={vi.fn()}
        onChangeRole={vi.fn()}
        onDeletePreRegistered={vi.fn()}
        onRestore={vi.fn()}
        onSelectEmployee={vi.fn()}
        selectedEmployeeId={null}
        getEmoji={() => '🧑'}
      />,
    );
    const card = container.firstElementChild as HTMLElement;
    expect(card.className).not.toContain('cursor-pointer');
  });

  it('활성 직원 행은 클릭 가능해 보인다', () => {
    const { container } = render(
      <EmployeeListItem
        member={makeMember('active', 'a1') as never}
        selfUid="me"
        onDelete={vi.fn()}
        onChangeRole={vi.fn()}
        onDeletePreRegistered={vi.fn()}
        onRestore={vi.fn()}
        onSelectEmployee={vi.fn()}
        selectedEmployeeId={null}
        getEmoji={() => '🧑'}
      />,
    );
    const card = container.firstElementChild as HTMLElement;
    expect(card.className).toContain('cursor-pointer');
  });
});
