import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import ClientBulkRegisterModal from '../../components/admin/ClientBulkRegisterModal';
import type { IncomeBracket } from '../../types/master';
import type { BulkCreateResult } from '../../lib/api/clients';

// react-hot-toast 모킹 — default가 호출 가능하며 .error/.success 메서드를 가진다.
vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

// 이용자 API 모킹 — 저장 전 중복 확인(previewBulkClients) + 등록(bulkCreateClients).
const mockBulkCreate = vi.fn();
const mockPreview = vi.fn();
vi.mock('../../lib/api/clients', () => ({
  bulkCreateClients: (...args: unknown[]) => mockBulkCreate(...args),
  previewBulkClients: (...args: unknown[]) => mockPreview(...args),
}));

const mockConfirm = vi.fn();
vi.mock('../../hooks/useConfirm', () => ({
  useConfirm: () => ({ confirm: mockConfirm }),
}));

/** 미리보기 결과 — 주어진 payload 인덱스에 기존 이용자 매칭을 붙인다. */
function previewWith(count: number, matches: Record<number, { name: string; birthDate: string }> = {}) {
  return {
    totalRows: count,
    newCount: 0,
    intraGroupCount: 0,
    dbMatchCount: 0,
    intraGroups: [],
    rows: Array.from({ length: count }, (_, index) => ({
      index,
      rowNo: index + 1,
      name: '',
      birthDate: null,
      phone: null,
      ...(matches[index]
        ? {
            dbMatch: {
              kind: 'similar' as const,
              reason: '이름·생년월일 일치 (연락처 다름)',
              clientId: `existing-${index}`,
              clientNumber: `C-00${index}`,
              name: matches[index]!.name,
              status: 'active',
              birthDate: matches[index]!.birthDate,
              phone: null,
            },
          }
        : {}),
    })),
  };
}

const INCOMES: IncomeBracket[] = [
  { id: 'i1', organizationId: 'o1', name: '기초수급', order: 1 },
  { id: 'i2', organizationId: 'o1', name: '차상위', order: 2 },
];

const okResult: BulkCreateResult = {
  successCount: 1,
  failedCount: 0,
  skippedCount: 0,
  success: [{ row: 1, id: 'c1', clientNumber: 'C-1', name: '홍길동', action: 'create' }],
  failed: [],
};

function renderModal(
  overrides: Partial<React.ComponentProps<typeof ClientBulkRegisterModal>> = {},
) {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const props = {
    open: true,
    onClose,
    onCreated,
    incomes: INCOMES,
    ...overrides,
  };
  const utils = render(<ClientBulkRegisterModal {...props} />);
  return { ...utils, onClose, onCreated };
}

// 붙여넣기 이벤트 헬퍼 — jsdom에서 clipboardData.getData로 텍스트 주입
function firePaste(el: Element, text: string) {
  fireEvent.paste(el, { clipboardData: { getData: () => text } });
}

// 행 채우기 헬퍼 — 이름과 생년월일이 모두 있어야 저장 대상이다.
function fillRow(idx: number, name: string, birthDate?: string) {
  fireEvent.change(screen.getAllByPlaceholderText('이름')[idx], { target: { value: name } });
  if (birthDate) {
    const dates = document.querySelectorAll('input[type="date"]');
    fireEvent.change(dates[idx], { target: { value: birthDate } });
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  mockBulkCreate.mockResolvedValue(okResult);
  mockPreview.mockImplementation((rows: unknown[]) => Promise.resolve(previewWith(rows.length)));
});

describe('ClientBulkRegisterModal — 렌더 게이트', () => {
  it('open=false면 아무것도 렌더링하지 않는다', () => {
    const { container } = renderModal({ open: false });
    expect(container).toBeEmptyDOMElement();
  });

  it('open=true면 제목·기본 20행·소득 옵션을 렌더링한다', () => {
    renderModal();
    expect(screen.getByText('이용자 일괄 등록')).toBeInTheDocument();
    expect(screen.getAllByPlaceholderText('이름')).toHaveLength(20);
    expect(screen.getAllByPlaceholderText('010-0000-0000')).toHaveLength(20);
    expect(screen.getAllByPlaceholderText('주소')).toHaveLength(20);
    // 각 행 소득 select에 마스터 옵션이 나타난다(행당 1개 → 20개).
    expect(screen.getAllByRole('option', { name: '기초수급' })).toHaveLength(20);
    // 초기엔 저장 가능 0건 → 저장 버튼 비활성
    expect(screen.getByText('0건')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /일괄 저장/ })).toBeDisabled();
  });
});

describe('ClientBulkRegisterModal — 셀 편집/행 조작', () => {
  it('이름만 넣으면 저장 가능 건수에 들지 않고, 생년월일까지 채우면 센다', () => {
    renderModal();
    fireEvent.change(screen.getAllByPlaceholderText('이름')[0], { target: { value: '홍길동' } });
    // 이름만 있는 행은 아직 저장 대상이 아니다 — 대신 왜 아닌지 알려준다.
    expect(screen.getByText('0건')).toBeInTheDocument();
    // 배지 문구는 "없는 행"이 아니라 "확인 필요" — 비어 있는 행과 날짜가 어긋난 행을
    // 함께 가리킨다(2026-09-09, 달력에 없는 날짜·연도 오타도 저장 대상에서 뺀다).
    expect(screen.getByText('생년월일 확인 필요 1건')).toBeInTheDocument();

    const dates = document.querySelectorAll('input[type="date"]');
    fireEvent.change(dates[0], { target: { value: '1962-09-21' } });
    expect(screen.getByText('1건')).toBeInTheDocument();
    expect(screen.queryByText(/생년월일 확인 필요/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /일괄 저장 \(1건\)/ })).not.toBeDisabled();
  });

  it('입력 칸 5개 추가 버튼이 행을 5개 늘린다', () => {
    renderModal();
    fireEvent.click(screen.getByText('입력 칸 5개 추가'));
    expect(screen.getAllByPlaceholderText('이름')).toHaveLength(25);
  });

  it('행 삭제 버튼이 해당 행을 제거한다', () => {
    renderModal();
    expect(screen.getAllByLabelText('행 삭제')).toHaveLength(20);
    fireEvent.click(screen.getAllByLabelText('행 삭제')[0]);
    expect(screen.getAllByLabelText('행 삭제')).toHaveLength(19);
  });

  it('마지막 한 행까지 지워도 최소 한 행은 유지된다(<=1 분기)', () => {
    renderModal();
    for (let i = 0; i < 25; i++) {
      fireEvent.click(screen.getAllByLabelText('행 삭제')[0]);
    }
    expect(screen.getAllByLabelText('행 삭제')).toHaveLength(1);
  });
});

describe('ClientBulkRegisterModal — 붙여넣기 정규화', () => {
  it('한 행 그리드를 붙여넣으면 날짜·성별·전화·소득이 정규화되어 채워진다', () => {
    renderModal();
    firePaste(screen.getAllByPlaceholderText('이름')[0], '홍길동\t20260515\t남\t01012345678\t서울 강남\t기초수급');

    expect(screen.getAllByPlaceholderText('이름')[0]).toHaveValue('홍길동');
    expect(screen.getAllByPlaceholderText('010-0000-0000')[0]).toHaveValue('010-1234-5678');
    expect(screen.getAllByPlaceholderText('주소')[0]).toHaveValue('서울 강남');

    // 날짜 input(type=date) — 첫 행 값 확인
    const dateInputs = document.querySelectorAll('input[type="date"]');
    expect((dateInputs[0] as HTMLInputElement).value).toBe('2026-05-15');

    // combobox는 행당 2개(성별, 소득) 순서 — 0=성별, 1=소득
    const selects = screen.getAllByRole('combobox');
    expect(selects[0]).toHaveValue('male');
    expect(selects[1]).toHaveValue('기초수급');
  });

  it('전화 정규화 분기: 11자리·02지역·기타지역·짧은숫자·비숫자', () => {
    renderModal();
    firePaste(
      screen.getAllByPlaceholderText('010-0000-0000')[0],
      '01012345678\n0212345678\n0312345678\n123\nabc',
    );
    const phones = screen.getAllByPlaceholderText('010-0000-0000');
    expect(phones[0]).toHaveValue('010-1234-5678'); // 11자리
    expect(phones[1]).toHaveValue('02-1234-5678'); // 10자리 02
    expect(phones[2]).toHaveValue('031-234-5678'); // 10자리 기타
    expect(phones[3]).toHaveValue('123'); // 길이 미달 → 원본
    expect(phones[4]).toHaveValue(''); // 숫자 없음 → 빈 값
  });

  it('날짜 정규화 분기: 점·슬래시·YYYYMMDD 표기를 YYYY-MM-DD로 변환', () => {
    renderModal();
    const dateInputs = document.querySelectorAll('input[type="date"]');
    firePaste(dateInputs[0], '2026.05.15\n2026/5/9\n20261231\nnotadate');
    const after = document.querySelectorAll('input[type="date"]');
    expect((after[0] as HTMLInputElement).value).toBe('2026-05-15');
    expect((after[1] as HTMLInputElement).value).toBe('2026-05-09');
    expect((after[2] as HTMLInputElement).value).toBe('2026-12-31');
  });

  it('성별 정규화 분기: 남/여/기타/미지원값', () => {
    renderModal();
    const genderSelect = screen.getAllByRole('combobox')[0]; // 첫 행 성별
    firePaste(genderSelect, '남\n여\n기타\n몰라');
    const selects = screen.getAllByRole('combobox');
    expect(selects[0]).toHaveValue('male'); // 남
    expect(selects[2]).toHaveValue('female'); // 여 (행1 성별)
    expect(selects[4]).toHaveValue('other'); // 기타 (행2 성별)
    expect(selects[6]).toHaveValue(''); // 미지원 → '' (행3 성별)
  });

  it('그리드가 기존 행 수를 넘으면 행이 자동 확장된다', () => {
    renderModal();
    const text = Array.from({ length: 25 }, (_, i) => `사람${i}`).join('\n');
    firePaste(screen.getAllByPlaceholderText('이름')[0], text);
    expect(screen.getAllByPlaceholderText('이름')).toHaveLength(25);
  });

  it('열 범위를 넘는 셀은 무시된다(소득 열에서 시작해 다음 셀 오버플로)', () => {
    renderModal();
    const incomeSelect = screen.getAllByRole('combobox')[1]; // 첫 행 소득
    firePaste(incomeSelect, '기초수급\t넘침');
    expect(screen.getAllByRole('combobox')[1]).toHaveValue('기초수급');
  });

  it('탭·줄바꿈이 없는 단일 셀 붙여넣기는 기본 동작에 맡기고 조기 반환한다', () => {
    renderModal();
    const nameInput = screen.getAllByPlaceholderText('이름')[0];
    firePaste(nameInput, '단일값');
    // preventDefault를 호출하지 않으므로 컴포넌트가 값을 강제로 채우지 않는다.
    expect(nameInput).toHaveValue('');
  });
});

describe('ClientBulkRegisterModal — 저장', () => {
  it('이름·생년월일만 있는 행은 나머지를 null로 담아 bulkCreateClients를 호출한다', async () => {
    const { onClose, onCreated } = renderModal();
    fillRow(0, '홍길동', '1962-09-21');
    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(mockBulkCreate).toHaveBeenCalledTimes(1));
    expect(mockBulkCreate).toHaveBeenCalledWith([
      { name: '홍길동', birthDate: '1962-09-21', gender: null, phone: null, address: null, incomeBracketName: null },
    ]);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(okResult));
    expect(onClose).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('1명 일괄 등록 완료');
  });

  // 신규 등록 모달만 막으면 일괄 등록으로 우회할 수 있다. 여기도 같은 기준으로 막는다.
  it('생년월일 없는 행이 있으면 저장하지 않고 몇 번째 행인지 알려준다', async () => {
    const { onCreated } = renderModal();
    fillRow(0, '홍길동', '1962-09-21');
    fillRow(2, '김철수'); // 생년월일 없음

    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        '생년월일이 없는 행이 있습니다 (행 3). 이름과 생년월일은 필수입니다.',
      ),
    );
    expect(mockBulkCreate).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  // 날짜 칸이라 "1999-99-99"는 못 들어오지만 연도는 얼마든지 어긋난다 — 달력 위젯에서
  // 연도 네 자리를 잘못 치면 "0021-09-21"이 그대로 들어왔고, 예전에는 저장까지 됐다.
  it('연도가 어긋난 행은 사유를 붙여 저장을 멈춘다', async () => {
    renderModal();
    fillRow(0, '홍길동', '0021-09-21');

    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        '생년월일이 잘못된 행이 있습니다 (행 1). 생년월일을 다시 확인해주세요. 1900년부터 오늘까지만 입력할 수 있습니다.',
      ),
    );
    expect(mockBulkCreate).not.toHaveBeenCalled();
  });

  it('생년월일 없는 행이 여럿이면 행 번호를 다섯 개까지만 나열한다', async () => {
    renderModal();
    ['가', '나', '다', '라', '마', '바'].forEach((n, i) => fillRow(i, n));

    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        '생년월일이 없는 행이 있습니다 (행 1, 2, 3, 4, 5 외 1건). 이름과 생년월일은 필수입니다.',
      ),
    );
    expect(mockBulkCreate).not.toHaveBeenCalled();
  });

  it('아무것도 입력하지 않으면 저장 버튼이 비활성이다', () => {
    renderModal();
    expect(screen.getByRole('button', { name: /일괄 저장/ })).toBeDisabled();
  });

  it('붙여넣어 정규화된 값이 payload에 그대로 담긴다(소득 미매칭은 원본 유지)', async () => {
    renderModal();
    firePaste(screen.getAllByPlaceholderText('이름')[0], '홍길동\t20260515\t남\t01012345678\t서울 강남\t없는소득');
    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(mockBulkCreate).toHaveBeenCalledTimes(1));
    expect(mockBulkCreate).toHaveBeenCalledWith([
      {
        name: '홍길동',
        birthDate: '2026-05-15',
        gender: 'male',
        phone: '010-1234-5678',
        address: '서울 강남',
        incomeBracketName: '없는소득',
      },
    ]);
  });

  it('건너뜀·실패가 섞이면 요약 토스트와 첫 실패 사유 토스트를 띄운다', async () => {
    const mixed: BulkCreateResult = {
      successCount: 1,
      failedCount: 1,
      skippedCount: 1,
      success: [{ row: 1, id: 'c1', clientNumber: 'C-1', name: '홍길동', action: 'create' }],
      failed: [{ row: 3, name: '실패자', reason: '중복' }],
    };
    mockBulkCreate.mockResolvedValueOnce(mixed);
    const { onClose, onCreated } = renderModal();
    fillRow(0, '홍길동', '1962-09-21');
    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('등록 1건 · 건너뜀 1건 · 실패 1건'),
    );
    expect(toast.error).toHaveBeenCalledWith('행 3 "실패자": 중복');
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(mixed));
    expect(onClose).toHaveBeenCalled();
  });

  it('API가 예외를 던지면 에러 토스트를 띄우고 모달을 닫지 않는다', async () => {
    mockBulkCreate.mockRejectedValueOnce(new Error('일괄 등록에 실패했습니다.'));
    const { onClose, onCreated } = renderModal();
    fillRow(0, '홍길동', '1962-09-21');
    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('일괄 등록에 실패했습니다.'));
    expect(onClose).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });
});

// 현장 제보(2026-10): 신규 등록은 이름+생년월일이 겹치면 경고하는데, 일괄 등록은 그대로 저장됐다.
describe('ClientBulkRegisterModal — 중복 확인', () => {
  it('기존 이용자와 이름·생년월일이 같으면 묻고, 동의하면 그 행만 건너뛴다', async () => {
    mockPreview.mockResolvedValue(previewWith(2, { 0: { name: '홍길동', birthDate: '1950-01-01' } }));
    mockConfirm.mockResolvedValue(true);
    renderModal();
    fillRow(0, '홍길동', '1950-01-01');
    fillRow(1, '김철수', '1960-02-02');

    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(mockBulkCreate).toHaveBeenCalledTimes(1));
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    const opts = mockConfirm.mock.calls[0]![0] as { title: string; message: string; confirmText: string };
    expect(opts.title).toContain('1명');
    expect(opts.message).toContain('1행 홍길동');
    expect(opts.message).toContain('C-000');
    expect(opts.confirmText).toBe('중복 빼고 1명 등록');

    const sent = mockBulkCreate.mock.calls[0]![0] as Array<{ name: string; action?: string }>;
    expect(sent[0]).toMatchObject({ name: '홍길동', action: 'skip' });
    expect(sent[1]!.action).toBeUndefined();
  });

  it('확인창에서 돌아가면 저장하지 않고 중복 행을 표에 표시한다', async () => {
    mockPreview.mockResolvedValue(previewWith(2, { 0: { name: '홍길동', birthDate: '1950-01-01' } }));
    mockConfirm.mockResolvedValue(false);
    const { onClose } = renderModal();
    fillRow(0, '홍길동', '1950-01-01');
    fillRow(1, '김철수', '1960-02-02');

    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    expect(mockBulkCreate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(await screen.findByText('중복 1건')).toBeInTheDocument();
    expect(screen.getByText(/중복 · 이미 등록된 이용자 홍길동/)).toBeInTheDocument();

    // 이름을 고치면 표시가 풀린다.
    fillRow(0, '홍길순');
    expect(screen.queryByText('중복 1건')).not.toBeInTheDocument();
  });

  it('표 안에서 이름·생년월일이 같은 행은 두 번째부터 건너뛴다', async () => {
    mockConfirm.mockResolvedValue(true);
    renderModal();
    fillRow(0, '홍길동', '1950-01-01');
    fillRow(1, '홍 길동', '1950-01-01');

    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(mockBulkCreate).toHaveBeenCalledTimes(1));
    const opts = mockConfirm.mock.calls[0]![0] as { message: string };
    expect(opts.message).toContain('표의 1행과');
    const sent = mockBulkCreate.mock.calls[0]![0] as Array<{ action?: string }>;
    expect(sent[0]!.action).toBeUndefined();
    expect(sent[1]!.action).toBe('skip');
  });

  it('모두 중복이면 묻지 않고 저장을 멈춘다', async () => {
    mockPreview.mockResolvedValue(previewWith(1, { 0: { name: '홍길동', birthDate: '1950-01-01' } }));
    renderModal();
    fillRow(0, '홍길동', '1950-01-01');

    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('모두 이미 등록된')));
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockBulkCreate).not.toHaveBeenCalled();
  });

  it('중복 확인 조회가 실패해도 등록은 진행한다 — 신규 등록과 같은 판단', async () => {
    mockPreview.mockRejectedValue(new Error('network'));
    renderModal();
    fillRow(0, '홍길동', '1950-01-01');

    fireEvent.click(screen.getByRole('button', { name: /일괄 저장/ }));

    await waitFor(() => expect(mockBulkCreate).toHaveBeenCalledTimes(1));
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

describe('ClientBulkRegisterModal — 닫기', () => {
  it('취소 버튼이 onClose를 호출한다', () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('닫기(X) 버튼이 onClose를 호출한다', () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByLabelText('닫기'));
    expect(onClose).toHaveBeenCalled();
  });

  it('배경(backdrop) 클릭은 닫고, 내부 패널 클릭은 전파를 막아 닫히지 않는다', () => {
    const { container, onClose } = renderModal();
    // 내부 패널 클릭 → stopPropagation → 닫히지 않음
    fireEvent.click(screen.getByText('이용자 일괄 등록'));
    expect(onClose).not.toHaveBeenCalled();
    // 배경 클릭 → 닫힘
    fireEvent.click(container.firstChild as Element);
    expect(onClose).toHaveBeenCalled();
  });
});
