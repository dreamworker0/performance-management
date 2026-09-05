/**
 * useDialog — 모달 접근성 동작.
 *
 * 2026-09-05 2차 감사 W9 에서, common/Modal 프리미티브를 쓰지 않고 `fixed inset-0` 로
 * 직접 그린 모달 13개 파일에 **role="dialog" 도 Escape 도 없다**는 것이 드러났다.
 * 스크린 리더는 그 안을 페이지의 일부로 읽고, 키보드 사용자는 Esc 로 빠져나오지 못하며,
 * Tab 이 뒤 배경으로 새어 나갔다.
 *
 * 여기서는 훅의 동작과, **저장소에 그런 모달이 다시 생기지 않는지**를 함께 지킨다.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import { readFileSync, globSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { useDialog } from '../../hooks/useDialog';

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

/** 훅을 붙인 최소 모달 — 실제 레거시 모달들과 같은 모양이다. */
function Harness({ onClose, disableClose = false }: { onClose: () => void; disableClose?: boolean }) {
  const [open, setOpen] = useState(true);
  const { dialogProps, titleId, requestClose } = useDialog({
    open,
    onClose: () => { setOpen(false); onClose(); },
    disableClose,
  });

  if (!open) return <button>바깥 버튼</button>;

  return (
    <div className="fixed inset-0" role="presentation" onClick={requestClose}>
      <div {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <h2 id={titleId}>제목입니다</h2>
        <input aria-label="첫 입력" />
        <button>확인</button>
      </div>
    </div>
  );
}

describe('useDialog — 동작', () => {
  afterEach(() => {
    cleanup();
    document.body.style.overflow = '';
  });

  it('dialog 시맨틱을 붙이고 제목과 연결한다', () => {
    render(<Harness onClose={vi.fn()} />);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // aria-labelledby가 실제로 존재하는 제목 요소를 가리켜야 한다 —
    // 없는 id를 가리키면 스크린 리더가 이름 없는 대화상자로 읽는다.
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)).toHaveTextContent('제목입니다');
  });

  it('Escape로 닫힌다 (레거시 13개에 없던 것)', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('disableClose면 Escape로도 백드롭으로도 닫히지 않는다', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} disableClose />);

    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    fireEvent.click(screen.getByRole('presentation'));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('열려 있는 동안 배경 스크롤을 잠그고, 닫으면 되돌린다', () => {
    const { unmount } = render(<Harness onClose={vi.fn()} />);
    expect(document.body.style.overflow).toBe('hidden');

    unmount();
    expect(document.body.style.overflow).not.toBe('hidden');
  });

  it('Tab이 모달 밖으로 새어 나가지 않는다', () => {
    render(<Harness onClose={vi.fn()} />);

    const input = screen.getByLabelText('첫 입력');
    const confirm = screen.getByRole('button', { name: '확인' });

    // 마지막 요소에서 Tab → 첫 요소로 돌아온다
    confirm.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(input);

    // 첫 요소에서 Shift+Tab → 마지막 요소로
    input.focus();
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirm);
  });

  it('닫히면 열기 전 포커스로 돌아간다', () => {
    function WithTrigger() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>열기</button>
          {open && <Harness onClose={() => setOpen(false)} />}
        </>
      );
    }
    render(<WithTrigger />);

    const trigger = screen.getByRole('button', { name: '열기' });
    trigger.focus();
    fireEvent.click(trigger);

    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(document.activeElement).toBe(trigger);
  });
});

// ── 재발 방지 ─────────────────────────────────────────────────────
// 이 라운드가 다룬 실패 유형은 "검사가 아무도 보고 있지 않았다"이다.
// 모달 접근성도 같은 방식으로 조용히 무너졌으므로, 기계가 보게 만든다.
describe('모달 접근성 계약 — 오버레이는 전부 dialog 여야 한다', () => {
  // 모달이 아닌 `fixed inset-0` 오버레이. 이유를 적지 않고는 늘리지 못하게 한다.
  const NOT_MODALS: Record<string, string> = {
    'src/components/admin/AdminLayout.tsx': '모바일 사이드바 배경 — 대화상자가 아니다',
    'src/components/superAdmin/SuperAdminLayout.tsx': '모바일 사이드바 배경 — 대화상자가 아니다',
  };

  it('`fixed inset-0` 오버레이는 dialog 시맨틱을 갖거나 예외 목록에 있다', () => {
    const offenders = globSync('src/components/**/*.tsx')
      .map((f) => f.split('\\').join('/'))
      .filter((f) => read(f).includes('fixed inset-0'))
      .filter((f) => !(f in NOT_MODALS))
      // useDialog를 쓰거나(권장) 직접 role="dialog"를 붙였으면 통과
      .filter((f) => {
        const src = read(f);
        return !src.includes('dialogProps') && !src.includes('role="dialog"');
      });

    expect(
      offenders,
      `모달 오버레이에 dialog 시맨틱이 없습니다. useDialog 훅을 붙이세요:\n  ${offenders.join('\n  ')}`,
    ).toHaveLength(0);
  });

  it('공용 Modal 프리미티브도 같은 훅 위에 있다', () => {
    // 구현이 두 벌이 되면 한쪽만 고쳐지는 날이 온다.
    // 부분 문자열이 아니라 import 문 자체를 본다 — `useDialogXX` 같은 이름도
    // toContain('useDialog')는 통과시킨다(실제로 이 단언이 처음엔 그렇게 새어 나갔다).
    expect(read('src/components/common/Modal.tsx')).toMatch(
      /import \{ useDialog \} from '\.\.\/\.\.\/hooks\/useDialog'/,
    );
  });
});
