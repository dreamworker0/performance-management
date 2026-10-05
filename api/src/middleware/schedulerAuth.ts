import type { Request, Response, NextFunction } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { getLogger } from './requestContext.js';

/**
 * Cloud Scheduler 가 부르는 내부 엔드포인트의 인증.
 *
 * Cloud Run 서비스는 Firebase Hosting rewrite 때문에 누구나 호출할 수 있게(allUsers) 열려 있다.
 * 그래서 IAM(run.invoker)에 기대지 않고 **앱이 직접 OIDC 토큰을 검증한다.**
 * Cloud Scheduler 가 지정한 서비스 계정으로 서명한 구글 ID 토큰을 Authorization 헤더에 싣는다.
 *
 * 검증하는 것
 *   - 구글이 서명한 토큰인가 (OAuth2Client.verifyIdToken — 구글 공개키)
 *   - audience 가 RETENTION_JOB_AUDIENCE 인가 (다른 서비스용 토큰 재사용 차단)
 *   - 서명한 계정이 RETENTION_JOB_SA_EMAIL 이고 이메일이 확인된 계정인가
 *
 * 두 환경변수 중 하나라도 없으면 **503 으로 닫힌다**(fail-closed). 설정 전에 열려 있으면 안 된다.
 */
const client = new OAuth2Client();

export function requireSchedulerOidc(req: Request, res: Response, next: NextFunction): void {
  const audience = process.env.RETENTION_JOB_AUDIENCE;
  const expectedEmail = process.env.RETENTION_JOB_SA_EMAIL;
  if (!audience || !expectedEmail) {
    res.status(503).json({ error: '내부 작업 인증이 설정되지 않았습니다.' });
    return;
  }

  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    res.status(401).json({ error: '인증 토큰이 없습니다.' });
    return;
  }

  client
    .verifyIdToken({ idToken: token, audience })
    .then((ticket) => {
      const payload = ticket.getPayload();
      if (!payload || payload.email !== expectedEmail || payload.email_verified !== true) {
        getLogger(req).warn({ email: payload?.email ?? null }, '내부 작업 — 허용되지 않은 서비스 계정');
        res.status(403).json({ error: '허용되지 않은 호출자입니다.' });
        return;
      }
      next();
    })
    .catch((err: unknown) => {
      getLogger(req).warn({ err: err instanceof Error ? err.message : String(err) }, '내부 작업 — 토큰 검증 실패');
      res.status(401).json({ error: '유효하지 않은 토큰입니다.' });
    });
}
