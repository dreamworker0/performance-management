import { ApiError } from './client';

const DEFAULT_MESSAGE = '데이터를 불러오지 못했습니다.';

/**
 * 실패 원인을 사용자에게 보여줄 한 문장으로 만든다.
 *
 * 서버는 4xx·5xx 본문에 `{ error: '...' }`로 사유를 실어 보내는데(errorHandler),
 * 훅들이 catch에서 그걸 버리고 자기 문구로 덮어써 왔다. 권한 부족인지 기간
 * 초과인지 네트워크 문제인지 화면에서 구분할 수 없었다.
 *
 * @param fallback 원인을 특정할 수 없을 때 쓸 문구. 화면 맥락에 맞게 넘긴다.
 */
export function getApiErrorMessage(err: unknown, fallback: string = DEFAULT_MESSAGE): string {
    if (err instanceof ApiError) {
        const body = err.body as { error?: unknown } | undefined;
        if (typeof body?.error === 'string' && body.error.trim()) return body.error;
        if (err.message.trim()) return err.message;
        return fallback;
    }
    if (err instanceof Error && err.message.trim()) return err.message;
    return fallback;
}
