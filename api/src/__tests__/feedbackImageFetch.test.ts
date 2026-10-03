/**
 * 피드백 AI 초안이 가져오는 첨부 이미지 — 2026-10-03 보안 감사 약한 후보.
 *
 * 허용 호스트에 storage.googleapis.com 이 통째로 들어 있어 아무 공개 버킷이나 가리킬 수 있었고,
 * 응답 크기·리다이렉트 제한이 없어 큰 파일이나 다른 호스트로의 리다이렉트를 따라갔다.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isAllowedImageUrl, fetchFeedbackImage, FEEDBACK_IMAGE_MAX_BYTES } from '../services/feedbackService.js';

const BUCKET = 'demo-project.firebasestorage.app';
const ok = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/feedbacks%2Fu1%2F1_0.jpg?alt=media&token=t`;

beforeEach(() => {
  vi.stubEnv('FIREBASE_PROJECT_ID', 'demo-project');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('isAllowedImageUrl', () => {
  it('이 프로젝트 버킷의 feedbacks/ 경로 다운로드 URL은 허용한다', () => {
    expect(isAllowedImageUrl(ok)).toBe(true);
    expect(isAllowedImageUrl(ok.replace(BUCKET, 'demo-project.appspot.com'))).toBe(true);
  });

  it.each([
    ['다른 버킷', `https://firebasestorage.googleapis.com/v0/b/evil-bucket/o/feedbacks%2Fx.jpg?alt=media`],
    ['feedbacks 밖 경로(기관 서류)', `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/organizations%2Forg1%2FuniqueNumberImage.jpg?alt=media`],
    ['상위 경로 탈출', `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/feedbacks%2F..%2Forganizations%2Fx.jpg?alt=media`],
    ['storage.googleapis.com 임의 버킷', 'https://storage.googleapis.com/any-public-bucket/big.bin'],
    ['임의 *.firebasestorage.app', 'https://evil.firebasestorage.app/x.jpg'],
    ['http', ok.replace('https:', 'http:')],
  ])('%s 는 거부한다', (_label, url) => {
    expect(isAllowedImageUrl(url)).toBe(false);
  });
});

describe('fetchFeedbackImage', () => {
  it('리다이렉트를 따라가지 않도록 redirect: error 로 요청한다', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/png' } }));
    vi.stubGlobal('fetch', fetchMock);
    const img = await fetchFeedbackImage(ok);
    expect(img).toEqual({ data: Buffer.from([1, 2]).toString('base64'), mimeType: 'image/png' });
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
  });

  it('content-length 가 한도를 넘으면 본문을 읽지 않고 버린다', async () => {
    const res = new Response('x', { headers: { 'content-length': String(FEEDBACK_IMAGE_MAX_BYTES + 1) } });
    const arrayBuffer = vi.spyOn(res, 'arrayBuffer');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res));
    expect(await fetchFeedbackImage(ok)).toBeNull();
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it('길이 헤더 없이 한도를 넘는 본문도 버린다', async () => {
    const big = new Uint8Array(FEEDBACK_IMAGE_MAX_BYTES + 1);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(big)));
    expect(await fetchFeedbackImage(ok)).toBeNull();
  });

  it('이미지가 아닌 content-type 은 버린다', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { headers: { 'content-type': 'text/html' } })));
    expect(await fetchFeedbackImage(ok)).toBeNull();
  });

  it('허용되지 않은 URL은 요청 자체를 하지 않는다', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchFeedbackImage('https://storage.googleapis.com/x/y.jpg')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
