---
name: add-email-notification
description: Cloud Functions에서 이메일을 발송하는 기능(기관 가입 승인·반려 메일 등)을 추가하는 패턴 가이드. nodemailer + Gmail SMTP 표준.
---

# 이메일 알림 추가 패턴

실적관리 프로그램에서는 **기관 가입 승인/반려 통보** 등에서 이메일을 발송한다. 발송 로직은 클라이언트 키 노출을 막기 위해 전부 Cloud Functions(`functions/`) 서버사이드에서 처리한다. 새 이메일 기능을 추가할 때 이 패턴을 따른다.

> 알림톡(카카오)은 별도 채널이다 → [../add-alimtalk/SKILL.md](../add-alimtalk/SKILL.md). 문자 수신 대상에는 알림톡, 이메일 대상에는 이 스킬을 쓴다.

## 1. 라이브러리 선택 기준

- **nodemailer + Gmail SMTP** (이 앱의 표준): 실제 승인/반려 메일(`sendApprovalEmail`, `sendRejectionEmail`)이 모두 이 방식이다. HTML 본문을 서버에서 직접 구성해 보낸다. 인증 정보는 `GMAIL_USER` / `GMAIL_APP_PASSWORD` 환경변수.
- **EmailJS (`@emailjs/nodejs`)**: 과거 프론트엔드 방식의 잔재로 `functions/package.json`에 의존성이 남아 있으나, 현재 서버 senders는 사용하지 않는다. 새 메일은 특별한 이유가 없으면 nodemailer 패턴으로 통일한다.

## 2. 구현 패턴 (Callable Function)

`sendApprovalEmail.ts` / `sendRejectionEmail.ts`를 그대로 참고한다. 핵심 골격:

```typescript
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as nodemailer from "nodemailer";
import { checkRateLimitByUid } from "./rateLimit";
import { RATE_LIMITS } from "./constants";

function createTransporter() {
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD, // Gmail 앱 비밀번호
    },
  });
}

export const sendXxxEmail = onCall(
  { region: "asia-northeast3", enforceAppCheck: false },
  async (request) => {
    // 1) 인증 + 권한 게이트
    if (!request.auth) throw new HttpsError("unauthenticated", "인증이 필요합니다.");
    if (request.auth.token.role !== "superAdmin") {
      throw new HttpsError("permission-denied", "시스템 관리자만 사용할 수 있습니다.");
    }

    // 2) Rate limiting (발송 남용 방지)
    await checkRateLimitByUid(
      "sendXxxEmail",
      request.auth.uid,
      RATE_LIMITS.sendApprovalEmail.max,
      RATE_LIMITS.sendApprovalEmail.windowSec,
    );

    // 3) 파라미터 검증
    const { recipientEmail, orgName } = request.data;
    if (!recipientEmail || !orgName) {
      throw new HttpsError("invalid-argument", "recipientEmail, orgName은 필수입니다.");
    }

    // 4) 환경변수 확인
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      throw new HttpsError("internal", "이메일 발송 설정이 완료되지 않았습니다.");
    }

    // 5) 발송
    const mailOptions = {
      from: `"실적관리 프로그램" <${process.env.GMAIL_USER}>`,
      to: recipientEmail,
      subject: `[실적관리 프로그램] ${orgName} 안내`,
      html: `<div>...HTML 본문...</div>`,
    };

    try {
      await createTransporter().sendMail(mailOptions);
      return { success: true };
    } catch (err) {
      console.error("이메일 전송 실패:", (err as Error).message);
      throw new HttpsError("internal", "이메일 발송에 실패했습니다.");
    }
  },
);
```

작성 후 **`functions/src/index.ts`에 export를 등록**해야 배포된다.
```typescript
export { sendXxxEmail } from "./sendXxxEmail";
```

## 3. 환경변수 등록

이메일 연동은 민감 정보이므로 로컬 `.env`(functions/)와 Cloud Functions 배포 환경 양쪽에 키를 설정한다.
- **표준**: `GMAIL_USER`, `GMAIL_APP_PASSWORD`(Gmail 2단계 인증 후 발급한 앱 비밀번호).
- 시크릿은 하드코딩 금지 → [../../rules/secret-guard.md](../../rules/secret-guard.md).

## 4. 에러 핸들링

- 이메일 전송 실패가 상위 비즈니스 로직 전체를 실패시키지 않게 한다. 발송이 부수효과(예: 승인 상태 변경 후 알림)라면 `try/catch`로 감싸 로그만 남기고 정상 종료할 수 있다.
- 반대로 발송 성공이 Critical Flow라면 위 예시처럼 `HttpsError`로 실패를 명확히 반환한다.
- 관리자 조작으로 트리거되는 발송에는 `checkRateLimitByUid`로 남용을 막는다.
