// 左侧主题域目录树(切片 p4a-1 / va-f17;mockup §3.2 ①:标题+计数+新建+搜索+含图标两级树+窄屏抽屉;
// 平铺数据由 domain-logic.buildDomainTree 构建,搜索为 filterDomainTree 客户端过滤;
// 节点编辑/删除按 hasEditPermission 门控——legacy DomainList 同语义)。
import { useMemo, useState } from 'react';
import { t } from '../../shared/i18n';
import type { DomainRow } from './api';
import { filterDomainTree } from './domain-logic';
import type { DomainTreeNode } from './domain-logic';

export type DomainTreeProps = {
  tree: DomainTreeNode[];
  totalCount: number;
  selectedId?: number;
  loading: boolean;
  drawerOpen?: boolean;
  onCloseDrawer?: () => void;
  onSelect: (row: DomainRow) => void;
  onCreate: () => void;
  onEdit: (row: DomainRow) => void;
  onDelete: (row: DomainRow) => void;
};

export function DomainTree(props: DomainTreeProps) {
  const {
    tree,
    totalCount,
    selectedId,
    loading,
    drawerOpen = false,
    onCloseDrawer,
    onSelect,
    onCreate,
    onEdit,
    onDelete,
  } = props;
  const [keyword, setKeyword] = useState('');
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const visible = useMemo(() => filterDomainTree(tree, keyword), [tree, keyword]);

  const toggleCollapse = (id: number) => {
    setCollapsed((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const renderNode = (node: DomainTreeNode, depth: number) => {
    const row = node.row;
    const id = row.id;
    const active = id != null && id === selectedId;
    const editable = row.hasEditPermission === true;
    const childCount = node.children.length;
    const isCollapsed = id != null && collapsed.includes(id) && childCount > 0;
    const initial = (row.name || '?').trim().slice(0, 1);
    const selectRow = () => {
      if (id != null) {
        onSelect(row);
        onCloseDrawer?.();
      }
    };
    return (
      <div key={id ?? row.name}>
        <div
          className={`s2-domain-node${active ? ' s2-domain-node-active s2-selected' : ''}`}
          style={depth > 0 ? { paddingLeft: 12 + depth * 16 } : undefined}
          data-testid={`domain-node-${id}`}
          role="button"
          tabIndex={0}
          onClick={selectRow}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) {
              return;
            }
            if (event.key === 'Enter' || event.key === ' ') {
              if (event.key === ' ') {
                event.preventDefault();
              }
              selectRow();
            }
          }}
        >
          {childCount > 0 ? (
            <button
              type="button"
              className="s2-link s2-domain-fold"
              aria-label={isCollapsed ? t('domain.tree.expand') : t('domain.tree.collapse')}
              onClick={(event) => {
                event.stopPropagation();
                if (id != null) {
                  toggleCollapse(id);
                }
              }}
            >
              {isCollapsed ? '▸' : '▾'}
            </button>
          ) : (
            <span className="s2-domain-fold" />
          )}
          <span
            className={`s2-domain-node-avatar${row.icon ? ' s2-domain-node-avatar-emoji' : ''}`}
            aria-hidden="true"
          >
            {row.icon || initial}
          </span>
          <span className="s2-domain-node-name">
            {row.name || '-'}
            {depth > 0 && <span className="s2-badge s2-badge-muted s2-domain-child-tag">{t('domain.tree.child.tag')}</span>}
          </span>
          {(row.datasetCount != null || row.modelCount != null) && (
            <span className="s2-badge s2-badge-muted s2-domain-node-count">
              {t('domain.tree.countPill', { ds: row.datasetCount ?? 0, model: row.modelCount ?? 0 })}
            </span>
          )}
          <span className="s2-domain-node-actions" onClick={(event) => event.stopPropagation()}>
            {editable && (
              <>
                <button
                  type="button"
                  className="s2-link"
                  data-testid={`domain-node-edit-${id}`}
                  onClick={() => onEdit(row)}
                >
                  {t('domain.node.edit')}
                </button>
                <button
                  type="button"
                  className="s2-link s2-link-danger"
                  data-testid={`domain-node-delete-${id}`}
                  onClick={() => onDelete(row)}
                >
                  {t('domain.node.delete')}
                </button>
              </>
            )}
          </span>
        </div>
        {!isCollapsed && node.children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <aside
      className={`s2-domain-tree${drawerOpen ? ' s2-domain-tree-open' : ''}`}
      data-testid="domain-tree"
    >
      <div className="s2-domain-tree-head">
        <div className="s2-domain-tree-title-wrap">
          <span className="s2-domain-tree-title">{t('domain.tree.title')}</span>
          <span className="s2-badge s2-badge-muted" data-testid="domain-count">
            {t('domain.count').replace('{n}', String(totalCount))}
          </span>
        </div>
        <div className="s2-domain-tree-head-actions">
          <button type="button" className="s2-btn s2-btn-secondary s2-domain-tree-create" data-testid="domain-create" onClick={onCreate}>
            {t('domain.tree.create')}
          </button>
          {onCloseDrawer && (
            <button
              type="button"
              className="s2-btn s2-btn-secondary s2-domain-tree-close"
              aria-label={t('domain.tree.close')}
              onClick={onCloseDrawer}
            >
              ✕
            </button>
          )}
        </div>
      </div>
      <input
        className="s2-input s2-qa-search"
        type="search"
        placeholder={t('domain.tree.search')}
        aria-label={t('domain.tree.search')}
        data-testid="domain-tree-search"
        value={keyword}
        onChange={(event) => setKeyword(event.target.value)}
      />
      <div className="s2-domain-tree-body">
        {visible.length === 0 ? (
          <p className="s2-empty" data-testid="domain-tree-empty">
            {loading ? t('common.loading') : keyword ? t('domain.tree.filter.empty') : t('domain.empty')}
          </p>
        ) : (
          visible.map((node) => renderNode(node, 0))
        )}
      </div>
    </aside>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default DomainTree;
