import { maskPhone, maskName } from '../sendAlimtalk';

describe('sendAlimtalk — 로그 마스킹', () => {
    describe('maskPhone()', () => {
        it('하이픈 포함 번호를 앞 3자리+뒤 2자리만 남기고 마스킹한다', () => {
            expect(maskPhone('010-1234-5678')).toBe('010****78');
        });

        it('하이픈 없는 번호도 동일하게 마스킹한다', () => {
            expect(maskPhone('01012345678')).toBe('010****78');
        });

        it('7자리 미만이면 전체 마스킹한다', () => {
            expect(maskPhone('12345')).toBe('***');
            expect(maskPhone('')).toBe('***');
        });

        it('원본 전체 번호가 결과에 포함되지 않는다', () => {
            const masked = maskPhone('010-1234-5678');
            expect(masked).not.toContain('1234');
            expect(masked).not.toContain('5678');
        });
    });

    describe('maskName()', () => {
        it('첫 글자만 남기고 마스킹한다', () => {
            expect(maskName('홍길동')).toBe('홍**');
            expect(maskName('김')).toBe('김*');
        });

        it('빈 이름은 전체 마스킹한다', () => {
            expect(maskName('')).toBe('***');
        });
    });
});
