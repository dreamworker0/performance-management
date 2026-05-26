/**
 * 행정동 조회 — Kakao 로컬 API + 기관 마스터 매칭
 *
 * 사용 흐름:
 *   GET /api/address/lookup-district?address=<freeform>
 *   1) Kakao API로 행정동명 추출 (예: "주안3동")
 *   2) 같은 기관의 AdminDistrict 마스터에서 같은 이름을 찾음
 *   3) 둘 다 반환 — 프론트는 매칭 ID로 자동 채우거나, 마스터에 없으면 추가 안내
 */

import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import {
  KakaoApiAuthError,
  KakaoApiKeyMissingError,
  resolveAddressToAdminDong,
} from '../lib/kakaoAddress.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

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
        console.error('[address/lookup-district] KAKAO_REST_API_KEY 미설정');
        res.status(503).json({ error: '주소 조회 서비스가 설정되지 않았습니다. KAKAO_REST_API_KEY 환경변수를 확인해주세요.' });
        return;
      }
      if (err instanceof KakaoApiAuthError) {
        // 서버 콘솔에 키 길이·앞 8자리 + Kakao 응답 본문 노출 (전체 키는 출력 안 함)
        const k = process.env.KAKAO_REST_API_KEY ?? '';
        console.error('[address/lookup-district] Kakao 인증 실패');
        console.error('  키 길이:', k.length, '/ 앞 8자:', k.slice(0, 8) + '...');
        console.error('  Kakao 응답:', err.message);
        res.status(503).json({
          error: 'Kakao API 키가 유효하지 않습니다. 키 발급·도메인 설정을 확인해주세요.',
          kakaoDetail: err.message,
          keyLength: k.length,
          keyPrefix: k.slice(0, 8),
        });
        return;
      }
      console.error('[address/lookup-district] 조회 실패:', err);
      throw err;
    }

    if (!resolved || !resolved.adminDongName) {
      res.json({ kakao: null, masterMatch: null });
      return;
    }

    // 기관 마스터에서 같은 이름의 행정동 찾기. 없으면 자동 추가 (행정동 마스터는 UI에서 관리하지 않음).
    let masterMatch = await prisma.adminDistrict.findFirst({
      where: {
        organizationId: r.organizationId,
        name: resolved.adminDongName,
      },
      select: { id: true, name: true },
    });
    if (!masterMatch) {
      masterMatch = await prisma.adminDistrict.create({
        data: {
          organizationId: r.organizationId,
          name: resolved.adminDongName,
        },
        select: { id: true, name: true },
      });
    }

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
