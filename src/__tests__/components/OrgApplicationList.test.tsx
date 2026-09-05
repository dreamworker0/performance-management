import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { Organization } from '../../types';

// ── I/O 모킹 ──────────────────────────────────────────────────────
// 신청·승인 워크플로 정본은 Cloud Run API(organizations). 컴포넌트가 실제로
// import 하는 함수만 모킹한다. OrgAppCard/DocumentViewer/useOrgAppCard 등
// 순수 하위 컴포넌트·훅은 실제 구현을 그대로 쓴다(브랜치 커버리지 목적).
const mockGetOrgApplications = vi.fn();
const mockApproveOrganization = vi.fn();
const mockRejectOrganization = vi.fn();
const mockRestoreApplication = vi.fn();
const mockPermanentDeleteOrganization = vi.fn();
const mockSaveAiVerifyResult = vi.fn();

vi.mock('../../lib/api/organizations', () => ({
    getOrgApplications: (...a: unknown[]) => mockGetOrgApplications(...a),
    approveOrganization: (...a: unknown[]) => mockApproveOrganization(...a),
    rejectOrganization: (...a: unknown[]) => mockRejectOrganization(...a),
    restoreApplication: (...a: unknown[]) => mockRestoreApplication(...a),
    permanentDeleteOrganization: (...a: unknown[]) => mockPermanentDeleteOrganization(...a),
    saveAiVerifyResult: (...a: unknown[]) => mockSaveAiVerifyResult(...a),
}));

const mockSendApprovalEmail = vi.fn();
vi.mock('../../lib/emailService', () => ({
    sendApprovalEmail: (...a: unknown[]) => mockSendApprovalEmail(...a),
}));

const mockOcrDocumentVerify = vi.fn();
vi.mock('../../lib/ocr', () => ({
    ocrDocumentVerify: (...a: unknown[]) => mockOcrDocumentVerify(...a),
}));

// 승인 알림톡 / 반려 이메일은 컴포넌트가 firebase/functions 를 동적 import 해서 호출한다
let mockCallable = vi.fn().mockResolvedValue({ data: {} });
const mockHttpsCallable = vi.fn((..._a: unknown[]) => mockCallable);
vi.mock('firebase/functions', () => ({
    getFunctions: vi.fn(() => ({})),
    httpsCallable: (...a: unknown[]) => mockHttpsCallable(...a),
}));

// react-hot-toast 모킹 — 기본 export 는 함수이면서 .success/.error 를 갖는다.
// vi.hoisted 로 감싼다 — vi.mock 은 파일 맨 위로 끌어올려지므로 일반 const 는
// 팩토리가 도는 시점에 아직 초기화 전이다(TDZ). 이전 useToast 목은 팩토리가 값을
// 즉시 읽지 않고 호출 시점에 읽어서 우연히 피해 가던 형태였다.
const mockToast = vi.hoisted(() =>
    Object.assign(vi.fn(), {
        success: vi.fn(),
        error: vi.fn(),
        dismiss: vi.fn(),
    }),
);
vi.mock('react-hot-toast', () => ({ default: mockToast }));

const mockConfirm = vi.fn();
vi.mock('../../hooks/useConfirm', () => ({
    useConfirm: () => ({ confirm: mockConfirm }),
}));

import OrgApplicationList from '../../components/superAdmin/OrgApplicationList';

// ── 픽스처 ────────────────────────────────────────────────────────
function makeApp(over: Partial<Organization>): Organization {
    return {
        id: 'x',
        name: '기관',
        applicantUid: 'uid',
        status: 'pending',
        ...over,
    } as Organization;
}

// 대기: 이메일·전화 있는 기관
const pendingWithContact = makeApp({
    id: 'p1', name: '행복복지관', applicantName: '김신청',
    applicantEmail: 'a@test.com', applicantPhone: '010-1111-2222',
});
// 대기: 이메일·전화 없음 + 증빙 이미지 있음(AI 분석/토글 대상)
const pendingNoContact = makeApp({
    id: 'p2', name: '사랑센터', applicantName: '이신청',
    applicantEmail: '', applicantPhone: '',
    uniqueNumberImageUrl: 'https://firebasestorage.googleapis.com/v0/b/x/o/docs%2Fp2.jpg?alt=media',
});
// 거절
const rejectedApp = makeApp({
    id: 'r1', name: '희망복지', applicantName: '박신청',
    applicantEmail: 'r@test.com', status: 'rejected',
});

// getOrgApplications(status) 가 상태별로 돌려줄 목록 (테스트마다 교체)
let pendingData: Organization[] = [];
let rejectedData: Organization[] = [];

function setLists(pending: Organization[], rejected: Organization[]) {
    pendingData = pending;
    rejectedData = rejected;
    mockGetOrgApplications.mockImplementation((status: 'pending' | 'rejected') =>
        Promise.resolve(status === 'pending' ? pendingData : rejectedData),
    );
}

// 로딩 스피너가 사라질 때까지 대기 = fetchData 완료
async function renderAndSettle(onCountChange?: () => void) {
    const utils = render(<OrgApplicationList onCountChange={onCountChange} />);
    await waitFor(() => expect(screen.getByRole('heading', { name: '기관 신청 관리' })).toBeInTheDocument());
    return utils;
}

let consoleSpies: Array<{ mockRestore: () => void }> = [];
beforeAll(() => {
    consoleSpies = [
        vi.spyOn(console, 'error').mockImplementation(() => {}),
        vi.spyOn(console, 'warn').mockImplementation(() => {}),
        vi.spyOn(console, 'debug').mockImplementation(() => {}),
    ];
});
afterAll(() => consoleSpies.forEach(s => s.mockRestore()));

describe('OrgApplicationList', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockCallable = vi.fn().mockResolvedValue({ data: {} });
        mockHttpsCallable.mockImplementation(() => mockCallable);
        mockConfirm.mockResolvedValue(true);
        mockApproveOrganization.mockResolvedValue({ inviteCode: 'INV777' });
        mockRejectOrganization.mockResolvedValue({});
        mockRestoreApplication.mockResolvedValue({});
        mockPermanentDeleteOrganization.mockResolvedValue({ ok: true });
        mockSaveAiVerifyResult.mockResolvedValue({});
        mockSendApprovalEmail.mockResolvedValue(true);
        setLists([pendingWithContact, pendingNoContact], [rejectedApp]);
    });

    it('로딩 후 대기·거절 신청을 조회해 목록과 탭 카운트를 렌더한다', async () => {
        const onCountChange = vi.fn();
        await renderAndSettle(onCountChange);

        expect(mockGetOrgApplications).toHaveBeenCalledWith('pending');
        expect(mockGetOrgApplications).toHaveBeenCalledWith('rejected');
        expect(onCountChange).toHaveBeenCalled();
        expect(screen.getByText('행복복지관')).toBeInTheDocument();
        expect(screen.getByText('사랑센터')).toBeInTheDocument();
        // 탭 카운트 배지
        expect(screen.getByRole('button', { name: /대기 중/ })).toHaveTextContent('2');
        expect(screen.getByRole('button', { name: /거절됨/ })).toHaveTextContent('1');
    });

    it('거절됨 탭으로 전환하면 거절 목록을 보여준다', async () => {
        await renderAndSettle();
        expect(screen.queryByText('희망복지')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /거절됨/ }));

        expect(screen.getByText('희망복지')).toBeInTheDocument();
        expect(screen.queryByText('행복복지관')).not.toBeInTheDocument();
    });

    it('검색어로 목록을 필터링하고, 결과 없으면 안내 문구를 보여준다', async () => {
        await renderAndSettle();
        const search = screen.getByPlaceholderText('기관명, 신청자, 이메일, 전화번호 검색');

        fireEvent.change(search, { target: { value: '사랑' } });
        expect(screen.getByText('사랑센터')).toBeInTheDocument();
        expect(screen.queryByText('행복복지관')).not.toBeInTheDocument();

        fireEvent.change(search, { target: { value: '존재하지않는기관' } });
        expect(screen.getByText('검색 결과가 없습니다')).toBeInTheDocument();
    });

    it('대기 신청 승인 시 approveOrganization·승인 이메일·알림톡을 호출하고 목록에서 제거한다', async () => {
        setLists([pendingWithContact], []);
        const onCountChange = vi.fn();
        await renderAndSettle(onCountChange);

        fireEvent.click(screen.getByRole('button', { name: '승인' }));

        await waitFor(() => expect(mockApproveOrganization).toHaveBeenCalledWith('p1'));
        expect(mockSendApprovalEmail).toHaveBeenCalledWith('a@test.com', '행복복지관', 'INV777', '김신청');
        expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'sendManualApprovalAlimtalk');
        await waitFor(() => expect(screen.queryByText('행복복지관')).not.toBeInTheDocument());
        // fetch(1) + 승인(1)
        expect(onCountChange.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    it('이메일·전화 정보가 없는 기관 승인 시 경고 토스트를 띄운다', async () => {
        setLists([pendingNoContact], []);
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: '승인' }));

        await waitFor(() => expect(mockApproveOrganization).toHaveBeenCalledWith('p2'));
        expect(mockToast).toHaveBeenCalledWith(
            expect.stringContaining('이메일 정보가 없어서'), { icon: '⚠️' });
        // 전화번호가 없어 알림톡 콜러블은 만들지 않는다
        expect(mockHttpsCallable).not.toHaveBeenCalledWith(expect.anything(), 'sendManualApprovalAlimtalk');
    });

    it('승인 이메일 발송이 실패해도 승인은 유지하고 초대코드를 담은 경고 토스트를 띄운다', async () => {
        setLists([pendingWithContact], []);
        mockSendApprovalEmail.mockRejectedValueOnce(new Error('email down'));
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: '승인' }));

        await waitFor(() => expect(mockToast).toHaveBeenCalledWith(
            expect.stringContaining('INV777'), { icon: '⚠️' }));
        await waitFor(() => expect(screen.queryByText('행복복지관')).not.toBeInTheDocument());
    });

    it('승인 API가 실패하면 목록에 그대로 남는다', async () => {
        setLists([pendingWithContact], []);
        mockApproveOrganization.mockRejectedValueOnce(new Error('server error'));
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: '승인' }));

        await waitFor(() => expect(mockApproveOrganization).toHaveBeenCalled());
        expect(mockSendApprovalEmail).not.toHaveBeenCalled();
        expect(screen.getByText('행복복지관')).toBeInTheDocument();
    });

    it('거절 사유 입력 후 rejectOrganization·반려 이메일을 호출하고 거절 탭으로 이동한다', async () => {
        setLists([pendingWithContact], []);
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: '거절' }));
        const textarea = screen.getByPlaceholderText('신청자에게 발송될 거절 사유를 입력하세요.');
        fireEvent.change(textarea, { target: { value: '서류 미비' } });
        fireEvent.click(screen.getByRole('button', { name: '거절 및 이메일 발송' }));

        await waitFor(() => expect(mockRejectOrganization).toHaveBeenCalledWith('p1', '서류 미비'));
        expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'sendRejectionEmail');
        await waitFor(() => expect(screen.queryByText('행복복지관')).not.toBeInTheDocument());

        fireEvent.click(screen.getByRole('button', { name: /거절됨/ }));
        expect(screen.getByText('행복복지관')).toBeInTheDocument();
    });

    it('거절 입력창을 취소하면 사유 입력이 닫힌다', async () => {
        setLists([pendingWithContact], []);
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: '거절' }));
        expect(screen.getByPlaceholderText('신청자에게 발송될 거절 사유를 입력하세요.')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: '취소' }));
        expect(screen.queryByPlaceholderText('신청자에게 발송될 거절 사유를 입력하세요.')).not.toBeInTheDocument();
        expect(mockRejectOrganization).not.toHaveBeenCalled();
    });

    it('거절 API가 실패하면 에러 토스트를 띄운다', async () => {
        setLists([pendingWithContact], []);
        mockRejectOrganization.mockRejectedValueOnce(new Error('reject failed'));
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: '거절' }));
        fireEvent.click(screen.getByRole('button', { name: '거절 및 이메일 발송' }));

        await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('기관 반려 처리에 실패했습니다.'));
        expect(screen.getByText('행복복지관')).toBeInTheDocument();
    });

    it('반려 이메일 발송이 실패하면 경고 토스트를 띄우되 반려는 완료한다', async () => {
        setLists([pendingWithContact], []);
        mockCallable = vi.fn().mockRejectedValue(new Error('mail fail'));
        mockHttpsCallable.mockImplementation(() => mockCallable);
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: '거절' }));
        fireEvent.click(screen.getByRole('button', { name: '거절 및 이메일 발송' }));

        await waitFor(() => expect(mockRejectOrganization).toHaveBeenCalledWith('p1', expect.any(String)));
        await waitFor(() => expect(mockToast).toHaveBeenCalledWith(
            '반려 처리는 완료되었으나 이메일 발송에 실패했습니다.', { icon: '⚠️' }));
    });

    it('거절 목록에서 대기중으로 되돌리면 restoreApplication·성공 토스트 후 대기 탭으로 이동한다', async () => {
        setLists([], [rejectedApp]);
        await renderAndSettle();
        fireEvent.click(screen.getByRole('button', { name: /거절됨/ }));

        fireEvent.click(screen.getByRole('button', { name: '대기중으로' }));

        await waitFor(() => expect(mockRestoreApplication).toHaveBeenCalledWith('r1'));
        expect(mockToast.success).toHaveBeenCalledWith(expect.stringContaining('대기 중으로 이동'));
        await waitFor(() => expect(screen.queryByText('희망복지')).not.toBeInTheDocument());

        fireEvent.click(screen.getByRole('button', { name: /대기 중/ }));
        expect(screen.getByText('희망복지')).toBeInTheDocument();
    });

    it('되돌리기 확인을 취소하면 restoreApplication 을 호출하지 않는다', async () => {
        setLists([], [rejectedApp]);
        mockConfirm.mockResolvedValue(false);
        await renderAndSettle();
        fireEvent.click(screen.getByRole('button', { name: /거절됨/ }));

        fireEvent.click(screen.getByRole('button', { name: '대기중으로' }));

        await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
        expect(mockRestoreApplication).not.toHaveBeenCalled();
        expect(screen.getByText('희망복지')).toBeInTheDocument();
    });

    it('거절 목록에서 제거하면 permanentDeleteOrganization 을 호출하고 목록에서 제거한다', async () => {
        setLists([], [rejectedApp]);
        await renderAndSettle();
        fireEvent.click(screen.getByRole('button', { name: /거절됨/ }));

        fireEvent.click(screen.getByRole('button', { name: '제거' }));

        await waitFor(() => expect(mockPermanentDeleteOrganization).toHaveBeenCalledWith('r1'));
        await waitFor(() => expect(screen.queryByText('희망복지')).not.toBeInTheDocument());
    });

    it('AI 분석 실행 시 고유번호증을 인식해 saveAiVerifyResult(aiVerified=true)를 저장한다', async () => {
        setLists([pendingNoContact], []);
        mockOcrDocumentVerify.mockResolvedValueOnce({
            bizNumber: '123-82-45678', orgName: '사랑센터', address: '서울시 중구',
        });
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: /AI 분석 실행/ }));

        await waitFor(() => expect(mockOcrDocumentVerify).toHaveBeenCalledWith(
            pendingNoContact.uniqueNumberImageUrl, '사랑센터',
        ));
        await waitFor(() => expect(mockSaveAiVerifyResult).toHaveBeenCalledWith(
            'p2',
            expect.objectContaining({
                aiVerified: true,
                uniqueNumber: '123-82-45678',
                aiVerifyDetail: expect.objectContaining({ documentType: '고유번호증', nameMatch: true }),
            }),
        ));
        // 결과 반영으로 AI 검증 결과 블록이 나타난다
        await waitFor(() => expect(screen.getByText('AI 검증 결과')).toBeInTheDocument());
    });

    it('AI 분석에서 비영리 아님·기관명 미추출이면 aiVerified=false 로 저장한다', async () => {
        setLists([pendingNoContact], []);
        mockOcrDocumentVerify.mockResolvedValueOnce({ bizNumber: '', orgName: '' });
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: /AI 분석 실행/ }));

        await waitFor(() => expect(mockSaveAiVerifyResult).toHaveBeenCalledWith(
            'p2',
            expect.objectContaining({
                aiVerified: false,
                aiVerifyDetail: expect.objectContaining({ documentType: '기타', nameMatch: false }),
            }),
        ));
    });

    it('AI 분석 실패 시 에러 토스트를 띄운다', async () => {
        setLists([pendingNoContact], []);
        mockOcrDocumentVerify.mockRejectedValueOnce(new Error('ocr down'));
        await renderAndSettle();

        fireEvent.click(screen.getByRole('button', { name: /AI 분석 실행/ }));

        await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith(
            expect.stringContaining('AI 문서 분석에 실패')));
    });

    it('증빙서류 사본 보기 토글이 열림/닫힘 상태를 전환한다', async () => {
        setLists([pendingNoContact], []);
        await renderAndSettle();
        const card = screen.getByText('사랑센터').closest('.glass-card') as HTMLElement;

        fireEvent.click(within(card).getByRole('button', { name: /증빙서류 사본 보기/ }));
        expect(within(card).getByRole('button', { name: /사본 닫기/ })).toBeInTheDocument();

        fireEvent.click(within(card).getByRole('button', { name: /사본 닫기/ }));
        expect(within(card).getByRole('button', { name: /증빙서류 사본 보기/ })).toBeInTheDocument();
    });

    it('신청이 하나도 없으면 탭별 빈 상태 안내와 함께 검색창을 숨긴다', async () => {
        setLists([], []);
        await renderAndSettle();

        expect(screen.getByText('대기 중인 신청이 없습니다')).toBeInTheDocument();
        expect(screen.queryByPlaceholderText('기관명, 신청자, 이메일, 전화번호 검색')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /거절됨/ }));
        expect(screen.getByText('거절된 신청 내역이 없습니다')).toBeInTheDocument();
    });

    it('초기 조회가 실패해도 크래시 없이 빈 목록을 보여준다', async () => {
        mockGetOrgApplications.mockRejectedValue(new Error('network'));
        await renderAndSettle();

        expect(screen.getByText('대기 중인 신청이 없습니다')).toBeInTheDocument();
    });
});
