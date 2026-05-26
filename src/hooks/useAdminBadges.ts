// TODO: API 기반 배지 카운트 구현 예정
// 현재는 직원 수만 API에서 조회하고 나머지는 null 반환

interface AdminBadges {
    vehicleCount: number | null;
    employeeCount: number | null;
    hipassCount: number | null;
    reservationCount: number | null;
}

export default function useAdminBadges(): AdminBadges {
    return {
        vehicleCount: null,
        employeeCount: null,
        hipassCount: null,
        reservationCount: null,
    };
}
