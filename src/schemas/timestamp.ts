import { z } from 'zod';

/**
 * Firestore Timestamp 객체를 검증하기 위한 Zod 스키마
 */
export const timestampSchema = z.object({
    seconds: z.number(),
    nanoseconds: z.number(),
    toDate: z.any().optional(),
});
