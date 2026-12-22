/**
 * 서비스 워커 런타임 캐시 중 사용자 데이터가 담기는 것.
 *
 * src/sw.ts 가 Firebase Storage 이미지(고유번호증·급식 사진·피드백 첨부)를 이 이름으로
 * 7일 동안 둔다. 로그아웃·계정 전환 때 지우지 않으면 복지관 공용 PC에서 다음 사람이
 * 개발자 도구(Cache Storage)로 볼 수 있다. 이름은 sw.ts 와 이 상수 하나로 맞춘다.
 */
export const STORAGE_IMAGE_CACHE = 'firebase-storage';

/** 사용자 이미지 캐시를 지운다. Cache Storage가 없거나 실패해도 throw하지 않는다. */
export async function clearUserImageCache(): Promise<void> {
    try {
        if (typeof caches === 'undefined' || !caches) return;
        await caches.delete(STORAGE_IMAGE_CACHE);
    } catch {
        // 지우지 못해도 로그아웃은 막지 않는다 — 항목은 7일 뒤 만료된다.
    }
}
