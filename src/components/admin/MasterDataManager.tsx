import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  getMasterItems,
  createMasterItem,
  updateMasterItem,
  deleteMasterItem,
} from '../../lib/api/master';
import type { MasterItem, IncomeBracket, MasterKind } from '../../types/master';
import { MASTER_KIND_LABEL } from '../../types/master';
import ClientNumberPolicySettings from './ClientNumberPolicySettings';
import ClientExtraFieldsSettings from './ClientExtraFieldsSettings';
import ClientSearchFieldsSettings from './ClientSearchFieldsSettings';
import CategoryLevelPolicySettings from './CategoryLevelPolicySettings';
import RolePermissionMatrix from './RolePermissionMatrix';
import { useConfirm } from '../../hooks/useConfirm';


type TabKey = MasterKind | 'client-number-policy' | 'client-extra-fields' | 'client-search-fields' | 'category-level-policy' | 'role-permissions';

// 행정동(districts)은 Kakao 로컬 API로 자동 추론 → 마스터 UI에서 제외.
// 내부 데이터는 보존되며 자동 추가 흐름에서 계속 사용됨.
const MASTER_TABS: MasterKind[] = ['income-brackets', 'partner-types', 'teams'];
const TABS: TabKey[] = [...MASTER_TABS, 'client-number-policy', 'client-extra-fields', 'client-search-fields', 'category-level-policy', 'role-permissions'];

const TAB_LABEL: Record<TabKey, string> = {
  ...MASTER_KIND_LABEL,
  'client-number-policy': '이용자번호 정책',
  'client-extra-fields': '이용자 추가 필드',
  'client-search-fields': '검색 결과 표시 항목',
  'category-level-policy': '분류 단계 정책',
  'role-permissions': '직책 권한',
};

export default function MasterDataManager() {
  const [tab, setTab] = useState<TabKey>('income-brackets');

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">
        마스터 데이터 관리
      </h1>
      <p className="text-sm text-surface-600 dark:text-surface-400">
        이용자·사업·단체에 사용되는 분류 항목과 기관별 정책을 등록·관리합니다.
      </p>

      {/* 줄바꿈한다 — 가로 스크롤로 두면 끝의 "직책 권한" 탭이 화면 밖에 숨어 없는 줄 안다(2026-12-25 의견 B-1) */}
      <div className="flex flex-wrap gap-1 border-b border-surface-200 dark:border-surface-700">
        {TABS.map((k) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              tab === k
                ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                : 'border-transparent text-surface-600 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
            }`}
          >
            {TAB_LABEL[k]}
          </button>
        ))}
      </div>

      {tab === 'client-number-policy' ? (
        <ClientNumberPolicySettings />
      ) : tab === 'client-extra-fields' ? (
        <ClientExtraFieldsSettings />
      ) : tab === 'client-search-fields' ? (
        <ClientSearchFieldsSettings />
      ) : tab === 'category-level-policy' ? (
        <CategoryLevelPolicySettings />
      ) : tab === 'role-permissions' ? (
        <RolePermissionMatrix />
      ) : (
        <MasterPanel key={tab} kind={tab} />
      )}
    </div>
  );
}

function MasterPanel({ kind }: { kind: MasterKind }) {
  const hasOrder = kind === 'income-brackets';
  const [items, setItems] = useState<MasterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [order, setOrder] = useState<number>(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const { confirm } = useConfirm();


  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await getMasterItems(kind);
      setItems(rows);
    } catch {
      toast.error(`${MASTER_KIND_LABEL[kind]} 목록을 불러오지 못했습니다.`);
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => {
    load();
  }, [load]);

  function reset() {
    setName('');
    setOrder(0);
    setEditingId(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('이름을 입력해주세요.');
      return;
    }
    try {
      if (editingId) {
        await updateMasterItem(kind, editingId, hasOrder ? { name: trimmed, order } : { name: trimmed });
        toast.success('수정되었습니다.');
      } else {
        await createMasterItem(kind, hasOrder ? { name: trimmed, order } : { name: trimmed });
        toast.success('등록되었습니다.');
      }
      reset();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    }
  }

  async function handleDelete(id: string, label: string) {
    const ok = await confirm({
      message: `"${label}" 항목을 삭제하시겠습니까?`,
      confirmColor: 'danger',
    });
    if (!ok) return;
    try {
      await deleteMasterItem(kind, id);
      toast.success('삭제되었습니다.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '삭제에 실패했습니다.');
    }
  }


  function startEdit(item: MasterItem) {
    setEditingId(item.id);
    setName(item.name);
    if (hasOrder) setOrder((item as IncomeBracket).order);
  }

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="flex flex-wrap gap-2 items-end">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
            이름
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={50}
            className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
            placeholder={`예: ${exampleFor(kind)}`}
          />
        </div>
        {hasOrder && (
          <div className="w-24">
            <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
              순서
            </label>
            <input
              type="number"
              value={order}
              min={0}
              onChange={(e) => setOrder(Number(e.target.value))}
              className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
            />
          </div>
        )}
        <button
          type="submit"
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
        >
          {editingId ? '수정' : '추가'}
        </button>
        {editingId && (
          <button
            type="button"
            onClick={reset}
            className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 text-sm font-medium rounded"
          >
            취소
          </button>
        )}
      </form>

      {loading ? (
        <p className="text-sm text-surface-500">불러오는 중...</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-surface-500">등록된 항목이 없습니다.</p>
      ) : (
        <ul className="divide-y divide-surface-200 dark:divide-surface-700 border border-surface-200 dark:border-surface-700 rounded">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between px-4 py-3 hover:bg-surface-50 dark:hover:bg-surface-800/50"
            >
              <div className="flex items-center gap-3">
                {hasOrder && (
                  <span className="text-xs text-surface-500 w-8 text-right">
                    {(item as IncomeBracket).order}
                  </span>
                )}
                <span className="text-sm text-surface-900 dark:text-surface-100">{item.name}</span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => startEdit(item)}
                  className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 text-primary-700 dark:text-primary-400 bg-primary-50/50 dark:bg-primary-950/30 border border-primary-200 dark:border-primary-800/60 hover:bg-primary-100 dark:hover:bg-primary-900/50 rounded-lg transition-all"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" />
                  </svg>
                  수정
                </button>
                <button
                  onClick={() => handleDelete(item.id, item.name)}
                  className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 text-red-700 dark:text-red-400 bg-red-50/50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-lg transition-all"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                  </svg>
                  삭제
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function exampleFor(kind: MasterKind): string {
  switch (kind) {
    case 'districts': return '동래1동';
    case 'income-brackets': return '수급';
    case 'partner-types': return '교회/종교단체';
    case 'teams': return '기획팀';
  }
}
