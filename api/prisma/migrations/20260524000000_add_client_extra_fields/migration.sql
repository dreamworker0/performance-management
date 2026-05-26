-- Organization: 이용자 프로필 커스텀 필드 정의(JSON 배열)
ALTER TABLE "organizations" ADD COLUMN "clientExtraFieldsDef" JSONB;

-- ClientProfile: 기관별 커스텀 필드 값
ALTER TABLE "client_profiles" ADD COLUMN "extraValues" JSONB;
