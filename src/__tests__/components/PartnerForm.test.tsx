import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PartnerForm } from '../../components/admin/PartnerForm';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

const mockGetPartners = vi.fn();
vi.mock('../../lib/api/partners', () => ({
  getPartners: (...a: unknown[]) => mockGetPartners(...a),
}));

const mockCreateBulkPartner = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  createBulkPartner: (...a: unknown[]) => mockCreateBulkPartner(...a),
}));

const PARTNERS = [
  { id: 'p-1', name: '방화초등학교', partnerTypes: [{ id: 't1', name: '상가' }] },
  { id: 'p-2', name: '미누플레르', partnerTypes: [{ id: 't1', name: '상가' }] },
  { id: 'p-3', name: '미누플레르', partnerTypes: [{ id: 't2', name: '후원처' }] },
];

// 목록이 그려진 뒤의 체크박스들. "계속해서 실적 입력"이 먼저 그려져 있어
// findAllByRole만 쓰면 목록을 기다리지 않고 그 하나만 잡힌다.
async function partnerBoxes() {
  await screen.findByText('방화초등학교');
  return screen.getAllByRole('checkbox');
}

function renderForm() {
  const onSaved = vi.fn();
  render(
    <PartnerForm categoryId="cat-1" date="2026-09-16" session={1} onSaved={onSaved} />,
  );
  return { onSaved };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetPartners.mockResolvedValue(PARTNERS);
  mockCreateBulkPartner.mockResolvedValue({ added: 2, requested: 2, skipped: [] });
});

// 캠페인처럼 하루에 100곳이 넘는 날, 드롭다운에서 하나씩 고르고 등록을 반복하는 것이
// 그대로 시간이 됐다. 출석부·직원 입력처럼 체크해서 한 번에 넣는다.
describe('PartnerForm — 여러 단체 한 번에 등록', () => {
  it('체크한 단체만큼 행을 만들어 한 번에 보낸다', async () => {
    renderForm();
    const boxes = await partnerBoxes();
    fireEvent.click(boxes[0]!); // 방화초등학교
    fireEvent.click(boxes[1]!); // 미누플레르(상가)

    fireEvent.click(screen.getByRole('button', { name: '2곳 등록' }));

    await waitFor(() => expect(mockCreateBulkPartner).toHaveBeenCalledTimes(1));
    const rows = mockCreateBulkPartner.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    // 이름이 아니라 id로 보낸다 — 같은 이름의 단체가 유형을 달리해 있을 수 있다.
    expect(rows.map((r) => r.partnerId)).toEqual(['p-1', 'p-2']);
    expect(rows.every((r) => r.categoryId === 'cat-1' && r.date === '2026-09-16')).toBe(true);
  });

  it('인원수는 단체마다 따로 적는다', async () => {
    renderForm();
    const boxes = await partnerBoxes();
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);

    fireEvent.change(screen.getByLabelText('방화초등학교 참여 인원수'), { target: { value: '12' } });

    fireEvent.click(screen.getByRole('button', { name: '2곳 등록' }));

    await waitFor(() => expect(mockCreateBulkPartner).toHaveBeenCalled());
    const rows = mockCreateBulkPartner.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(rows[0]!.headCount).toBe(12);
    expect(rows[1]!.headCount).toBe(1); // 체크만 하면 기본 1명
  });

  it('같은 이름이라도 유형이 다르면 따로 고를 수 있다', async () => {
    renderForm();
    const boxes = await partnerBoxes();
    fireEvent.click(boxes[2]!); // 미누플레르(후원처)

    fireEvent.click(screen.getByRole('button', { name: '1곳 등록' }));

    await waitFor(() => expect(mockCreateBulkPartner).toHaveBeenCalled());
    const rows = mockCreateBulkPartner.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(rows[0]!.partnerId).toBe('p-3');
  });

  it('이름·유형으로 목록을 좁힐 수 있다', async () => {
    renderForm();
    await screen.findByText('방화초등학교');

    fireEvent.change(screen.getByLabelText('단체 찾기'), { target: { value: '후원' } });

    expect(screen.queryByText('방화초등학교')).toBeNull();
    expect(screen.getByText('미누플레르')).toBeInTheDocument();
  });

  it('전체 선택은 보이는 단체를 모두 체크한다 — 이미 적은 인원수는 그대로', async () => {
    renderForm();
    const boxes = await partnerBoxes();
    fireEvent.click(boxes[0]!);
    fireEvent.change(screen.getByLabelText('방화초등학교 참여 인원수'), { target: { value: '12' } });

    fireEvent.click(screen.getByRole('button', { name: '전체 선택' }));
    fireEvent.click(screen.getByRole('button', { name: '3곳 등록' }));

    await waitFor(() => expect(mockCreateBulkPartner).toHaveBeenCalled());
    const rows = mockCreateBulkPartner.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(rows.map((r) => [r.partnerId, r.headCount])).toEqual([
      ['p-1', 12],
      ['p-2', 1],
      ['p-3', 1],
    ]);
  });

  it('검색으로 좁힌 뒤 전체 선택하면 보이는 단체만 체크한다', async () => {
    renderForm();
    await screen.findByText('방화초등학교');

    fireEvent.change(screen.getByLabelText('단체 찾기'), { target: { value: '미누' } });
    fireEvent.click(screen.getByRole('button', { name: '전체 선택' }));
    fireEvent.click(screen.getByRole('button', { name: '2곳 등록' }));

    await waitFor(() => expect(mockCreateBulkPartner).toHaveBeenCalled());
    const rows = mockCreateBulkPartner.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.partnerId)).toEqual(['p-2', 'p-3']);
  });

  it('아무것도 체크하지 않으면 등록 버튼이 잠긴다', async () => {
    renderForm();
    await screen.findByText('방화초등학교');

    expect(screen.getByRole('button', { name: '등록' })).toBeDisabled();
    expect(mockCreateBulkPartner).not.toHaveBeenCalled();
  });
});

describe('PartnerForm — 사업에 정한 유료/무료', () => {
  it.each([[true, 'true'], [false, 'false'], [null, 'null']] as const)('%s 이면 %s 로 시작한다', async (paid, value) => {
    render(<PartnerForm categoryId="cat-1" categoryIsPaid={paid} date="2026-09-16" session={1} onSaved={vi.fn()} />);
    await partnerBoxes();
    const select = Array.from(document.querySelectorAll('select')).find((s) => s.textContent?.includes('유료'));
    expect(select).toHaveValue(value);
  });
});
