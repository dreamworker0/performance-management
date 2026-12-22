import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FeedbackItem from '@/components/superAdmin/FeedbackItem';
import type { Feedback } from '@/types';

/** 운영자 의견 화면 — 질문·답변은 서식대로, 접힌 요약은 평문, 답변 칸에는 서식 단추 */
const base: Feedback = {
    id: 'f1',
    authorUid: 'u1',
    content: '',
    message: ['**로그인**이 안 됩니다', '- 크롬', '- 엣지'].join('\n'),
    status: 'unread',
    aiDraft: '확인해 보겠습니다.',
    createdAt: '2026-12-10T01:00:00.000Z',
};

function renderItem(fb: Feedback, expanded: boolean) {
    const onSendReply = vi.fn();
    render(
        <FeedbackItem
            fb={fb}
            expandedId={expanded ? fb.id : null}
            orgNames={{}}
            copiedMessage={null}
            sendingReply={null}
            replyError={null}
            regeneratingDraftId={null}
            onToggleExpand={vi.fn()}
            onToggleResolve={vi.fn()}
            onSetDeleteTarget={vi.fn()}
            onSetSelectedImage={vi.fn()}
            onCopyMessage={vi.fn()}
            onSendReply={onSendReply}
            onRegenerateDraft={vi.fn()}
        />,
    );
    return { onSendReply };
}

describe('FeedbackItem — 마크다운', () => {
    it('접힌 목록의 요약은 기호를 걷어낸 글자다', () => {
        renderItem(base, false);
        expect(screen.getByText(/로그인이 안 됩니다/)).toBeInTheDocument();
        expect(screen.queryByText(/\*\*/)).toBeNull();
    });

    it('펼치면 질문을 서식대로 그리고, 답변 칸에 서식 단추 줄이 붙는다', () => {
        renderItem(base, true);
        expect(screen.getByText('로그인').tagName).toBe('STRONG');
        expect(screen.getByRole('toolbar', { name: '서식' })).toBeInTheDocument();
        const textarea = screen.getByLabelText('답변 작성') as HTMLTextAreaElement;
        expect(textarea.value).toBe('확인해 보겠습니다.');
        expect(textarea).toHaveAttribute('aria-describedby', 'reply-help-f1');
    });

    it('단추로 넣은 서식이 그대로 발송된다', () => {
        const { onSendReply } = renderItem(base, true);
        const textarea = screen.getByLabelText('답변 작성') as HTMLTextAreaElement;
        textarea.setSelectionRange(0, 3);
        fireEvent.click(screen.getByRole('button', { name: /굵게/ }));
        fireEvent.click(screen.getByRole('button', { name: /답변 발송/ }));
        expect(onSendReply).toHaveBeenCalledWith('f1', '**확인해** 보겠습니다.');
    });

    it('발송된 답변도 서식대로 보인다', () => {
        renderItem({ ...base, status: 'resolved', reply: '## 안내\n[설명서](https://a.kr)' }, true);
        expect(screen.getByText('안내')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: '설명서' })).toHaveAttribute('href', 'https://a.kr');
        expect(screen.queryByRole('toolbar')).toBeNull();
    });
});
