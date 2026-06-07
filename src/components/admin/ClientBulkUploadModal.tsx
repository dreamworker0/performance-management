import * as XLSX from 'xlsx';
import type { useClientBulkUpload } from '../../hooks/useClientBulkUpload';
import type {
  BulkClientRow,
  BulkPreviewResult,
} from '../../lib/api/clients';
import { getClientsForExport } from '../../lib/api/clients';
import type { ClientExtraFieldDef } from '../../types/client';
import { GENDER_LABEL } from '../../types/client';
import type { ClientNumberPolicy } from '../../lib/api/organizations';
import { useToast } from '../../hooks/useToast';
import { ID_COLUMN_HEADER } from '../../hooks/utils/clientBulkParse';

type BulkUpload = ReturnType<typeof useClientBulkUpload>;

type Props = {
  bulkUpload: BulkUpload;
  policy: ClientNumberPolicy;
  /** 기관 커스텀 필드 정의 — 템플릿 열·안내에 반영 */
  extraFields: ClientExtraFieldDef[];
};

// 추가 필드 타입별 샘플 값 — 빈 틀에서 작성 형식을 보여준다.
function extraSample(def: ClientExtraFieldDef): string {
  if (def.type === 'select') return def.options?.[0] ?? '';
  if (def.type === 'number') return '0';
  if (def.type === 'date') return '2026-01-01';
  return '';
}

// 일괄 등록용 엑셀 다운로드.
// - withExistingData=true: 현재 이용자 전체 프로필 + 샘플 1행. 기존 자료 점검·보완용.
//   주소·소득·장애·메모·커스텀 필드까지 채우려면 목록 API로 부족해 별도 내보내기 API를 호출한다.
// - withExistingData=false: 헤더 + 샘플 1행만. 신규 등록용 (API 호출 없음).
// 컬럼 순서: 이름 | (이용자번호) | 생년월일 | 성별 | 연락처 | 주소 | 소득구분 | 장애유형 | 메모 | (기관 추가 필드…)
// 행정동은 주소로부터 추론 가능하므로 템플릿에서 제외 — 등록 후 개별 편집으로 보정.
async function downloadTemplate(
  policy: ClientNumberPolicy,
  withExistingData: boolean,
  extraFields: ClientExtraFieldDef[],
) {
  const includeNumber = policy !== 'HIDDEN';
  // 고유번호(client.id) 열은 "현재 데이터 포함"에만 맨 앞에 둔다. 빈 틀(신규)에는 없다.
  const idHeader = withExistingData ? [ID_COLUMN_HEADER] : [];
  const header = [
    ...idHeader,
    '이름',
    ...(includeNumber ? ['이용자번호'] : []),
    '생년월일',
    '성별',
    '연락처',
    '주소',
    '소득구분',
    '장애유형',
    '메모',
    ...extraFields.map((f) => f.label),
  ];
  const baseSample = includeNumber
    ? [
        '홍길동',
        policy === 'MANUAL' ? '2026-001' : '',
        '1950-03-15',
        '남',
        '010-0000-0000',
        '서울특별시 강남구 …',
        '',
        '지체장애',
        '샘플 행 — 작성 후 삭제 가능',
      ]
    : ['홍길동', '1950-03-15', '남', '010-0000-0000', '서울특별시 강남구 …', '', '지체장애', '샘플 행 — 작성 후 삭제 가능'];
  // 신규 샘플 행은 고유번호를 비워둔다(빈 칸 = 신규로 등록).
  const sampleRow = [...idHeader.map(() => ''), ...baseSample, ...extraFields.map(extraSample)];

  let aoa: (string | undefined)[][];
  let fileNameSuffix: string;
  if (withExistingData) {
    const data = await getClientsForExport();
    const existing = data.map((c) => [
      c.id,
      c.name,
      ...(includeNumber ? [c.clientNumber] : []),
      c.profile?.birthDate ? c.profile.birthDate.slice(0, 10) : '',
      c.profile?.gender ? GENDER_LABEL[c.profile.gender] : '',
      c.profile?.phone ?? '',
      c.profile?.address ?? '',
      c.profile?.incomeBracket?.name ?? '',
      c.disabilities.map((d) => d.disabilityType.name).join(', '),
      c.profile?.note ?? '',
      ...extraFields.map((f) => {
        const v = c.profile?.extraValues?.[f.key];
        return v == null ? '' : String(v);
      }),
    ]);
    aoa = [header, ...existing, ...(existing.length === 0 ? [sampleRow] : [])];
    fileNameSuffix = '현재데이터포함';
  } else {
    aoa = [header, sampleRow];
    fileNameSuffix = '빈틀';
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = header.map(() => ({ wch: 14 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '이용자');
  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `이용자_일괄등록_${fileNameSuffix}_${today}.xlsx`);
}

export default function ClientBulkUploadModal({ bulkUpload, policy, extraFields }: Props) {
  const { showToast } = useToast();
  const {
    showBulk,
    setShowBulk,
    bulkStep,
    setBulkStep,
    bulkUploading,
    bulkSubmitting,
    bulkRows,
    bulkPreview,
    bulkResult,
    dbDecisions,
    setDbDecisions,
    groupDecisions,
    setGroupDecisions,
    fileInputRef,
    resetBulk,
    handleBulkUpload,
    handleBulkConfirm,
  } = bulkUpload;

  if (!showBulk) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={() => { if (!bulkUploading && !bulkSubmitting) { setShowBulk(false); resetBulk(); } }}
    >
      <div
        className={`bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full ${bulkStep === 'preview' ? 'max-w-3xl' : 'max-w-xl'} max-h-[90vh] overflow-hidden flex flex-col`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 bg-primary-600 text-white">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            이용자 일괄 등록
            {bulkStep === 'preview' && <span className="text-xs font-normal opacity-80">· 중복 확인</span>}
            {bulkStep === 'result' && <span className="text-xs font-normal opacity-80">· 결과</span>}
          </h2>
          <button
            onClick={() => { if (!bulkUploading && !bulkSubmitting) { setShowBulk(false); resetBulk(); } }}
            className="hover:bg-white/10 rounded p-1"
            disabled={bulkUploading || bulkSubmitting}
            aria-label="닫기"
          >
            ×
          </button>
        </div>

        {bulkStep === 'upload' && (
          <>
            <div className="overflow-y-auto p-5 space-y-5">
              <div className="flex gap-3">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">1</span>
                <div className="flex-1 space-y-2">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 다운로드</p>
                  <p className="text-xs text-surface-500">처음 등록하면 <strong>빈 틀</strong>을, 기존 자료를 정리하려면 <strong>현재 데이터 포함</strong>을 받으세요.</p>
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    💡 <strong>현재 데이터 포함</strong> 파일의 맨 앞 <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">{ID_COLUMN_HEADER}</code> 열은 같은 사람을 정확히 알아보기 위한 식별값입니다. <strong>지우거나 바꾸지 마세요.</strong> 이 열이 있으면 이름·생년월일·연락처를 고쳐도 같은 이용자로 업데이트됩니다. 새 이용자는 이 칸을 비워두면 됩니다.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => { void downloadTemplate(policy, false, extraFields); }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium rounded"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                      </svg>
                      빈 틀 다운로드
                    </button>
                    <button
                      onClick={() => {
                        downloadTemplate(policy, true, extraFields).catch((err) => {
                          console.error('현재 데이터 다운로드 실패:', err);
                          showToast('이용자 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.', 'error');
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-xs font-medium rounded border border-surface-300 dark:border-surface-600"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                      </svg>
                      현재 데이터 포함 다운로드
                    </button>
                  </div>
                </div>
              </div>

              <div className="border-t border-surface-200 dark:border-surface-700" />

              <div className="flex gap-3">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">2</span>
                <div className="flex-1 space-y-2">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀에 이용자 정보 추가</p>
                  <p className="text-xs text-surface-500">각 열을 아래 형식에 맞게 작성하세요. <strong className="text-surface-900 dark:text-surface-100">이름은 필수</strong>입니다.</p>
                  <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded">
                    <table className="w-full text-xs">
                      <thead className="bg-surface-50 dark:bg-surface-800/50 text-surface-600 dark:text-surface-400">
                        <tr>
                          <th className="px-2 py-1.5 text-left font-medium">이름*</th>
                          <th className="px-2 py-1.5 text-left font-medium">생년월일</th>
                          <th className="px-2 py-1.5 text-left font-medium">성별</th>
                          <th className="px-2 py-1.5 text-left font-medium">장애유형</th>
                        </tr>
                      </thead>
                      <tbody className="text-surface-700 dark:text-surface-300">
                        <tr>
                          <td className="px-2 py-1.5">홍길동</td>
                          <td className="px-2 py-1.5">1950-03-15</td>
                          <td className="px-2 py-1.5">남</td>
                          <td className="px-2 py-1.5">지체장애, 시각장애</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-surface-500">
                    성별: <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">남</code> / <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">여</code> / <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">기타</code> · 장애유형은 쉼표로 구분 · 소득구분·장애유형은 마스터에 등록된 이름과 정확히 일치해야 매칭됩니다. 행정동은 주소를 입력하면 등록 후 개별 편집에서 보정합니다.
                  </p>
                  {extraFields.length > 0 && (
                    <p className="text-xs text-surface-500">
                      기관 추가 필드 열: {extraFields.map((f) => f.label).join(' · ')} — 맨 뒤에 추가되어 있습니다.
                      선택형 필드는 설정된 보기 값과 정확히 일치해야 저장됩니다
                      {(() => {
                        const sel = extraFields.find((f) => f.type === 'select' && f.options && f.options.length > 0);
                        return sel ? <> (예: {sel.label} → {sel.options!.join(' / ')})</> : null;
                      })()}
                      . 날짜는 <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">YYYY-MM-DD</code> 형식입니다.
                    </p>
                  )}
                  <p className="text-xs text-primary-700 dark:text-primary-300">
                    💡 <strong>이름 + 생년월일 + 연락처</strong>가 같으면 중복으로 묶입니다. 파일 첨부 후 직접 확인하고 등록 여부를 결정할 수 있습니다.
                  </p>
                  {policy === 'MANUAL' && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      현재 기관 정책: 이용자번호 <strong>수동 입력 필수</strong> — 이용자번호 칸이 비어있는 행은 건너뜁니다.
                    </p>
                  )}
                  {policy === 'HIDDEN' && (
                    <p className="text-xs text-surface-500">
                      현재 기관 정책: 이용자번호 <strong>사용 안 함</strong> — 엑셀에 이용자번호 열은 포함되지 않습니다.
                    </p>
                  )}
                </div>
              </div>

              <div className="border-t border-surface-200 dark:border-surface-700" />

              <div className="flex gap-3">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">3</span>
                <div className="flex-1 space-y-2">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 업로드</p>
                  <label
                    className={`block border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                      bulkUploading
                        ? 'border-surface-300 dark:border-surface-700 opacity-50 cursor-not-allowed'
                        : 'border-surface-300 dark:border-surface-600 hover:border-primary-500 hover:bg-primary-50/30 dark:hover:bg-primary-900/10'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls"
                      disabled={bulkUploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleBulkUpload(f);
                      }}
                      className="hidden"
                    />
                    <svg className="w-8 h-8 mx-auto text-surface-400 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
                    </svg>
                    <p className="text-sm font-medium text-surface-700 dark:text-surface-300">
                      {bulkUploading ? '미리보기 준비 중...' : '파일 첨부하기'}
                    </p>
                    <p className="text-xs text-surface-500 mt-1">.xlsx 또는 .xls 파일을 클릭하여 선택하세요</p>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
              <button
                onClick={() => { if (!bulkUploading) { setShowBulk(false); resetBulk(); } }}
                disabled={bulkUploading}
                className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-sm font-medium rounded"
              >
                닫기
              </button>
            </div>
          </>
        )}

        {bulkStep === 'preview' && bulkPreview && (
          <BulkPreviewView
            preview={bulkPreview}
            rows={bulkRows}
            dbDecisions={dbDecisions}
            setDbDecisions={setDbDecisions}
            groupDecisions={groupDecisions}
            setGroupDecisions={setGroupDecisions}
            submitting={bulkSubmitting}
            onBack={() => setBulkStep('upload')}
            onConfirm={handleBulkConfirm}
          />
        )}

        {bulkStep === 'result' && bulkResult && (
          <>
            <div className="overflow-y-auto p-5 space-y-3">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">등록 결과</p>
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300 rounded px-3 py-2">
                  <p className="text-xs">성공</p>
                  <p className="text-lg font-semibold">{bulkResult.successCount}명</p>
                </div>
                <div className="bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 rounded px-3 py-2">
                  <p className="text-xs">건너뜀</p>
                  <p className="text-lg font-semibold">{bulkResult.skippedCount}건</p>
                </div>
                <div className="bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 rounded px-3 py-2">
                  <p className="text-xs">실패</p>
                  <p className="text-lg font-semibold">{bulkResult.failedCount}건</p>
                </div>
              </div>
              {bulkResult.success.length > 0 && (
                <div className="text-xs text-surface-600 dark:text-surface-400">
                  신규 {bulkResult.success.filter((s) => s.action === 'create').length}명 ·
                  정보 업데이트 {bulkResult.success.filter((s) => s.action === 'updateExisting').length}명
                </div>
              )}
              {bulkResult.failed.length > 0 && (
                <div className="max-h-40 overflow-y-auto bg-surface-50 dark:bg-surface-800/50 rounded p-2 text-xs space-y-1">
                  {bulkResult.failed.map((f, i) => (
                    <p key={i} className="text-red-700 dark:text-red-300">
                      행 {f.row} ({f.name || '이름 없음'}): {f.reason}
                    </p>
                  ))}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
              <button
                onClick={() => { setShowBulk(false); resetBulk(); }}
                className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
              >
                닫기
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 일괄 등록 미리보기 화면 — 엑셀 내부 중복 그룹 + DB 중복 후보를 행별로 검토.
// 부모(모달)가 결정 상태를 보유하고, 본 컴포넌트는 그것을 변경한다.
function BulkPreviewView({
  preview,
  rows,
  dbDecisions,
  setDbDecisions,
  groupDecisions,
  setGroupDecisions,
  submitting,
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
  onBack: () => void;
  onConfirm: () => void;
}) {
  // 그룹에 속한 행 인덱스 집합 — 신규 행 카운트에서 제외 + 중복 표시 회피용
  const groupedIndexes = new Set<number>();
  preview.intraGroups.forEach((g) => g.rowIndexes.forEach((i) => groupedIndexes.add(i)));

  const dbMatchRows = preview.rows.filter((p) => p.dbMatch && !groupedIndexes.has(p.index));
  const newRows = preview.rows.filter((p) => !p.dbMatch && !groupedIndexes.has(p.index));

  // 최종 등록 예정 카운트 (현재 결정 기준)
  function estimateFinalCount(): { create: number; update: number; skip: number } {
    let create = 0;
    let update = 0;
    let skip = 0;

    // 그룹: 결정에 따라 카운트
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
        // separate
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
    // 그룹 밖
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
    if (row.disabilityTypeNames && row.disabilityTypeNames.length > 0) extras.push(`장애: ${row.disabilityTypeNames.join(', ')}`);
    if (row.note) extras.push(`메모: ${row.note}`);
    return extras.join(' · ');
  }

  return (
    <>
      <div className="overflow-y-auto p-5 space-y-5">
        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="bg-surface-100 dark:bg-surface-800 rounded px-2 py-2">
            <p className="text-xs text-surface-500">엑셀 총</p>
            <p className="text-base font-semibold text-surface-900 dark:text-surface-100">{preview.totalRows}행</p>
          </div>
          <div className="bg-green-50 dark:bg-green-900/20 rounded px-2 py-2">
            <p className="text-xs text-green-700 dark:text-green-300">신규 (중복 없음)</p>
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
                          className="mt-0.5"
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
                            className="mt-0.5"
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
            className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-sm font-medium rounded"
          >
            처음으로
          </button>
          <button
            onClick={onConfirm}
            disabled={submitting || (est.create === 0 && est.update === 0)}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
          >
            {submitting ? '등록 중...' : '확정 등록'}
          </button>
        </div>
      </div>
    </>
  );
}
