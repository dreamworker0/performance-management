import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import toast from 'react-hot-toast';
import {
    useLoadNotice,
    resetLoadNotice,
    clearAllLoadNotices,
} from '../../hooks/useLoadNotice';

vi.mock('react-hot-toast', () => ({
    default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

function Screen({ ready, k = 'statistics', msg = '실적 통계를 불러왔습니다.' }: {
    ready: boolean; k?: string; msg?: string;
}) {
    useLoadNotice(k, ready, msg);
    return <div>화면</div>;
}

beforeEach(() => {
    vi.clearAllMocks();
    clearAllLoadNotices();
});

// 성공했을 때 아무 표시가 없어서, 화면이 비어 보일 때 못 불러온 것인지 자료가 없는
// 것인지 알 수 없었다. 다만 조회마다 띄우면 읽지 않게 되고 실패 알림까지 함께 지나친다.
describe('useLoadNotice', () => {
    it('첫 조회가 성공하면 한 번 알린다', () => {
        const { rerender } = render(<Screen ready={false} />);
        expect(toast.success).not.toHaveBeenCalled();

        rerender(<Screen ready />);

        expect(toast.success).toHaveBeenCalledTimes(1);
        expect(toast.success).toHaveBeenCalledWith('실적 통계를 불러왔습니다.', {
            id: 'load-notice-statistics',
        });
    });

    it('다시 조회해도 또 알리지 않는다 — 기간·사업을 만질 때마다 뜨면 읽지 않게 된다', () => {
        const { rerender } = render(<Screen ready />);
        expect(toast.success).toHaveBeenCalledTimes(1);

        // 조회 중 → 성공을 두 번 더 반복한다(기간 변경과 같은 흐름).
        rerender(<Screen ready={false} />);
        rerender(<Screen ready />);
        rerender(<Screen ready={false} />);
        rerender(<Screen ready />);

        expect(toast.success).toHaveBeenCalledTimes(1);
    });

    it('같은 화면의 다른 탭이 붙어도 다시 알리지 않는다', () => {
        const first = render(<Screen ready />);
        expect(toast.success).toHaveBeenCalledTimes(1);

        // 탭을 옮기면 컴포넌트는 새로 붙지만 사용자에게는 같은 화면이다.
        first.unmount();
        render(<Screen ready />);

        expect(toast.success).toHaveBeenCalledTimes(1);
    });

    it('화면을 떠났다가 다시 들어오면 한 번 더 알린다', () => {
        const first = render(<Screen ready />);
        first.unmount();
        resetLoadNotice('statistics');

        render(<Screen ready />);

        expect(toast.success).toHaveBeenCalledTimes(2);
    });

    it('화면이 다르면 각각 알린다', () => {
        render(<Screen ready k="statistics" msg="실적 통계를 불러왔습니다." />);
        render(<Screen ready k="records-dashboard" msg="실적 현황을 불러왔습니다." />);

        expect(toast.success).toHaveBeenCalledTimes(2);
    });

    it('실패하면 알리지 않는다 — 실패는 실패 알림이 따로 말한다', () => {
        render(<Screen ready={false} />);

        expect(toast.success).not.toHaveBeenCalled();
    });
});
