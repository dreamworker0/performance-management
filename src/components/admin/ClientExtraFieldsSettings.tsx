import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { updateMyOrganization } from '../../lib/api/organizations';
import type { ClientExtraFieldDef, ClientExtraFieldType } from '../../types/client';
import { useConfirm } from '../../hooks/useConfirm';

const TYPE_LABEL: Record<ClientExtraFieldType, string> = {
  text: '한 줄 텍스트',
  textarea: '여러 줄 텍스트',
  number: '숫자',
  date: '날짜',
  select: '선택 (드롭다운)',
};

const TYPES: ClientExtraFieldType[] = ['text', 'textarea', 'number', 'date', 'select'];

// label("후견인 이름") → key("후견인_이름") 자동 변환은 한국어가 많아 어려움.
// 대신 label에서 영문/숫자/공백만 추출해 snake_case로. 없으면 비워두고 사용자 직접 입력.
function suggestKey(label: string): string {
  const cleaned = label
    .toLowerCase()
    .replace(/[^a-z0-9\s_]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  return cleaned.slice(0, 30);
}

const KEY_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export default function ClientExtraFieldsSettings() {
  const { confirm } = useConfirm();
  const { organization, loading, refresh } = useMyOrganization();
  const [defs, setDefs] = useState<ClientExtraFieldDef[]>([]);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<ClientExtraFieldDef | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  useEffect(() => {
    if (organization?.clientExtraFieldsDef) {
      setDefs(organization.clientExtraFieldsDef);
    } else {
      setDefs([]);
    }
  }, [organization]);

  function startAdd() {
    setEditing({ key: '', label: '', type: 'text' });
    setEditingIndex(null);
  }

  function startEdit(idx: number) {
    const d = defs[idx];
    if (!d) return;
    setEditing({ ...d, options: d.options ? [...d.options] : undefined });
    setEditingIndex(idx);
  }

  function cancelEdit() {
    setEditing(null);
    setEditingIndex(null);
  }

  function applyEdit() {
    if (!editing) return;
    const trimmed: ClientExtraFieldDef = {
      ...editing,
      key: editing.key.trim(),
      label: editing.label.trim(),
      options: editing.type === 'select' ? editing.options?.map((o) => o.trim()).filter(Boolean) : undefined,
    };
    if (!trimmed.key) {
      toast.error('필드 키를 입력해주세요.');
      return;
    }
    if (!KEY_PATTERN.test(trimmed.key)) {
      toast.error('키는 영문/숫자/언더스코어만, 영문으로 시작해야 합니다.');
      return;
    }
    if (!trimmed.label) {
      toast.error('필드 이름(라벨)을 입력해주세요.');
      return;
    }
    if (trimmed.type === 'select' && (!trimmed.options || trimmed.options.length === 0)) {
      toast.error('선택 타입은 옵션을 1개 이상 입력해주세요.');
      return;
    }
    // key 중복 검사 (자기 자신 제외)
    const dup = defs.some((d, i) => d.key === trimmed.key && i !== editingIndex);
    if (dup) {
      toast.error('이미 같은 키가 있습니다.');
      return;
    }
    if (editingIndex === null) {
      setDefs([...defs, trimmed]);
    } else {
      const next = [...defs];
      next[editingIndex] = trimmed;
      setDefs(next);
    }
    cancelEdit();
  }

  async function remove(idx: number) {
    const ok = await confirm({
      message: '이 필드를 삭제할까요? (이미 저장된 값은 정의 삭제 후에도 DB에 남지만 화면에는 보이지 않습니다.)',
      confirmColor: 'danger',
    });
    if (!ok) return;
    setDefs(defs.filter((_, i) => i !== idx));
  }

  function move(idx: number, dir: -1 | 1) {
    const next = [...defs];
    const swap = idx + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[idx], next[swap]] = [next[swap]!, next[idx]!];
    setDefs(next);
  }

  async function save() {
    setSaving(true);
    try {
      await updateMyOrganization({ clientExtraFieldsDef: defs });
      toast.success('저장되었습니다.');
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="glass-card p-6 mb-6">
        <p className="text-sm text-surface-500">불러오는 중...</p>
      </div>
    );
  }

  const dirty =
    JSON.stringify(defs) !== JSON.stringify(organization?.clientExtraFieldsDef ?? []);

  return (
    <div className="glass-card p-6 mb-6">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">
          이용자 추가 필드
        </h2>
        <span className="text-xs text-surface-400">{defs.length} / 30</span>
      </div>
      <p className="text-xs text-surface-400 mb-4">
        기관마다 이용자 프로필에 받을 필드를 추가합니다. 추가한 필드는 이용자 상세 화면 "추가 정보" 아래에 표시됩니다.
      </p>

      {defs.length === 0 ? (
        <p className="text-sm text-surface-500 px-1 py-3">등록된 추가 필드가 없습니다.</p>
      ) : (
        <ul className="space-y-2 mb-3">
          {defs.map((d, idx) => (
            <li
              key={d.key}
              className="flex items-center gap-2 px-3 py-2 border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-800/60"
            >
              <div className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => move(idx, -1)}
                  disabled={idx === 0}
                  className="text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 disabled:opacity-30 text-xs leading-none"
                  title="위로"
                >
                  ▲
                </button>
                <button
                  type="button"
                  onClick={() => move(idx, 1)}
                  disabled={idx === defs.length - 1}
                  className="text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 disabled:opacity-30 text-xs leading-none"
                  title="아래로"
                >
                  ▼
                </button>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-medium text-surface-900 dark:text-surface-100">{d.label}</p>
                  {d.required && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300">
                      필수
                    </span>
                  )}
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-300">
                    {TYPE_LABEL[d.type]}
                  </span>
                </div>
                <p className="text-xs text-surface-500 mt-0.5 truncate">
                  <span className="font-mono">{d.key}</span>
                  {d.type === 'select' && d.options && d.options.length > 0 && (
                    <> · 옵션: {d.options.join(', ')}</>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => startEdit(idx)}
                  className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
                >
                  편집
                </button>
                <button
                  type="button"
                  onClick={() => remove(idx)}
                  className="text-xs px-2 py-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded border border-red-200 dark:border-red-800/60"
                >
                  삭제
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing ? (
        <FieldEditor
          value={editing}
          onChange={setEditing}
          onApply={applyEdit}
          onCancel={cancelEdit}
          isNew={editingIndex === null}
        />
      ) : (
        defs.length < 30 && (
          <button
            type="button"
            onClick={startAdd}
            className="text-xs text-primary-500 hover:text-primary-700 dark:text-primary-400 font-medium transition-colors"
          >
            + 필드 추가
          </button>
        )
      )}

      <div className="flex justify-end mt-4">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty || editing !== null}
          className="btn-primary btn-sm disabled:opacity-50"
          title={editing !== null ? '편집 중인 필드를 먼저 적용·취소하세요.' : undefined}
        >
          {saving ? '저장 중...' : '변경사항 저장'}
        </button>
      </div>
    </div>
  );
}

function FieldEditor({
  value,
  onChange,
  onApply,
  onCancel,
  isNew,
}: {
  value: ClientExtraFieldDef;
  onChange: (v: ClientExtraFieldDef) => void;
  onApply: () => void;
  onCancel: () => void;
  isNew: boolean;
}) {
  const [keyTouched, setKeyTouched] = useState(false);
  const inputCls =
    'w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100';

  return (
    <div className="border border-primary-200 dark:border-primary-900/50 bg-primary-50/30 dark:bg-primary-900/10 rounded-lg p-3 mb-3 space-y-3">
      <p className="text-xs font-semibold text-primary-700 dark:text-primary-300">
        {isNew ? '새 필드 추가' : '필드 편집'}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <p className="text-xs text-surface-500 mb-1">필드 이름 (라벨)</p>
          <input
            type="text"
            value={value.label}
            onChange={(e) => {
              const label = e.target.value;
              const nextKey = !keyTouched && isNew ? suggestKey(label) : value.key;
              onChange({ ...value, label, key: nextKey });
            }}
            placeholder="예: 후견인 이름"
            className={inputCls}
            maxLength={40}
          />
        </div>
        <div>
          <p className="text-xs text-surface-500 mb-1">키 (저장 식별자)</p>
          <input
            type="text"
            value={value.key}
            onChange={(e) => {
              setKeyTouched(true);
              onChange({ ...value, key: e.target.value });
            }}
            placeholder="예: guardian_name"
            className={`${inputCls} font-mono`}
            maxLength={40}
            disabled={!isNew}
            title={isNew ? undefined : '저장 후에는 키를 바꿀 수 없습니다.'}
          />
        </div>
        <div>
          <p className="text-xs text-surface-500 mb-1">입력 형식</p>
          <select
            value={value.type}
            onChange={(e) =>
              onChange({ ...value, type: e.target.value as ClientExtraFieldType })
            }
            className={inputCls}
          >
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <p className="text-xs text-surface-500 mb-1">필수 여부</p>
          <label className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300 pt-1.5">
            <input
              type="checkbox"
              checked={value.required ?? false}
              onChange={(e) => onChange({ ...value, required: e.target.checked || undefined })}
            />
            저장 시 반드시 입력
          </label>
        </div>
        {value.type === 'select' && (
          <div className="col-span-2">
            <p className="text-xs text-surface-500 mb-1">옵션 (줄바꿈으로 구분)</p>
            <textarea
              value={(value.options ?? []).join('\n')}
              onChange={(e) =>
                onChange({
                  ...value,
                  options: e.target.value.split('\n').map((s) => s).slice(0, 20),
                })
              }
              rows={3}
              placeholder={'예:\n주거지원\n급식지원\n의료지원'}
              className={inputCls}
            />
          </div>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded font-medium"
        >
          취소
        </button>
        <button
          type="button"
          onClick={onApply}
          className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded font-medium"
        >
          {isNew ? '추가' : '적용'}
        </button>
      </div>
    </div>
  );
}
