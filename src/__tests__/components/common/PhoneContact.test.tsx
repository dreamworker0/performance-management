/**
 * 연락처 옆 전화·문자 바로가기.
 *
 * 버튼이 터치 기기에서만 보이는 것은 CSS(pointer-coarse)라 jsdom에서 확인할 수 없다.
 * 여기서는 링크가 어떤 번호에 생기고 어떤 href를 갖는지만 본다.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PhoneContact from '../../../components/common/PhoneContact';

describe('PhoneContact', () => {
  it('휴대폰 번호는 원문을 보여주고 전화·문자 링크를 숫자만으로 만든다', () => {
    render(<PhoneContact phone="010-9969-5121" />);

    expect(screen.getByText('010-9969-5121')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '010-9969-5121로 전화 걸기' }))
      .toHaveAttribute('href', 'tel:01099695121');
    expect(screen.getByRole('link', { name: '010-9969-5121로 문자 보내기' }))
      .toHaveAttribute('href', 'sms:01099695121');
  });

  it('유선 번호에는 문자 버튼을 두지 않는다', () => {
    render(<PhoneContact phone="02-123-4567" />);

    expect(screen.getByRole('link', { name: /전화 걸기/ })).toHaveAttribute('href', 'tel:021234567');
    expect(screen.queryByRole('link', { name: /문자 보내기/ })).not.toBeInTheDocument();
  });

  it('번호 모양이 아니면 글자만 보여주고 링크는 없다', () => {
    render(<PhoneContact phone="보호자 통해 연락" />);

    expect(screen.getByText('보호자 통해 연락')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it.each([null, undefined, '', '   '])('값이 없으면(%j) "-"', (phone) => {
    const { container } = render(<PhoneContact phone={phone} />);

    expect(container).toHaveTextContent(/^-$/);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('버튼 묶음은 터치 기기에서만 보이고 터치 영역은 48px 이상이다', () => {
    render(<PhoneContact phone="010-1234-5678" />);

    const call = screen.getByRole('link', { name: /전화 걸기/ });
    expect(call.parentElement).toHaveClass('hidden', 'pointer-coarse:flex');
    expect(call).toHaveClass('min-w-12', 'min-h-12');
  });
});
