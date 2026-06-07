import { describe, it, expect, vi } from 'vitest';

// Firebase 모킹
vi.mock('firebase/functions', () => ({
    getFunctions: vi.fn(() => ({})),
    httpsCallable: vi.fn(() => vi.fn()),
}));
vi.mock('../../lib/firebase', () => ({ default: {} }));

describe('OCR 모듈', () => {
    it('ocrDocumentVerify 함수를 export해야 한다', async () => {
        const mod = await import('../../lib/ocr.js');
        expect(typeof mod.ocrDocumentVerify).toBe('function');
    });

    it('ocrDocumentVerify 호출 시 ocrDocument Cloud Function을 호출해야 한다', async () => {
        const { httpsCallable } = await import('firebase/functions');
        const mockCallable = vi.fn().mockResolvedValue({ data: { documentType: 'unique', aiVerified: true } });
        vi.mocked(httpsCallable).mockReturnValue(mockCallable as unknown as ReturnType<typeof httpsCallable>);

        const { ocrDocumentVerify } = await import('../../lib/ocr.js');
        const result = await ocrDocumentVerify('https://example.com/o/path%2Fimg.jpg?alt=media', '테스트복지관');

        expect(mockCallable).toHaveBeenCalled();
        expect(result).toEqual({ documentType: 'unique', aiVerified: true });
    });
});
