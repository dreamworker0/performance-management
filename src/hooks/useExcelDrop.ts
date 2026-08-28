import { useCallback, useState } from 'react';
import type { DragEvent } from 'react';

/** 받아들이는 확장자 — 엑셀 두 종류만. */
const EXCEL_EXT = /\.(xlsx|xls)$/i;

interface UseExcelDropOptions {
  /** 확장자 검사를 통과한 파일 하나를 넘긴다. */
  onFile: (file: File) => void;
  /** 업로드·저장 중처럼 새 파일을 받으면 안 되는 동안 true. */
  disabled?: boolean;
  /** 엑셀이 아닌 파일을 놓았을 때 — 안내 문구 출력용. */
  onInvalid?: (file: File) => void;
}

/**
 * 엑셀 파일 끌어다 놓기(drag & drop) 처리.
 *
 * 반환한 `dropProps`를 드롭 영역에 펼쳐 넣고, `dragOver`로 강조 표시를 준다.
 * 브라우저는 기본적으로 놓인 파일을 새 탭에서 열어버리므로 dragOver·drop 양쪽에서
 * preventDefault를 호출한다(disabled 상태에서도 마찬가지).
 */
export function useExcelDrop({ onFile, disabled = false, onInvalid }: UseExcelDropOptions) {
  const [dragOver, setDragOver] = useState(false);

  const handleDragOver = useCallback(
    (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      if (disabled) return;
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setDragOver(true);
    },
    [disabled],
  );

  // 안쪽 자식 위로 커서가 옮겨갈 때도 dragleave가 올라온다 — 영역 밖으로 나간 경우만 해제.
  const handleDragLeave = useCallback((e: DragEvent<HTMLElement>) => {
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.contains(next)) return;
    setDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      setDragOver(false);
      if (disabled) return;
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      if (!EXCEL_EXT.test(file.name)) {
        onInvalid?.(file);
        return;
      }
      onFile(file);
    },
    [disabled, onFile, onInvalid],
  );

  return {
    dragOver,
    dropProps: {
      onDragOver: handleDragOver,
      onDragEnter: handleDragOver,
      onDragLeave: handleDragLeave,
      onDrop: handleDrop,
    },
  };
}
