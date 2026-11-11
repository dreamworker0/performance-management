/**
 * 토스페이먼츠 SDK는 결제 페이지에서만 불러온다.
 *
 * 예전에는 index.html 이 모든 페이지에서 SDK 스크립트를 받았다. 결제 페이지 하나만 쓰는
 * 외부 스크립트가 로그인한 모든 화면(이용자 개인정보가 오가는 화면 포함)에서 실행됐고,
 * 비로그인 방문자도 받았다.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadTossPaymentsSdk, TOSS_SDK_URL, resetTossSdkLoaderForTest } from '../../lib/tossPayments';

// vmThreads 에서는 import.meta.url 이 file: 스킴이 아니다 — 저장소 루트(vitest 실행 위치)로 읽는다.
const indexHtml = () => readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

function sdkScripts(): HTMLScriptElement[] {
    return Array.from(document.querySelectorAll<HTMLScriptElement>(`script[src="${TOSS_SDK_URL}"]`));
}

beforeEach(() => {
    resetTossSdkLoaderForTest();
    sdkScripts().forEach((s) => s.remove());
    delete window.TossPayments;
});
afterEach(() => {
    sdkScripts().forEach((s) => s.remove());
    delete window.TossPayments;
});

describe('index.html — 모든 페이지가 받는 리소스', () => {
    it('토스페이먼츠 SDK를 싣지 않는다', () => {
        expect(indexHtml()).not.toContain('js.tosspayments.com');
    });

    it('쓰지 않는 Firestore 에 미리 연결하지 않는다 — 프론트는 Firestore를 쓰지 않는다', () => {
        expect(indexHtml()).not.toContain('firestore.googleapis.com');
    });
});

describe('loadTossPaymentsSdk', () => {
    it('스크립트를 한 번만 붙이고, 불러오면 끝난다', async () => {
        const first = loadTossPaymentsSdk();
        const second = loadTossPaymentsSdk();
        expect(sdkScripts()).toHaveLength(1);

        window.TossPayments = vi.fn() as never;
        sdkScripts()[0]!.dispatchEvent(new Event('load'));

        await expect(first).resolves.toBeUndefined();
        await expect(second).resolves.toBeUndefined();
    });

    it('이미 불러와 있으면 스크립트를 붙이지 않는다', async () => {
        window.TossPayments = vi.fn() as never;
        await loadTossPaymentsSdk();
        expect(sdkScripts()).toHaveLength(0);
    });

    it('불러오지 못하면 거절하고, 다음 호출은 다시 시도한다', async () => {
        const failed = loadTossPaymentsSdk();
        sdkScripts()[0]!.dispatchEvent(new Event('error'));
        await expect(failed).rejects.toThrow('결제 모듈');
        expect(sdkScripts()).toHaveLength(0);

        void loadTossPaymentsSdk();
        expect(sdkScripts()).toHaveLength(1);
    });
});
