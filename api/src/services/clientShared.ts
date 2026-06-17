// 이용자 커스텀 필드 정의·정규화 — 일괄/단건/프로필 등록이 공유하는 순수 헬퍼.
// (clientBulkService, clientProfileService, routes/clients.ts가 함께 사용)

// 기관 커스텀 필드 정의 1개의 런타임 표현 (Organization.clientExtraFieldsDef)
export type ClientExtraFieldDef = {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select' | 'textarea';
  options?: string[];
  required?: boolean;
};

// 입력값(extraValues)을 정의에 맞춰 정규화. 정의에 없는 key는 제거, 타입 불일치는 무시.
// 빈 문자열·null은 키 자체를 빼서 "값 없음"으로 저장 (조회 시 '-' 표시).
// 단건 등록(routes/clients.ts)과 일괄 등록(bulkUpsertClients)이 공유한다.
export function normalizeExtraValues(
  raw: Record<string, string | number | null> | null | undefined,
  defs: ClientExtraFieldDef[] | null | undefined,
): Record<string, string | number> | null {
  if (!raw || !defs || defs.length === 0) return null;
  const out: Record<string, string | number> = {};
  const byKey = new Map(defs.map((d) => [d.key, d]));
  for (const [k, v] of Object.entries(raw)) {
    const def = byKey.get(k);
    if (!def) continue;
    if (v === null || v === '' || v === undefined) continue;
    if (def.type === 'number') {
      const n = typeof v === 'number' ? v : Number(v);
      if (Number.isFinite(n)) out[k] = n;
      continue;
    }
    if (def.type === 'date') {
      const s = String(v).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) out[k] = s;
      continue;
    }
    if (def.type === 'select') {
      const s = String(v);
      if (def.options?.includes(s)) out[k] = s;
      continue;
    }
    // text / textarea
    const s = String(v).slice(0, 500).trim();
    if (s) out[k] = s;
  }
  return Object.keys(out).length === 0 ? null : out;
}
