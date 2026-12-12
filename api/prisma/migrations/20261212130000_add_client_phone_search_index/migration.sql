-- 이용자 연락처 검색용 표식 칸.
-- 연락처(phone)는 AES-256-GCM 암호문이라 DB에서 비교할 수 없다(랜덤 IV — 같은 번호도 매번 다르다).
-- 그래서 원문으로 되돌릴 수 없는 HMAC 표식을 따로 두고 그것으로 찾는다(api/src/lib/phoneSearchIndex.ts).
--
-- additive 변경이다(nullable 칸 둘·인덱스 둘). 배포 순서는 migrate_only → deploy_only(절대 규칙 2).
-- 기존 행의 표식은 배포 뒤 api/scripts/backfill-phone-search-index.ts 로 채운다.
-- 멱등하게 쓴다(절대 규칙 8).

ALTER TABLE "client_profiles" ADD COLUMN IF NOT EXISTS "phoneHash" VARCHAR(64);
ALTER TABLE "client_profiles" ADD COLUMN IF NOT EXISTS "phoneLast4Hash" VARCHAR(64);

CREATE INDEX IF NOT EXISTS "client_profiles_phoneHash_idx" ON "client_profiles"("phoneHash");
CREATE INDEX IF NOT EXISTS "client_profiles_phoneLast4Hash_idx" ON "client_profiles"("phoneLast4Hash");
