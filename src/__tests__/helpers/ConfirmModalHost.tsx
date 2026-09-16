/**
 * 전역 확인 모달의 렌더러 — 실제 화면에서는 App.tsx가 이 역할을 한다.
 *
 * 레이아웃만 떼어 테스트할 때는 App을 띄울 수 없어 확인창이 그려질 곳이 없다.
 * 같은 스토어를 같은 컴포넌트로 그려, 사용자가 실제로 보는 것과 같은 버튼을 누르게 한다.
 */
import ConfirmModal from '../../components/common/ConfirmModal';
import { useConfirmStore } from '../../store/useConfirmStore';

export default function ConfirmModalHost() {
    const open = useConfirmStore((s) => s.open);
    const options = useConfirmStore((s) => s.options);
    const handleConfirm = useConfirmStore((s) => s.handleConfirm);
    const handleCancel = useConfirmStore((s) => s.handleCancel);

    return (
        <ConfirmModal
            open={open}
            title={options.title}
            message={options.message}
            type={options.type}
            confirmText={options.confirmText}
            cancelText={options.cancelText}
            confirmColor={options.confirmColor}
            onConfirm={handleConfirm}
            onCancel={handleCancel}
        />
    );
}
