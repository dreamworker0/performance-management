import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { updateMyOrganization } from '../../lib/api/organizations';
import {
  CLIENT_SEARCH_FIELD_ORDER,
  CLIENT_SEARCH_FIELD_LABEL,
  CLIENT_SEARCH_FIELD_EXAMPLE,
  CLIENT_SEARCH_FIELD_MAX,
  PII_CLIENT_SEARCH_FIELDS,
  normalizeClientSearchFields,
  type ClientSearchField,
} from '../../lib/clientSearchFields';

/**
 * 이용자 검색 결과에 함께 보여줄 항목 설정.
 *
 * 이름·이용자번호는 항상 첫 줄에 나오므로 선택 대상이 아니다.
 * 한 줄이 길어져 알아보기 어려워지는 걸 막으려고 최대 3개까지만 고를 수 있다.
 */
export default function ClientSearchFieldsSettings() {
  const { organization, loading, refresh } = useMyOrganization();
  const [selected, setSelected] = useState<ClientSearchField[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (organization) setSelected(normalizeClientSearchFields(organization.clientSearchFields));
  }, [organization]);

  if (loading || !organization) {
    return (
      <div className="glass-card p-6 mb-6">
        <p className="text-sm text-surface-500">불러오는 중...</p>
      </div>
    );
  }

  const saved = normalizeClientSearchFields(organization.clientSearchFields);
  const dirty =
    saved.length !== selected.length || saved.some((f, i) => f !== selected[i]);
  const atMax = selected.length >= CLIENT_SEARCH_FIELD_MAX;

  const toggle = (field: ClientSearchField) => {
    setSelected((prev) => {
      if (prev.includes(field)) return prev.filter((f) => f !== field);
      if (prev.length >= CLIENT_SEARCH_FIELD_MAX) return prev;
      // 저장·표시 모두 정해진 순서를 따른다(고른 순서가 아니라).
      return CLIENT_SEARCH_FIELD_ORDER.filter((f) => f === field || prev.includes(f));
    });
  };

  async function handleSave() {
    setSaving(true);
    try {
      await updateMyOrganization({ clientSearchFields: selected });
      toast.success('검색 결과 표시 항목을 저장했습니다.');
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  const previewHint = CLIENT_SEARCH_FIELD_ORDER.filter((f) => selected.includes(f))
    .map((f) => CLIENT_SEARCH_FIELD_EXAMPLE[f])
    .join(' · ');

  return (
    <div className="glass-card p-6 mb-6">
      <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-1">
        검색 결과 표시 항목
      </h2>
      <p className="text-xs text-surface-500 mb-4">
        이름이 같은 사람을 구분할 수 있도록, 이용자를 검색했을 때 함께 보여줄 정보를 고르세요.
        이름과 이용자번호는 항상 표시되며, 여기서 고른 항목은 그 아래 줄에 나옵니다.
        (최대 {CLIENT_SEARCH_FIELD_MAX}개)
      </p>

      <div className="space-y-2">
        {CLIENT_SEARCH_FIELD_ORDER.map((field) => {
          const checked = selected.includes(field);
          const disabled = !checked && atMax;
          return (
            <label
              key={field}
              className={`flex items-start gap-3 p-3 rounded-xl border transition-colors ${
                checked
                  ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                  : 'border-surface-200 dark:border-surface-700'
              } ${
                disabled
                  ? 'opacity-40 cursor-not-allowed'
                  : 'cursor-pointer hover:bg-surface-50 dark:hover:bg-surface-800/50'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={() => toggle(field)}
                className="mt-1 accent-primary-600"
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-surface-900 dark:text-surface-100">
                  {CLIENT_SEARCH_FIELD_LABEL[field]}
                  <span className="ml-2 text-xs font-normal text-surface-500">
                    예: {CLIENT_SEARCH_FIELD_EXAMPLE[field]}
                  </span>
                </p>
                {PII_CLIENT_SEARCH_FIELDS.includes(field) && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                    개인정보입니다. 검색하는 사람에게 늘 보이게 되니 꼭 필요할 때만 고르세요.
                  </p>
                )}
              </div>
            </label>
          );
        })}
      </div>

      {atMax && (
        <p className="text-xs text-surface-500 mt-2">
          최대 {CLIENT_SEARCH_FIELD_MAX}개까지 고를 수 있습니다. 바꾸려면 고른 항목을 먼저 해제하세요.
        </p>
      )}

      {/* 미리보기 — 고를 때마다 실제 검색 결과가 어떤 모양이 되는지 바로 보여준다. */}
      <div className="mt-4 p-3 rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/50">
        <p className="text-xs font-medium text-surface-500 mb-2">미리보기</p>
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
          홍길동 <span className="text-xs font-mono text-surface-500">A1B2-C3D4</span>
        </p>
        <p className="text-xs text-surface-500 mt-0.5">
          {previewHint || '표시할 항목 없음 — 이름과 이용자번호만 보입니다.'}
        </p>
      </div>

      <div className="flex justify-end mt-4">
        <button
          onClick={handleSave}
          disabled={saving || !dirty}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
        >
          {saving ? '저장 중...' : '저장'}
        </button>
      </div>
    </div>
  );
}
