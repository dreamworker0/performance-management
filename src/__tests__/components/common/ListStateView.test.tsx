/**
 * 목록 화면의 4분기(로딩·에러·빈 목록·정상) 표시.
 *
 * 지금까지 목록 화면들은 loading ? 스피너 : length === 0 ? 빈 문구 구조뿐이라
 * 페칭이 실패해도 "조회된 데이터가 없습니다"로 보였다. 사용자는 실패를 정상으로
 * 오해했고 재시도 수단도 없었다.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ListStateView from '../../../components/common/ListStateView';

describe('ListStateView', () => {
    it('로딩 중에는 자식도 빈 문구도 보이지 않는다', () => {
        render(
            <ListStateView loading error={null} isEmpty={false} emptyMessage="없음">
                <div>목록</div>
            </ListStateView>,
        );

        expect(screen.queryByText('목록')).not.toBeInTheDocument();
        expect(screen.queryByText('없음')).not.toBeInTheDocument();
        expect(screen.getByRole('status')).toBeInTheDocument();
    });

    it('에러는 서버 문구를 보여주고 빈 문구로 위장하지 않는다', () => {
        render(
            <ListStateView loading={false} error="권한이 없습니다." isEmpty emptyMessage="조회된 이용자가 없습니다.">
                <div>목록</div>
            </ListStateView>,
        );

        expect(screen.getByText('권한이 없습니다.')).toBeInTheDocument();
        expect(screen.queryByText('조회된 이용자가 없습니다.')).not.toBeInTheDocument();
        expect(screen.queryByText('목록')).not.toBeInTheDocument();
    });

    it('에러는 로딩보다 우선한다 — 재조회 중에도 실패 사실이 남는다', () => {
        render(
            <ListStateView loading error="불러오지 못했습니다." isEmpty emptyMessage="없음">
                <div>목록</div>
            </ListStateView>,
        );

        expect(screen.getByText('불러오지 못했습니다.')).toBeInTheDocument();
    });

    it('onRetry를 주면 다시 시도 버튼이 나오고 클릭 시 호출된다', () => {
        const onRetry = vi.fn();
        render(
            <ListStateView loading={false} error="실패" isEmpty emptyMessage="없음" onRetry={onRetry}>
                <div>목록</div>
            </ListStateView>,
        );

        fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
        expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('onRetry가 없으면 버튼을 그리지 않는다', () => {
        render(
            <ListStateView loading={false} error="실패" isEmpty emptyMessage="없음">
                <div>목록</div>
            </ListStateView>,
        );

        expect(screen.queryByRole('button', { name: '다시 시도' })).not.toBeInTheDocument();
    });

    it('비어 있으면 빈 문구를 보여준다', () => {
        render(
            <ListStateView loading={false} error={null} isEmpty emptyMessage="조회된 이용자가 없습니다.">
                <div>목록</div>
            </ListStateView>,
        );

        expect(screen.getByText('조회된 이용자가 없습니다.')).toBeInTheDocument();
        expect(screen.queryByText('목록')).not.toBeInTheDocument();
    });

    it('정상이면 자식을 그대로 렌더한다', () => {
        render(
            <ListStateView loading={false} error={null} isEmpty={false} emptyMessage="없음">
                <div>목록</div>
            </ListStateView>,
        );

        expect(screen.getByText('목록')).toBeInTheDocument();
    });

    it('상태 변화를 스크린 리더에 알린다', () => {
        const { container } = render(
            <ListStateView loading={false} error="실패" isEmpty emptyMessage="없음">
                <div>목록</div>
            </ListStateView>,
        );

        expect(container.querySelector('[aria-live="polite"]')).not.toBeNull();
    });
});
