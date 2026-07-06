import { useState, useEffect } from 'react';
import { getUsers } from '../lib/api/users';

interface AdminBadges {
    /** 소속 기관 직원 수 (로딩·실패 시 null) */
    employeeCount: number | null;
}

// 관리자 사이드바 배지 카운트. 현재는 "직원 관리"에 직원 수를 표시한다.
export default function useAdminBadges(): AdminBadges {
    const [employeeCount, setEmployeeCount] = useState<number | null>(null);

    useEffect(() => {
        let mounted = true;
        getUsers()
            .then((users) => { if (mounted) setEmployeeCount(users.length); })
            .catch(() => { if (mounted) setEmployeeCount(null); });
        return () => { mounted = false; };
    }, []);

    return { employeeCount };
}
