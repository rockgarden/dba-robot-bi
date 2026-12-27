// 左侧主题域目录树(切片 p4a-1;mockup §3.2 ①:标题+新建+搜索+两级树;
// 平铺数据由 domain-logic.buildDomainTree 构建,搜索为 filterDomainTree 客户端过滤;
// 节点编辑/删除按 hasEditPermission 门控——legacy DomainList 同语义)。
import { useMemo, useState } from 'react';
import { t } from '../../shared/i18n';
import type { DomainRow } from './api';
import { filterDomainTree } from './domain-logic';
import type { DomainTreeNode } from './domain-logic';

export type DomainTreeProps = {
  tree: DomainTreeNode[];
  selectedId?: number;
  loading: boolean;
  onSelect: (row: DomainRow) => void;
  onCreate: () => void;
  onEdit: (row: DomainRow) => void;
  onDelete: (row: DomainRow) => void;
};

export function DomainTree(props: DomainTreeProps) {
  const { tree, selectedId, loading, onSelect, onCreate, onEdit, onDelete } = props;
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
    return (
      <div key={id ?? row.name}>
        <div
          className={`s2-domain-node${active ? ' s2-domain-node-active' : ''}`}
          style={depth > 0 ? { paddingLeft: 12 + depth * 16 } : undefined}
          data-testid={`domain-node-${id}`}
          onClick={() => id != null && onSelect(row)}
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
          <span className="s2-domain-node-name">
            {row.name || '-'}
            {depth > 0 && <span className="s2-badge s2-domain-child-tag">{t('domain.tree.child.tag')}</span>}
          </span>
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
    <aside className="s2-domain-tree" data-testid="domain-tree">
      <div className="s2-domain-tree-head">
        <span className="s2-domain-tree-title">{t('domain.tree.title')}</span>
        <button type="button" className="s2-btn s2-btn-secondary" data-testid="domain-create" onClick={onCreate}>
          {t('domain.tree.create')}
        </button>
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
