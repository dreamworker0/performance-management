-- 장애유형(disability) 기능 전면 제거
-- 마스터 탭·이용자 UI·API와 함께 DB 스키마에서도 제거한다.

-- 1) 이용자↔장애유형 조인 테이블 제거 (FK 보유 측 먼저)
DROP TABLE "client_disabilities";

-- 2) 장애유형 마스터 테이블 제거
DROP TABLE "disability_types";

-- 3) 프로필의 장애 여부 컬럼 제거
ALTER TABLE "client_profiles" DROP COLUMN "hasDisability";
