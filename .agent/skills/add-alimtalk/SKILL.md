---
name: add-alimtalk
description: 카카오 알림톡(Cafe24 PHP 프록시 → 알리고 API) 발송 로직·템플릿을 Cloud Functions에 추가하는 패턴 가이드. 기관 승인·미활성 리마인드 알림 등.
---

# 카카오 알림톡 추가 가이드 (add-alimtalk)

실적관리 프로그램에서 기관 담당자 휴대폰으로 **승인 통보, 미활성 기관 리마인드** 등 카카오 알림톡을 보낼 때 참고하는 스킬이다. 발송은 전부 Cloud Functions(`functions/`) 서버사이드에서 처리한다.

> 이메일 채널은 별도다 → [../add-email-notification/SKILL.md](../add-email-notification/SKILL.md). 휴대폰(알림톡) 대상엔 이 스킬을, 이메일 대상엔 이메일 스킬을 쓴다.

## 1. 아키텍처

알림톡은 직접 알리고(Aligo) API를 부르지 않고 **Cafe24 PHP 프록시**를 경유한다. Cloud Functions는 메시지 본문·파라미터만 구성하고, 프록시가 인증 정보를 붙여 알리고로 패스스루한다. (Node의 `\n`은 확실히 LF라 CRLF 문제가 없다.)

```
Cloud Function ──(JSON, X-API-Token)──▶ Cafe24 PHP 프록시 ──▶ 알리고 API ──▶ 카카오 알림톡
```

발송 헬퍼는 `functions/src/sendAlimtalk.ts`에 모여 있다:

| 헬퍼 | 템플릿 코드 | 용도 |
|------|-------------|------|
| `sendApprovalAlimtalk` | `UI_3664` | 기관 신청 승인 통보(초대 코드·서비스 링크 포함) |
| `sendReminderAlimtalk` | `UG_2597` | 승인됐지만 관리자 미등록(미활성) 기관 리마인드(버튼 포함) |

## 2. 헬퍼(빌더) 패턴

외부 API 형식이 바뀔 수 있으므로 발송 로직은 재사용 가능한 헬퍼로 캡슐화한다. 알리고 파라미터는 `tpl_code` + `receiver_1`/`recvname_1`/`subject_1`/`emtitle_1`/`message_1`(+ 선택적 `button_1`) 형태다.

```typescript
interface AlimtalkResult {
  success: boolean;
  code?: number;
  message?: string;
}

export async function sendApprovalAlimtalk(
  phone: string,
  name: string,
  centerName: string,
  inviteCode: string,
): Promise<AlimtalkResult> {
  const proxyUrl = process.env.ALIMTALK_PROXY_URL;
  const proxyToken = process.env.ALIMTALK_PROXY_TOKEN;
  if (!proxyUrl || !proxyToken) {
    console.error("[Alimtalk] ❌ 프록시 환경변수 미설정");
    return { success: false, message: "프록시 환경변수 미설정" };
  }

  const cleanPhone = phone.replace(/-/g, ""); // 하이픈 제거
  const message = [
    `안녕하세요. ${name}님!`,
    `${centerName}에서 신청해주셔서 감사합니다.`,
    `초대 코드 : ${inviteCode}`,
  ].join("\n"); // Node의 \n = 확실한 LF

  const aligoParams: Record<string, string> = {
    tpl_code: "UI_3664",
    receiver_1: cleanPhone,
    recvname_1: name,
    subject_1: "실적관리 프로그램",
    emtitle_1: "기관 신청이 승인됐습니다.",
    message_1: message,
    // 버튼이 필요하면: button_1: JSON.stringify({ button: [{ name, linkType: "WL", linkM, linkP }] })
  };

  try {
    const response = await fetch(proxyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Token": proxyToken },
      body: JSON.stringify({ aligo_params: aligoParams }),
    });
    const result = (await response.json()) as unknown as AlimtalkResult;
    if (!result.success) {
      console.error(`[Alimtalk] ❌ 발송 실패: code=${result.code}, message=${result.message}`);
    }
    return result;
  } catch (err) {
    console.error("[Alimtalk] ❌ 프록시 호출 예외:", (err as Error).message);
    return { success: false, message: (err as Error).message };
  }
}
```

## 3. 발동 방식 두 가지

헬퍼는 두 종류의 함수에서 호출한다. 둘 다 `functions/src/index.ts`에 export 등록해야 배포된다.

- **Callable(수동)** — `sendManualApprovalAlimtalk` (`onCall`, `asia-northeast3`): 관리자가 화면에서 수동 승인 버튼을 누르면 호출. `superAdmin` 권한을 검증하고 Firestore `organizations/{orgId}`에서 담당자 정보를 읽어 `sendApprovalAlimtalk`을 부른다.
- **Scheduled(자동)** — `sendInactiveOrgAlimtalkScheduled` (`onSchedule`, cron `0 14 * * 1-5`, `Asia/Seoul`): 공휴일 스킵 + 주간 중복 발송 방지(`system/alimtalkLogs` 로그 문서) 후, 지난주 가입했지만 직원이 없는 기관에 `sendReminderAlimtalk`을 보낸다.

## 4. 환경변수

- `ALIMTALK_PROXY_URL`, `ALIMTALK_PROXY_TOKEN` — Cafe24 프록시 호출용. Cloud Functions 배포 환경과 로컬 `.env`(functions/)에 모두 설정.
- **API Key/Token 하드코딩 금지** — `functions/`에서는 `process.env`(또는 `defineSecret`)로 가져온다 → [../../rules/secret-guard.md](../../rules/secret-guard.md).

## 5. 에러 로깅 및 재도전 룰

- 발송 결과(성공/실패·사유)를 로그와 이력 문서(예: `system/alimtalkLogs/...`)에 남겨 관리자가 원인을 추적할 수 있게 한다.
- 휴대폰 번호 누락·잘못된 번호는 발송 대상에서 제외하거나 실패 이력으로 남겨 **재시도 폭탄을 방지**한다. 스케줄 발송은 주간 로그로 중복 발송을 막는다.
- 개별 수신자 실패가 전체 배치를 중단시키지 않도록 각 발송을 `try/catch`로 감싸고 성공/실패 카운트를 집계한다.
