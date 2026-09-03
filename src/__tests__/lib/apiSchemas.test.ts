/**
 * API 응답 스키마가 기존 도메인 타입과 어긋나지 않는지.
 *
 * 스키마와 types/ 가 따로 놀면 검증이 오히려 거짓 경보를 낸다. z.infer 결과가
 * 기존 타입에 그대로 대입되는지를 타입 수준에서 고정하고, 실제 응답 모양이
 * 통과하는지를 런타임으로 확인한다.
 */
import { describe, it, expect, expectTypeOf } from 'vitest';
import {
    ClientListItemSchema,
    ClientsListResponseSchema,
    CategoryNodeSchema,
    PerformanceRecordSchema,
    EnrollmentSchema,
    MyOrganizationSchema,
} from '../../schemas/api';
import type { ClientListItem } from '../../types/client';
import type { CategoryNode } from '../../types/category';
import type { PerformanceRecord, Enrollment } from '../../types/performance';
import type { PaginatedClientsResult } from '../../lib/api/clients';
import type { ApiOrganization } from '../../lib/api/organizations';

describe('스키마 ↔ 도메인 타입 정합', () => {
    it('z.infer 결과가 기존 타입에 대입된다', () => {
        expectTypeOf<z.infer<typeof ClientListItemSchema>>().toExtend<ClientListItem>();
        expectTypeOf<z.infer<typeof CategoryNodeSchema>>().toExtend<CategoryNode>();
        expectTypeOf<z.infer<typeof PerformanceRecordSchema>>().toExtend<PerformanceRecord>();
        expectTypeOf<z.infer<typeof EnrollmentSchema>>().toExtend<Enrollment>();
        expectTypeOf<z.infer<typeof MyOrganizationSchema>>().toExtend<ApiOrganization>();
    });

    it('목록 응답은 배열·페이지 봉투 두 형태를 모두 받는다', () => {
        expectTypeOf<z.infer<typeof ClientsListResponseSchema>>()
            .toExtend<ClientListItem[] | PaginatedClientsResult>();
    });
});

// 위 expectTypeOf가 참조하는 z — 런타임에는 쓰이지 않는다.
import type { z } from 'zod';

const CLIENT: ClientListItem = {
    id: 'c1',
    clientNumber: 'K-0001',
    name: '홍길동',
    status: 'active',
    closedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    profile: {
        gender: 'male',
        birthDate: '1950-03-02',
        phone: '010-0000-0000',
        adminDistrict: { id: 'd1', name: '역삼동' },
        incomeBracket: null,
    },
};

describe('실제 응답 모양 검증', () => {
    it('이용자 목록 — 배열 형태', () => {
        expect(ClientsListResponseSchema.safeParse([CLIENT]).success).toBe(true);
    });

    it('이용자 목록 — 페이지 봉투 형태', () => {
        const envelope = { clients: [CLIENT], total: 1, page: 1, limit: 20 };
        expect(ClientsListResponseSchema.safeParse(envelope).success).toBe(true);
    });

    it('프로필이 없는 이용자도 통과한다', () => {
        expect(ClientListItemSchema.safeParse({ ...CLIENT, profile: null }).success).toBe(true);
    });

    it('서버가 필드를 더해도 통과한다 — additive 변화는 경보가 아니다', () => {
        const withExtra = { ...CLIENT, 서버가_새로_추가한_필드: 'x' };
        expect(ClientListItemSchema.safeParse(withExtra).success).toBe(true);
    });

    it('필수 필드가 사라지면 잡는다', () => {
        const { clientNumber: _omitted, ...broken } = CLIENT;
        const result = ClientListItemSchema.safeParse(broken);

        expect(result.success).toBe(false);
        if (!result.success) {
            expect(result.error.issues.some((i) => i.path.includes('clientNumber'))).toBe(true);
        }
    });

    it('타입이 바뀌면 잡는다', () => {
        expect(ClientListItemSchema.safeParse({ ...CLIENT, status: 'deleted' }).success).toBe(false);
    });

    it('기관 정보는 선택 필드가 비어 있어도 통과한다', () => {
        const org = { id: 'o1', name: '복지관', code: 'ORG1', createdAt: '2026-01-01T00:00:00.000Z' };
        expect(MyOrganizationSchema.safeParse(org).success).toBe(true);
    });
});
