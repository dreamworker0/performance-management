import { useState, useCallback } from 'react';
import type { Organization } from '../../../types';

interface UseOrgAppCardProps {
    app: Organization;
    onReject: (app: Organization, reason: string) => void;
}

export function useOrgAppCard({ app, onReject }: UseOrgAppCardProps) {
    const [isRejecting, setIsRejecting] = useState(false);
    const [rejectReason, setRejectReason] = useState('');

    const handleRejectClick = useCallback(() => {
        const defaultReason = app.aiVerifyDetail?.reason || '비영리 목적의 사업자등록증이 제출되지 않았거나 내용 식별이 어렵습니다.\n서류 보완 후 다시 신청해 주시기 바랍니다.';
        setRejectReason(defaultReason);
        setIsRejecting(true);
    }, [app]);

    const submitReject = useCallback(() => {
        setIsRejecting(false);
        onReject(app, rejectReason);
    }, [app, rejectReason, onReject]);

    const cancelReject = useCallback(() => {
        setIsRejecting(false);
    }, []);

    return {
        isRejecting,
        rejectReason,
        setRejectReason,
        handleRejectClick,
        submitReject,
        cancelReject,
    };
}
