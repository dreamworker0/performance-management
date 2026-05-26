// 라우터 내부에서 status/message 객체로 throw하는 패턴을 좁히기 위한 가드.
// 외부 라이브러리 에러(Prisma, Zod 등)는 false를 반환하므로 next(err)로 위임된다.
export interface HttpError {
  status: number;
  message: string;
}

export function isHttpError(err: unknown): err is HttpError {
  return (
    !!err &&
    typeof err === 'object' &&
    'status' in err &&
    typeof (err as { status: unknown }).status === 'number' &&
    'message' in err &&
    typeof (err as { message: unknown }).message === 'string'
  );
}
