import { z } from 'zod';
import { Timestamp } from 'firebase/firestore';

/**
 * Firestore Timestamp 검증용 Zod 스키마
 *
 * z.object()로 검증하면 Zod가 선언된 키만 추려 "평문 객체"로 새로 복제하기 때문에
 * Timestamp 프로토타입(toDate/toMillis 등)이 사라진다. 이후 createdAt.toDate()를 호출하면
 * 내부의 this.toMillis()를 찾지 못해 "this.toMillis is not a function" 크래시가 난다.
 *
 * z.custom은 값을 변형 없이 그대로 통과시키므로 Timestamp 인스턴스(프로토타입 포함)가 보존된다.
 * 직렬화/캐시 복원 등으로 들어온 { seconds, nanoseconds } 평문 객체도 허용한다(이 경우
 * toDate()는 없을 수 있으나, 소비처는 parseTimestampToDate 헬퍼로 seconds 기반 변환을 우선한다).
 */
export const timestampSchema = z.custom<Timestamp>(
    (val) =>
        val instanceof Timestamp ||
        (typeof val === 'object' &&
            val !== null &&
            typeof (val as { seconds?: unknown }).seconds === 'number' &&
            typeof (val as { nanoseconds?: unknown }).nanoseconds === 'number'),
    { message: 'Invalid Firestore Timestamp' },
);
