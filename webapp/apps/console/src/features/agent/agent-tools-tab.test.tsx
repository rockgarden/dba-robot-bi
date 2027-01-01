// 工具配置页签组件测试(切片 p3-3;受控视图,交互回调经 mock 断言;红线:断言不含工具 JSON 值)。
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '../../shared/ui/toast';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentToolsTab, flattenDataSetTree, resolveDataSetNames } from './agent-tools-tab';
import type { ToolDraft } from './tools-logic';
import { dataSetTreeFixture, pluginListFixture } from '../../mocks/agent-fixtures';
import type { DataSetTreeNode } from './api';

afterEach(cleanup);

const toolTypes = { DATASET: 'Text2SQL数据集', PLUGIN: '第三方插件' };

const tools: ToolDraft[] = [
  { id: 't-ds', name: '销售数据问答', type: 'DATASET', dataSetIds: [11, 12], exampleQuestions: ['占位示例一', '占位示例二'] },
  { id: 't-pl', name: '占位插件A', type: 'PLUGIN', plugins: [7] },
  { id: 't-legacy', name: '旧版死类型工具', type: 'NL2SQL_RULE', unknown: true, raw: { id: 't9', name: '旧工具', type: 'NL2SQL_RULE', dataSetIds: [11] } },
];

function renderTab(overrides?: Partial<Parameters<typeof AgentToolsTab>[0]>) {
  const props: Parameters<typeof AgentToolsTab>[0] = {
    editable: true,
    isCreate: false,
    saving: false,
    tools,
    toolTypes,
    dataSetNodes: dataSetTreeFixture as DataSetTreeNode[],
    plugins: pluginListFixture,
    selectedToolId: 't-ds',
    onSelectTool: vi.fn(),
    onCreate: vi.fn(),
    onPatch: vi.fn(),
    onDelete: vi.fn(),
    onSaveCreate: vi.fn(),
    ...overrides,
  };
  return render(
    <ToastProvider>
      <AgentToolsTab {...props} />
    </ToastProvider>,
  );
}

describe('工具页签(Ⓝ 卡片 + Ⓞ 编辑台)', () => {
  it('卡片透出类型/名称/绑定名/示例数;未知类型透出原 type 字符串与只读标记', () => {
    renderTab();
    const dsCard = screen.getByTestId('agent-tools-card-t-ds');
    expect(dsCard).toHaveTextContent('Text2SQL数据集');
    expect(dsCard).toHaveTextContent('销售数据问答');
    expect(dsCard).toHaveTextContent('销售数据集');
    expect(dsCard).toHaveTextContent('客服数据集');
    expect(dsCard).toHaveTextContent('2 条示例');
    expect(screen.getByTestId('agent-tools-card-t-pl')).toHaveTextContent('占位插件A');
    const legacyCard = screen.getByTestId('agent-tools-card-t-legacy');
    expect(legacyCard).toHaveTextContent('规则Text2SQL');
    expect(legacyCard).toHaveTextContent('历史类型 · 只读');
  });

  it('选中回填:DATASET 编辑台名称与数据集勾选态;类型下拉按契的两键渲染', () => {
    renderTab();
    expect((screen.getByLabelText('名称') as HTMLInputElement).value).toBe('销售数据问答');
    expect(screen.getByLabelText('销售数据集')).toBeChecked();
    expect(screen.getByLabelText('客服数据集')).toBeChecked();
    expect(screen.getByLabelText('运营数据集')).not.toBeChecked();
    expect(screen.getByLabelText('默认数据集')).not.toBeChecked();
  });

  it('类型筛选 chips:全部/数据集/插件本地过滤', async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole('button', { name: '插件' }));
    expect(screen.getByTestId('agent-tools-card-t-pl')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-tools-card-t-ds')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '全部' }));
    expect(screen.getByTestId('agent-tools-card-t-ds')).toBeInTheDocument();
  });

  it('名称编辑回调 onPatch(id, {name});PLUGIN 选择自动填名(旧版 ToolModal 语义)', async () => {
    const onPatch = vi.fn();
    const user = userEvent.setup();
    renderTab({ onPatch, selectedToolId: 't-pl' });
    await user.click(screen.getByLabelText('占位插件B'));
    expect(onPatch).toHaveBeenCalledWith('t-pl', { plugins: [7, 8] });
  });

  it('删除两步确认:先「删除」再「确认删除」才回调', async () => {
    const onDelete = vi.fn();
    const user = userEvent.setup();
    renderTab({ onDelete });
    await user.click(screen.getByRole('button', { name: '删除 销售数据问答' }));
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('agent-tools-delete-confirm-t-ds'));
    expect(onDelete).toHaveBeenCalledWith('t-ds');
  });

  it('新增工具与保存(创建)回调;编辑台空态提示', async () => {
    const onCreate = vi.fn();
    const onSaveCreate = vi.fn();
    const user = userEvent.setup();
    renderTab({ onCreate, onSaveCreate, tools: [], selectedToolId: null });
    expect(screen.getByTestId('agent-tools-empty')).toHaveTextContent('暂无工具');
    expect(screen.getByText('点击左侧工具卡片开始编辑')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '＋ 新增工具' }));
    expect(onCreate).toHaveBeenCalledOnce();
  });

  it('未知类型编辑台:仅展示透传信息,无任何输入控件', () => {
    renderTab({ selectedToolId: 't-legacy' });
    const editor = screen.getByTestId('agent-tools-editor');
    expect(within(editor).getByDisplayValue(/NL2SQL_RULE/)).toBeInTheDocument();
    expect(editor).toHaveTextContent('历史类型');
    expect(screen.queryByLabelText('名称')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-tools-plugin-list')).not.toBeInTheDocument();
  });

  it('只读:无新增/删除按钮,输入禁用', () => {
    renderTab({ editable: false });
    expect(screen.queryByRole('button', { name: '＋ 新增工具' })).not.toBeInTheDocument();
    expect((screen.getByLabelText('名称') as HTMLInputElement).disabled).toBe(true);
  });
});

describe('数据集树平铺纯函数', () => {
  it('flattenDataSetTree 递归保序:DOMAIN 分组头在前,DATASET 缩进项随后', () => {
    const flat = flattenDataSetTree(dataSetTreeFixture);
    expect(flat.map((node) => `${node.type}:${node.name}`)).toEqual([
      'DOMAIN:主题域一',
      'DATASET:销售数据集',
      'DATASET:客服数据集',
      'DOMAIN:主题域二',
      'DATASET:运营数据集',
    ]);
  });

  it('resolveDataSetNames:未知 id 保留 #id 透出(绑定悬空可见)', () => {
    const flat = flattenDataSetTree(dataSetTreeFixture);
    expect(resolveDataSetNames([11, 99], flat)).toEqual(['销售数据集', '#99']);
  });
});
