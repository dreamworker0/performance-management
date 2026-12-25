import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import toast from 'react-hot-toast';
import {
  BULK_ROW_CHUNK_SIZE,
  createBulkAggregate,
  createBulkIndividual,
  createBulkPartner,
  fetchBulkNameCandidates,
  type BulkAggregateRow,
  type BulkIndividualRow,
  type BulkRowErrorItem,
  type BulkPartnerRow,
  type BulkSkippedRow,
} from '../lib/api/performance';
import type { CategoryNode } from '../types/category';
import { parseRow, type UploadType, type ParsedRow } from './utils/recordBulkParse';
import {
  applyNameAnswers,
  buildNameQuestions,
  excludedRowCount,
  initialAnswers,
  namesToCheck,
  unansweredCount,
  type NameQuestionSet,
} from './utils/recordBulkNameConfirm';

interface Params {
  categories: CategoryNode[];
  onClose: () => void;
  onCompleted?: (added: number) => void;
}

/**
 * 실적 일괄 업로드(엑셀) 데이터 파이프라인 훅.
 * useClientBulkUpload·useCategoryBulkUpload와 같은 결의 "업로드 상태 + 파싱 + 제출" 로직.
 * 파싱·검증 순수 로직은 utils/recordBulkParse(단위 테스트 보유)에 있고,
 * 이 훅은 상태 관리와 API 제출 오케스트레이션만 담당한다.
 * 표 렌더링과 템플릿 다운로드 UI는 RecordBulkUploadModal이 맡는다.
 */
// 후보 조회 한 번에 보내는 이름 수 — 서버 상한(1,000)과 같다.
const NAME_LOOKUP_CHUNK = 1000;

export function useRecordBulkUpload({ categories, onClose, onCompleted }: Params) {
  const [uploadType, setUploadType] = useState<UploadType>('INDIVIDUAL');
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedProgress, setSavedProgress] = useState<{ done: number; total: number } | null>(null);
  // 중복으로 빠진 행 — 있으면 모달을 닫지 않고 무엇이 빠졌는지 보여준다.
  const [skipResult, setSkipResult] = useState<
    { added: number; requested: number; skipped: BulkSkippedRow[] } | null
  >(null);
  // 동명이인 확인 — 이름만으로 사람이 정해지지 않는 행을 이름당 한 번 묻는다.
  const [nameSet, setNameSet] = useState<NameQuestionSet | null>(null);
  const [nameAnswers, setNameAnswers] = useState<Record<string, string>>({});
  const [checkingNames, setCheckingNames] = useState(false);
  // 후보 조회 차례 — 조회 중에 초기화하거나 다른 파일을 올리면 늦게 온 결과를 버린다.
  // 버리지 않으면 이전 파일의 답이 새 파일의 같은 엑셀 행 번호에 붙어 다른 사람 실적이 된다.
  const nameLookupSeq = useRef(0);

  const leaves = useMemo(
    () => categories.filter((c) => c.isLeaf && c.isActive),
    [categories],
  );

  // 세부사업명(leaf name) → categoryId. 같은 (org, fiscalYear) 안에서 leaf name은 unique.
  // 같은 이름이 여러 회계연도에 걸쳐 있다면 첫 매칭만 사용.
  const nameToCategoryId = useMemo(() => {
    const map = new Map<string, string>();
    leaves.forEach((c) => {
      const key = c.name.trim();
      if (!map.has(key)) map.set(key, c.id);
    });
    return map;
  }, [leaves]);

  function reset() {
    nameLookupSeq.current += 1;
    setCheckingNames(false);
    setRows([]);
    setFileName('');
    setSkipResult(null);
    setNameSet(null);
    setNameAnswers({});
  }

  function setNameAnswer(key: string, clientNumber: string) {
    setNameAnswers((prev) => ({ ...prev, [key]: clientNumber }));
  }

  // 엑셀의 이름마다 이름이 같거나 끝글자만 다른 이용자를 받아 물어볼 것을 만든다.
  // 실패해도 업로드는 막지 않는다 — 예전처럼 서버가 이름으로 찾는다.
  async function checkNames(parsed: ParsedRow[]) {
    const seq = ++nameLookupSeq.current;
    const names = namesToCheck(parsed);
    if (names.length === 0) return;
    setCheckingNames(true);
    try {
      const results = (await Promise.all(
        Array.from({ length: Math.ceil(names.length / NAME_LOOKUP_CHUNK) }, (_, i) =>
          fetchBulkNameCandidates(names.slice(i * NAME_LOOKUP_CHUNK, (i + 1) * NAME_LOOKUP_CHUNK))),
      )).flat();
      if (seq !== nameLookupSeq.current) return;
      const set = buildNameQuestions(parsed, results);
      setNameSet(set);
      setNameAnswers(initialAnswers(set));
    } catch {
      if (seq !== nameLookupSeq.current) return;
      toast('동명이인 후보를 불러오지 못했습니다. 이름으로 바로 등록을 시도합니다.', { icon: '⚠️' });
    } finally {
      if (seq === nameLookupSeq.current) setCheckingNames(false);
    }
  }

  function close() {
    if (saving) return;
    reset();
    onClose();
  }

  function switchType(t: UploadType) {
    if (saving || parsing) return;
    if (t === uploadType) return;
    setUploadType(t);
    reset();
  }

  // 파일 선택(input)과 끌어다 놓기가 함께 쓰는 파싱 경로.
  async function parseFile(file: File) {
    setParsing(true);
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const XLSX = await import('xlsx');
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0] ?? ''];
      if (!ws) throw new Error('시트를 찾을 수 없습니다.');
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: false });
      // 날짜는 표시 서식에 흔들리지 않게 raw로도 한 번 더 받는다.
      // cellDates: true와 함께 쓰면 Date 객체 또는 Excel serial이 들어온다(readDateCell이 처리).
      // 표시 문자열만 쓰면 엑셀 기본 날짜 서식이 "1/2/26"으로 찍혀 2026-01-02가 2001-02-26이 됐다.
      const jsonRaw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: true });

      const parsed: ParsedRow[] = [];
      json.forEach((row, idx) => {
        const rawName = String(row['세부사업명'] ?? '').trim();
        if (!rawName) return; // 완전 빈 행은 건너뜀
        parsed.push(parseRow(uploadType, idx + 2, row, nameToCategoryId, jsonRaw[idx]));
      });

      if (parsed.length === 0) {
        toast.error('읽을 수 있는 행이 없습니다. 템플릿을 확인하세요.');
        setRows([]);
        setFileName('');
      } else {
        setRows(parsed);
        if (uploadType === 'INDIVIDUAL') await checkNames(parsed);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '엑셀을 읽지 못했습니다.';
      toast.error(msg);
      setRows([]);
      setFileName('');
    } finally {
      setParsing(false);
    }
  }

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // 같은 파일 재선택 허용
    if (!file) return;
    await parseFile(file);
  }

  const errorCount = rows.filter((r) => r.error).length;
  const nameUnanswered = nameSet ? unansweredCount(nameSet, nameAnswers) : 0;
  const nameExcluded = nameSet ? excludedRowCount(nameSet, nameAnswers) : 0;
  const validCount = rows.length - errorCount - nameExcluded;

  async function submit() {
    if (rows.length === 0 || errorCount > 0 || nameUnanswered > 0 || checkingNames) return;
    // "이 중에 없음" 행은 빼고, 고른 사람은 이용자번호로 보낸다.
    const applied = uploadType === 'INDIVIDUAL' && nameSet
      ? applyNameAnswers(rows, nameSet, nameAnswers)
      : { rows, excluded: 0 };
    const sendRows = applied.rows;
    if (sendRows.length === 0) { toast.error('등록할 행이 없습니다.'); return; }
    const excludedNote = applied.excluded > 0 ? ` · ${applied.excluded}건 제외(이 중에 없음)` : '';
    setSaving(true);
    // 1,600행이면 400행씩 네 번 나눠 보낸다 — 그동안 멈춘 것처럼 보이지 않게 진행률을 둔다.
    setSavedProgress(sendRows.length > BULK_ROW_CHUNK_SIZE ? { done: 0, total: sendRows.length } : null);
    const onProgress = (done: number, total: number) => {
      if (total > BULK_ROW_CHUNK_SIZE) setSavedProgress({ done, total });
    };
    setSkipResult(null);
    try {
      let added = 0;
      let skipped: BulkSkippedRow[] = [];
      if (uploadType === 'AGGREGATE') {
        const payload: BulkAggregateRow[] = sendRows.map((r) => ({
          categoryId: r.categoryId as string,
          date: r.date,
          session: r.session,
          freeMaleCount: r.freeMale ?? 0,
          freeFemaleCount: r.freeFemale ?? 0,
          paidMaleCount: r.paidMale ?? 0,
          paidFemaleCount: r.paidFemale ?? 0,
          freeUnknownCount: r.freeUnknown ?? 0,
          paidUnknownCount: r.paidUnknown ?? 0,
          note: r.note || null,
        }));
        const res = await createBulkAggregate(payload, onProgress);
        added = res.added;
      } else if (uploadType === 'INDIVIDUAL') {
        const payload: BulkIndividualRow[] = sendRows.map((r) => ({
          categoryId: r.categoryId as string,
          date: r.date,
          session: r.session,
          clientNumber: r.clientNumber,
          clientName: r.clientName,
          clientBirthDate: r.clientBirthDate,
          isPaid: r.isPaid ?? null,
          note: r.note || null,
        }));
        const res = await createBulkIndividual(payload, onProgress);
        added = res.added;
        skipped = res.skipped ?? [];
      } else {
        const payload: BulkPartnerRow[] = sendRows.map((r) => ({
          categoryId: r.categoryId as string,
          date: r.date,
          session: r.session,
          partnerName: r.partnerName as string,
          headCount: r.headCount as number,
          isPaid: r.isPaid ?? null,
          note: r.note || null,
        }));
        const res = await createBulkPartner(payload, onProgress);
        added = res.added;
        skipped = res.skipped ?? [];
      }
      onCompleted?.(added);
      if (skipped.length > 0) {
        // 어떤 행이 왜 빠졌는지 확인할 시간을 준다 — 토스트만 띄우고 닫으면 놓친다.
        toast.success(`${added}건 등록 · ${skipped.length}건 중복 제외${excludedNote}`);
        setSkipResult({ added, requested: sendRows.length, skipped });
        setRows([]);
        setFileName('');
        setNameSet(null);
        setNameAnswers({});
        return;
      }
      toast.success(`${added}건 등록되었습니다.${excludedNote}`);
      reset();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '등록에 실패했습니다.';
      // 서버가 거절한 행을 전부 미리보기에 표시한다 — 첫 건만 알려주면 한 줄씩 고쳐 다시 올리게 된다.
      const rowErrors = (err as { rowErrors?: BulkRowErrorItem[] } | null)?.rowErrors ?? [];
      if (rowErrors.length > 0) {
        const byIndex = new Map(rowErrors.map((e) => [e.index, e.message.replace(/^\d+행:\s*/, '')]));
        // 서버의 index는 보낸 행 기준이다 — "이 중에 없음"으로 뺀 행이 있으면 엑셀 행 번호로 되돌려 맞춘다.
        const errorByRow = new Map<number, string>();
        byIndex.forEach((message, i) => { const sent = sendRows[i]; if (sent) errorByRow.set(sent.rowIndex, message); });
        setRows((prev) => prev.map((r) => (errorByRow.has(r.rowIndex) ? { ...r, error: errorByRow.get(r.rowIndex) ?? r.error } : r)));
        const saved = msg.match(/\(앞의 .+건은 저장됐습니다.*\)/)?.[0];
        toast.error(`오류 ${rowErrors.length}건이 있습니다. 표시된 행을 엑셀에서 고쳐 다시 올려주세요.${saved ? ` ${saved}` : ''}`);
      } else {
        toast.error(msg);
      }
    } finally {
      setSaving(false);
      setSavedProgress(null);
    }
  }

  return {
    uploadType,
    rows,
    fileName,
    parsing,
    saving,
    savedProgress,
    skipResult,
    leaves,
    errorCount,
    validCount,
    nameSet,
    nameAnswers,
    setNameAnswer,
    checkingNames,
    nameUnanswered,
    nameExcluded,
    reset,
    close,
    switchType,
    handleFile,
    parseFile,
    submit,
  };
}
