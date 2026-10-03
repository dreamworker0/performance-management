import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { isHttpError } from '../lib/httpError.js';
import { getLogger } from '../middleware/requestContext.js';

const router = Router();

// Zod 스키마 - 쿼리 파라미터 입력 검증
const QuerySchema = z.object({
  solYear: z.string().regex(/^\d{4}$/, '연도는 4자리 숫자여야 합니다.'),
  // URL에 그대로 붙으므로 숫자만 받는다(파라미터 주입 방지). 한 해 공휴일은 50개를 넘지 않는다.
  numOfRows: z.string().regex(/^\d{1,3}$/, '행 수는 숫자여야 합니다.').optional().default('50')
    .refine((v) => Number(v) >= 1 && Number(v) <= 100, '행 수는 1~100 사이여야 합니다.'),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { solYear, numOfRows } = QuerySchema.parse(req.query);

    const apiKey = process.env.HOLIDAY_API_KEY;
    if (!apiKey) {
      getLogger(req).error('HOLIDAY_API_KEY 미설정');
      throw { status: 503, message: '공휴일 조회 서비스가 설정되지 않았습니다. HOLIDAY_API_KEY 환경변수를 확인해주세요.' };
    }

    // 공공데이터 API 호출
    // serviceKey는 이미 인코딩되어 있으므로 템플릿 리터럴로 직접 붙여서 보냅니다.
    // fetch에 객체 형태로 쿼리를 넘기면 serviceKey의 % 문자가 이중 인코딩될 수 있으므로, URL 전체를 수동 구성합니다.
    const url = `https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?serviceKey=${apiKey}&solYear=${solYear}&numOfRows=${numOfRows}&_type=json`;

    const response = await fetch(url);

    if (!response.ok) {
      getLogger(req).error({ status: response.status }, '공공데이터 공휴일 API 호출 실패');
      throw { status: response.status, message: '공공데이터 API 호출에 실패했습니다.' };
    }

    const data = await response.json();
    res.json(data);
  } catch (err) {
    if (isHttpError(err)) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    // Zod 에러 등은 Express 에러 핸들러로 위임하여 400 에러 등으로 처리되게 함
    next(err);
  }
});

export default router;
