import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { CategoryNode } from '../../types/category';

// 현장 제보(2026-12-18): 위쪽 "사업"에서 결연후원금을 골라 놓고 [+ 실적 입력]을 눌러도
// 입력 패널이 빈 검색창부터 열려 같은 사업을 다시 찾아야 했다.

vi.mock('../../lib/api/users', () => ({ getOrgMembers: () => Promise.resolve([]) }));
vi.mock('../../lib/api/clients', () => ({ getClients: () => Promise.resolve({ clients: [] }) }));
vi.mock('../../lib/api/partners', () => ({ getPartners: () => Promise.resolve([]) }));

// 하위 화면 내용은 이 테스트의 관심사가 아니다 — 어느 단계가 열리는지만 본다.
vi.mock('../../components/admin/RecordEntryModalViews', () => ({
  UnifiedSearchView: ({ onPickCategory }: { onPickCategory: (id: string) => void }) => (
    <div>
      통합 검색 화면
      <button onClick={() => onPickCategory('cat-other')}>다른 사업 고르기</button>
    </div>
  ),
  RecordEntryPanel: ({ category }: { category: CategoryNode }) => <div>{category.name} 입력 화면</div>,
  PartnerCategoryPickView: () => null,
  PartnerRecordPanel: () => null,
  ClientCategoryPickView: () => null,
  ClientIndividualPanel: () => null,
  StaffCategoryPickView: () => null,
  StaffSingleRecordPanel: () => null,
}));

import RecordCreatePanel from '../../components/admin/RecordCreatePanel';

function cat(id: string, name: string): CategoryNode {
  return { id, name, path: `/장안동팀/${name}`, isLeaf: true, isActive: true } as unknown as CategoryNode;
}
const categories = [cat('cat-sponsor', '경제자립지원서비스(결연후원금)'), cat('cat-other', '주민공개강좌')];

function renderPanel(initialCategoryId?: string) {
  return render(
    <RecordCreatePanel
      categories={categories}
      initialCategoryId={initialCategoryId}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
}

describe('RecordCreatePanel — 위쪽에서 고른 사업으로 바로 연다', () => {
  it('고른 사업이 있으면 검색을 건너뛰고 그 사업의 입력 화면을 연다', () => {
    renderPanel('cat-sponsor');
    expect(screen.getByText('경제자립지원서비스(결연후원금) 입력 화면')).toBeInTheDocument();
    expect(screen.queryByText('통합 검색 화면')).not.toBeInTheDocument();
  });

  it('뒤로 가면 지금처럼 검색 화면으로 돌아가 다른 사업을 고를 수 있다', () => {
    renderPanel('cat-sponsor');
    fireEvent.click(screen.getByTitle('이전 단계'));
    expect(screen.getByText('통합 검색 화면')).toBeInTheDocument();
    fireEvent.click(screen.getByText('다른 사업 고르기'));
    expect(screen.getByText('주민공개강좌 입력 화면')).toBeInTheDocument();
  });

  it('전체 사업(빈 값)이면 검색 화면부터 연다', () => {
    renderPanel('');
    expect(screen.getByText('통합 검색 화면')).toBeInTheDocument();
  });

  it('입력할 수 없는 사업(목록에 없는 id)이면 검색 화면부터 연다', () => {
    renderPanel('cat-closed');
    expect(screen.getByText('통합 검색 화면')).toBeInTheDocument();
  });
});
