/**
 * AppToaster — react-hot-toast 렌더러.
 *
 * 이게 마운트되지 않으면 앱 전체의 toast.* 호출이 화면에 아무것도 띄우지 않는다.
 * 조용히 실패하는 종류라, 저장소 이력 내내 <Toaster />가 없었는데도 아무도 몰랐다.
 * 그동안 250건 넘는 사용자 메시지(179건이 에러·입력 검증)가 전부 삼켜졌다.
 *
 * 여기서는 실제로 뜨는지(동작)와 두 엔트리에 마운트돼 있는지(계약)를 함께 지킨다.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { globSync } from 'node:fs';
import toast from 'react-hot-toast';
import AppToaster from '../../components/common/AppToaster';

// jsdom 환경에서는 import.meta.url이 file: URL이 아니라 http:다 — vitest가 설정한
// 프로젝트 루트(cwd)를 기준으로 읽는다.
const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

/** 토스트가 화면에 나타날 때까지 타이머·이펙트를 흘려보낸다. */
async function flush(ms = 100) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

describe('AppToaster — 동작', () => {
  beforeEach(() => {
    document.documentElement.classList.remove('dark');
  });

  afterEach(() => {
    // 다음 테스트로 토스트가 새지 않도록 정리한다
    act(() => { toast.remove(); });
    cleanup();
    document.documentElement.classList.remove('dark');
  });

  it('toast.success 메시지가 화면에 나타난다', async () => {
    render(<AppToaster />);
    act(() => { toast.success('저장했습니다'); });
    await flush();

    expect(screen.getByText('저장했습니다')).toBeInTheDocument();
  });

  it('toast.error 메시지가 화면에 나타난다 (삼켜지던 179건이 이 경로다)', async () => {
    render(<AppToaster />);
    act(() => { toast.error('단체명을 입력해주세요.'); });
    await flush();

    expect(screen.getByText('단체명을 입력해주세요.')).toBeInTheDocument();
  });

  it('스크린 리더용 live region 안에 들어간다', async () => {
    render(<AppToaster />);
    act(() => { toast.success('등록했습니다'); });
    await flush();

    // 라이브러리가 각 토스트에 role="status"·aria-live="polite"를 붙인다
    const region = document.querySelector('[aria-live]');
    expect(region).not.toBeNull();
    expect(region!.textContent).toContain('등록했습니다');
  });

  // 알려진 한계를 못으로 박아 둔다.
  // 스크린 리더는 live region이 "미리 존재하는" 상태에서 내용이 삽입될 때 가장 확실히
  // 읽어 준다. 삭제된 자체 토스트(ToastProvider)는 컨테이너를 항상 띄워 뒀지만,
  // react-hot-toast는 토스트마다 만든다. 이관 때 그 방식을 옮기려다 접었다 —
  // 이유는 AppToaster.tsx 주석에 있다(ariaProps 병합 순서 + 재시도 버튼의 포커스).
  // 이 테스트가 깨지면 라이브러리가 개선된 것이므로 그 주석도 함께 고칠 것.
  it('live region은 토스트가 뜰 때 비로소 생긴다 (개선 여지로 기록)', async () => {
    render(<AppToaster />);
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(0);

    act(() => { toast.success('등록했습니다'); });
    await flush();

    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
  });

  it('여러 메시지가 함께 표시된다', async () => {
    render(<AppToaster />);
    act(() => {
      toast.error('첫 번째 오류');
      toast.success('두 번째 성공');
    });
    await flush();

    expect(screen.getByText('첫 번째 오류')).toBeInTheDocument();
    expect(screen.getByText('두 번째 성공')).toBeInTheDocument();
  });

  it('<html>의 dark 클래스에 따라 배경색이 바뀐다', async () => {
    document.documentElement.classList.add('dark');
    render(<AppToaster />);
    act(() => { toast.success('다크 모드'); });
    await flush();

    const el = screen.getByText('다크 모드').closest('div[style]');
    // surface-800 — 라이브러리 기본 흰 배경이 그대로 쓰이면 안 된다
    expect(el?.getAttribute('style')).toMatch(/rgb\(30, 41, 59\)|#1e293b/);
  });
});

describe('AppToaster — 마운트 계약', () => {
  // 두 엔트리 중 하나라도 빠지면 그 경로의 메시지가 조용히 사라진다.
  // appEntry: 인증 사용자(관리자·직원), lightEntry: 공개 화면 7개.
  it.each([
    ['src/appEntry.tsx'],
    ['src/lightEntry.tsx'],
  ])('%s가 AppToaster를 import하고 렌더한다', (entry) => {
    const src = read(entry);
    expect(src, `${entry}에 AppToaster import가 없습니다`).toContain('AppToaster');
    expect(src, `${entry}가 <AppToaster />를 렌더하지 않습니다`).toMatch(/<AppToaster\s*\/>/);
  });

  it('AppToaster가 react-hot-toast의 Toaster를 실제로 렌더한다', () => {
    const src = read('src/components/common/AppToaster.tsx');
    expect(src).toMatch(/from 'react-hot-toast'/);
    expect(src).toMatch(/<Toaster/);
  });

  it('lightEntry에서는 지연 로드하지 않는다 (첫 메시지를 놓치지 않도록)', () => {
    const src = read('src/lightEntry.tsx');
    // lazyWithRetry로 감싸면 렌더 전에 발생한 toast 호출이 사라진다
    expect(src).not.toMatch(/lazyWithRetry\(\(\) => import\('\.\/components\/common\/AppToaster'\)\)/);
    expect(src).toMatch(/^import AppToaster from/m);
  });
});

// 2026-09-05 — 자체 Zustand 토스트(useToast/useToastStore/ToastProvider)를 걷어내고
// react-hot-toast 하나로 합쳤다. 두 시스템이 병존하던 동안 새 코드가 어느 쪽에 붙을지
// 매번 헷갈렸고, 실제 경계는 용도가 아니라 "이관 시점"이었다(16곳 중 액션 사용 1곳).
// 되돌아오는 것을 막는다.
describe('토스트 단일화 계약', () => {
  it('자체 토스트 구현이 되살아나지 않는다', () => {
    for (const gone of [
      'src/hooks/useToast.ts',
      'src/store/useToastStore.ts',
      'src/hooks/ToastProvider.tsx',
    ]) {
      expect(() => read(gone), `${gone} 이 다시 생겼습니다`).toThrow();
    }
  });

  it('어떤 소스도 useToast를 import하지 않는다', () => {
    const hits = globSync('src/**/*.{ts,tsx}')
      .filter((f) => /from '[^']*hooks\/useToast'/.test(read(f)));
    expect(hits, `useToast를 쓰는 파일이 남아 있습니다: ${hits.join(', ')}`).toHaveLength(0);
  });
});
