// 통계 라우트(routes/statistics.ts)의 순수 집계 헬퍼 모음.
// DB 의존이 없는 함수만 모아 단위 테스트 가능하게 분리했다.

// 콤마 구분 문자열 또는 반복 쿼리 파라미터를 문자열 배열로 정규화
export function parseCategoryIds(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.flatMap((s) => s.split(',').map((v) => v.trim())).filter(Boolean);
  return raw.split(',').map((v) => v.trim()).filter(Boolean);
}

// 복수(categoryIds)와 단일(categoryId) 파라미터를 하나의 목록으로 합친다.
// parseCategoryIds는 값이 없을 때 null이 아니라 **빈 배열**을 준다 — 빈 배열은 truthy라
// `parseCategoryIds(many) || (one ? [one] : [])`로 이으면 오른쪽이 영영 평가되지 않는다.
// 그러면 categoryId 하나만 넘긴 호출이 필터 없이 기관 전체 leaf를 집계한다.
export function resolveCategoryIdsParam(
  many: string | string[] | undefined,
  one: string | undefined,
): string[] {
  const parsed = parseCategoryIds(many);
  if (parsed.length > 0) return parsed;
  return one ? [one] : [];
}

// 연령대 집계 시 행 순서를 고정하는 라벨 순서(ageBandLabel 출력과 일치).
export const AGE_BAND_ORDER = ['0대', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대 이상', '미상'];

// 기준일(refDate) 시점의 만 나이 → 연령대 라벨 ('20대', '90대 이상', '미상')
export function ageBandLabel(birthDate: Date | null, refDate: Date): string {
  if (!birthDate) return '미상';
  let age = refDate.getUTCFullYear() - birthDate.getUTCFullYear();
  const m = refDate.getUTCMonth() - birthDate.getUTCMonth();
  if (m < 0 || (m === 0 && refDate.getUTCDate() < birthDate.getUTCDate())) age--;
  if (age < 0) return '미상';
  if (age >= 90) return '90대 이상';
  const decade = Math.floor(age / 10) * 10;
  return `${decade}대`;
}

// ── 이용자 추가 필드(커스텀 필드) 통계 집계 유틸 ────────────────
// Organization.clientExtraFieldsDef(JSON) 중 analyze=true && select/number/date 만 통계 대상.
export type GenderBucket = { male: number; female: number; unknown: number };

export type AnalyzeField = {
  key: string;
  label: string;
  type: 'select' | 'number' | 'date';
  options?: string[];
  bucketSize?: number;
  dateGranularity: 'year' | 'month';
};

// org.clientExtraFieldsDef(unknown JSON)에서 통계 대상 필드만 안전하게 추린다.
export function loadAnalyzeFields(defRaw: unknown): AnalyzeField[] {
  if (!Array.isArray(defRaw)) return [];
  const out: AnalyzeField[] = [];
  for (const d of defRaw as Array<Record<string, unknown>>) {
    if (!d || d.analyze !== true) continue;
    const type = d.type;
    if (type !== 'select' && type !== 'number' && type !== 'date') continue;
    out.push({
      key: String(d.key),
      label: String(d.label),
      type,
      options: Array.isArray(d.options) ? (d.options as unknown[]).map(String) : undefined,
      bucketSize: typeof d.bucketSize === 'number' ? d.bucketSize : undefined,
      dateGranularity: d.dateGranularity === 'month' ? 'month' : 'year',
    });
  }
  return out;
}

// 추가 필드 원시값 → 버킷 라벨. 빈 값/형식 오류면 null(집계 제외).
export function extraBucketLabel(def: AnalyzeField, raw: unknown): string | null {
  const values = raw as Record<string, unknown> | null | undefined;
  const v = values?.[def.key];
  if (v == null || v === '') return null;
  if (def.type === 'select') return String(v);
  if (def.type === 'number') {
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    if (def.bucketSize && def.bucketSize > 0) {
      const lo = Math.floor(n / def.bucketSize) * def.bucketSize;
      return `${lo}~${lo + def.bucketSize - 1}`;
    }
    return String(n);
  }
  // date: 'yyyy-mm-dd'
  const s = String(v);
  return def.dateGranularity === 'month' ? s.slice(0, 7) : s.slice(0, 4);
}

// 필드별 누적 맵(label→성별버킷)을 응답용 items 배열로 정렬·변환.
export function buildExtraItems(field: AnalyzeField, m: Map<string, GenderBucket>) {
  const entries = Array.from(m.entries())
    .map(([value, b]) => ({ value, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown }))
    .filter((it) => it.total > 0);

  if (field.type === 'select' && field.options && field.options.length > 0) {
    const idx = new Map(field.options.map((o, i) => [o, i] as const));
    entries.sort((a, b) => {
      const ia = idx.get(a.value) ?? Number.MAX_SAFE_INTEGER;
      const ib = idx.get(b.value) ?? Number.MAX_SAFE_INTEGER;
      return ia !== ib ? ia - ib : b.total - a.total;
    });
  } else if (field.type === 'number' || field.type === 'date') {
    entries.sort((a, b) => {
      const na = parseInt(a.value, 10);
      const nb = parseInt(b.value, 10);
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return a.value.localeCompare(b.value);
    });
  } else {
    entries.sort((a, b) => b.total - a.total);
  }
  return entries;
}

// 분석 필드 목록으로 빈 누적 맵 묶음을 만든다.
export function initExtraMaps(fields: AnalyzeField[]): Map<string, Map<string, GenderBucket>> {
  const m = new Map<string, Map<string, GenderBucket>>();
  fields.forEach((f) => m.set(f.key, new Map()));
  return m;
}

// 한 이용자의 extraValues를 분석 필드 누적 맵에 반영.
export function accumulateExtra(
  fields: AnalyzeField[],
  maps: Map<string, Map<string, GenderBucket>>,
  extraValues: unknown,
  gKey: keyof GenderBucket,
  /** 같은 이용자의 행 수 — groupBy 로 묶어 받는 호출부가 넘긴다. */
  weight = 1,
) {
  for (const f of fields) {
    const label = extraBucketLabel(f, extraValues);
    if (label === null) continue;
    const inner = maps.get(f.key)!;
    const b = inner.get(label) ?? { male: 0, female: 0, unknown: 0 };
    b[gKey] += weight;
    inner.set(label, b);
  }
}

// 누적 맵 묶음 → 응답 extra 배열.
export function buildExtraResponse(fields: AnalyzeField[], maps: Map<string, Map<string, GenderBucket>>) {
  return fields
    .map((f) => ({ key: f.key, label: f.label, type: f.type, items: buildExtraItems(f, maps.get(f.key)!) }))
    .filter((e) => e.items.length > 0);
}
