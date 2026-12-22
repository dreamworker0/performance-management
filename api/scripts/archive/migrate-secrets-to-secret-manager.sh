#!/usr/bin/env bash
# Cloud Run 평문 env-vars → Secret Manager 이전 스크립트 (일회성)
#
# 하는 일:
#   1. 배포된 서비스의 DATABASE_URL / KAKAO_REST_API_KEY / SENTRY_DSN_API 값을 추출해
#      같은 이름의 Secret Manager 시크릿으로 생성 (값은 화면에 출력하지 않음)
#   2. PII_ENCRYPTION_KEY 시크릿 신규 생성 (32바이트 랜덤 — 생성 후 안전한 곳에 백업 필수!)
#   3. Cloud Run 런타임 서비스 계정에 secretAccessor 권한 부여
#   4. 서비스 env-var를 시크릿 참조로 교체 (새 리비전 생성됨)
#
# 비민감 변수(FIREBASE_PROJECT_ID, CORS_ORIGINS)는 평문 env-var로 유지한다.
#
# 실행: bash api/scripts/archive/migrate-secrets-to-secret-manager.sh
# 사전 조건: gcloud 로그인 + performance-management-e52ed 프로젝트 권한
set -euo pipefail

PROJECT=performance-management-e52ed
REGION=asia-northeast3
SVC=performance-management-api
SA=909413375963-compute@developer.gserviceaccount.com

echo "── 1. 기존 평문 env 값 → Secret Manager 시크릿 생성"
for KEY in DATABASE_URL KAKAO_REST_API_KEY SENTRY_DSN_API; do
  if gcloud secrets describe "$KEY" --project $PROJECT >/dev/null 2>&1; then
    echo "  $KEY: 시크릿이 이미 존재 — 건너뜀"
    continue
  fi
  gcloud run services describe $SVC --project $PROJECT --region $REGION --format=json \
    | python -c "
import json, sys
svc = json.load(sys.stdin)
envs = svc['spec']['template']['spec']['containers'][0]['env']
v = [e.get('value', '') for e in envs if e['name'] == '$KEY']
if not v or not v[0]:
    sys.exit('$KEY 값을 서비스에서 찾지 못함 — 중단')
sys.stdout.write(v[0])
" | gcloud secrets create "$KEY" --project $PROJECT --replication-policy=automatic --data-file=-
  echo "  $KEY: 생성 완료"
done

echo "── 2. PII_ENCRYPTION_KEY 시크릿 생성 (이용자 연락처·주소 암호화 키)"
if gcloud secrets describe PII_ENCRYPTION_KEY --project $PROJECT >/dev/null 2>&1; then
  echo "  PII_ENCRYPTION_KEY: 이미 존재 — 건너뜀"
else
  node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" \
    | gcloud secrets create PII_ENCRYPTION_KEY --project $PROJECT --replication-policy=automatic --data-file=-
  echo "  PII_ENCRYPTION_KEY: 생성 완료"
  echo "  ⚠ 키를 분실하면 암호화된 개인정보를 복구할 수 없습니다. 즉시 백업하세요:"
  echo "    gcloud secrets versions access latest --secret=PII_ENCRYPTION_KEY --project $PROJECT"
fi

echo "── 3. 런타임 서비스 계정에 시크릿 접근 권한 부여"
for KEY in DATABASE_URL KAKAO_REST_API_KEY SENTRY_DSN_API PII_ENCRYPTION_KEY; do
  gcloud secrets add-iam-policy-binding "$KEY" --project $PROJECT \
    --member="serviceAccount:$SA" --role="roles/secretmanager.secretAccessor" --quiet >/dev/null
  echo "  $KEY: secretAccessor 부여"
done

echo "── 4. Cloud Run env-var → 시크릿 참조 교체 (새 리비전 배포)"
# 같은 이름의 평문 env-var가 이미 있으면 타입 충돌이 나므로 제거와 시크릿 추가를 한 명령으로 처리
gcloud run services update $SVC --project $PROJECT --region $REGION \
  --remove-env-vars=DATABASE_URL,KAKAO_REST_API_KEY,SENTRY_DSN_API \
  --update-secrets=DATABASE_URL=DATABASE_URL:latest,KAKAO_REST_API_KEY=KAKAO_REST_API_KEY:latest,SENTRY_DSN_API=SENTRY_DSN_API:latest,PII_ENCRYPTION_KEY=PII_ENCRYPTION_KEY:latest

echo "── 5. 확인"
gcloud run services describe $SVC --project $PROJECT --region $REGION \
  --format="value(spec.template.spec.containers[0].env.name)"
echo ""
echo "완료. /health 응답과 프론트엔드 동작을 확인하세요."
echo "문제 시 롤백: gcloud run services update-traffic $SVC --project $PROJECT --region $REGION --to-revisions=<이전리비전>=100"
