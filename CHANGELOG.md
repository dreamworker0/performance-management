# 📋 변경 이력 (CHANGELOG)

이 문서는 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/) 형식을 따르는 **개발 참고용** 이력입니다.

> **참고**: 이 프로젝트는 사회복지관 실적관리 프로그램입니다.
> 이전 실적관리 프로그램 도메인 관련 이력은 별도 저장소로 이관되었습니다.

---

## Phase 78 — 뒤로가기로도 입력이 사라지지 않게 ⬅️

> 2026-09-16

Phase 73에서 메뉴·탭·모달·새로고침을 막았는데 **뒤로가기 버튼만 뚫려 있었다.**
안드로이드에서는 그게 가장 자주 누르는 나가는 길이다.

### Added
- **뒤로가기 경고** (`useUnsavedBackGuard`, 관리자·모바일 레이아웃에서 각각 한 번 호출)

### 왜 이것만 다른 방식인가
뒤로가기는 **막을 수 없는 이벤트**다. `popstate`를 들을 때는 이미 주소가 바뀌어 폼이
사라진 뒤다 — 그때 경고를 띄워도 되돌릴 것이 없고, 주소를 다시 앞으로 밀어도 컴포넌트는
새로 붙어 적던 내용은 이미 없다. `react-router`의 `useBlocker`는 데이터 라우터 전용이라
이 앱(`BrowserRouter`)에서는 쓸 수 없다.

그래서 **입력이 시작되면 히스토리에 자리 하나를 얹는다**(주소는 그대로 둔다). 첫 뒤로가기는
그 자리를 소비하므로 화면이 바뀌지 않고, 폼이 살아 있는 채로 묻는다.
- **계속 입력** → 자리를 다시 얹는다(다음 뒤로가기도 잡는다)
- **옮기기** → 그때 진짜로 뒤로 간다
- **저장이 끝나면** 얹어 둔 자리를 걷는다. 남겨 두면 뒤로가기 한 번이 아무 일도 하지 않는
  것처럼 보인다

### 조심한 곳
- **우리 자리가 아직 맨 위인 popstate는 우리 차례가 아니다** — 설치형(PWA)에서 루트 경로에
  있으면 `useBackButton`이 앱 종료 방지용 자리를 우리 위에 하나 더 얹는다. 그것이 소비된
  것까지 우리가 물으면 헛경고가 된다. 착지한 자리의 state를 보고 가른다
- **메뉴로 화면을 옮긴 뒤에는 걷지 않는다** — 라우터가 우리 자리 위에 새 자리를 얹었으므로
  거기서 `back()`을 부르면 엉뚱한 곳으로 돌아간다. 그때는 우리 자리가 스택 중간에 남는다
  (같은 주소라 뒤로가기가 한 번 더 필요해질 뿐이고, 히스토리 중간을 지우는 방법은 없다)

### Tests
- 9건 — 입력 전에는 히스토리를 건드리지 않음 · 입력 시작에 자리 얹기(주소 불변) ·
  첫 뒤로가기에 묻되 실제로 가지 않음 · 계속 입력하면 자리 다시 얹기 · 옮기기면 back 호출 ·
  저장 뒤 자리 걷기 · 우리가 부른 back은 다시 묻지 않음 · 남의 자리가 소비된 경우 침묵 ·
  입력 중이 아닐 때는 그냥 보내기

## Phase 77 — 잘 불러왔다고 한 번은 말해주기 ✅

> 2026-09-16

"실적 데이터를 잘 불러왔다고 알려주는 알람도 나오면 좋겠다"는 요청. 못 불러왔을 때만
말하니, 화면이 비어 보일 때 **실패한 것인지 자료가 없는 것인지** 알 수 없었다.

### Added
- **"실적 통계를 불러왔습니다" · "실적 현황을 불러왔습니다"** — 통계 화면과 실적 현황판에
  들어와 첫 조회가 성공하면 한 번 띄운다 (`src/hooks/useLoadNotice.ts`)

### 조회마다 띄우지 않는다
이 기능의 핵심은 **언제 띄우지 않을지**다. 통계는 기간·사업을 만질 때마다 다시 불러오고
현황판은 달을 옮길 때마다 다시 불러온다. 그때마다 토스트가 올라오면 읽지 않게 되고,
**그 다음부터는 실패 알림도 같이 지나친다.** 그래서:

- **화면에 처음 들어왔을 때 한 번**이다. 다시 조회해도 띄우지 않는다
- **탭을 옮겨도 다시 띄우지 않는다** — 사업 분류별에서 나이대별로 가면 컴포넌트는 새로
  붙지만 사용자에게는 같은 화면이다. 알린 기록을 화면 키로 묶고, 그 화면을 떠날 때
  `resetLoadNotice`로 지운다(다시 들어오면 한 번은 알린다)
- **실패하면 띄우지 않는다.** 실패는 실패 알림이 따로 말한다
- 토스트 id를 화면 키로 고정해, 화면을 빠르게 옮겨도 알림이 쌓이지 않고 갈아치워진다

사업 분류별·나이대별은 같은 화면 키를 쓰므로 먼저 뜬 쪽이 한 번 알리고 끝난다.
**그래프 통계 탭만 키가 따로다** — recharts(≈374KB)를 내려받은 뒤에 그려지기 시작해
눈에 띄게 기다리는 곳인데, 같은 키로 묶으면 화면에 들어오며 이미 알렸으므로 정작
기다리는 그 탭에서는 아무 말도 안 나온다. 탭 안에서 기간·사업을 만질 때는 다시
알리지 않는 것은 같다. 회원 통계(인구통계)는 실적이 아니라 범위에 없다.

### Tests
- 13건 — 훅 6(첫 성공에 한 번·재조회에는 안 함·탭 이동에도 안 함·재입장하면 다시·화면별로
  따로·실패하면 안 함) · 현황판 3(처음 한 번·달 이동 후에도 한 번·실패하면 안 함) ·
  그래프 4(첫 성공에 한 번·분류별이 이미 알렸어도 이 탭은 알림·기간 변경에는 안 함·실패하면 안 함)
- "다시 조회해도 또 알리지 않는다"를 테스트가 지킨다. 이 조건이 풀리면 기능이 소음이 된다

## Phase 76 — 직원별 입력 현황이 무엇을 해야 할지 말해주게 📊

> 2026-09-16

"직원별 입력 현황에는 어떤 통계가 나와야 하나"는 질문. 그 자리에는 **입력 건수 하나**만
있었다. 그런데 "0건"이 담당 사업이 없어서인지, 담당이 다섯인데 하나도 안 넣어서인지
구별되지 않았다 — 보고도 무엇을 해야 할지 알 수 없는 숫자였다.

### Added
- **담당 사업 중 미입력 수** (`uninputCount` / `assignedCount`) — "3/5개"로 적는다.
  담당이 없는 사람은 **담당 없음**으로 따로 적어, 설명되는 0건과 급한 0건을 가른다
- **마지막 입력 일시** (`lastInputAt`) — **기간에 묶지 않는다.** 이번 달 0건인 사람에게
  정작 필요한 정보가 "그럼 마지막이 언제였나"이고, 기간으로 자르면 그 답이 늘 빈칸이 된다.
  화면에는 오늘 · 어제 · N일 전 · 날짜로 적는다(2주가 넘으면 날짜) — 날짜만 적으면
  오래된 것인지 한 번 더 세어 봐야 한다
- **확인 필요 N명** 배지 — 담당이 있는데 그중 안 넣은 것이 있는 사람 수

### Changed
- 칩(미입력 직원)과 목록(입력 건수)으로 갈라져 있던 것을 **표 하나**로 합쳤다. 갈라져
  있으면 0건인 사람에게 마지막 입력 일시가 안 보인다 — 정작 그 사람에게 필요한 값이다
- 정렬은 서버가 정한다 — **미입력 담당이 많은 순 → 입력이 적은 순 → 이름순.**
  손이 가야 하는 사람이 위로 온다
- 강사로 배정된 사업도 그 사람의 담당으로 센다(담당자 권한과 별개로 수업을 진행한다)

### Tests
- 11건 — 서버 6(담당·미입력 집계·강사 배정·마지막 입력이 기간 밖을 보는지·입력 이력 없음·
  정렬·강사에게는 안 주는지) · 화면 5(세 값이 한 줄에 놓이는지·담당 없음·확인 필요 배지·
  오래된 날짜 표기·서버 순서 유지)
- 마지막 입력 조회에 `date` 조건이 **없는지**를 테스트가 지킨다. 기간을 붙이면 이 칸의
  존재 이유가 사라진다

## Phase 75 — 사업별 참여자 명단 📋

> 2026-09-16

"통계에서 사업별 명단 추출을 하고 싶다"는 요청. 분류별 실적은 **몇 명**까지만 알려주는데
구청 보고나 사업 평가에는 **누가** 참여했는지가 필요해서, 실적 엑셀을 통째로 내려받아
손으로 추리고 있었다.

### Added
- **통계 › 사업별 참여자 명단 탭** — 왼쪽에서 사업을 고르면(상위 사업을 고르면 그 아래
  세부사업 전부) 기간 안에 실적이 있는 이용자가 한 줄씩 나온다. 이름 · 이용자번호 ·
  성별 · 생년월일 · 나이 · 참여 횟수 · 첫 참여일 · 마지막 참여일, 그리고 상위 사업을
  골랐을 때는 어느 세부사업에 나왔는지까지 (`src/components/admin/statistics/CategoryRosterTab.tsx`)
- **집계는 서버가 한다** — `GET /api/statistics/category-roster`. 화면에서 실적을 받아
  세면 목록 상한에 걸려 참여 횟수가 조용히 틀린다 (`api/src/services/statisticsRosterService.ts`)
- **명단 엑셀 내보내기** — 사유를 적어야 서버가 준다(`POST /category-roster/export`).
  이름·이용자번호가 담긴 파일이라 `CLIENT_PII_EXPORT`로 감사 로그에 남고, 관리자는
  기존 감사 로그 화면에서 본다. 파일 첫 줄에 사업명·기간·실인원·연인원을 적는다 —
  파일명만으로는 인쇄하거나 옮겨 붙이면 사라진다
- **이름순 / 참여 많은 순** 정렬

### 정한 것
- **이름이 남는 실적만 명단이 된다** — 개별·출석부다. 집계·단체·직원 실적은 사람이
  특정되지 않아 들어갈 수 없다. 대신 **몇 건이 빠졌는지 화면과 파일에 적는다**.
  그 수를 숨기면 "명단 12명"과 "실적 40건"이 설명되지 않는다
- **나이는 기간 마지막 날 기준** — 나이대별 실적과 같은 기준(refDate = to)이라 두 화면의
  숫자가 어긋나지 않는다
- **참여자 명단이다, 등록 명단이 아니다** — 출석부에 이름만 있고 한 번도 안 온 사람은
  나오지 않는다. 등록 명단은 출석부 관리에서 출력한다
- 연락처·주소는 넣지 않았다. 명단 용도에 필요하지 않고, 나가는 개인정보를 필요 이상으로
  늘리지 않는다

### Changed
- 내보내기 사유 모달을 공용 컴포넌트로 뽑았다(`src/components/admin/ExportReasonModal.tsx`).
  실적 엑셀과 명단이 같은 창을 쓴다 — 사유를 묻는 자리가 둘로 갈라지면 한쪽만 고쳐진다

### Tests
- 21건 — 서버 12(묶음·정렬·나이 기준·이름 없는 실적 수·빈 명단·사유 없는 요청 거절·
  감사 로그 metadata 에 이름이 없는지) · 화면 9(상위/세부 선택 범위·정렬 전환·경고 문구·
  사유 없이는 못 보냄)
- 조회(GET)만으로는 감사 로그를 남기지 않는 것도 고정했다 — 화면에서 보는 것은 내보내기가 아니다

## Phase 74 — 출석부 명단 추가를 실적 입력과 같은 방식으로 🔍

> 2026-09-16

"출석부 입력할 때는 탭으로 옮기면서 사람을 선택해서 불편하다"는 제보. 검색창 아래에
체크박스 목록이 있어 이름을 치고 **목록까지 내려가** 체크해야 했다. Enter 단축키가 있었지만
**첫 후보를 그냥 집었다** — 동명이인이면 누가 담겼는지 알 수 없었다.

### Changed
- **출석부 명단 추가를 자동완성으로** — 실적 개별 입력과 같은 방식이다. 치면 아래에 뜨고,
  화살표(↑↓)로 고르고, Enter로 담는다. 담은 사람은 칩으로 남아 검색어를 바꿔도 보인다
  (`src/components/admin/EnrollmentPanels.tsx`)
- **동명이인은 생년월일까지 보여준다** — 기관이 고른 표시 항목이 성별·나이뿐일 수 있는데
  동명이인은 나이까지 같을 수 있다. 목록에 같은 이름이 둘 이상이면 그 줄에는 생년월일을
  반드시 붙인다
- **화살표로 고르지 않은 Enter는 한 명일 때만 담는다** — 여럿이면 담지 않고 "화살표로
  골라주세요"라고 알린다. 예전에는 첫 사람이 조용히 담겼다
- **이미 명단에 있는 사람을 목록에서 지우지 않는다** — "이미 명단에 있음"으로 적어 두고
  고를 수만 없게 한다. 찾는 사람이 안 보이는 것보다 이유가 보이는 것이 낫다. 덤으로,
  기등록자를 지워 빈 페이지가 생길 때 다음 페이지를 당겨오던 장치(`MAX_AUTO_PAGES`)가
  필요 없어졌다
- **담아만 놓고 옮기면 경고** — Phase 73의 장치에 이 패널도 등록한다(`출석부 명단 추가`)

### 남긴 것
- 이름을 모르고 훑어보는 쓰임은 입력칸 오른쪽 **∨ 버튼**으로 남겼다. 전체를 한 번에 받지
  않는 것(첫 페이지 50명 + 더 보기)도 그대로다 — 이용자가 수천 명인 기관에서 응답 크기와
  렌더 노드 수가 그만큼 늘어난다
- 포커스만으로는 명부를 펼치지 않는다. 50줄이 떠서 아래 "추가" 버튼을 덮으면 손이 한 번 더 간다

### Tests
- 15건으로 다시 썼다(체크박스·페이지 넘김 중심 11건 → 고르는 방식 중심 15건).
  동명이인 Enter가 조용히 담던 것, 기등록자 표시, 담은 뒤 목록이 닫히는 것을 각각 고정했다

## Phase 73 — 입력하던 것이 사라지지 않게 🛟

> 2026-09-16

"데이터를 입력하다가 다른 메뉴를 누르면 적던 게 사라진다"는 제보. 고칠 곳이 한 군데가
아니었다 — 사이드바 메뉴, 모바일 하단 탭, 모달 배경 클릭, 새로고침이 모두 같은 방식으로
입력을 버렸고 어느 쪽도 한 마디 묻지 않았다.

### Added
- **입력 중 이동 경고** — 입력 화면이 "지금 입력 중"이라고 등록해 두면, 메뉴·탭 이동을
  가로채는 곳에서 옮기기 전에 한 번 묻는다. 어디에 적던 것인지(예: "실적 일괄 등록")를
  문구에 넣어, 무엇을 잃을지 알고 고르게 한다. 버튼은 **계속 입력 / 옮기기**
  (`src/hooks/useUnsavedGuard.ts`)
- **모달 배경 클릭·닫기도 같은 경고** — 1,600행을 붙여넣은 표가 바깥을 한 번 잘못 클릭한
  것으로 통째로 사라졌다. 메뉴 이동과 같은 손실이라 같은 방식으로 막는다
  (실적 일괄 등록·이용자 일괄 등록·명단 일괄 등록·이용자 등록)
- **새로고침·탭 닫기** — 입력 중인 동안만 브라우저 기본 확인창을 띄운다(`beforeunload`)
- **명단 일괄 등록** — 출석부 명단을 엑셀에서 복사해 붙여넣어 한 번에 올린다. 이용자번호 →
  이름 → 생년월일 순으로 맞추고, 동명이인은 가려지지 않으면 올리지 않는다. 올리기 전에
  줄마다 판정(등록 대상·이미 있음·찾을 수 없음·동명이인)을 보여준다
  (`src/components/admin/EnrollmentBulkAddModal.tsx`)
- **모바일 내 통계의 달 이동** — 이번 달만 보이던 것을 화살표로 옮겨 가며 본다. 보는 달로
  끝나는 6개월만 조회한다(전 기간을 끌어오면 상한 1,000건에 걸려 옛 달이 조용히 빈다)

### 경고가 나가는 화면
실적 일괄 등록 · 이용자 일괄 등록 · 명단 일괄 등록 · 이용자 등록 · 실적 입력(개별·인원·건수·단체·직원) ·
출석부 입력 · 강사 출석 체크 · 식단 운영일지

### 비고
- **헛경고를 내지 않는 것이 이 기능의 절반이다.** 사라질 것이 없는데도 뜨는 창은 두어 번
  만나면 읽지 않고 누르게 되고, 그때부터는 진짜 경고도 함께 지나친다. 그래서 화면을 열어 둔
  것만으로는 표시하지 않는다 — 사람이 고르거나 적은 것이 실제로 있을 때만이다. 화면이 스스로
  채우는 칸(날짜 기본값, 사업이 하나뿐일 때의 자동 선택, 미리 골라 둔 이용자)은 세지 않고,
  저장을 마친 뒤(중복 안내가 떠 있는 동안)도 세지 않는다
- 라우터가 `BrowserRouter`라 `useBlocker`를 쓸 수 없다(데이터 라우터 전용). 대신 메뉴
  클릭 핸들러가 이미 한 곳으로 모여 있어 그 자리를 관문으로 썼다
- 프론트 전용 — 마이그레이션·API 변경 없음

### Tests
- 신규 25건 — 등록소·경고 문구·새로고침 차단 10 · 사이드바 이동(묻지 않음·머무름·옮김) 4 ·
  표 닫기 지키기 4 · 명단 맞추기 13 + 화면 9 중 신규 2
- 레이아웃만 떼어 띄울 수 있게 전역 확인 모달 렌더러를 테스트 도우미로 뽑았다
  (`src/__tests__/helpers/ConfirmModalHost.tsx`) — 실제 화면에서는 `App.tsx`가 그 역할이다

## Phase 72 — 현장 제보 일괄 반영: 일괄 등록·단체·내보내기 감사 📋

> 2026-09-16

화면을 쓰는 쪽에서 하루 동안 짚어준 것들을 한 번에 반영했다. 큰 줄기는 셋이다 —
**일괄 등록이 실제 분량(1,600행)에서 막히던 것**, **하나씩 반복하게 만들던 자리들**,
그리고 **실적 엑셀이 아무 기록 없이 나가던 것**.

### Fixed
- **엑셀 날짜 오독** — 2026-01-02이 2001-02-26으로 들어갔다. 엑셀 기본 날짜 서식(코드 14)이면 SheetJS가 `m/d/yy`로 찍는데, 두 자리 연도라 연도 우선 해석이 먼저 성립했다. 이제 표시 문자열 대신 raw 값(Date·Excel serial)을 먼저 본다 (`src/hooks/utils/recordBulkParse.ts`)
- **1,674행 일괄 등록이 "입력값이 올바르지 않습니다."로 실패** — 서버가 한 요청에 500행까지만 받는데 프론트가 전부 한 번에 보냈다. 행 문제가 아니라 건수 문제였다. 400행씩 잘라 순차 전송하고, 청크마다 `rowOffset`을 보내 오류·중복 안내의 행 번호를 전체 기준으로 센다. 중간에 실패하면 앞의 몇 건이 저장됐는지 알린다 (`src/lib/api/performance.ts`)
- **어느 행 어느 칸이 틀렸는지** — 행 단위 검증(`parseBulkRows`)을 이용자 쪽에서 꺼내 공용으로 만들고 실적 일괄 등록 3종에 적용했다. 화면 사전 검증의 행 번호도 표의 No로 맞췄다(저장 대상만 센 순번이라 3행 값이 "1행"으로 안내됐다)
- **현황판이 단체를 실인원 0으로 셌다** — 단체 자체가 하나의 참여 주체이므로 1로 센다(사업 분류별 통계 탭은 진작 그 규칙이었다). 같은 단체가 여러 번 와도 1이다
- **통계 엑셀 내보내기 범위** — 이용자별 서비스 현황에서 한 사람을 보고 있어도 기간 전체가 내려받아졌다. 고른 사람 것만 나간다(목록 API에 `clientId` 필터 추가)
- **출석부 인쇄가 한 달을 잘라 냈다** — 가로로 눕히고(@page landscape) 표를 지면 폭에 맞춘다

### Added
- **내보내기 사유 + 감사 로그 화면** — 실적 엑셀에는 이용자 이름·이용자번호가 줄줄이 들어가는데 기록이 없었다. `POST /api/performance-records/export`가 사유(2~200자)를 받아야 데이터를 준다(화면에서만 물으면 요청을 직접 불러 건너뛸 수 있다). 관리자 메뉴에 **감사 로그**를 추가해 누가 언제 무슨 사유로 내보냈는지 본다. 읽기 전용이고 PII 원문은 남기지 않는다 (`AuditAction.PERFORMANCE_EXPORT`, `api/src/routes/auditLogs.ts`, `src/components/admin/AuditLogPage.tsx`)
- **일괄 등록 이름 자동완성** — 이름을 치면 등록된 이용자가 생년월일·번호와 함께 뜨고, 고르면 그 두 칸이 자동으로 채워진다. 동명이인이면 골라야 저장된다("김영자가 3명입니다"로 통째로 막히던 자리)
- **단체 실적 다중 등록** — 출석부·직원 입력처럼 여러 단체를 체크해 한 번에 넣는다. 인원수는 단체마다 따로 적는다. 100곳이 넘는 캠페인을 하나씩 등록하던 반복을 없앤다 (`src/components/admin/PartnerForm.tsx`)
- **같은 이름 다른 유형의 단체** — 단체명을 유형별로만 유일하게 한다(상가 "미누플레르"와 후원처 "미누플레르"가 함께 있을 수 있다). 일괄 등록은 `partnerId`를 받고, 이름만으로 못 가리면 유형을 알려주며 거절한다
- **출석부 일괄 등록의 유료/무료** — 기본은 명단 기준(각자 기본값), 필요하면 이번 등록분을 모두 무료·유료로 덮어쓴다
- **나이대별 실적의 "기관별" 집계** — 사업을 나누지 않은 기관 전체 나이 통계(집계 깊이 0). 실인원은 여기서도 합이 아니라 합집합이다
- **이용자별 서비스 현황** — 날짜별 참여 프로그램에 메모 열, 그리고 인쇄 버튼

### Changed
- **유료/무료 칸을 붙여넣을 수 있게** — 드롭다운에는 붙여넣기가 닿지 않아 엑셀에서 그 열만 복사해 넣을 수 없었다. 세부사업명처럼 목록 달린 입력칸으로 바꿨다. 못 알아본 값은 지우지 않고 남겨 저장할 때 그 행을 짚어 준다(조용히 비우면 유료 표시가 빠진 채 저장된다)
- **1,600행 표 입력 속도** — 한 글자 칠 때마다 표 전체가 다시 그려졌다. 행을 memo로 감싸고 훅 콜백을 고정했다. 재보니 **836ms → 38ms**
- 직원 실적의 유료/무료를 `-` 대신 **"해당 없음"**으로 — 이용료 개념이 없는 칸이 빠뜨린 칸처럼 보였다
- 성별 막대의 남·여 수를 **마우스 없이도** 보이게, 출석부의 "매트릭스 출력"을 **"출석부 출력"**으로, 인쇄물 머리에 세부 프로그램 이름·연월 표시
- 출석부 관리의 "사업" 드롭다운 제거 — 세부 프로그램이 이름으로 바로 검색된다
- "실적 통계를 불러오지 못했습니다"를 한 문장으로 뭉개지 않고 서버가 준 사유를 그대로 띄운다

### Tests
- 신규 60여 건 — 청크 전송 7·행 단위 검증 5·유료무료 붙여넣기 8·이름 자동완성 5·단체 식별 4·단체 다중 등록 5·단체 실인원 4·출석부 유료무료 4·감사 로그 9·서비스 현황 4·출석부 인쇄 3·기관별 집계 1
- 모든 수정은 바꾸기 전에 **실패하는 테스트를 먼저** 확인했다(날짜 오독은 정확히 `2001-02-26`으로 실패했다)

### 비고
- **배포 순서 주의(절대 규칙 2)** — 마이그레이션 2건 모두 additive라 `migrate_only` → `deploy_only` 순서로 나간다
  - `20260916120000_partner_name_unique_per_type` — 단체명 유니크를 (기관+유형+이름)으로. 새 인덱스를 만들고 옛 것을 지운다
  - `20260916130000_add_performance_export_audit` — `AuditAction`에 `PERFORMANCE_EXPORT` 추가
- 프론트보다 **Cloud Run API가 먼저** 배포돼야 한다. 내보내기 사유·감사 로그·단체 id 등록을 API가 받아줘야 화면이 동작한다

## Phase 71 — 사용자가 짚은 화면 문구·일괄 등록 손질 ✍️

> 2026-08-28

실제로 화면을 쓰는 쪽에서 하나씩 짚어준 것들을 반영했다. 대부분 문구와 입력 흐름이지만,
두 건(검색 결과 표시 항목·일괄 담당 지정)은 기관이 설정할 수 있는 기능으로 만들었다.

### Added
- **이용자 검색 결과 표시 항목** — 이름이 같은 사람을 구분할 수 있도록, 검색 결과에 함께 보여줄 정보를 기관이 고른다. 마스터 데이터에 탭 신설. 성별·나이·생년월일·연락처·행정동 중 **최대 3개**까지, 표시 순서는 고정(성별→나이→생년월일→연락처→행정동)이고 한 줄로 말줄임한다. 설정 화면에서 실제 모양을 미리 보여주고, 연락처·행정동에는 개인정보 주의 문구를 붙였다. 이름·이용자번호는 항상 첫 줄이라 선택 대상이 아니다. 미설정 기관은 기존과 같은 조합(성별·나이·연락처)을 그대로 쓴다. 적용 범위는 실적 입력의 통합 검색과 개별 입력 자동완성 (`src/lib/clientSearchFields.ts`, `src/components/admin/ClientSearchFieldsSettings.tsx`)
- **사업 일괄 업로드·등록의 담당 지정** — 등록하면서 담당을 같이 넣어, 사업마다 상세로 들어가 지정하던 일을 없앴다. ①1단계(팀명) 칸이 마스터 '팀' 이름과 같으면 그 팀을 담당팀으로 자동 지정(공백 차이는 같은 이름으로 본다) ②모달에서 고른 담당팀·담당자는 이번에 등록하는 모든 행에 적용된다. 둘은 합쳐지며 중복은 제거한다. 담당은 실제 사업 단위(leaf)에만 붙이고 경로 중간 노드는 비워 둔다. 덮어쓰기(upsert) 모드에서는 기존 사업의 담당도 함께 덮어쓴다 (`src/lib/categoryBulkAssign.ts`, `src/components/admin/CategoryBulkAssignSection.tsx`)
- 일괄 업로드 파일 첨부 영역에 **엑셀 끌어다 놓기** — 끌고 오는 동안 영역을 강조하고, 엑셀이 아닌 파일은 받지 않고 안내한다. 이용자 일괄 등록과 실적 일괄 업로드 두 곳에 같은 규칙으로 적용 (`src/hooks/useExcelDrop.ts`)

### Changed
- **"미지정"을 "담당 없음"으로 통일** — "미지정 (전원 허용)"은 담당을 지정하지 않아도 괜찮다는 뜻으로 읽혀 담당을 비워 두는 일이 잦았다. 사업 상세 배지는 "담당자 없음 · 모든 강사 입력 가능"(주의색), 목록 배지는 "담당 없음", 사업 관리 탭과 실적 입력 사업 선택기의 필터 이름도 "담당 없음"으로 맞췄다. 안내 문구에는 담당을 지정하면 그 사람들만 입력할 수 있다는 점을 덧붙였다
- 화면 전환 버튼 툴팁을 역할 기준에서 기기 기준으로 — "직원 화면으로 전환"→"모바일 화면으로 전환", "관리자 화면으로 전환"→"컴퓨터 화면으로 전환" (`src/components/admin/AdminLayout.tsx`, `src/components/employee/EmployeeLayout.tsx`)
- 이용자 일괄 등록에서 파일을 읽는 동안과 확정 등록 중에 **스피너**를 돌린다 — 수천 건 등록은 나눠 전송돼 오래 걸리는데 화면이 멈춘 것처럼 보였다

### Removed
- 사업 일괄 수정에서 **목표 회수·실인원·연인원 제거** — 사업마다 값이 달라 여러 건에 같은 값을 넣을 일이 없다. 남는 일괄 항목은 무료/유료·활성 상태·담당자 셋이고, 목표치는 사업 상세에서 개별로 넣도록 안내 문구를 고쳤다 (`src/components/admin/CategoryBulkEditModal.tsx`)

### Tests
- 신규 34건 — 검색 표시 항목 로직 10·설정 화면 5, 담당 매칭 규칙 9·업로드 훅 2·등록 모달 3, 드래그앤드롭 5, 일괄 수정 목표치 제거 3, 담당 문구 2. 기존 배지 문구 테스트 3곳 갱신
- API 2건 — 일괄 등록이 leaf에만 담당을 붙이는지, upsert에서 기존 담당을 덮어쓰는지 (`api/src/__tests__/categories.routes.test.ts`)
- 모든 변경은 바꾸기 전에 실패하는 테스트를 먼저 확인했다

### 비고
- **배포 순서 주의(절대 규칙 2)** — `Organization.clientSearchFields` 컬럼 추가는 additive이므로 `migrate_only` → `deploy_only` 순서로 나간다 (`20260828000000_add_client_search_fields`)
- 프론트보다 **Cloud Run API가 먼저** 배포돼야 한다. 검색 표시 항목 저장과 일괄 담당 지정 필드를 API가 받아줘야 동작한다
- 실적 일괄 업로드는 파일 선택(input)과 드롭이 같은 파싱 경로를 쓰도록 훅에서 `parseFile`을 분리했다 (`src/hooks/useRecordBulkUpload.ts`)

## Phase 70 — 실적 일괄 삭제 · 사업 검색 · 담당자 일괄 지정 · 대량 등록 타임아웃 수정 ☑️

> 2026-08-26

현장에서 올라온 요청·버그 6건을 한 묶음으로 반영했다. 표면적으로는 서로 다른 화면이지만
넷은 같은 뿌리를 공유한다 — **"사업이 300개가 넘고 사람이 200명 넘게 들어오는 규모"를
전제하지 않은 화면과 요청 크기**다. 목록은 스크롤로만 찾게 돼 있었고, 등록은 행마다
DB를 왕복하면서 요청 하나에 전부 담아 보냈다.

### Added
- **실적 목록 일괄 삭제** — 실수로 넣은 실적을 한 건씩만 지울 수 있어 되돌리는 비용이 컸다. 표의 다섯 탭(전체·개별/출석·인원건수·단체·직원) 모두에 행 체크박스와 전체 선택 헤더를 넣고(일부 선택은 `indeterminate`), 선택 건수를 띄우는 액션 바에서 한 번에 지운다. 서버는 `POST /performance-records/bulk-delete` — 권한은 **건마다 단건 삭제와 같은 규칙**(기관 격리 → 담당 사업 → 본인 작성분)으로 보되, 한 건이 막혔다고 전체를 되돌리지 않는다. 되는 것만 지우고 못 지운 건은 사유와 함께 돌려준다(실수 정정 화면에서 "379건 중 하나 때문에 아무것도 안 지워짐"이 더 나쁜 결과다). 삭제는 기존과 같은 soft delete라 감사·복구 경로가 유지된다 (`api/src/services/performanceRecordService.ts`, `src/components/admin/RecordTableHelpers.tsx`, `useRecordEntry.ts`)
- **검색 가능한 선택 상자 `SearchableSelect`** — 실적 입력 필터의 사업 목록이 329개라 기본 `<select>`로는 스크롤만 하다 끝났다. 열면 검색칸에 포커스가 가고 ↑/↓·Enter·Esc로 조작한다. 사업명뿐 아니라 **상위 경로(팀 이름)로도** 검색되며, 항목이 8개 이하면 검색칸을 띄우지 않는다 (`src/components/common/SearchableSelect.tsx`)
- **사업 담당자 일괄 지정** — 담당자를 바꾸려면 세부 프로그램마다 상세로 들어가야 했다. 사업 관리의 「일괄 수정」에 담당자 항목을 넣어 **그대로 / 이 담당자로 지정 / 기존에 추가 / 담당 해제** 넷 중 고른다. 개인 담당자·담당 팀 선택기는 단건 수정(`NodeEditor`)의 것을 그대로 쓴다. '추가'는 사업마다 결과가 달라 `updateMany`로 표현할 수 없는데, 사업 수만큼 UPDATE를 보내면 아래 타임아웃과 같은 문제가 생기므로 PostgreSQL 배열 합집합 한 번으로 처리한다. 지정·추가인데 아무도 안 고른 경우는 '해제'와 구분해 400으로 막는다 (`api/src/services/categoryBulkService.ts`, `src/components/admin/CategoryBulkEditModal.tsx`)
- **출석부 사업 선택 3단계화 `CategoryCascadePicker`** — 팀 담당으로 지정된 사업까지 한 목록에 다 나와 내 사업을 찾는 것 자체가 일이었다. **담당(직원·팀) → 사업 → 세부 프로그램** 순으로 좁혀 고르고 각 단계는 검색된다. 확인 목적으로 전체를 보는 것은 그대로 가능하다(「전체 담당」). 개인 담당자와 강사 모두 "그 사람이 맡은 사업"으로 보고, 담당 미지정 사업은 별도 항목으로 고른다 (`src/components/admin/CategoryCascadePicker.tsx`, `categoryCascadeFilter.ts`)

### Fixed
- **이용자 200명쯤을 일괄 등록하면 결과 알림이 뜨지 않고, 다시 올리면 중복 등록되던 문제** — 원인은 셋이다.
  1. **게이트웨이 타임아웃(핵심)**: 등록 요청을 미리보기와 같은 400행 단위로 보냈다. 미리보기는 조회 1회 + 메모리 대조라 행 수와 무관하게 빠르지만, 등록은 행마다 INSERT + 이용자번호 중복 조회를 하고 주소가 있으면 행정동(Kakao)까지 조회한다. Cloud Run(서울)–Neon(싱가포르) 왕복이 100ms 안팎이라 200행 근처에서 Hosting→Cloud Run 타임아웃(60초)을 넘겼다. **서버는 등록을 마쳤는데 화면이 결과를 못 받은 상태**였고, 그래서 다시 올려 중복이 생겼다 → 등록 전용 청크 `BULK_CREATE_CHUNK_SIZE`(50) 분리 (`src/lib/api/clients.ts`)
  2. **이용자번호를 행마다 DB 왕복으로 생성**: `generateClientNumber()`의 중복 검사가 행당 1회 조회였다 → 기존 번호를 한 번에 읽어 메모리에서 대조하는 `generateClientNumbers()` 배치 생성으로 교체. 남는 경합은 DB UNIQUE 제약이 잡는다(P2002 → 행 실패) (`api/src/lib/clientNumber.ts`)
  3. **진행률을 400행 초과일 때만 표시**: 200행 등록이 아무 반응 없이 멈춘 듯 보였다 → 항상 표시 (`src/hooks/useClientBulkUpload.ts`)
- **실적 일괄 등록에서 중복이 조용히 빠지던 문제** — 60행을 올려 55건만 등록돼도 어느 5건이 왜 빠졌는지 알 수 없었다. `createMany(skipDuplicates: true)`가 DB에서 걸러낸 뒤라 무엇이 걸러졌는지 알 방법이 없다 → **INSERT 전에** (이용자/단체, 사업, 날짜, 회차)로 중복을 가려내 `「홍길동 · 연중노노케어 · 2026-08-01 1회차 (이미 등록된 실적입니다)」` 형태로 행 단위로 보여준다. 파일 안에서 겹치는 행도 구분한다. 중복이 있으면 모달을 바로 닫지 않는다 — 토스트로 흘려보내면 그대로 놓친다. `skipDuplicates`는 조회와 INSERT 사이 동시 등록에 대비해 남겼다 (`api/src/services/performanceBulkService.ts`, `src/components/admin/RecordBulkSkippedNotice.tsx`)
- **이용자 재등록 시 중복이 안 걸러지는 이유가 화면에 없던 문제** — 생년월일·연락처가 **둘 다 빈 행**은 동명이인 위험 때문에 원래 중복 판정 대상이 아니다(`hasMatchableContent`). 그 행들이 미리보기의 "신규 (중복 없음)"에 섞여 있어, 같은 파일을 다시 올렸을 때 같은 사람이 한 번 더 등록되는 이유를 알 수 없었다 → 「중복 확인이 안 되는 행 N개」를 행 번호·이름과 함께 따로 보여주고, 통계 라벨도 "신규 등록 예정"으로 바꿔 판정하지 않은 것을 판정한 것처럼 보이지 않게 했다. **판정 규칙 자체는 그대로 뒀다** — 이름만으로 묶으면 동명이인이 한 사람으로 합쳐진다 (`src/components/admin/ClientBulkUploadPreview.tsx`)

### Changed
- 실적 입력 필터의 사업 목록이 이름을 라벨로, 상위 경로를 보조 설명으로 쓴다(실적 입력 패널의 사업 검색과 같은 표기). 이름이 중복될 때만 경로를 덧붙이던 것을 항상 노출로 바꿔, 팀 이름으로도 검색된다 (`src/components/admin/hooks/useRecordEntry.ts`)
- 출석부 관리가 **첫 사업을 자동 선택하지 않는다** — 남의 사업 명단을 열어 둔 채 시작하게 되기 때문이다. 후보가 하나로 좁혀지면 그때 자동으로 고르고, 아직 안 골랐을 때는 빈 화면 대신 다음에 할 일을 안내한다 (`src/components/admin/EnrollmentManager.tsx`)

### Tests
- `api/src/__tests__/performanceRecords.routes.test.ts` — 일괄 삭제 6건. 타 기관·이미 삭제된 id가 `updateMany` 대상에 섞이지 않는지(where 절 단언), employee/instructor의 권한 밖 건이 사유와 함께 남는지, 지울 것이 없으면 `updateMany`를 아예 부르지 않는지
- `api/src/__tests__/performanceBulkService.test.ts` — 중복 제외 5건. 이미 등록된 건이 INSERT 대상에서 빠지는지, 파일 내부 중복은 한 건만 남는지, 라벨에 이용자·단체명이 담기는지, 집계형(AGGREGATE)은 중복 판정을 하지 않는지
- `api/src/__tests__/clientNumberBatch.test.ts` — 배치 번호 생성 5건. 회귀 지점인 **"행 수와 무관하게 DB는 한 번만 읽는다"** 를 직접 단언한다
- `api/src/__tests__/categories.routes.test.ts` — 담당자 일괄 지정 6건. replace/clear가 `updateMany` 한 번인지, add가 배열 합집합 **한 번**으로 끝나는지, 담당자 없는 replace가 clear와 구분돼 400인지
- `src/__tests__/components/SearchableSelect.test.tsx` (8건) · `CategoryCascadePicker.test.tsx` (15건) — 경로(팀 이름) 검색, 담당별 좁히기, 담당을 바꿔 선택이 목록 밖으로 나가면 비워지는지
- `src/__tests__/lib/clientsBulkChunk.test.ts` — **등록 청크가 미리보기 청크보다 작다**는 회귀 단언 추가(둘이 같으면 200행이 한 요청으로 나가 타임아웃에 걸린다)
- 합계 프론트 +25건(683 → 708) · API +21건(514 → 535, skip 10)

### 비고
- **마이그레이션 없음.** DB 스키마 변경이 없어 `deploy_only` 한 번으로 끝났다(절대 규칙 2의 순서 분리 불필요)
- **배포 완료** — Cloud Run API `deploy_only` 수동 실행(run #10, `/health/ready`·트래픽 검증 통과) 후 master push 자동 배포로 Hosting·Functions·Rules(run #94). API가 먼저 올라간 뒤 프론트가 나가 새 화면이 호출할 엔드포인트가 이미 준비된 상태였다 — **순서가 반대였다면 일괄 삭제 버튼이 404를 냈다**
- **타임아웃 진단은 코드 경로 분석에 근거한다.** 실제 200명 규모 등록으로 재현·계측하지는 못했다. 정상이라면 진행률이 50건 단위로 올라가고 마지막에 결과 화면이 뜬다. 여전히 멈추는 것처럼 보이면 청크를 더 줄이거나 다른 원인을 봐야 한다
- **행정동(Kakao) 조회는 여전히 순차다.** 청크를 줄여 한 요청이 타임아웃에 닿지 않게 했을 뿐, 주소가 있는 행이 많으면 전체 소요 시간 자체는 그대로다. 동시성 제한을 둔 병렬화가 후속 과제
- **집계형(인원·건수) 실적은 중복 판정을 하지 않는다** — 같은 (사업, 날짜)에 여러 행을 두는 것이 정상이기 때문이다(행 하나 = 그날 진행 1회). 설계대로이며 이번 변경 대상이 아니다
- **담당자 '추가'는 raw SQL을 쓴다** (`$executeRaw`). `Category`는 soft delete 대상이 아니고 PII 확장은 읽기 복호화만 하므로 Prisma 확장을 우회해도 안전하지만, 배열 합집합이라는 표현이 Prisma API로 안 되는 것이 이유다. 스키마가 바뀌면 이 SQL도 함께 봐야 한다

## Phase 69 — 코드베이스 감사 리포트 일괄 반영 🔍

> 2026-08-22

전체 소스 72,721줄을 9개 항목으로 평가한 감사 결과 23건 중 21건을 반영하고, 작업 중 새로
발견한 3건(토스트 렌더러 미마운트 · 서비스 워커 설정 초기화 · 토스트 접근성)을 함께 고쳤다.
리포트 주장은 코드·테스트·빌드를 실제로 돌려 확인했고, 근거가 틀린 항목(아이콘 버튼 라벨
7건 → 실제 10건)은 재검증해 바로잡았다. 총평 7.3/10 — 설계는 상급, 검증은 중하급으로
약점이 "검증과 배포" 한 축에 몰려 있었다.

### Fixed
- **삭제한 실적을 같은 조건으로 다시 입력하면 409로 막히던 문제**: 중복 방지 부분 UNIQUE 인덱스 3개(`perf_individual`·`partner`·`staff_unique`)가 `recordType`만 조건으로 걸려 soft delete된 행까지 유일성을 점유했다. 소프트 삭제(`20260703120000`)가 인덱스(M2, `20260523051522`)보다 6주 뒤에 추가되며 인덱스를 함께 손보지 않은 결과. "실수로 넣은 실적을 지우고 올바른 값으로 다시 넣는" 가장 흔한 정정 작업이 거부되고, 화면에는 중복될 행이 보이지 않아 사용자는 원인을 알 수 없었다 → 세 인덱스 `WHERE`에 `deletedAt IS NULL` 추가 (`20260822000000_perf_unique_exclude_soft_deleted`)
- **사용자 메시지 252건이 화면에 뜨지 않던 문제**: `react-hot-toast`는 `<Toaster />`가 마운트돼야 렌더하는데 저장소 이력 내내 한 번도 없었다. 52개 파일의 `toast.*` 호출 252건(에러 179 · 성공 71)이 전부 삼켜졌고, 그중 상당수가 입력 검증이라 필수 항목을 비운 채 저장을 눌러도 화면이 가만히 있었다 → `AppToaster` 신설, `appEntry`·`lightEntry` 양쪽 마운트(공개 화면 7개도 toast를 쓴다). 위치·다크모드를 자체 토스트와 맞춤 (`src/components/common/AppToaster.tsx`)
- **토스트가 스크린 리더에 전달되지 않던 문제**: 자체 토스트 컨테이너에 `aria-live`가 없었고 `{toasts.length > 0 && ...}`로 조건부 렌더됐다. live region은 미리 존재해야 삽입된 내용이 읽히므로 알림이 아무에게도 전달되지 않았다 → 컨테이너 상시 렌더 + `role="status"`·`aria-live="polite"` (`src/hooks/ToastProvider.tsx`)
- **빌드가 FCM 서비스 워커 설정을 비우던 문제**: `public/firebase-messaging-sw.js`는 커밋돼 있으면서 동시에 prebuild가 생성하는데, 값이 없으면 `|| ''`로 빈 문자열을 채웠다. `.env` 없이 빌드하면 설정이 조용히 비워지고 그대로 커밋되면 운영 푸시 알림이 죽는다(Phase 이력의 `7ee4859`가 같은 사고) → fail-closed 전환. 누락 변수를 모아 보고하고 파일을 건드리지 않은 채 중단 (`scripts/generate-sw-config.ts`)
- **일괄 업로드·통계 조회의 원인 불명 실패**: 행 수 상한이 프론트·백엔드 어디에도 없어 큰 엑셀이 `express.json` 1MB 한도에 먼저 걸렸고, 카테고리 일괄은 인터랙티브 트랜잭션 기본 타임아웃(5초)을 넘겨 P2028로 끊겼다 → `MAX_BULK_ROWS`(2,000) 상한·`createMany` 청크·트랜잭션 타임아웃 명시·413 안내 메시지. 통계는 집계 전 건수를 세어 30만 건 초과 시 범위 축소를 안내 (`api/src/lib/bulkLimits.ts`, `api/src/lib/statsGuard.ts`)
- **아이콘 전용 버튼 10곳의 접근 이름 누락**: 스크린 리더가 "버튼"으로만 읽던 컨트롤(닫기·검색어 지우기·연도 이동·첨부 삭제 등)에 `aria-label` 추가

### Security
- **rate limit이 주석과 다르게 동작**: "기관당 분당 300"으로 적혀 있었으나 `keyGenerator` 미지정으로 기본값 `req.ip`가 쓰였다. 복지관은 사무실 한 회선을 공유하므로 실제로는 기관 전체가 한 버킷에 묶여 월말 마감 때 정상 사용자끼리 서로를 막았고, 공격자는 IP만 바꾸면 새 버킷을 받았다 → 인증 요청은 토큰 해시로 키 분리 (`api/src/index.ts`)
- **CORS localhost 예외가 운영에도 열려 있던 문제**: Vite 포트 변동을 감안한 개발 편의 분기에 `NODE_ENV` 조건이 없었다 → 운영에서는 닫는다
- **PG 이관 후 남은 feedbacks Firestore 쓰기 창구 차단**: 정본은 PostgreSQL인데 규칙에 `allow create: if isSignedIn()`이 남아, 아무도 읽지 않는 문서를 인증 사용자가 무한히 쓸 수 있었다 → `users`·`organizations`와 같이 전면 차단 + 규칙 테스트 갱신 (`firestore.rules`)
- **개인정보 암호화 키 회전 경로 추가**: `enc:v1:` 버전 접두사는 있었으나 키가 하나뿐이라 회전 시 전수 재암호화 동안 읽기가 깨졌다 — 키 유출 대응의 선택지가 "서비스 중단"뿐이었다 → 복호화에 `PII_ENCRYPTION_KEY_OLD` 폴백 + 재암호화 배치. 무중단 절차 5단계는 OPERATIONS.md (`api/src/lib/pii.ts`, `api/scripts/reencrypt-pii.ts`)

### Performance
- **복호화 전수 순회 범위 축소**: `decryptResultDeep`이 모든 모델·모든 쿼리 결과 트리를 완주했다. 암호화 대상은 `ClientProfile`의 연락처·주소뿐인데 `Category`·`User`·master 조회에도 붙었다 → soft delete와 같은 방식으로 `PII_MODELS` 집합 도입(암호문 누출 방향으로 실패하지 않도록 보수적으로 잡음)
- **초기 페이로드에서 analytics 제거**: `lib/firebase.ts`가 동적 import로 미뤄 둔 analytics가 `manualChunks` 전용 청크로 묶여 엔트리 정적 그래프에 걸리고, `index.html`의 `modulepreload`에 올라와 첫 페인트에 그대로 받아왔다 → 청크 고정 해제. react-query 제거분과 합쳐 초기 프리로드에서 청크 2개가 빠졌고 **CI 실측 총 JS 2860.5 → 2828.2KB**가 됐다 (초기 페이로드 실측 167.2KB — 이 수치는 반드시 CI 빌드로 잡아야 한다. 로컬에서 의존성이 다르면 Rolldown 청크 배치가 달라져 크게 어긋난다)
- **번들 예산을 체감 기준으로 전환**: 기존 예산은 비압축 총량뿐이라 "청크를 더 쪼개도 총량은 그대로"인 변화 — 초기 로드가 무거워지는 변화를 잡지 못했다 → `index.html`이 실제로 참조하는 자산의 gzip 합계에 예산 추가 (`scripts/check-bundle-size.ts`)
- `checkCategoryAccess`가 `authenticate`가 이미 읽어 둔 `teamId`를 재조회하던 것을 선택 인자로 전달해 실적 수정·삭제 경로에서 요청당 쿼리 1회 절약. `scopeCategoriesForRole`의 `fiscalYear` 이중 대입 오타 제거

### Changed
- **캐시 계층 단일화 (react-query 제거)**: `queryClient.ts` 주석의 의도대로 시작한 이관이 `useMyOrganization` 하나에서 멈춘 채 두 캐시가 서로의 무효화를 전달하지 않는 상태로 병존했다 — 같은 데이터가 화면에 따라 다르게 보일 구조적 여지 → 수제 캐시로 통일. react-query가 해 주던 in-flight 중복 제거는 `apiFetch`로 옮겨 기능 후퇴를 막았다(`network-only`는 합치지 않는다 — mutation 직후 refresh가 옛 값을 받으면 안 된다)
- **죽은 레거시 코드 제거**: M3에서 모델이 삭제된 `lib/api/{meals,visits,programs}.ts`(서버 라우트·배럴 export·참조 모두 없음)와 `types/records.ts`의 관련 타입 정리. CLAUDE.md가 "새 실적 필드 추가 → `types/records.ts`"로 이 죽은 파일을 가리킨 것이 드리프트의 원인이었다
- **eslint 미사용 검사 복구**: `varsIgnorePattern: '^[A-Z_]'`가 PascalCase 전체 — 타입·컴포넌트 import 대부분 — 를 예외로 만들어 검사가 사실상 꺼져 있었다 → `'^(_|[A-Z][A-Z0-9_]*$)'`로 좁히고 드러난 미사용 6건 정리

### CI/CD
- **단일 잡 25분 순차 실행 → 7개 잡 병렬**: 린트가 5초에 깨질 일도 Playwright·Lighthouse까지 끝나야 결과를 알 수 있었고 타임아웃을 15 → 25분으로 늘려 온 이력이 있다 → static·frontend·api·functions·rules·browser·audit로 분리. `frontend`가 dist를 아티팩트로 넘겨 `browser`가 다시 빌드하지 않는다. `concurrency` 그룹 추가(master는 취소하지 않는다 — deploy가 CI 성공을 기다리므로 중간 런 취소는 그 커밋의 배포를 없앤다). dependabot에 `github-actions` 추가
- **커버리지 래칫 상향**: 실측과 벌어진 채 방치돼 프론트는 3~4pt, API는 13~15pt만큼 하락해도 CI가 통과했다 → 실측 1pt 아래로 재설정(프론트 lines 29 → 32, API 44 → 58)

### Tests
- **DB 통합 테스트 하네스 신설** (`api/src/__tests__/integration/`): 라우트 테스트 43개 파일이 전부 Prisma를 모킹해 복합 테넌트 FK·부분 UNIQUE·CHECK 제약·soft delete 확장·PII 암복호화가 한 줄도 실행되지 않았다. 위 409 버그가 CI를 통과한 이유다. `TEST_DATABASE_URL` 미설정 시 전부 skip
- **마이그레이션 계약 테스트**: DB 없이 SQL을 검사해 부분 UNIQUE의 `deletedAt` 조건·CHECK 제약·복합 테넌트 FK가 사라지는 회귀를 CI에서 즉시 잡는다. 마이그레이션을 치우면 3건 실패하는 것을 먼저 확인했다
- **항상 통과하던 E2E 단정 2건 교체**: `expect(count).toBeGreaterThanOrEqual(0)`은 어떤 상황에서도 통과해 검증됐다는 착각만 만들었다 → 실제로 검증하는 단위 테스트로 이관. `ConfirmModal` 포커스 트랩은 구현만 있고 테스트가 없어 순환·경계·비활성 4건 추가
- **CI 검사 스크립트 2종 신설**: 아이콘 전용 컨트롤 접근 이름(`check-a11y-labels.ts` — `eslint-plugin-jsx-a11y`가 ESLint 10 peer 미선언으로 설치 불가), 문서 내부 링크 유효성(`check-doc-links.ts`)
- 신규 검증 합계 프론트 +36건(608 → 644) · API +18건(481 → 499, skip 10)

### Docs
- **CLAUDE.md 사실 불일치 5건 정정**: 존재하지 않는 Cloud Function 3개(`autoVerifyDocument`·`joinOrganization`·`setCustomClaims` — 전부 Cloud Run 이관), 새 실적 필드 안내가 폐기된 `types/records.ts`를 지목, 저장소 경계에서 피드백을 Firestore로 표기(실제 PG)·급식 운영일지 누락, 배포 표의 "배포 전용 SA 미비"(실제로는 등록 완료)
- `docs/FIRESTORE_BOUNDARY.md`의 없는 파일 링크 2건 정정 + 급식 운영일지 행 추가
- `api/.env.example`: 로컬 개발에 운영 DB를 쓰지 말라는 경고와 Neon 브랜치 안내, `TEST_DATABASE_URL`·`PII_ENCRYPTION_KEY_OLD` 항목
- `README`: 루트 `npm install`이 `cdn.sheetjs.com`에 접근해야 한다는 요구사항 명시 — 사내망·프록시 허용목록 환경에서 설치 전체가 403으로 실패한다(감사 중 실제 발생)
- `deploy-api.yml`: 낡은 보류 사유 갱신 — 자격증명·배선은 준비 완료이고 남은 것은 `push` 트리거 주석 해제뿐이라는 현재 상태 기록

### 비고
- **⚠️ 마이그레이션이 포함된다 — 절대 규칙 2 적용.** additive이므로 **`migrate_only` 먼저** → `/health/ready`·트래픽 확인 → 별도 런으로 **`deploy_only`**. Phase 68과 달리 스키마 변경이 있으므로 순서를 지켜야 한다
- **머지만으로는 409 버그가 그대로 남는다.** master push 자동 배포는 Hosting·Rules만 나가고 Cloud Run API는 여전히 수동이다(`deploy-api.yml`의 `push` 트리거 주석 유지). 이번 변경의 실질은 API 쪽이 크다
- **CI 구조가 바뀌어 첫 런 관찰이 필요하다.** 7잡 분리와 `frontend → browser`의 dist 아티팩트 배선은 GitHub Actions를 실행할 수 없는 환경에서 작성돼 검증되지 않았다. 실패하면 `browser` 잡이 배포까지 막는다
- **`.env` 없이는 빌드·푸시가 막힌다** (sw config fail-closed의 부수효과). pre-push 훅이 `npm run build`를 돌리기 때문 — 애초에 그 훅이 설정값을 비우던 주체였다. 빌드하는 워크플로 3개(ci·deploy·preview)는 모두 앞 단계에서 `secrets.ENV_FILE`로 `.env`를 만들므로 영향 없음
- **통합 테스트는 아직 한 번도 실행되지 않았다.** Neon 테스트 브랜치를 만들어 `TEST_DATABASE_URL`을 주기 전까지 10건 전부 skip이다. 이것이 서면 `core-workflows.spec.ts`의 핵심 업무 E2E 4건(현재 전부 `test.fixme`)과 자동 배포 활성화도 함께 풀린다
- **번들 예산 기준선은 CI 실측으로 잡아야 한다.** 초기 페이로드 예산을 처음 넣을 때 로컬 실측(134.8KB)에 맞췄다가 CI에서 false failure가 났다 — 이 환경에서 `xlsx`를 설치할 수 없어(`cdn.sheetjs.com` 차단) 스텁으로 대체한 상태였고, 의존성이 다르면 Rolldown의 청크 배치가 달라진다. CI 실측 167.2KB 기준으로 180KB로 재보정했다
- **미반영 2건**: 액션 SHA 고정 — 잘못된 SHA는 CI 전체를 멈추므로 릴리스 SHA 확인 후 일괄 변경(방법은 `ci.yml` 상단 후속 과제). 통계 집계 SQL 이관 — 실인원·성별 집계는 정산 산출물이라 동등성을 증명할 통합 테스트를 갖춘 뒤가 안전하다(현재는 건수 가드만)
- **후속 과제**: 토스트 시스템 단일화(react-hot-toast 250건 vs 자체 `useToast` 17건 — 자체 쪽에만 있는 액션 버튼 이관 필요), `PerformanceRecord.participantUserId` 복합 테넌트 FK 승격(무소속 사용자 표현 결정 필요)

---

## Phase 68 — 실적·출석부 명단이 걸린 사업 삭제 시 500 대신 409 안내 🗑️

> 2026-08-21

### Fixed
- 사업(카테고리) 단건 삭제가 500으로 떨어지던 문제 — `deleteCategoryNode`가 **하위 항목만** 검사하고 바로 `category.deleteMany`를 실행했다. `Category`를 참조하는 FK는 세 개(`categories.parentId`·`performance_records.categoryId`·`program_enrollments.categoryId`)인데 나머지 둘을 보지 않아, 실적이나 출석부 등록 명단이 남은 사업을 지우면 FK 위반으로 요청 전체가 500이 됐다(Sentry `PERFORMANCE-MANAGEMENT-API-8`). 삭제 전에 실적·명단 수를 세고 있으면 사유를 담아 **409**로 되돌린다. 같은 검사가 일괄 삭제(`bulkDeleteCategories`)에는 이미 있었고 단건 경로에만 빠져 있었다 (`api/src/services/categoryService.ts`)
- soft delete된 실적만 남은 사업도 삭제가 막히던 문제 — `lib/prisma.ts`의 soft delete 확장이 `count`·`groupBy`에 `deletedAt: null`을 자동 주입하므로 삭제분은 검사에 잡히지 않지만 행은 남아 FK가 걸린다. 이용자 단건 삭제(`clientService.deleteClientSingle`)와 같이 삭제 트랜잭션에서 잔여 행을 함께 정리한다. 단건·일괄 두 경로에 모두 적용 (`api/src/services/categoryService.ts`, `api/src/services/categoryBulkService.ts`)

### Changed
- 검사와 삭제 사이 경합으로 FK(P2003)가 걸리면 500이 아니라 **재시도 가능한 409**로 변환한다 — Sentry는 5xx만 capture하므로 이 경로가 다시 노이즈로 올라오지 않는다
- 삭제 확인 문구에 실적·출석부 명단 조건을 함께 표시 — "하위 항목이 있으면"만 적혀 있어 실제로 막히는 조건 두 개가 안내에서 빠져 있었다 (`src/hooks/useCategoryTree.ts`)

### Tests
- `api/src/__tests__/categories.routes.test.ts` — 실적 보유 시 409, 출석부 명단 보유 시 409, P2003 → 409 변환, 단건·일괄 삭제의 soft delete 잔여 정리 (5케이스). 수정 전 4건이 실패하는 것(FK 검사 없이 `deleteMany` 호출)을 먼저 확인했다

### 비고
- 실질 변경은 Cloud Run API 쪽이라 **`Deploy API — Cloud Run` 수동 실행이 실제 반영 경로**다. master push 자동 배포는 Hosting·Functions·Rules만 나가므로 머지만으로는 500이 그대로 남는다(CLAUDE.md 명령 표 참고). 이번 건은 `deploy_only`로 반영 완료
- 스키마·마이그레이션 변경 없음 — 배포 순서 제약(절대 규칙 2)에 해당하지 않는다
- 실적이 있는 사업은 여전히 지울 수 없다. 목록에서 감추려면 삭제가 아니라 비활성(`isActive`) 처리가 맞는 방향이다

## Phase 67 — 이용자 일괄 업로드 400 원인 표시 · 담당 사업 없을 때 안내 🧭

> 2026-08-19

### Fixed
- 엑셀 일괄 업로드가 아무 반응 없이 멈추던 문제 — `/clients/bulk/preview`는 400행을 한 요청으로 보내는데 서버가 배열 전체를 한 번에 검증해, **한 행이라도** 상한(이름 50·이용자번호 20·주소 200·행정동/소득구분 50·메모 500자)을 넘기면 요청 전체가 400으로 되돌아왔다. 프론트는 Zod `details`를 버려 "입력값이 올바르지 않습니다."만 남았다. 업로드 전에 행별로 상한을 검사해(`findBulkRowIssue`) **문제 행만 제외하고 나머지는 그대로 등록**하며, 제외된 행은 엑셀 행 번호와 사유를 토스트·미리보기 배너에 표시한다 (`src/hooks/utils/clientBulkParse.ts`, `src/hooks/useClientBulkUpload.ts`, `src/components/admin/ClientBulkUploadPreview.tsx`)
- `parseBirthDate`가 달력에 없는 날짜를 통과시키던 문제 — `2025-02-30`·`19501345`가 그대로 저장되면 Date 롤오버로 엉뚱한 날짜가 된다. 실제 존재하는 날짜만 통과시키고, YY-MM-DD 해석이 실패하면 서양식(M-D-YY) 해석으로 넘어간다 (`src/hooks/utils/clientBulkParse.ts`)

### Changed
- 일괄 등록·미리보기 API를 **행 단위 검증**으로 전환 — 스키마 전체 `parse` 대신 행별 `safeParse`로 `"2번째 행 note: ..."` 형태의 사유를 400 메시지에 담아 돌려준다(최대 3건 + "외 N건") (`api/src/routes/clients.ts`)
- 서버 400의 `details`를 프론트 에러 메시지에 붙여 원인을 감추지 않게 했다 — 앞으로 스키마가 어긋나도 어느 필드가 왜 막혔는지 화면에 남는다 (`src/lib/api/clients.ts`)
- 생년월일을 날짜로 읽을 수 없으면 그 칸만 비우고 행은 살린다 — '미상' 같은 값 때문에 행 전체가 빠지지 않게 하고, 대신 "값만 비움"으로 사유를 표시한다

### Added
- 담당 사업이 0개일 때의 안내 `NoAssignedCategoriesNotice` — 실적 입력의 사업 목록은 담당(팀) 기준으로 좁혀 내려오므로 담당 지정이 없으면 "활성 사업이 없습니다."만 남아 다음 행동을 알 수 없었다. 사업관리 쓰기 권한이 있으면 `사업 관리로 이동` 버튼, 없으면 기관 관리자·팀장에게 담당 사업 지정을 요청하라는 안내를 보여준다. 통합 검색과 이용자·단체·직원 사업 선택 네 단계에 함께 적용하고 "검색 결과 없음"과 구분한다 (`src/components/admin/NoAssignedCategoriesNotice.tsx`, `RecordEntryUnifiedSearchView.tsx`, `RecordEntryClientViews.tsx`, `RecordEntryPartnerViews.tsx`, `RecordEntryStaffViews.tsx`)

### Tests
- `src/__tests__/hooks/clientBulkParse.test.ts` — 존재하지 않는 날짜(2월 30일·13월·6월 31일) 차단과 윤년 통과, 상한 초과 사유 문구 (7케이스)
- `src/__tests__/hooks/useClientBulkUpload.test.ts` — 상한 초과 행만 제외하고 전송, 전 행이 초과면 미리보기 미호출, 생년월일 해석 실패 시 값만 비움 (3케이스)
- `src/__tests__/lib/clientsBulkChunk.test.ts` — 서버 400 `details`를 메시지에 노출, details 없는 에러는 그대로 통과 (2케이스)
- `src/__tests__/components/RecordEntryUnifiedSearchView.test.tsx` — 권한별 안내 분기와 사업관리 이동, 검색 결과 없음과의 구분 (3케이스)
- `api/src/__tests__/clients.routes.test.ts` — 행 번호·필드가 담긴 400 메시지, 빈 rows 400 (2케이스)

### 비고
- 프론트·Cloud Run API 양쪽 변경이지만 **의존 관계는 없다** — 프론트만 배포해도 400은 해소되고, API 배포는 서버 메시지 품질 개선분이다
- 상한 자체(메모 500·주소 200자)는 DB 컬럼 길이라 이번 범위에서 건드리지 않았다. 실무에서 짧다고 판단되면 마이그레이션이 필요한 별도 작업이다

## Phase 66 — 이용자 일괄 선택 · 종결 · 삭제 ☑️

> 2026-08-14

### Added
- 이용자 목록에 체크박스 선택과 일괄 액션 — 선택하면 "N명 선택됨 · 선택 종결 · 선택 삭제 · 선택 해제" 액션 바가 뜬다. 체크박스는 행 버튼 바깥에 둬(중첩 인터랙티브 회피) 체크하려다 상세 패널이 열리지 않게 했고, "전체 선택"은 현재 페이지 한정이다. 선택은 페이지를 넘겨도 유지된다 (`src/components/admin/ClientListView.tsx`, `src/components/admin/ClientManager.tsx`)
- `POST /api/clients/bulk-close`(관리자·팀장) · `POST /api/clients/bulk-delete`(관리자 전용) — 권한·검증은 단건(`/:id/close`, `DELETE /:id`)과 동일하게 **건별로** 적용하고 결과만 모아 `{ ok, failed[] }`로 돌려준다. 한 건이 막혀도 나머지는 진행하며, 타 기관 이용자가 섞여도 그 건만 실패로 남는다. 한 번에 최대 200명, 순차 처리 (`api/src/routes/clients.ts`, `api/src/services/clientService.ts`)

### Changed
- 일괄 종결은 기존 종결 모달을 재사용해 사유를 한 번만 받는다 — `ClientCloseModal`에 `title`·`description` 선택 props 추가 (`src/components/admin/ClientCloseModal.tsx`)
- 일괄 처리 후 성공분만 선택에서 빠지고 **실패분은 체크된 채로 남는다**. 무엇이 왜 막혔는지 확인하고 다시 처리할 수 있도록, 이름과 사유를 최대 3건까지 토스트로 보여준다(초과분은 "외 N건")

### Tests
- `api/src/__tests__/clients.routes.test.ts` — 일괄 종결의 부분 성공·타 기관 건 차단·빈 ids 400, 일괄 삭제의 실적 보유 건 실패·비관리자 403 (5케이스)
- `src/__tests__/hooks/useClientManager.test.ts` — 개별/전체 선택 토글, 일괄 종결 요청과 목록 재조회, 부분 실패 시 실패분 선택 유지, confirm 취소, 빈 선택 무시 (6케이스)

### 비고
- 삭제는 실적·상담 기록이 있으면 서버가 409로 막으므로 일괄 삭제에서는 부분 성공이 기본 동작이다
- 프론트·Cloud Run API 양쪽에 걸친 변경 — API를 먼저 배포해야 일괄 처리가 동작한다

## Phase 65 — 모달 입력 중 포커스 튐 수정 · 이용자 목록 항목별 필터 🔍

> 2026-08-14

### Fixed
- 모달에서 생년월일·연락처를 입력하면 커서가 첫 입력 필드(이름)로 튀던 문제 — 공용 `Modal`의 자동 포커스 effect가 `onClose` prop identity에 의존해, 모달 내부 입력으로 리렌더될 때마다 정리·재실행되면서 50ms 뒤 첫 필드를 다시 포커스했다. 닫기 관련 props를 ref로 옮겨 `requestClose`를 안정화하고 포커스·스크롤 잠금 effect 의존성을 `[open]`만 남긴 뒤, 키보드(Escape·Tab 트랩) 처리는 별도 effect로 분리 (`src/components/common/Modal.tsx`). 공용 프리미티브라 이용자 등록·단체 등록·종결 모달이 함께 해소됨

### Added
- 이용자 목록에 항목별 필터 — 행정동·성별·소득구분·상태를 고르면 AND로 누적되고, 고른 조건은 칩으로 남아 하나씩 해제 가능. 검색창 아래 상시 노출되는 필터 바(모바일 2열·터치 타겟 44px)이며 선택된 항목은 테두리로 강조 (`src/components/admin/ClientFilterBar.tsx`)
- `GET /api/clients`에 `adminDistrictId`·`incomeBracketId`·`gender` 쿼리 파라미터 — 프로필 조건은 `profile.is`로 묶어 누적하고, 허용되지 않은 값은 조용히 무시한다. 페이지네이션과 맞물리도록 화면단이 아닌 서버 필터로 구현 (`api/src/routes/clients.ts`, `api/src/services/clientService.ts`)

### Changed
- 이용자 관리 상단 배지 인원수를 현재 페이지 길이(`clients.length`, 최대 20)가 아닌 조건에 맞는 전체 건수(`total`)로 수정. 필터가 걸리면 "조회: N명"으로 표기 (`src/components/admin/ClientManager.tsx`)

### Tests
- `src/__tests__/components/Modal.test.tsx` — 입력 중 부모 리렌더가 포커스를 첫 필드로 되돌리지 않는지 (1케이스)
- `api/src/__tests__/clients.routes.test.ts` — 필터 누적·단일 적용·잘못된 `gender` 무시 (3케이스)
- `src/__tests__/hooks/useClientManager.test.ts` — 필터 적용 시 페이지 리셋·항목별 누적과 해제·초기화·검색과 병용·필터용 마스터 로딩 (5케이스)

### 비고
- 주소·연락처는 AES-256-GCM 암호문 저장이라 DB 부분 일치 검색이 불가능해 필터 대상에서 제외했다. 거주지 조건은 행정동 마스터로 고른다
- 프론트·Cloud Run API 양쪽에 걸친 변경 — API를 먼저 배포해야 필터가 실제로 동작한다

## Phase 64 — 잘못된 날짜 쿼리 · 삭제분 실적 잔재로 인한 API 500 수정 🐛

> 2026-08-06

### Fixed
- 조회 기간에 5자리 이상 연도가 섞이면 실적·상담 목록 조회가 500으로 실패하던 문제 (Sentry `PERFORMANCE-MANAGEMENT-API-6`) — `<input type="date">`가 HTML 표준상 5자리 이상 연도를 유효값으로 허용해 연도 오타가 섞인 `202601-07-31`이 그대로 전송되고, 검증 없이 `new Date()`를 거쳐 Prisma 인자 변환에서 터졌다. 날짜 형식(4자리 연도)과 실재 여부(`2026-02-30`처럼 굴러가는 날짜)를 함께 보는 공용 검증기를 두고 400으로 차단 (`api/src/lib/dateParam.ts`, `api/src/routes/performanceRecords.ts`, `api/src/routes/counseling.ts`)
- 같은 조회 경로에서 `recordType`·`type`·`limit`·`offset`에 잘못된 값이 오면 500이 나던 문제 — 목록 쿼리 전체를 zod로 검증하고, 빈 문자열 쿼리(`?from=`)는 기존처럼 미지정으로 취급
- 실적이 모두 삭제된 이용자를 지울 때 500으로 실패하던 문제 (Sentry `PERFORMANCE-MANAGEMENT-API-7`) — soft delete 확장이 `count()`에 `deletedAt: null`을 주입해 삭제 사전 체크가 0건으로 통과한 뒤, 남아 있는 행 때문에 복합 테넌트 FK(`performance_records_organizationId_clientId_fkey`, `onDelete: NoAction`)가 삭제를 막았다. 활성 실적·상담은 그대로 409로 차단하고, 남은 삭제분은 같은 트랜잭션에서 정리한 뒤 이용자를 삭제 (`api/src/services/clientService.ts`)
- 이용자 삭제 사전 체크 `count`에 누락돼 있던 `organizationId` 조건 보강

### Changed
- 실적 조회·통계 기간 입력에 상한(`max=9999-12-31`)과 입력 게이트를 함께 적용 — `max` 속성만으로는 `value`·`onChange`가 막히지 않아 잘못된 값이 상태에 들어가므로, 4자리 연도가 아닌 입력은 상태 반영 자체를 차단 (`src/lib/dateUtils.ts`, `RecordEntryPage`, `StatisticsDashboard`)
- `exports`·`statistics` 라우트에 흩어져 있던 날짜 정규식 사본 4벌을 공용 검증기로 통일

### Tests
- `api/src/__tests__/performanceRecordsGet.routes.test.ts` — 5자리 연도·존재하지 않는 날짜·알 수 없는 `recordType`·비숫자 `limit`의 400 처리와 빈 문자열 하위호환 (5케이스)
- `api/src/__tests__/counseling.routes.test.ts` — 날짜·`type` 검증과 정상 범위 필터 적용 (3케이스)
- `api/src/__tests__/clients.routes.test.ts` — soft delete 실적만 남은 이용자 삭제 시 트랜잭션 수행·기관 스코프 검증 (1케이스)
- `src/__tests__/lib/dateUtils.test.ts` — 날짜 입력 게이트 (4케이스)

## Phase 63 — 출석부 명단 추가 패널: 액션 고정 · 서버 검색 전환 🧾

> 2026-07-29

### Changed
- 출석부 "이용자 추가" 패널을 flex 컬럼으로 재구성 — 헤더·검색창·하단 액션을 고정하고 후보 목록만 스크롤. 후보가 많아도 `취소`/`추가` 버튼이 패널 바닥에 그대로 남고, 선택 인원 수를 액션 바에 표시 (`src/components/admin/EnrollmentPanels.tsx`)
- 후보 목록을 전량 로딩 → **서버 페이지 검색**으로 전환. `getClients({ status, search, page, limit: 50 })`로 한 페이지(50건)씩 조회하고 검색은 200ms 디바운스 후 서버에 위임(이름·이용자번호 부분일치). 응답 크기·렌더 노드가 기관 이용자 수와 무관하게 일정해짐. 하단 "더 보기"로 다음 페이지 append, 늦게 도착한 이전 검색 응답은 요청 순번으로 폐기
- 한 페이지가 전부 기등록자면 표시할 후보가 나올 때까지 최대 5페이지까지 자동으로 이어 조회 (빈 목록으로 보이는 문제 방지)
- 선택 상태를 `Set<id>` → `Map<id, ClientListItem>`로 변경 — 검색어를 바꿔 후보 목록이 교체돼도 선택한 이용자를 칩으로 유지·해제 가능
- `EnrollmentManager`의 이용자 전량 선로딩(`getClients({status:'active'})`) 제거 — 출석부 관리 진입 시 명단만 조회 (`src/components/admin/EnrollmentManager.tsx`)

### Tests
- `src/__tests__/components/EnrollmentAddPanel.test.tsx` 신설 (10케이스) — 첫 페이지만 조회, 서버 search 파라미터 전달, 기등록자 제외, 기등록자만 있는 페이지의 자동 추가 조회, 더 보기 append, 검색 교체 후 선택 유지, Enter 연속 선택, `addEnrollments` payload

## Phase 62 — 이용자 등록 UX 개선 · API 캐시 반영 지연 수정 🐛

> 2026-07-24

### Added
- 이용자 아바타를 성별·나이대 이모지(👴/👵/👨/👩/👦/👧)로 표시 — 성별·생년월일 정보가 없으면 이름 첫 글자로 폴백 (`src/types/client.ts`, `ClientDetailPanel`, `ClientListView`)

### Changed
- 생년월일 입력을 마스크형 텍스트로 전환 — `19620921` 입력 시 `1962-09-21`로 자동 포맷 (`ClientCreateModal`, `ClientDetailPanel`, `ClientDetailPage`)

### Fixed
- 신규 이용자·단체 등록 모달에서 한글 자모 입력 시 포커스가 닫기(X) 버튼으로 튀던 문제 — 모달 자동 포커스가 헤더 버튼이 아니라 첫 입력 필드를 잡도록 수정 (`src/components/common/Modal.tsx`)
- 신규 사업 등록이 즉시 반영되지 않고 뒤늦게 나타나던 문제 — API 응답 캐시가 ①mutation 성공 이후에 무효화하도록, ②진행 중이던 조회가 무효화 이후 stale 데이터를 캐시에 남기지 않도록 경로(base) 단위 추적으로 수정 (`src/lib/api/client.ts`)
- 임포트(`/import/*`)가 대상 도메인(`/categories`·`/users`) 목록 캐시까지 무효화하도록 확장

## Phase 61 — 보안 개선 보고서 P0·P1 일괄 반영 🔐

> 2026-07-11

2026-07-11 개선 보고서의 P0(다기관 격리 결함) 2건과 P1(권한·CI/CD·백업) 6건을 반영. 코드 검증 결과 보고서 주장 대부분이 사실로 확인됨.

### Security (P0)
- **로그아웃·계정 전환 시 캐시 격리**: API 응답 캐시가 URL만 키로 사용해 같은 브라우저에서 계정을 바꾸면 이전 사용자 데이터가 최대 5분 표시될 수 있던 문제 → `clearApiCache()` 신설, apiFetch 진입 시 소유자(uid) 대조 자기 치유, 진행 중 revalidate 부활 차단, `getMe()` network-only 전환, React Query 캐시 동시 정리 (`src/lib/api/client.ts`, `src/hooks/useAuth.tsx`)
- **상담 수정의 교차 기관 이용자 연결 차단**: PATCH가 새 `clientId`의 기관 소속을 검증하지 않아 타 기관 이용자를 자기 기관 상담에 연결할 수 있던 문제 → 생성과 동일한 기관 검증을 수정 경로에 적용 (`api/src/routes/counseling.ts`)

### Security (P1)
- **페이지 권한 서버 집행**: adminPagePermissions(none/read/write)가 UI 숨김에만 쓰이던 것을 `requirePagePermission` 미들웨어로 API에서도 집행. clients 쓰기/조회, enrollments 등록·제거에 적용. 모바일 입력 공유 API(performance-records·counseling)는 제외 (`api/src/lib/pagePermissions.ts`, `api/src/middleware/auth.ts`)
- **오프라인 실적 보관함 사용자별 격리**: 고정 localStorage 키 → uid별 키로 분리, 로그아웃 시 메모리 정리, 동기화 전 소유자 재검증, 서버 거부(403/404) 드래프트 자동 소거 (`src/store/useOfflineQueueStore.ts`)
- **슈퍼관리자 강등 즉시 회수**: 강등 시 `revokeRefreshTokens` 호출 + Functions 특권 5곳에 최신 클레임 재조회(`assertSuperAdmin`) 적용 — stale 토큰으로 최대 1시간 특권 호출 가능하던 창 제거 (`api/src/routes/superAdmins.ts`, `functions/src/helpers.ts`)

### CI/CD & Ops (P1)
- **배포를 CI 성공에 종속**: deploy 워크플로를 workflow_run(CI 성공) 트리거로 전환, CI에 API·Functions build 단계 추가
- **보안 감사 확대**: api/ 포함(기존 사각지대 moderate 27건 가시화), 실행 실패·High 취약점 fail-closed, Dependabot /api 등록
- **Storage Rules 테스트·배포**: storage-tests 신설(11케이스), CI 단계 추가, 배포 대상에 storage 포함
- **PostgreSQL 주간 자동 백업**: GitHub Actions cron → GCS 업로드·체크섬·12개 보존·Discord 실패 알림 (`.github/workflows/pg-backup.yml`) — **`DATABASE_URL` GitHub 시크릿 등록 필요**

---

## Phase 60 — 사업 단위 이름 중복 규칙 완화 🏷️

> 2026-07-09

### Fixed
- **사업 단위 이름 중복 검사 과다 차단**: 부모·계층이 달라도 최말단(leaf) 이름이 같으면 회계연도 전체에서 409로 막히던 문제. 서로 다른 소분류/사업 아래의 동일 이름(간식비·강사료 등)을 쓸 수 없었다 → 중복 검사를 **같은 상위 항목(parentId) 아래로만** 한정. 신규 생성·이름 변경·엑셀 일괄 등록 3경로 모두 수정하고, 오류 문구를 "같은 상위 항목 아래에…"로 바꿔 원인을 명확히 함 (`api/src/services/categoryService.ts`)

---

## Phase 59 — 사업 일괄 작업 · 의견 디스코드 알림 · 사이드바 접기 🧰

> 2026-07-07

사업 관리에 일괄 삭제·수정을 추가하고, 의견 접수 디스코드 알림을 Cloud Run API로 이식. 캐시 무효화 레이스를 수정하고 관리자 사이드바 접기를 도입.

### Added
- **사업 일괄 삭제·수정**: 사업 관리 목록에 관리자용 다중 선택 체크박스 추가. ① 일괄 삭제 — 실적·출석부 등록명단·하위 항목이 걸린 사업은 건너뛰고 사유 리포트(`POST /categories/bulk-delete`) ② 일괄 수정(화면) — 목표치·무료유료·활성 상태 공통값 적용(`POST /categories/bulk-update`) ③ 일괄 수정(엑셀) — 업로드 upsert 모드로 기존 값 덮어쓰기(추경용), 템플릿 상태 열 추가·빈 칸은 변경 안 함 (`src/components/admin/CategoryBulkEditModal.tsx`, `api/src/services/categoryService.ts`)
- **의견 접수 디스코드 알림**: functions의 `sendDiscordAlert`를 Cloud Run API로 이식(`api/src/lib/discord.ts`). 로그인 의견·비로그인 공개 문의 생성 시 fire-and-forget 알림 — 기관 신청 알림과 동일 웹훅·톤. `DISCORD_WEBHOOK_URL` 미설정 시 no-op
- **관리자·슈퍼관리자 사이드바 접기**: 데스크톱에서 사이드바를 아이콘만 남기고 접는 토글 추가, localStorage로 상태 유지 (`src/components/admin/AdminLayout.tsx`, `src/components/superAdmin/SuperAdminLayout.tsx`)

### Fixed
- **캐시 무효화 후 stale 데이터 부활 레이스**: 일괄 업로드 등 mutation 직후 목록이 갱신되지 않던 문제. cache-hit이 띄운 백그라운드 revalidate가 자신이 시작된 뒤 일어난 무효화를 stale 값으로 되살리던 레이스 → 무효화 시퀀스를 추적해 시작 이후 무효화된 키는 캐시에 쓰지 않도록 수정 (`src/lib/api/client.ts`)

---

## Phase 58 — users 미러 제거 · 기관 신청 워크플로 PostgreSQL 이관 🗄️

> 2026-07-06

사용자·기관의 이중 저장(Firestore 미러)을 걷어내고 정본을 PostgreSQL 단독으로 확정. 가입·클레임·복원·공지·기관 신청 흐름을 Cloud Run API로 이관하고, Firestore는 알림·배치 함수 호환을 위한 서버 유지 미러로만 남긴다. 계획서: [docs/plans/2026-07-06-users-mirror-removal-and-org-workflow-pg.md](docs/plans/2026-07-06-users-mirror-removal-and-org-workflow-pg.md)

### Changed
- **users Firestore 미러 완전 제거**: 사용자 정본을 PG 단독으로 확정하고 Firestore `users` 컬렉션을 소멸(rules 전면 deny). Custom Claims는 `setCustomClaims` 트리거 대신 API가 쓰기 시점에 직접 설정. 가입은 `POST /api/users/join`(uid당 시간당 5회 제한), 슈퍼관리자 관리·복원·공지·FCM 토큰 저장을 REST로 이관 (`api/src/routes/{users,superAdmins,notifications}.ts`)
- **기관 신청 워크플로 PG 이관**: 기관 정본을 PG(`OrgStatus` enum + 워크플로 필드)로 전환. 신청 접수·승인·반려·복구·초대코드·좌표를 `/api/organizations/*` 단일 창구로 통합. Firestore 기관 문서는 알림(notifyNewApplication)·알림톡·배치 스케줄러 호환을 위한 서버 미러로 유지 (`api/src/routes/organizations.ts`, `api/src/services/organizationService.ts`)
- **삭제된 Cloud Functions 10종**: setCustomClaims·joinOrganization·trackFirstEmployee·notifyRoleChange·onUserDelete·restoreUser·disableUser·sendAdminNotice·submitOrgApplication·autoVerifyDocument (로직을 API로 흡수하거나 폐기)

### Fixed
- **무소속 사용자 로그인 루프**: 기관 나가기 후 PG에 무소속으로 남은 사용자가 `GET /users/me`에서 `orgGuard` 403을 받아 강제 로그아웃 루프에 빠지던 문제 → `meHandler`를 `orgGuard` 앞에 등록해 무소속도 본인 정보를 받도록 수정 (`api/src/routes/index.ts`)

### Removed
- **AI 자동심사(autoVerifyDocument) 폐기**: 결과를 Firestore에만 기록하는 트리거라 PG 정본과 양립 불가 → 전건 수동 심사 + 슈퍼관리자 화면의 AI 재분석(ocrDocument 유지)·`PATCH /:id/ai-verify` 저장으로 전환

---

## Phase 57 — 데이터 경계 단일화 + 직원 홈·오프라인 출석 일괄 배포 🧭

> 2026-07-06

users/organizations 이중 저장의 쓰기 경로를 서버로 일원화(치명 취약점 2건 봉합)하고, 그간 보류했던 직원 홈 대시보드·출석 오프라인 지원·회계연도 KST 통일·미완 소기능 정리를 함께 배포. 계획서: [docs/plans/2026-07-06-data-boundary-unify.md](docs/plans/2026-07-06-data-boundary-unify.md) 외 같은 날짜 plans/ 4건.

### Security
- **가입 등록의 역할·기관 위조 차단**: `POST /api/users`가 body의 `role`·`organizationId`를 그대로 신뢰해, 인증된 아무 계정이나(예: 퇴사 직원) 임의 기관의 admin으로 자기등록할 수 있던 문제 수정. 서버가 Firestore 가입 문서(rules상 서버만 기록 가능)를 정본으로 읽어 등록 (`api/src/routes/users.ts`)
- **제거된 직원의 API 접근 잔존 차단**: 슈퍼관리자 기관관리의 직원 제거가 Firestore 문서만 삭제해 PG 행이 남고, 제거된 직원의 API 접근(이용자 PII 포함)이 계속 유효하던 문제. `PATCH /api/users/:id/remove-from-org` 신설 — PG 소속 해제 + Firestore 미러 삭제 동시 처리 (`api/src/services/userService.ts`)

### Fixed
- **기관 나가기 복구**: 더보기의 기관 나가기가 Firestore `deleteDoc` 직접 호출(rules상 일반 사용자 거부)로 **항상 실패**하던 문제 → REST `leaveOrg()` 전환. leave-org가 Firestore 미러 문서를 안 지워 초대 코드 재가입이 "이미 소속" 에러로 막히던 문제도 함께 해소
- **재가입 시 소속 미갱신**: 기존 사용자가 다른 기관에 재가입해도 PG `organizationId`가 안 바뀌던 upsert 버그 수정. 같은 기관 재시도는 status를 유지해 차단(disabled/resigned) 우회를 막고, 사전등록(preRegistered) 팀 배정도 PG에 반영
- **기관 정보 수정의 REST 화면 미반영**: 관리자 설정·슈퍼관리자 기관 수정이 Firestore만 갱신해 REST를 읽는 화면(직원 헤더 등)에 옛 기관명이 남던 문제 → `PATCH /organizations/me`·`/:id`가 PG 갱신 + Firestore 미러를 함께 처리하는 단일 창구로 통합
- **회계연도 기준 시간대 통일**: 프론트(로컬 시간대)와 API(UTC)가 연말·연초에 서로 다른 회계연도를 계산하던 문제 → `shared/fiscalYear.ts` KST 단일 구현으로 통일 (양쪽 re-export/sync)

### Added
- **직원 홈 오늘 현황 대시보드**: 오늘 등록 건수·수혜 인원 KPI, 유형별 칩, 최근 실적 5건, 실적 입력 바로가기 (`src/components/employee/TodayDashboard.tsx`)
- **출석 체크 오프라인 지원**: 오프라인 상태의 일괄 출석 저장을 큐에 적재하고 "대기" 배지로 표시, 재접속 시 자동 동기화·배너 안내 (`src/components/employee/InstructorAttendancePage.tsx`, `src/lib/api/performance.ts`)
- **관리자 사이드바 직원 수 배지** (`src/hooks/useAdminBadges.ts`)

### Changed
- **사용자·기관 데이터 경계 확정**: 사용자 소속·역할·상태 = PostgreSQL 정본, 기관 신청 워크플로·초대 코드 = Firestore 정본. 슈퍼관리자 멤버 목록·멤버 수 조회를 REST(PG)로 전환하고, `src/lib/firestore/users.ts`는 Firestore가 정본인 예외(fcmToken·승인 흐름 admin 조회)만 유지. 경계 문서 §7 신설 (`docs/FIRESTORE_BOUNDARY.md`)

---

## Phase 56 — 보안 후속 수정 (실적 기관 격리·Kakao 키 노출) 🛡️

> 2026-07-06

Phase 55 리메디에이션 후속. 실적 등록 경로의 참조 엔티티 기관 격리 구멍과 주소조회 에러 응답의 Kakao API 키 노출을 봉합. 계획서: [docs/plans/2026-07-06-security-fix-org-validation-kakao-key.md](docs/plans/2026-07-06-security-fix-org-validation-kakao-key.md)

### Security
- **실적 등록 시 참조 엔티티 기관 소속 검증**: 단건 등록·STAFF 일괄 등록에서 `clientId`/`partnerId`/`participantUserId`가 요청 기관 소속인지 검증. `PerformanceRecord`의 FK가 `organizationId`로 스코프되지 않아 타 기관 ID도 저장되던 격리 구멍을 봉합 — 이후 조회·CSV에서 타 기관 이용자 PII가 복호화·노출되던 경로 차단 (`api/src/services/performanceRecordService.ts`)
- **주소조회 실패 응답의 Kakao API 키 노출 제거**: 인증 실패(503) 응답 본문에 담기던 `keyPrefix`·`keyLength`·`kakaoDetail`을 제거하고, 진단 정보는 서버 콘솔 로그로만 유지 (`api/src/routes/addressLookup.ts`)

---

## Phase 55 — 전면 개선 리메디에이션 (P0~P8) 🛡️

> 2026-07-03

30년차 시니어 관점의 전영역 코드 리뷰(종합 7.9/10)에서 도출된 결함을 단계별(P0~P8)로 해소. 계획서: [docs/plans/2026-07-03-full-remediation-plan.md](docs/plans/2026-07-03-full-remediation-plan.md)

### Security
- **실적 내보내기·이용자 통계 역할 스코프 적용**: `GET /api/exports`(실적 CSV)와 `GET /api/statistics/by-client/:clientId`가 기관(organizationId) 경계는 지키되 기관 **내부** 역할 경계를 적용하지 않아, 강사/팀장이 담당 밖 이용자의 실명·연락처·주소에 접근할 수 있던 문제 수정. 목록 API와 동일한 `scopeCategoriesForRole`/팀 스코프 검증 재사용 (`api/src/routes/exports.ts`, `api/src/services/statisticsClientService.ts`)
- **Firestore 규칙 강화**: orgAdmin의 사용자 문서 update에서 `organizationId`·`role`·`status` 변경을 `affectedKeys()`로 봉쇄. 멀티테넌트 격리·역할 게이트를 검증하는 규칙 유닛 테스트(`@firebase/rules-unit-testing`) 23건 신규 추가 (`firestore.rules`, `firestore-tests/`)
- **이메일 HTML 이스케이프**: 피드백 답변 메일의 사용자 입력 보간부 이스케이프로 저장형 HTML 주입 차단 (`api/src/routes/feedbacks.ts`)
- **superAdmin 체험 모드 감사 로그 확대**: `x-sa-test-role` 조회(GET) 경로도 감사 로그에 기록 (`api/src/middleware/auth.ts`)

### Fixed
- **Firestore 백업 실패 경보**: `backupFirestore`가 export 실패를 조용히 삼키던 문제를 Sentry/Discord 경보 + 에러 재전파로 수정하고, 백업 버킷명을 검증 (`functions/src/backupFirestore.ts`)

### Added
- **서버 상태 관리에 TanStack Query 도입**: `QueryClientProvider` 기반 마련 후 `useMyOrganization`을 파일럿 전환(4개 화면이 단일 queryKey로 기관 조회 공유). 나머지 매니저 훅은 점진 이관 (`src/lib/queryClient.ts`, `src/hooks/useMyOrganization.ts`)
- **접근성 공용 Modal 프리미티브**: 포커스 트랩·`role="dialog"`·`aria-modal`·Escape·포커스 복원·스크롤 잠금을 캡슐화한 `<Modal>` 신규. ClientCreateModal·PartnerCreateModal 이관 (`src/components/common/Modal.tsx`)
- **라우트 단위 ErrorBoundary**: 페이지 크래시가 전체 화면을 대체하지 않도록 라우트별 격리
- **CI 안전망 강화**: functions 테스트(90건) CI 편입, 커버리지 수집·게이트 실질화, Cloud Run API 배포 워크플로 신설, Docker 비루트 실행·`concurrency` 그룹 추가 (`.github/workflows/`)

### Changed
- **저장소 위생 정리**: 추적되던 산출물 잔재(`out.txt`·`test_audit.txt`·`eslint_out.json`·`scratch/`·`tailwind_v4_refactor.js`) 추적 해제, `.gitignore` 정합화
- **운영 문서 갱신**: `OPERATIONS.md`·`ROLLBACK.md`의 함수명 드리프트 수정 및 Cloud Run 롤백 절차 추가
- **에뮬레이터 테스트 개선**: 가입 로직을 추출해 테스트의 구현 복제 제거

---

## Phase 54 — 사용 설명서 현행화·초대 흐름 보강·공휴일 API 복구 📖

> 2026-06-18

### Fixed
- **사용 설명서 콘텐츠 현행화**: 이전 프로그램(차량 운행일지) 잔재로 남아 있던 사용 설명서를 실적관리 기능(실적 현황판·이용자/단체/사업 관리·실적 5유형 입력·출석부·통계·마스터 데이터 등)에 맞게 전면 재작성 (`public/data/manualSections.json`)
- **초대코드 유실 버그 수정**: `?code=` 보존 로직이 인증 사용자 전용 `AppContent`에 있어 비인증 초대 수신자에게 코드가 저장되지 않던 문제를, 라우팅·인증 분기 이전 시점(`main.tsx`)으로 이전해 해결. 비인증+초대코드 진입 시 로그인 화면으로 자동 유도
- **공휴일 API 503 복구**: `/api/holiday` 라우트가 Cloud Run으로 이전될 때 누락됐던 `HOLIDAY_API_KEY`를 Secret Manager 시크릿으로 등록·바인딩. 공휴일 동기화 함수 수동 트리거로 Firestore 캐시(2026·2027) 재생성

### Docs
- **CLAUDE.md**: Cloud Run 민감값 env 목록에 `HOLIDAY_API_KEY` 추가

---

## Phase 53 — 권한 경계 보강·서비스 모듈 분리·품질 정리 🛡️

> 2026-06-17

### Security
- **강사 권한 경계 보강**: 실적 단건·일괄 입력 검증이 `instructorUserIds`를 반영하지 않아 강사 전용 사업 제한이 느슨했던 문제 수정. 조회 스코프도 `categoryId` 쿼리가 역할 담당 범위를 덮어쓰지 않도록 `AND` 결합. 단건/일괄(집계·개별·단체)/조회 권한 회귀 테스트 추가 (`performanceRecordService`·`performanceBulkService`)

### Changed
- **API 서비스 모듈 분리**: `clientService`(1000→365줄), `statisticsService`(766→14줄)를 도메인 단위 모듈로 분리하고 기존 파일은 배럴 re-export로 공개 import 경로 유지 (`clientShared`·`clientScope`·`clientBulkService`·`clientProfileService`, `statisticsPerformanceService`·`statisticsClientService`·`statisticsActivityService`)
- **번들 경고 해소**: `excelExport`를 통계 대시보드에서도 동적 import로 통일해 `INEFFECTIVE_DYNAMIC_IMPORT` 경고 제거, 독립 청크 분리

### Fixed
- **저장공간·캐시 오류 안내 `alert()` → `toast`**: 비-React 모듈(`firebase.ts`)의 QuotaExceeded·캐시 복구 안내를 react-hot-toast 동적 import로 교체
- **접근성 키보드 포커스 E2E flaky 안정화**: 첫 Tab이 body에 머무는 경우를 고려해 인터랙티브 요소 도달까지 재시도

### Docs
- **CLAUDE.md 스택 버전 정정**: Vite 7→8, TailwindCSS v3→v4, Node 24 Rollup 빌드 제약 완화(Vite 8 전환으로 해소)
- 품질 개선 계획서 추가 (`docs/plans/2026-06-17-quality-improvement-plan.md`)

### Chore
- lint 대상에서 `coverage/` 제외, 불필요한 `eslint-disable` 제거 (경고 0건)

---

## Phase 52 — 개인정보 암호화·시크릿 관리·배포 안정화 🔐

> 2026-06-12

### Security
- **이용자 연락처·주소 AES-256-GCM 암호화**: `ClientProfile.phone/address`를 애플리케이션 레벨에서 암호화 저장 (`api/src/lib/pii.ts` + Prisma `$allOperations` 확장). 기존 평문 16건 백필 완료, 운영 DB 평문 잔여 0건. `birthDate`는 중복탐지 DB 필터·연령통계 의존으로 평문 유지(근거 주석 참조)
- **Cloud Run 시크릿 → Secret Manager 이전**: `DATABASE_URL`·`KAKAO_REST_API_KEY`·`SENTRY_DSN_API`를 평문 env-vars에서 시크릿 참조로 교체, `PII_ENCRYPTION_KEY` 신규 발급 (`api/scripts/migrate-secrets-to-secret-manager.sh`)

### Fixed
- **Cloud Run graceful shutdown**: SIGTERM 수신 시 진행 중 요청 완료 후 Prisma 연결 정리 — 배포 중 요청 끊김·트랜잭션 강제 롤백 방지

### Changed
- **DB 스키마**: `client_profiles.phone/address` 컬럼 VarChar → TEXT (암호문 길이 수용)

---

## Phase 51 — 보안 점검 및 취약점 일괄 해소 🔒

> 2026-06-10

### Security
- **의존성 취약점 일괄 패치**: react-router(비인증 RCE 등 high 6건), protobufjs, shell-quote 등 루트·api·functions 전 영역 high/critical 0건 달성
- **xlsx 교체**: 패치 중단된 npm판 → SheetJS 공식 배포판 0.20.3 (Prototype Pollution·ReDoS 해소)
- **기관 가입 신청 스팸 방어 복원**: 임시 해제됐던 Rate Limit(이메일당 1시간 3회)·중복 신청 차단 재활성화 + 단위 테스트 6건
- **관리자 알림 이메일 환경변수화**: 하드코딩 제거 (`ADMIN_NOTIFY_EMAIL`)

### Fixed
- **웹푸시 클릭 이동 버그**: FCM webpush fcmOptions의 잘못된 `_link` 필드를 `link`로 교정 — 알림 클릭 시 URL 이동 정상화

---

## Phase 50 — 플랫폼 운영 대시보드 📈

> 2026-06-07

### Added
- **크로스-기관 운영 집계 API**: 슈퍼관리자 전용 `GET /platform-stats/overview` 엔드포인트 추가 — 전체 기관 KPI(기관·사용자·이용자·사업·실적 수), 실적 유형 분포, 최근 12개월 추이, 이용자 성별 분포, 실적 상위 기관/사업, 기관 규모 버킷 집계 (`requireSuperAdmin` 게이트로 `organizationId` 격리 우회)
- **운영 대시보드 UI**: 슈퍼관리자 화면에 `OperationsDashboard` 추가 — 차트·KPI 카드로 플랫폼 전반 현황 시각화

### Changed
- **Cloud Functions 정리**: `apiHealthCheck`·`rateLimit`·`verifyHelpers` 정비 및 관련 운영 문서 갱신

---

## Phase 49 — Sentry 모니터링 최적화 📊

> 2026-05-17

### Changed
- **트레이스 샘플링 감소**: `tracesSampleRate`를 1.0(100%)에서 0.3(30%)으로 감소하여 클라이언트 오버헤드 및 Sentry 비용 절감
- **트레이스 전파 범위 한정**: `tracePropagationTargets`를 자체 도메인으로 제한하여 외부 API로의 불필요한 Sentry 헤더 전송 차단
- **비즈니스 에러 확정적 필터링**: `beforeSend` 훅에서 의도된 비즈니스 에러를 `ignoreErrors`와 이중으로 차단
- **노이즈 패턴 보강**: 브라우저 확장 프로그램의 `autocomplete-textarea` Custom Element 중복 등록 에러 필터링 추가

---

## Phase 48 — 성능 최적화 및 타입 안정성 패치 🚀

> 2026-05-15

### Changed
- **기관 조회 제한 상향**: 시스템 관리자의 기관 목록에서 누락되는 데이터가 없도록 `ORG_LIST_LIMIT`을 100에서 500으로 상향 조정
- **관리자 대시보드 성능 최적화**: 슈퍼관리자의 기관 목록 조회 시 `limit(500)` 안전장치 유지
- **타입 시스템 정비**: 중복 인터페이스를 `src/types/` 디렉터리로 통합 분리하여 타입 일관성 확보
- **초기 번들 사이즈 최적화**: 릴리즈 노트와 매뉴얼 데이터를 JSON으로 분리하고 Lazy Loading 적용 (메인 번들 약 60KB+ 축소)
- **백엔드 모놀리식 모듈 분할**: `computeDashboardStats` 헬퍼 및 섹션 모듈 분할, 비즈니스 로직을 순수 함수로 추출하여 유지보수성 향상

---

## Phase 47 — 로그인/인증 안정성 패치 🛡️

> 2026-05-15

### Fixed
- 로그인 시 토큰 Claims 갱신 과정에서 발생할 수 있는 무한 로딩 버그 수정 (백그라운드 갱신 처리 및 fire-and-forget 방식 적용)

---

## Phase 45 — 아키텍처 정리 및 프로젝트 품질 대규모 개선 🧹

> 2026-05-06

### Added
- 핵심 백엔드 비즈니스 로직에 대한 유닛 테스트(Unit Test)를 대거 추가하여 테스트 커버리지 대폭 확대 (전체 50개 테스트 통과)
- `scripts/generate-functions-doc.ts`를 도입하여 Cloud Functions API Reference 문서 자동 생성 파이프라인 구축

### Changed
- 프론트엔드 대형 컴포넌트의 핵심 비즈니스 UI를 각각 독립적인 서브 컴포넌트로 분리하여 기술 부채 해소
- 프로젝트 최상단 디렉터리 임시 파일 정리 및 `.gitignore` 처리

---

## Phase 44 — CI/CD 자동 배포 파이프라인 구축 🚀

> 2026-04-26

### Added
- GitHub Actions 기반의 프로덕션 CI/CD 자동 배포 파이프라인 구축 (`deploy.yml` 작성 및 연동 완료)
- GitHub 저장소 Secrets 연동을 통해 Firebase Hosting 및 Functions 무중단 배포 자동화
- 에이전트 전용 프리-커밋(Pre-commit) 문서 갱신 워크플로우 추가

### Changed
- 배포 프로세스 전환: 기존 로컬 PC에서의 수동 `firebase deploy` 방식에서 GitHub Actions 기반으로 전면 교체

---

## Phase 42 — 데이터 분석 확장 및 대시보드 차트 수정 📊

> 2026-04-18

### Added
- 대시보드 통계 계산 시 조직별(Org-Specific) 데이터 필터링/캐싱 지원

### Changed
- `useServiceDashboard.ts` 훅 구조체 개편 및 캐싱 데이터 불러오기 성능 고도화

### Fixed
- 차트 내 툴팁에서 데이터를 표시하지 못하던 렌더링 누락 버그 패치

---

## Phase 41 — 데이터 검증 강화 및 쿼리/대시보드 성능 고도화 🚀

> 2026-04-17

### Added
- Zod 스키마 기반 데이터 유효성 검증 계층 도입

### Changed
- **대시보드 렌더링 아키텍처 개편**: 탭 기반 네비게이션 도입으로 대시보드 초기 로드 가독성 향상
- **Firestore 쿼리 비용 최적화**: 클라이언트사이드 필터링 로직을 서버사이드 `where` 쿼리로 대체하여 N+1 이슈 및 대규모 읽기 과금 방지
- Recharts 모듈의 수동 청크(Manual Chunk) 및 지연 로딩 전략 보강

### Fixed
- 예약 일괄 처리 시 `Promise.all`로 발생하던 비원자성 이슈를 `writeBatch` 기반 패턴으로 수정

---

## Phase 40 — 대규모 리팩토링 및 아키텍처 고도화 🏗️

> 2026-04-17

### Added
- 슈퍼관리자 대시보드 상태 관리 훅 도메인 단위 분할 (React 리렌더링 성능 대폭 개선)

### Changed
- **컴포넌트 SRP(단일 책임 원칙) 강화**: 1,000라인 이상의 컴포넌트를 기능별 서브 컴포넌트로 분해
- **비즈니스 로직 캡슐화**: Firestore 접근 및 데이터 가공 로직을 UI 영역에서 완전히 분리하여 순수 함수 및 전용 훅으로 이전
- **Firestore 에러 핸들링 표준화**: 모든 데이터 접근 레이어에 `try-catch` 및 Sentry(`captureError`) 기반의 공통 에러 모니터링 패턴 적용
- **대시보드 성능 최적화**: 20여 개 컴포넌트에 `React.memo` 및 `useMemo` 적용하여 렌더링 성능 대폭 개선
- **타입 시스템 정교화**: 코드베이스 전반의 `any` 타입을 구체적인 인터페이스 및 제네릭으로 교체

---

## Phase 38 — 코드 품질 강화 & 아키텍처 개선 🏗️

> 2026-03-22~23

### Changed
- `any` 타입 전면 정리: recharts formatter/콜백, 테스트 파일 mock, Firestore 데이터 등 → 구체 타입으로 치환
- ESLint `@typescript-eslint/no-explicit-any` 규칙 `warn`으로 활성화 + 잔존 경고 정리
- 상태 관리 Zustand 마이그레이션: `ThemeContext` → `useThemeStore`, `FontSizeContext` → `useFontSizeStore`
- CI에 E2E(Playwright) 테스트 통합
- 서비스 대시보드 리팩토링: 차트 7개 서브 컴포넌트 분리 + `useServiceDashboard.ts` 훅 추출
- 피드백 관리 훅 추출 (`useFeedbackManagement.ts`)

### Fixed
- TypeScript 컴파일 에러 전수 해결 (`any` 리팩토링 후속)
- CI 파이프라인 안정화: E2E 테스트 CI 환경 분기 처리
- Sentry 모니터링 노이즈 개선: 비즈니스 로직 예외 필터링 추가

---

## Phase 37 — 카카오 알림톡 연동 & 운영 개선 📱

> 2026-03-16

### Added
- 카카오 알림톡 발송 시스템 (`sendAlimtalk.ts` — 알리고 API + Cafe24 PHP 프록시 경유)
- 미활성 기관 일괄 알림톡 발송 (`sendBulkReminder` onCall, superAdmin 전용)
- 기관 관리 UI에 미활성 기관 일괄 알림톡 발송 버튼

### Changed
- 의견 관리 사람별 그룹핑 정렬로 변경 (이메일 기준 그룹, 아코디언 UI, 이메일 복사)
- 릴리즈 노트에서 시스템 관리자 전용 항목 제거

---

## Phase 34 — 기능 추가 & 번들 최적화 & 운영 정비 🚀

> 2026-03-13

### Added
- FAQ 페이지 (`FAQPage.tsx` + `faqData.ts`)
- 업데이트 소식 페이지 (`ReleaseNotesPage.tsx` + `releaseNotes.ts`)
- 히트맵 그리드 공통 컴포넌트 (`HeatmapGrid.tsx`)
- ConfirmContext 전역 확인 모달 (`ConfirmContext.tsx`)
- Cloud Functions: `joinOrganization.ts`, `migrateCustomClaims.ts`, `rateLimit.ts`

### Changed
- JS 번들 최적화: 예산 이내로 감소 (코드 스플리팅, 미사용 라이브러리 정리)
- ESLint 정리 및 코딩 컨벤션 업데이트

---

## Phase 33 — 운영 품질 강화 & 서비스 성장 기반 📊

> 2026-03-12

### Changed
- CI/CD 워크플로우 수정: TypeScript 전환 후 잔존 `.js` 경로 → `.ts` 수정

### Fixed
- npm 보안 취약점 조치: `minimatch` High 7개 → `overrides`로 `>=9.0.5` 강제
- Firestore 인덱스 정리: 불필요한 복합 인덱스 삭제
- 테스트 안정화: `useConfirm` mock 누락 수정 (243개 테스트 전체 통과)

---

## Phase 31 — 서비스 안정성 강화 & 운영 개선 🏥

> 2026-03-11

### Added
- Cloud Functions Rate Limiting (`rateLimit.ts` — Firestore 기반 uid/IP별 요청 제한)
- 신규 승인 기관 타임라인 차트

---

## Phase 30 — 운영 개선 & 사용성 강화 & 컨텐츠 갱신 🛠️

> 2026-03-09

### Added
- 시스템 관리자 대시보드에 OCR vs 수동 입력 시계열 그래프
- 거절된 신청 → 보류(pending) 되돌리기 버튼
- 사용자 매뉴얼에 YouTube 영상 가이드 링크
- 기관 대시보드 테이블 컬럼별 정렬 기능

### Changed
- 랜딩 페이지 경고 메시지 통합
- 인앱 브라우저 첫 페이지 인앱 내 허용, 이후 외부 유도

---

## Phase 29 — 직원 목록 통합 뷰 👥

> 2026-03-07

### Changed
- 활성 직원 + 사전등록(가입 대기) + 비활성 직원을 단일 `unifiedList`로 통합
- `EmployeeManager.tsx` — 기존 3개 별도 섹션을 1개 통합 목록으로 전면 재작성
- 통합 검색: 모든 상태(활성/대기/비활성)에 검색 통합 적용

---

## Phase 28 — TypeScript 전면 전환 🔧

> 2026-03-07

### Changed
- 프론트엔드: 모든 `.jsx`→`.tsx`, `.js`→`.ts` 전환 (컴포넌트 62개 + 훅 21개 + 라이브러리 17개)
- Cloud Functions: `functions/src/` TypeScript ESM 전환, `tsconfig.json` 추가
- E2E 테스트: `.spec.js`→`.spec.ts` 전환 (8개 파일)
- 스크립트: `.js`→`.ts` 전환 (7개 파일), `tsx`로 실행

### Added
- 신규 훅 테스트 11개 + 라이브러리 테스트 4개 추가
- `TYPESCRIPT_MIGRATION.md` 전환 가이드 문서

---

## Phase 27 — 용어 통일 & UI 개선 🏷️

> 2026-03-07

### Changed
- "슈퍼 관리자" → "시스템 관리자" UI 텍스트 일괄 변경

---

## Phase 26 — Soft Delete 확장 & 사용자 관리 강화 🛡️

> 2026-03-07

### Added
- 사용자 Soft Delete: 기관 삭제 시 Firebase Auth 비활성화 + Firestore disabled 플래그
- `disableUser.ts` — 시스템 관리자 전용, Auth 비활성화 + Firestore 플래그
- `restoreUser.ts` — 비활성화된 사용자 복원 (Auth 재활성화 + Firestore 문서 복구)

---

## Phase 25 — 기관 정보 권한 분리 🔒

> 2026-03-05

### Changed
- 기관명·주소: 슈퍼관리자만 `OrgCard.tsx`에서 인라인 편집 가능
- 설정 페이지 기관 정보 필드 순서 재배치

---

## Phase 20 — 리팩토링 & 테스트 & 접근성 🔨

> 2026-02-27

### Changed
- `OrgApplicationPage` → `useOrgApplication.ts` 훅 추출
- `UserManual` → `manualSections.ts` 데이터 추출 (321줄→127줄)

### Added
- 순수 함수/훅 테스트 42개 추가 (74→116개, +57%)
- Cloud Functions `helpers.ts` — 구조화 로깅(`log()`) + HTTP/범용 에러 래퍼 (`wrapHttps`)
- `ConfirmModal` / `UserManual` — `role="dialog"`, `aria-modal`, `aria-labelledby` 추가

---

## Phase 19 — 보안 강화 & E2E 테스트 ✅

> 2026-02-27

### Added
- E2E 반응형 테스트 (`responsive.spec.ts`)
- E2E 접근성 테스트 (`accessibility.spec.ts`)
- E2E 성능 테스트 (`performance.spec.ts`)

### Changed
- Firestore Rules: `users` create 필드 검증, update 소유자+관리자 제한

---

## Phase 18 — 번들 최적화 & UX 개선 ✅

> 2026-02-27

### Changed
- Firebase 모듈 분할: `firebase/messaging` 동적 import, `manualChunks`로 auth/db/messaging 3분할
- Sentry 지연 로딩: 동적 `import()`로 초기 번들에서 분리 (78kB 별도 청크)
- Auth 페이지 Lazy Loading: 인증 7개 페이지 `lazyWithRetry` 코드 스플리팅
- index 청크 342kB → 204kB (**40% 감소**)

---

## Phase 17 — UX 정밀 개선 및 버그 수정 🎯

> 2026-02-27

### Added
- `ConfirmModal.tsx` — 브라우저 `prompt()`/`confirm()` 대체 모달 (텍스트 입력, 위험 동작 강조)

---

## Phase 15 — 문서 및 지식 관리 📚

### Added
- `README.md` 최신화
- `OPERATIONS.md` 운영 가이드
- `CONTRIBUTING.md` 기여 가이드
- `CHANGELOG.md` 변경 이력 (Keep a Changelog 형식)

---

## Phase 14 — 인프라 및 배포 자동화 ⚙️

### Added
- GitHub Actions CI/CD 파이프라인 (`ci.yml`, `deploy.yml`, `preview.yml`)
- Firebase Preview Channel로 PR별 스테이징 환경
- Dependabot 주간 의존성 보안 스캔
- `scripts/security-audit.ts` — npm 보안 감사 리포트

---

## Phase 12 — 운영 품질 강화 📈

### Added
- PWA 스크린샷 자동 생성 (`scripts/generate-screenshots.ts`)
- E2E 테스트 확대: `landing.spec.ts`(8개), `terms-privacy.spec.ts`(5개)
- 번들 크기 모니터링 (`scripts/check-bundle-size.ts`, JS 600KB / CSS 60KB 예산)

---

## Phase 11 — PWA 안전성 개선 및 보안 강화 🔧

### Changed
- PWA registerType `autoUpdate` → `prompt` 전환
- FCM SW 빌드 시 `.env` 자동 주입

---

## Phase 7 — 안정성 강화 및 테스트 🔒

### Added
- Sentry 에러 모니터링 연동
- FCM 푸시 알림 완성 (Service Worker + 토큰 관리)
- 단위 테스트 11개 (Vitest), E2E 테스트 (Playwright)

---

## Phase 2 — 기관 관리 기능 👥

### Added
- 직원 관리 CRUD (`EmployeeManager.tsx`)
- 초대 코드 시스템 (6자리 코드 생성/재발급)
- 기관관리자/슈퍼관리자 레이아웃

---

## Phase 1 — 프로젝트 기반 구축 🏗️

### Added
- Vite + React 프로젝트 생성
- Firebase 연동 (Auth, Firestore, Hosting, Storage)
- 구글 로그인 (`LoginPage.tsx`)
- 역할 기반 라우팅 (superAdmin / admin / employee)
- 기관 신청 + 승인 시스템
- 앱 내 알림 (`NotificationBell.tsx`)
- Firestore 보안 규칙
- 공휴일 API 연동
