---
description: 실적관리 프로그램 개발 서버 및 API 서버 실행
---

# 💻 개발 환경 실행 가이드 (Development Servers)

로컬 개발 환경에서 실적관리 프로그램을 실행하고 테스트하는 전체 파이프라인입니다.

## 1. 개발 서버 실행

이제 프론트엔드와 백엔드 API 서버가 하나로 통합되어 **동시에** 켜집니다. 터미널 창 하나만 열고 아래 명령어를 입력해 주세요.

```bash
// turbo
npm run dev
```
* **프론트엔드 주소**: `http://localhost:5173`
* **백엔드 API 주소**: `http://localhost:8080` (프론트엔드 `/api/*` 요청이 이쪽으로 자동 프록시됨)
* **작업 디렉토리**: `.`

---

## 2. 로그인 환경 설정 (에뮬레이터 vs 실제 구글 로그인)

`.env.local` 파일의 `VITE_USE_EMULATOR` 옵션을 통해 로그인 대상을 토글할 수 있습니다.

### 2.1 실제 구글 로그인 사용 (기본 권장)
실제 등록된 구글 계정(`tester@socialprism.co.kr` 등)으로 프로덕션 연동 테스트를 하고 싶을 때 사용합니다.
1. `.env.local` 파일에서 `VITE_USE_EMULATOR=false` 설정 (혹은 비워둠)
2. 터미널에서 프론트엔드와 API 서버만 켠 채 로그인 진행

### 2.2 로컬 가상 에뮬레이터 사용
오프라인이나 클라우드 차단 환경에서 로컬 Firebase 에뮬레이터의 가상 데이터를 기반으로 E2E 테스트 등을 수행할 때 사용합니다.
1. `.env.local` 파일에서 `VITE_USE_EMULATOR=true` 설정
2. 아래 명령어로 로컬 Firebase 에뮬레이터를 백그라운드 구동:
   ```bash
   // turbo
   npx firebase emulators:start
   ```
3. `localhost:9099` 가상 로그인 창에서 가상 계정을 추가하여 로그인 진행
