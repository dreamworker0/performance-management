/**
 * Field — label과 입력을 id로 확실히 잇는다.
 *
 * src/components/** 의 <label> 111개 중 htmlFor가 붙은 것은 9개(8%)뿐이었다.
 * 나머지는 형제로 나란히 있을 뿐이라 스크린 리더가 필드 이름을 읽지 못한다.
 * 이용자 등록 폼 8개 필드가 전부 그 상태였다(2026-09-03 전수 감사).
 *
 * 사람이 매번 id를 지어 붙이는 방식은 또 빠뜨린다. useId로 자동 연결한다.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Field from '../../../components/common/Field';

describe('Field', () => {
    it('label로 입력을 찾을 수 있다', () => {
        render(
            <Field label="이름">
                {(id) => <input id={id} defaultValue="홍길동" />}
            </Field>,
        );

        expect(screen.getByLabelText('이름')).toHaveValue('홍길동');
    });

    it('여러 Field를 써도 id가 겹치지 않는다', () => {
        render(
            <>
                <Field label="이름">{(id) => <input id={id} />}</Field>
                <Field label="연락처">{(id) => <input id={id} />}</Field>
            </>,
        );

        const a = screen.getByLabelText('이름');
        const b = screen.getByLabelText('연락처');
        expect(a.id).not.toBe(b.id);
    });

    it('required면 별표를 붙이되 접근 이름은 라벨 그대로 유지한다', () => {
        render(
            <Field label="이름" required>
                {(id) => <input id={id} />}
            </Field>,
        );

        // "이름 *"이 아니라 "이름"으로 찾혀야 한다 — 별표는 시각 표시일 뿐이다.
        expect(screen.getByLabelText('이름')).toBeInTheDocument();
        expect(screen.getByTitle('필수 항목')).toBeInTheDocument();
    });

    it('hint를 주면 aria-describedby로 잇는다', () => {
        render(
            <Field label="이용자번호" hint="비우면 자동 생성됩니다">
                {(id, describedBy) => <input id={id} aria-describedby={describedBy} />}
            </Field>,
        );

        const input = screen.getByLabelText('이용자번호');
        expect(screen.getByText('비우면 자동 생성됩니다')).toBeInTheDocument();
        expect(input.getAttribute('aria-describedby')).toBeTruthy();
    });

    it('error를 주면 메시지를 알리고 describedBy에 포함한다', () => {
        render(
            <Field label="연락처" error="형식이 올바르지 않습니다">
                {(id, describedBy) => <input id={id} aria-describedby={describedBy} />}
            </Field>,
        );

        const message = screen.getByText('형식이 올바르지 않습니다');
        expect(message).toBeInTheDocument();
        // 스크린 리더가 즉시 읽도록
        expect(message.closest('[role="alert"]')).not.toBeNull();

        const input = screen.getByLabelText('연락처');
        expect(input.getAttribute('aria-describedby')).toContain(message.id);
    });

    it('hint도 error도 없으면 describedBy는 undefined다', () => {
        let seen: string | undefined = 'not-called';
        render(
            <Field label="이름">
                {(id, describedBy) => { seen = describedBy; return <input id={id} />; }}
            </Field>,
        );

        expect(seen).toBeUndefined();
    });
});
