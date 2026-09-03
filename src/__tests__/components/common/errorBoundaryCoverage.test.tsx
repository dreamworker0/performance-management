/**
 * ErrorBoundary가 실제로 덮고 있는 범위.
 *
 * AdminLayout은 라우트 단위로 경계를 두고 있었지만 슈퍼관리자 레이아웃과
 * 공개 경로(lightEntry)에는 아무 경계도 없었다. 그쪽에서 렌더 중 예외가 나면
 * 백지 화면이 되고, lightEntry는 Sentry도 의도적으로 빠져 있어 보고조차 없었다
 * (2026-09-03 전수 감사).
 *
 * 동작(폴백이 뜨는가)과 계약(두 진입점에 경계가 있는가)을 함께 지킨다.
 * AppToaster 테스트와 같은 방식이다.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ErrorBoundary from '../../../components/common/ErrorBoundary';
import LightErrorBoundary from '../../../components/common/LightErrorBoundary';

vi.mock('../../../lib/sentry', () => ({ captureError: vi.fn() }));

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

function Boom(): never {
    throw new Error('렌더 중 폭발');
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    // React가 경계에 잡힌 예외를 콘솔로 한 번 더 흘린다 — 테스트 출력만 조용히 한다.
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    consoleError.mockRestore();
    cleanup();
});

describe('ErrorBoundary — 동작', () => {
    it('inline 모드에서 자식이 throw하면 폴백을 렌더한다', () => {
        render(
            <ErrorBoundary inline resetKey="/x">
                <Boom />
            </ErrorBoundary>,
        );

        expect(screen.getByText('이 화면을 불러오지 못했습니다')).toBeInTheDocument();
    });

    it('정상 자식은 그대로 렌더한다', () => {
        render(
            <ErrorBoundary inline resetKey="/x">
                <p>정상</p>
            </ErrorBoundary>,
        );

        expect(screen.getByText('정상')).toBeInTheDocument();
    });
});

describe('LightErrorBoundary — 동작', () => {
    it('자식이 throw하면 문구와 새로고침 버튼을 보여준다', () => {
        render(
            <LightErrorBoundary>
                <Boom />
            </LightErrorBoundary>,
        );

        expect(screen.getByText('화면을 불러오지 못했습니다')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '새로고침' })).toBeInTheDocument();
    });

    it('정상 자식은 그대로 렌더한다', () => {
        render(
            <LightErrorBoundary>
                <p>랜딩</p>
            </LightErrorBoundary>,
        );

        expect(screen.getByText('랜딩')).toBeInTheDocument();
    });

    it('Sentry를 import하지 않는다 — 경량 엔트리의 존재 이유다', () => {
        // 공통 ErrorBoundary는 lib/sentry를 부르므로 경량 번들에 SDK가 통째로 딸려 온다.
        // (설명 주석에는 이름이 나올 수 있으니 import 줄만 본다)
        const importLines = read('src/components/common/LightErrorBoundary.tsx')
            .split(/\r?\n/)
            .filter((l) => l.trimStart().startsWith('import '));
        expect(importLines.join(' ')).not.toMatch(/sentry/i);
    });
});

describe('ErrorBoundary — 진입점 계약', () => {
    it('슈퍼관리자 레이아웃이 라우트를 경계로 감싼다', () => {
        const src = read('src/components/superAdmin/SuperAdminLayout.tsx');
        expect(src).toContain('ErrorBoundary');
        // AdminLayout과 같이 라우트 이동 시 에러가 자동 해제돼야 한다
        expect(src).toMatch(/resetKey=/);
    });

    it('공개 경로(lightEntry)도 경계를 가진다', () => {
        const src = read('src/lightEntry.tsx');
        expect(src).toContain('LightErrorBoundary');
    });
});
