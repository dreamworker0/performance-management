/**
 * apiHealthCheck — Cloud Storage 핑이 실제 기능과 같은 권한으로 확인하는지.
 *
 * 2026-10-16 운영에서 Storage만 "에러"로 떴다. 함수 실행 SA(compute 기본 SA)는 프로젝트
 * 수준 roles/storage.objectAdmin(객체 권한)만 있고 storage.buckets.get이 없는데, 핑이
 * 버킷 메타데이터(bucket.getMetadata)를 읽고 있었다. 실제 앱(배치 정리·OCR)은 객체 단위
 * 호출만 하므로 기능은 멀쩡한데 점검만 실패했다. 핑은 객체 목록 1건(storage.objects.list)으로
 * 확인한다 — 버킷이 없으면 여전히 실패한다.
 */
vi.mock('firebase-functions/v2/https', async () => ({
    ...await vi.importActual('firebase-functions/v2/https'),
    onCall: (_opts: unknown, handler: unknown) => handler,
}));
vi.mock('firebase-functions/params', () => ({ defineString: () => ({ value: () => 'test-key' }) }));

const getUser = vi.fn().mockResolvedValue({ disabled: false, customClaims: { role: 'superAdmin' } });
vi.mock('firebase-admin/auth', () => ({
    getAuth: () => ({ getUser, listUsers: vi.fn().mockResolvedValue({ users: [] }) }),
}));

const healthDoc = { set: vi.fn().mockResolvedValue(undefined), get: vi.fn().mockResolvedValue({ data: () => undefined }) };
vi.mock('firebase-admin/firestore', () => ({
    getFirestore: () => ({ collection: () => ({ doc: () => healthDoc }) }),
}));

// 운영 SA와 같은 권한 모양: 버킷 메타데이터는 403, 객체 호출은 허용
const BUCKET_GET_DENIED =
    '909413375963-compute@developer.gserviceaccount.com does not have storage.buckets.get access to the Google Cloud Storage bucket.';
const getMetadata = vi.fn().mockRejectedValue(new Error(BUCKET_GET_DENIED));
const getFiles = vi.fn();
vi.mock('firebase-admin/storage', () => ({
    getStorage: () => ({ bucket: () => ({ getMetadata, getFiles }) }),
}));

import { apiHealthCheck } from '../apiHealthCheck';

type Result = { name: string; status: string; error?: string };
type Handler = (req: unknown) => Promise<{ internalResults: Result[] }>;
const superAdminReq = { auth: { uid: 's1', token: { role: 'superAdmin' } }, data: {} };
const storageResult = async () =>
    (await (apiHealthCheck as unknown as Handler)(superAdminReq)).internalResults.find((r) => r.name === 'storage');

beforeEach(() => {
    getMetadata.mockClear();
    getFiles.mockReset();
    // 외부 API 핑은 이 테스트의 관심사가 아니다 — 네트워크로 나가지 않게 막는다
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '{}' }));
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('apiHealthCheck Cloud Storage 핑', () => {
    it('storage.buckets.get 권한이 없어도 객체 접근이 되면 정상으로 본다', async () => {
        getFiles.mockResolvedValue([[]]);
        const result = await storageResult();
        expect(result?.status).toBe('ok');
        expect(getMetadata).not.toHaveBeenCalled();
    });

    it('객체 목록 1건만 요청한다 (전체 순회 금지)', async () => {
        getFiles.mockResolvedValue([[]]);
        await storageResult();
        expect(getFiles).toHaveBeenCalledWith(expect.objectContaining({ maxResults: 1, autoPaginate: false }));
    });

    it('객체 접근이 실패하면(권한 없음·버킷 없음) 에러로 보고한다', async () => {
        getFiles.mockRejectedValue(new Error('The specified bucket does not exist.'));
        const result = await storageResult();
        expect(result?.status).toBe('error');
        expect(result?.error).toContain('bucket does not exist');
    });
});
