import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import * as Icons from '../../components/icons';

// 모든 아이콘은 memo된 SVG 래퍼다. 모듈의 export를 순회하며
// 각 아이콘이 <svg>로 렌더되는지 스모크 검증한다(회귀·깨진 export 방지).
const iconEntries = Object.entries(Icons).filter(
  ([name]) => name.endsWith('Icon'),
) as Array<[string, React.ComponentType<React.SVGProps<SVGSVGElement>>]>;

describe('공통 아이콘 컴포넌트', () => {
  it('아이콘 export가 존재한다(50개 이상)', () => {
    expect(iconEntries.length).toBeGreaterThanOrEqual(50);
  });

  it.each(iconEntries)('%s 는 svg를 렌더한다', (_name, IconComp) => {
    const { container } = render(<IconComp />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
  });

  it('className prop을 전달하면 svg에 반영된다', () => {
    const { SearchIcon } = Icons;
    const { container } = render(<SearchIcon className="w-8 h-8 custom" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('class')).toContain('custom');
  });

  it('기본 className이 없으면 기본값(w-5 h-5)을 쓴다', () => {
    const { CloseIcon } = Icons;
    const { container } = render(<CloseIcon />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('class')).toContain('w-5');
  });

  it('임의 SVG 속성(aria-hidden 등)도 전달된다', () => {
    const { CheckIcon } = Icons;
    const { container } = render(<CheckIcon aria-hidden="true" data-testid="chk" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });
});
