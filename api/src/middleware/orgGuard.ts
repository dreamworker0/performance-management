import type { Request, Response, NextFunction } from 'express';
import type { AuthenticatedRequest } from './auth.js';
import { getLogger } from './requestContext.js';

/**
 * 조직(기관) 격리 미들웨어.
 *
 * authenticate() 다음에 실행되며, 두 가지를 보장한다:
 *
 * 1. **기관 소속 필수**: superAdmin을 제외하고, organizationId가 없는 사용자는
 *    데이터 API에 접근할 수 없다 (초대 코드 미입력 상태).
 *
 * 2. **교차 기관 접근 차단**: 요청 body 또는 query에 organizationId가 포함된 경우,
 *    인증된 사용자의 organizationId와 일치하는지 검증한다.
 *    superAdmin은 모든 기관 데이터에 접근 가능하므로 bypass.
 */
export function orgGuard(req: Request, res: Response, next: NextFunction): void {
  const r = req as AuthenticatedRequest;

  // superAdmin은 모든 기관 데이터에 접근 가능
  if (r.role === 'superAdmin') {
    next();
    return;
  }

  // 기관 소속 필수 (초대 코드 미입력 사용자 차단)
  if (!r.organizationId) {
    res.status(403).json({ error: '기관에 소속되어 있지 않습니다. 초대 코드를 입력해주세요.' });
    return;
  }

  // 요청에 명시된 organizationId가 있으면 일치 여부 검증
  const bodyOrgId = req.body?.organizationId as string | undefined;
  const queryOrgId = req.query?.organizationId as string | undefined;

  if (bodyOrgId && bodyOrgId !== r.organizationId) {
    getLogger(req).warn(
      {
        event: 'cross_org_blocked',
        uid: r.uid,
        ownOrgId: r.organizationId,
        requestedOrgId: bodyOrgId,
        source: 'body',
        method: req.method,
        path: req.originalUrl,
      },
      '교차 기관 접근 시도 차단',
    );
    res.status(403).json({ error: '다른 기관의 데이터에 접근할 수 없습니다.' });
    return;
  }

  if (queryOrgId && queryOrgId !== r.organizationId) {
    getLogger(req).warn(
      {
        event: 'cross_org_blocked',
        uid: r.uid,
        ownOrgId: r.organizationId,
        requestedOrgId: queryOrgId,
        source: 'query',
        method: req.method,
        path: req.originalUrl,
      },
      '교차 기관 접근 시도 차단',
    );
    res.status(403).json({ error: '다른 기관의 데이터에 접근할 수 없습니다.' });
    return;
  }

  next();
}
