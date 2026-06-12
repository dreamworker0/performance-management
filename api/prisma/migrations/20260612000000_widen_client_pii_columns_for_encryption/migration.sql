-- 이용자 연락처·주소 암호화 도입 (AES-256-GCM, lib/pii.ts)
-- 암호문(enc:v1:base64...)이 기존 VarChar(20)/VarChar(200) 한도를 초과하므로 TEXT로 확장.
-- 기존 데이터는 변환 없이 그대로 유지된다 (평문 → 백필 스크립트 scripts/encrypt-client-pii.ts로 암호화).
ALTER TABLE "client_profiles"
  ALTER COLUMN "phone" SET DATA TYPE TEXT,
  ALTER COLUMN "address" SET DATA TYPE TEXT;
