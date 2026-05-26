import { z } from 'zod';
import type { QueryDocumentSnapshot, DocumentData, FirestoreDataConverter } from 'firebase/firestore';
import { captureError } from '../lib/sentry';

export * from './user';
export * from './organization';
export * from './timestamp';

/**
 * Zod 스키마를 이용한 Firestore Converter를 생성합니다.
 * @param schema 변환에 사용할 Zod Object Schema
 * @returns FirestoreDataConverter
 */
 
export function createZodConverter<T extends z.ZodObject<z.ZodRawShape>>(schema: T): FirestoreDataConverter<z.infer<T> & { id: string }> {
    return {
        // Firestore의 WithFieldValue<...> 시그니처가 너무 복잡해 inferred 타입 매칭이 어렵다.
        // 런타임 동작은 단순 객체 펼치기뿐이므로 입력은 DocumentData로 받는다.
        toFirestore(data: DocumentData): DocumentData {
            const { id: _id, ...rest } = data;
            return rest;
        },
        fromFirestore(snapshot: QueryDocumentSnapshot): z.infer<T> & { id: string } {
            const data = snapshot.data() || {};
            const parsed = schema.safeParse(data);
            if (!parsed.success) {
                // 파싱에 실패하더라도 애플리케이션 크래시를 막기 위해 Sentry에 경고성으로만 로깅합니다.
                const firstError = parsed.error.issues[0];
                const errorDetail = firstError ? `${firstError.path.join('.')}: ${firstError.message}` : 'Unknown Zod Error';
                const errorMsg = `[Zod] Parsing failed for ${snapshot.ref.path} - ${errorDetail}`;
                
                captureError(new Error(errorMsg), {
                    docId: snapshot.id,
                    path: snapshot.ref.path,
                    errors: parsed.error.format(),
                    rawData: data,
                });
                // 파싱에 실패한 원시 데이터라도 렌더링에 사용될 수 있도록 fallback 반환을 할 수도 있으나
                // 컨버터 제네릭 타입 에러를 피하기 위해 강제 캐스팅으로 돌려줍니다.
                return { ...data, id: snapshot.id } as unknown as z.infer<T> & { id: string };
            }
            return { ...parsed.data, id: snapshot.id } as z.infer<T> & { id: string };
        }
    };
}
