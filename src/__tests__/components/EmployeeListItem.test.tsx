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
import type { UnifiedMember } from '../../components/admin/EmployeeListItem';
import type { User } from '../../types';
import type { PreRegisteredEmployee } from '../../lib/api/users';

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

// 이 블록의 검증자는 vitest가 아니라 tsc다(npm run type-check).
// 가입 대기 행을 직원 수정 API로 보내던 버그(Sentry JAVASCRIPT-REACT-67)는
// `pre as User` 캐스팅이 타입 방어를 무력화해서 생겼다. UnifiedMember를
// memberStatus로 판별되는 유니온으로 만들어 같은 혼동을 컴파일 단계에서 막는다.
describe('UnifiedMember 타입 계약', () => {
    it('가입 대기 항목의 original은 PreRegisteredEmployee를 담는다', () => {
        const pre: PreRegisteredEmployee = {
            id: 'p1', name: '초대예정', email: 'p1@test.com', teamId: null, createdAt: '2026-10-14T00:00:00Z',
        };
        // 유니온이 아니면(original: User) 이 대입이 컴파일되지 않는다.
        const pending: UnifiedMember = {
            id: pre.id, memberStatus: 'pending', name: pre.name, email: pre.email, original: pre,
        };
        expect(pending.memberStatus).toBe('pending');
    });

    it('가입 대기 항목의 original을 User 자리에 넣을 수 없다', () => {
        const pre: PreRegisteredEmployee = {
            id: 'p2', name: '초대예정', email: 'p2@test.com', teamId: null, createdAt: '2026-10-14T00:00:00Z',
        };
        const pending: UnifiedMember = {
            id: pre.id, memberStatus: 'pending', name: pre.name, email: pre.email, original: pre,
        };
        const takesUser = (u: User) => u.id;

        // @ts-expect-error 가입 대기의 original은 PG 사용자가 아니다 — User 자리에 넣을 수 없다.
        takesUser(pending.original);

        expect(pending.id).toBe('p2');
    });

    it('memberStatus로 좁히면 original이 User가 된다', () => {
        const member = {
            id: 'a1', memberStatus: 'active', name: '직원', email: 'a1@test.com',
            original: { id: 'a1', name: '직원', email: 'a1@test.com', role: 'employee' },
        } as UnifiedMember;

        if (member.memberStatus !== 'pending') {
            const takesUser = (u: User) => u.id;
            // 좁힌 뒤에는 캐스팅 없이 통과해야 한다.
            expect(takesUser(member.original)).toBe('a1');
        }
    });
});
