import React from 'react';
import type { BulkClientRow, BulkPreviewResult } from '../../lib/api/clients';
import type { BulkRowIssue } from '../../hooks/useClientBulkUpload';

export function BulkPreviewView({
  preview,
  rows,
  dbDecisions,
  setDbDecisions,
  groupDecisions,
  setGroupDecisions,
  submitting,
  progress,
  issues = [],
  onBack,
  onConfirm,
}: {
  preview: BulkPreviewResult;
  rows: BulkClientRow[];
  dbDecisions: Record<number, 'skip' | 'updateExisting' | 'create'>;
  setDbDecisions: React.Dispatch<React.SetStateAction<Record<number, 'skip' | 'updateExisting' | 'create'>>>;
  groupDecisions: Record<number, { action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }>;
  setGroupDecisions: React.Dispatch<
    React.SetStateAction<Record<number, { action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }>>
  >;
  submitting: boolean;
  /** 자동 분할 등록 진행 상황. 없으면 표시하지 않는다. */
  progress?: { done: number; total: number } | null;
  /** 엑셀 파싱 단계에서 제외·정리한 행. 없으면 표시하지 않는다. */
  issues?: BulkRowIssue[];
  onBack: () => void;
  onConfirm: () => void;
}) {
  // 그룹에 속한 행 인덱스 집합 — 신규 행 카운트에서 제외 + 중복 표시 회피용
  const groupedIndexes = new Set<number>();
  preview.intraGroups.forEach((g) => g.rowIndexes.forEach((i) => groupedIndexes.add(i)));

  const dbMatchRows = preview.rows.filter((p) => p.dbMatch && !groupedIndexes.has(p.index));
  const newRows = preview.rows.filter((p) => !p.dbMatch && !groupedIndexes.has(p.index));

  // 생년월일·연락처가 모두 비어 있으면 동명이인 위험 때문에 중복 판정을 하지 않는다.
  // 그 행들이 "신규(중복 없음)"에 섞여 있으면, 같은 파일을 다시 올렸을 때 같은 사람이
  // 한 번 더 등록되는 이유를 화면에서 알 수 없다. 따로 세어 미리 알려준다.
  const uncheckableRows = preview.rows.filter(
    (p) => !p.dbMatch && !groupedIndexes.has(p.index) && !p.birthDate && !p.phone,
  );

  // 최종 등록 예정 카운트 (현재 결정 기준)
  function estimateFinalCount(): { create: number; update: number; skip: number } {
    let create = 0;
    let update = 0;
    let skip = 0;

    for (const g of preview.intraGroups) {
      const decision = groupDecisions[g.groupId];
      const memberRows = g.rowIndexes.map((i) => preview.rows.find((p) => p.index === i)!);
      if (!decision || decision.action === 'pickOne' || decision.action === 'merge') {
        const repIdx = decision?.representativeIndex ?? g.rowIndexes[0]!;
        const repPreview = preview.rows.find((p) => p.index === repIdx);
        if (repPreview?.dbMatch) {
          const d = dbDecisions[repIdx] ?? 'skip';
          if (d === 'updateExisting') update++;
          else if (d === 'create') create++;
          else skip++;
        } else {
          create++;
        }
        skip += memberRows.length - 1;
      } else {
        for (const mp of memberRows) {
          if (mp?.dbMatch) {
            const d = dbDecisions[mp.index] ?? 'skip';
            if (d === 'updateExisting') update++;
            else if (d === 'create') create++;
            else skip++;
          } else {
            create++;
          }
        }
      }
    }
    for (const p of preview.rows) {
      if (groupedIndexes.has(p.index)) continue;
      if (p.dbMatch) {
        const d = dbDecisions[p.index] ?? 'skip';
        if (d === 'updateExisting') update++;
        else if (d === 'create') create++;
        else skip++;
      } else {
        create++;
      }
    }
    return { create, update, skip };
  }

  const est = estimateFinalCount();

  function setGroup(
    groupId: number,
    patch: Partial<{ action: 'pickOne' | 'merge' | 'separate'; representativeIndex: number }>,
  ) {
    setGroupDecisions((prev) => ({
      ...prev,
      [groupId]: { ...(prev[groupId] ?? { action: 'pickOne', representativeIndex: 0 }), ...patch },
    }));
  }

  function setDb(idx: number, value: 'skip' | 'updateExisting' | 'create') {
    setDbDecisions((prev) => ({ ...prev, [idx]: value }));
  }

  function formatRowSummary(idx: number): string {
    const row = rows[idx];
    if (!row) return '';
    const parts: string[] = [row.name];
    if (row.birthDate) parts.push(row.birthDate);
    if (row.phone) parts.push(row.phone);
    return parts.join(' · ');
  }

  function formatRowExtras(idx: number): string {
    const row = rows[idx];
    if (!row) return '';
    const extras: string[] = [];
    if (row.adminDistrictName) extras.push(`동: ${row.adminDistrictName}`);
    if (row.incomeBracketName) extras.push(`소득: ${row.incomeBracketName}`);
    if (row.address) extras.push(`주소: ${row.address}`);
    if (row.note) extras.push(`메모: ${row.note}`);
    return extras.join(' · ');
  }

  return (
    <>
      <div className="overflow-y-auto p-5 space-y-5">
        {/* 값 문제로 제외·정리한 행 — 어느 행·어느 칸을 고쳐야 하는지 그대로 보여준다 */}
        {issues.length > 0 && (
          <section className="border border-red-200 dark:border-red-800/50 rounded-lg bg-red-50/60 dark:bg-red-900/15 p-3 space-y-1.5">
            <p className="text-sm font-semibold text-red-700 dark:text-red-300">
              고칠 값이 있는 행 {issues.length}개
            </p>
            <p className="text-xs text-red-700/80 dark:text-red-300/80">
              제외된 행은 등록되지 않습니다. 엑셀에서 해당 행을 고친 뒤 다시 올려주세요.
            </p>
            <ul className="max-h-32 overflow-y-auto space-y-0.5 text-xs text-surface-700 dark:text-surface-300">
              {issues.map((x) => (
                <li key={`${x.excelRow}-${x.reason}`}>
                  <span className="font-medium">{x.excelRow}행 {x.name || '(이름 없음)'}</span>
                  {' · '}
                  {x.reason}
                  <span className={`ml-1 ${x.kind === 'excluded' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    ({x.kind === 'excluded' ? '제외' : '값만 비움'})
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="bg-surface-100 dark:bg-surface-800 rounded px-2 py-2">
            <p className="text-xs text-surface-500">엑셀 총</p>
            <p className="text-base font-semibold text-surface-900 dark:text-surface-100">{preview.totalRows}행</p>
          </div>
          <div className="bg-green-50 dark:bg-green-900/20 rounded px-2 py-2">
            <p className="text-xs text-green-700 dark:text-green-300">신규 등록 예정</p>
            <p className="text-base font-semibold text-green-700 dark:text-green-300">{newRows.length}건</p>
          </div>
          <div className="bg-amber-50 dark:bg-amber-900/20 rounded px-2 py-2">
            <p className="text-xs text-amber-700 dark:text-amber-300">엑셀 내부 중복</p>
            <p className="text-base font-semibold text-amber-700 dark:text-amber-300">{preview.intraGroupCount}그룹</p>
          </div>
          <div className="bg-blue-50 dark:bg-blue-900/20 rounded px-2 py-2">
            <p className="text-xs text-blue-700 dark:text-blue-300">DB 중복 후보</p>
            <p className="text-base font-semibold text-blue-700 dark:text-blue-300">{dbMatchRows.length}건</p>
          </div>
        </div>

        {/* 중복 판정이 불가능한 행 — 다시 올렸을 때 같은 사람이 또 등록되는 원인 */}
        {uncheckableRows.length > 0 && (
          <section className="border border-amber-200 dark:border-amber-800/50 rounded-lg bg-amber-50/60 dark:bg-amber-900/15 p-3 space-y-1.5">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
              중복 확인이 안 되는 행 {uncheckableRows.length}개
            </p>
            <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
              생년월일·연락처가 모두 비어 있어 기존 이용자와 같은 사람인지 판단할 수 없습니다.
              (이름만으로 묶으면 동명이인이 한 사람으로 합쳐집니다.)
              이대로 등록하면 이미 등록된 이용자가 한 번 더 만들어질 수 있으니,
              엑셀에 생년월일이나 연락처를 채워 다시 올리는 편이 안전합니다.
            </p>
            <ul className="max-h-32 overflow-y-auto space-y-0.5 text-xs text-surface-700 dark:text-surface-300">
              {uncheckableRows.map((p) => (
                <li key={p.index}>
                  <span className="font-medium">{p.rowNo}행</span> · {p.name}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 엑셀 내부 중복 그룹 */}
        {preview.intraGroups.length > 0 && (
          <section className="space-y-3">
            <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
              엑셀 내부 중복 ({preview.intraGroups.length}그룹)
            </p>
            <p className="text-xs text-surface-500">
              <strong>이름·생년월일·연락처</strong>가 모두 같은 행입니다. 처리 방식을 선택하세요.
            </p>
            {preview.intraGroups.map((g) => {
              const decision = groupDecisions[g.groupId] ?? { action: 'pickOne' as const, representativeIndex: g.rowIndexes[0] ?? 0 };
              const firstRow = rows[g.rowIndexes[0] ?? 0];
              return (
                <div key={g.groupId} className="border border-amber-200 dark:border-amber-800/50 rounded-lg p-3 bg-amber-50/30 dark:bg-amber-900/10 space-y-3">
                  <p className="text-sm font-medium text-surface-900 dark:text-surface-100">
                    {firstRow?.name} · {firstRow?.birthDate ?? '생년월일 없음'} · {firstRow?.phone ?? '연락처 없음'}
                    <span className="ml-2 text-xs text-surface-500">({g.rowIndexes.length}개 행)</span>
                  </p>

                  <div className="space-y-1">
                    {(['pickOne', 'merge', 'separate'] as const).map((act) => (
                      <label key={act} className="flex items-start gap-2 cursor-pointer text-sm">
                        <input
                          type="radio"
                          name={`group-${g.groupId}`}
                          checked={decision.action === act}
                          onChange={() => setGroup(g.groupId, { action: act })}
                          className="mt-0.5 bg-white dark:bg-surface-800 border-surface-300 dark:border-surface-600"
                        />
                        <span className="text-surface-700 dark:text-surface-300">
                          {act === 'pickOne' && <><strong>대표 행만 등록</strong> — 선택한 행만 등록, 나머지는 건너뜀</>}
                          {act === 'merge' && <><strong>병합 등록</strong> — 대표 행의 빈 칸을 다른 행 값으로 채워서 등록</>}
                          {act === 'separate' && <><strong>모두 별개로 등록</strong> — 동명이인일 수도 있으니 따로 등록</>}
                        </span>
                      </label>
                    ))}
                  </div>

                  {(decision.action === 'pickOne' || decision.action === 'merge') && (
                    <div className="border-t border-amber-200 dark:border-amber-800/50 pt-2 space-y-1">
                      <p className="text-xs text-surface-500">대표 행 선택:</p>
                      {g.rowIndexes.map((idx) => (
                        <label key={idx} className="flex items-start gap-2 cursor-pointer text-xs">
                          <input
                            type="radio"
                            name={`group-rep-${g.groupId}`}
                            checked={decision.representativeIndex === idx}
                            onChange={() => setGroup(g.groupId, { representativeIndex: idx })}
                            className="mt-0.5 bg-white dark:bg-surface-800 border-surface-300 dark:border-surface-600"
                          />
                          <span className="text-surface-700 dark:text-surface-300">
                            <span className="font-mono text-surface-500">행 {idx + 1}</span>
                            {formatRowExtras(idx) ? <> · {formatRowExtras(idx)}</> : <span className="text-surface-400"> · (추가 정보 없음)</span>}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {/* DB 중복 후보 */}
        {dbMatchRows.length > 0 && (
          <section className="space-y-3">
            <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
              기존 이용자와 일치 ({dbMatchRows.length}건)
            </p>
            <p className="text-xs text-surface-500">
              이미 등록된 이용자와 매칭되는 행입니다. <strong>고유번호 일치</strong>는 다운로드한 이용자가 확실하므로 기본 <strong>업데이트</strong>, 그 외 추정 매칭은 안전을 위해 기본 <strong>건너뛰기</strong>입니다. 필요시 변경하세요.
            </p>
            {dbMatchRows.map((p) => {
              const m = p.dbMatch!;
              const decision = dbDecisions[p.index] ?? 'skip';
              return (
                <div key={p.index} className="border border-blue-200 dark:border-blue-800/50 rounded-lg p-3 bg-blue-50/30 dark:bg-blue-900/10 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <p className="text-surface-500 mb-0.5">엑셀 행 {p.rowNo}</p>
                      <p className="text-surface-900 dark:text-surface-100">{formatRowSummary(p.index)}</p>
                      {formatRowExtras(p.index) && <p className="text-surface-500 mt-0.5">{formatRowExtras(p.index)}</p>}
                    </div>
                    <div>
                      <p className="text-surface-500 mb-0.5">
                        기존 이용자 <span className={`ml-1 px-1.5 py-0.5 rounded ${
                          m.kind === 'id'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                            : m.kind === 'exact'
                              ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                        }`}>{m.kind === 'id' ? '고유번호 일치' : m.kind === 'exact' ? '완전 일치' : '유사 일치'}</span>
                      </p>
                      <p className="text-surface-900 dark:text-surface-100">
                        {m.name} · <span className="font-mono text-surface-500">{m.clientNumber}</span>
                        {m.status === 'closed' && <span className="ml-1 text-xs text-surface-500">(종결)</span>}
                      </p>
                      <p className="text-surface-500 mt-0.5">{[m.birthDate, m.phone].filter(Boolean).join(' · ') || '추가 정보 없음'}</p>
                      <p className="text-surface-500 mt-0.5">{m.reason}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3 pt-1 border-t border-blue-200/60 dark:border-blue-800/40">
                    {(['skip', 'updateExisting', 'create'] as const).map((v) => (
                      <label key={v} className="flex items-center gap-1.5 cursor-pointer text-sm">
                        <input
                          type="radio"
                          name={`db-${p.index}`}
                          checked={decision === v}
                          onChange={() => setDb(p.index, v)}
                          className="bg-white dark:bg-surface-800 border-surface-300 dark:border-surface-600"
                        />
                        <span className="text-surface-700 dark:text-surface-300">
                          {v === 'skip' && '건너뛰기'}
                          {v === 'updateExisting' && '기존 정보 업데이트'}
                          {v === 'create' && '별개로 등록 (동명이인)'}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* 신규 — 매칭 없는 행 */}
        {newRows.length > 0 && (
          <section>
            <details>
              <summary className="text-sm font-semibold text-surface-900 dark:text-surface-100 cursor-pointer">
                신규 등록 예정 ({newRows.length}건)
              </summary>
              <div className="mt-2 max-h-40 overflow-y-auto bg-surface-50 dark:bg-surface-800/50 rounded p-2 text-xs space-y-0.5">
                {newRows.map((p) => (
                  <p key={p.index} className="text-surface-700 dark:text-surface-300">
                    행 {p.rowNo}: {formatRowSummary(p.index)}
                  </p>
                ))}
              </div>
            </details>
          </section>
        )}

        {preview.totalRows === 0 && (
          <p className="text-sm text-surface-500">엑셀에서 유효한 행을 찾지 못했습니다.</p>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
        <p className="text-xs text-surface-600 dark:text-surface-400">
          확정 시: <strong className="text-green-700 dark:text-green-300">{est.create}명 신규</strong>
          {est.update > 0 && <> · <strong className="text-blue-700 dark:text-blue-300">{est.update}명 업데이트</strong></>}
          {est.skip > 0 && <> · <strong className="text-surface-500">{est.skip}건 건너뜀</strong></>}
        </p>
        <div className="flex gap-2">
          <button
            onClick={onBack}
            disabled={submitting}
            className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-surface-900 dark:text-surface-100 text-sm font-medium rounded"
          >
            처음으로
          </button>
          <button
            onClick={onConfirm}
            disabled={submitting || (est.create === 0 && est.update === 0)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
          >
            {/* 등록은 수천 건이 나눠 전송돼 오래 걸린다 — 멈춘 게 아니라는 신호로 스피너를 돌린다. */}
            {submitting && (
              <span
                className="w-4 h-4 shrink-0 rounded-full border-2 border-white/40 border-t-white animate-spin"
                aria-hidden="true"
              />
            )}
            {submitting
              ? progress
                ? `등록 중... ${progress.done}/${progress.total}`
                : '등록 중...'
              : '확정 등록'}
          </button>
        </div>
      </div>
    </>
  );
}
