import { describe, it, expect } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { timestampSchema } from '../../schemas/timestamp';
import { organizationSchema } from '../../schemas/organization';

describe('timestampSchema', () => {
    it('Firestore Timestamp 인스턴스를 변형 없이 그대로 보존한다 (프로토타입 유지)', () => {
        const ts = Timestamp.fromDate(new Date('2026-01-15T03:00:00Z'));
        const parsed = timestampSchema.parse(ts);

        // z.object였다면 평문 객체로 복제되어 instanceof가 깨졌다.
        expect(parsed).toBeInstanceOf(Timestamp);
        // toDate()가 this.toMillis()를 정상적으로 찾아 호출된다 (회귀 방지).
        expect(() => parsed.toDate()).not.toThrow();
        expect(parsed.toDate().toISOString()).toBe('2026-01-15T03:00:00.000Z');
    });

    it('직렬화/복원으로 들어온 { seconds, nanoseconds } 평문 객체도 허용한다', () => {
        const plain = { seconds: 1768446000, nanoseconds: 0 };
        expect(() => timestampSchema.parse(plain)).not.toThrow();
    });
});

describe('organizationSchema — createdAt 회귀', () => {
    it('Timestamp createdAt를 파싱해도 toDate() 호출이 깨지지 않는다', () => {
        const ts = Timestamp.fromDate(new Date('2026-02-01T00:00:00Z'));
        const result = organizationSchema.parse({
            id: 'org-1',
            name: '테스트 기관',
            applicantUid: 'uid-1',
            status: 'approved',
            createdAt: ts,
        });

        expect(result.createdAt).toBeInstanceOf(Timestamp);
        // 보고된 "this.toMillis is not a function" 크래시가 재발하지 않아야 한다.
        expect(() => result.createdAt!.toDate()).not.toThrow();
        expect(result.createdAt!.toDate().toISOString()).toBe('2026-02-01T00:00:00.000Z');
    });
});
