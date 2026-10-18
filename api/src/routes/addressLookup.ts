/**
 * 행정동 조회 — Kakao 로컬 API + 기관 마스터 매칭
 *
 * 사용 흐름:
 *   GET /api/address/lookup-district?address=<freeform>
 *   1) Kakao API로 행정동명 추출 (예: "주안3동")
 *   2) 같은 기관의 AdminDistrict 마스터에서 같은 이름을 찾음
 *   3) 둘 다 반환 — 마스터에 없으면 masterMatch: null. 조회는 마스터를 만들지 않는다 —
 *      새 행정동은 이용자 프로필 저장(adminDistrictName)이 쓰기 권한 아래에서 만든다.
 */

import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import {
  KakaoApiAuthError,
  KakaoApiKeyMissingError,
  resolveAddressToAdminDong,
} from '../lib/kakaoAddress.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { getLogger } from '../middleware/requestContext.js';
import { findAdminDistrictByName } from '../services/masterService.js';

const router = Router();

const QuerySchema = z.object({
  address: z.string().trim().min(2).max(200),
});

router.get('/lookup-district', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관 정보가 없습니다.' });
      return;
    }

    const { address } = QuerySchema.parse({ address: req.query.address });

    let resolved;
    try {
      resolved = await resolveAddressToAdminDong(address);
    } catch (err) {
      if (err instanceof KakaoApiKeyMissingError) {
        getLogger(req).error('KAKAO_REST_API_KEY 미설정 — 행정동 조회 불가');
        res.status(503).json({ error: '주소 조회 서비스가 설정되지 않았습니다. KAKAO_REST_API_KEY 환경변수를 확인해주세요.' });
        return;
      }
      if (err instanceof KakaoApiAuthError) {
        // 키의 접두사·길이를 로그에 남기던 자리다. 로그 열람 권한이 곧 키 단서 열람이
        // 되므로 "설정됨 여부"만 남긴다 — 실제 진단에 필요한 건 그것뿐이다.
        getLogger(req).error(
          { keyConfigured: Boolean(process.env.KAKAO_REST_API_KEY), kakaoResponse: err.message },
          'Kakao 인증 실패',
        );
        res.status(503).json({
          error: 'Kakao API 키가 유효하지 않습니다. 키 발급·도메인 설정을 확인해주세요.',
        });
        return;
      }
      getLogger(req).error({ err }, '행정동 조회 실패');
      throw err;
    }

    if (!resolved || !resolved.adminDongName) {
      res.json({ kakao: null, masterMatch: null });
      return;
    }

    // 기관 마스터에서 같은 이름의 행정동 찾기. 없으면 null (만들지 않는다 — 위 3번).
    const masterMatch = await findAdminDistrictByName(r.organizationId, resolved.adminDongName);

    res.json({
      kakao: {
        adminDongName: resolved.adminDongName,
        legalDongName: resolved.legalDongName,
        sigungu: resolved.sigungu,
        sido: resolved.sido,
        normalizedAddress: resolved.normalizedAddress,
      },
      masterMatch,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
