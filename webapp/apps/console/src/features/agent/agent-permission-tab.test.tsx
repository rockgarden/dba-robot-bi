// 权限页签与 ⓁⓀ 卡组件测试(切片 p3-3;受控视图;签字用例 16/17 单测半场)。
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentPermissionTab, flattenOrgTree } from './agent-permission-tab';
import { AgentPreviewCard } from './agent-preview-card';
import type { PermDraft } from './permission';
import { orgTreeFixture, userListFixture } from '../../mocks/agent-fixtures';
import type { Organization } from './api';

afterEach(cleanup);

const draft: PermDraft = {
  admins: ['admin'],
  adminOrgs: [],
  viewers: ['jack'],
  viewOrgs: [],
  isOpen: 0,
};

function renderPerm(overrides?: Partial<Parameters<typeof AgentPermissionTab>[0]>) {
  const props: Parameters<typeof AgentPermissionTab>[0] = {
    editable: true,
    saving: false,
    draft,
    users: userListFixture,
    orgTree: orgTreeFixture as Organization[],
    dirty: false,
    onPatch: vi.fn(),
    onSave: vi.fn(),
    ...overrides,
  };
  return render(<AgentPermissionTab {...props} />);
}

describe('权限页签(显式保存/开关联动/选择器)', () => {
  it('人员选择:displayName 渲染,勾选回调 onPatch;本地过滤', async () => {
    const onPatch = vi.fn();
    const user = userEvent.setup();
    renderPerm({ onPatch });
    // Jack 仅在使用者侧勾选,管理员侧未勾选;在管理员选择器内勾选 Jack
    const adminsPicker = screen.getByTestId('agent-perm-admins');
    await user.type(within(adminsPicker).getByLabelText('按个人（管理员） 搜索人员'), 'jack');
    await user.click(within(adminsPicker).getByRole('option', { name: /Jack/ }));
    expect(onPatch).toHaveBeenCalledWith({ admins: ['admin', 'jack'] });
    await user.type(within(adminsPicker).getByLabelText('按个人（管理员） 搜索人员'), 'tom');
    expect(within(adminsPicker).getByRole('option', { name: /Tom/ })).toBeInTheDocument();
    expect(within(adminsPicker).queryByRole('option', { name: /Jack/ })).not.toBeInTheDocument();
  });

  it('isOpen 公开开关联动:开→viewers/viewOrgs 区块隐藏(签字用例 16)', () => {
    renderPerm({ draft: { ...draft, isOpen: 0 } });
    expect(screen.getByTestId('agent-perm-viewers')).toBeInTheDocument();
    expect(screen.getByTestId('agent-perm-view-orgs')).toBeInTheDocument();
    cleanup();
    renderPerm({ draft: { ...draft, isOpen: 1 } });
    expect(screen.queryByTestId('agent-perm-viewers')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-perm-view-orgs')).not.toBeInTheDocument();
  });

  it('显式保存:未 dirty 禁用,dirty 启用并回调(修正旧版自动保存缺陷)', async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderPerm({ onSave, dirty: false });
    expect(screen.getByTestId('agent-perm-save')).toBeDisabled();
    cleanup();
    renderPerm({ onSave, dirty: true });
    expect(screen.getByTestId('agent-perm-save')).toBeEnabled();
    await user.click(screen.getByTestId('agent-perm-save'));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('只读:无保存按钮,开关与勾选禁用', () => {
    renderPerm({ editable: false });
    expect(screen.queryByTestId('agent-perm-save')).not.toBeInTheDocument();
    expect(screen.getByTestId('agent-perm-open')).toBeDisabled();
  });

  it('组织树平铺:depth 缩进层级正确', () => {
    const flat = flattenOrgTree(orgTreeFixture);
    expect(flat).toEqual([
      { id: 1, name: 'SuperSonic', depth: 0 },
      { id: 11, name: 'Hr', depth: 1 },
      { id: 12, name: 'Sales', depth: 1 },
      { id: 13, name: 'Marketing', depth: 1 },
    ]);
  });

  it('组织选择以组织 ID 字符串提交(与后端 userOrgId 语义对齐)', async () => {
    const onPatch = vi.fn();
    const user = userEvent.setup();
    renderPerm({ onPatch });
    const adminOrgsPicker = screen.getByTestId('agent-perm-admin-orgs');
    await user.click(within(adminOrgsPicker).getByRole('button', { name: /选择组织/ }));
    await user.click(within(adminOrgsPicker).getByLabelText('Hr'));
    expect(onPatch).toHaveBeenCalledWith({ adminOrgs: ['11'] });
  });

  it('右侧权限生效总览卡实时展示策略与名单', () => {
    renderPerm();
    const overview = screen.getByTestId('agent-perm-overview');
    expect(overview).toHaveTextContent('指定范围');
    expect(overview).toHaveTextContent('Jack');
    cleanup();
    renderPerm({ draft: { ...draft, isOpen: 1 } });
    expect(screen.getByTestId('agent-perm-overview')).toHaveTextContent('全员公开');
  });
});

describe('Ⓛ 用户端预览卡 + Ⓚ 权限摘要卡(签字用例 17 单测半场)', () => {
  it('预览随表单实时:名称/描述/示例 chips/联想开关/标签(精简模式优先于调试)', () => {
    render(
      <AgentPreviewCard
        name="数据分析师"
        description="面向业务用户的数据问答与分析"
        examples={['占位示例一', ' 占位示例二 ', '']}
        enableSearch
        enableFeedback
        simpleMode
        debugMode
        summary={null}
        onGotoPerm={vi.fn()}
      />,
    );
    expect(screen.getByText('数据分析师')).toBeInTheDocument();
    expect(screen.getByText('面向业务用户的数据问答与分析')).toBeInTheDocument();
    expect(screen.getByText('占位示例一')).toBeInTheDocument();
    expect(screen.getByText('占位示例二')).toBeInTheDocument();
    expect(screen.getByText('输入联想：开')).toBeInTheDocument();
    expect(screen.getByText('结果需用户确认')).toBeInTheDocument();
    expect(screen.getByText('精简模式')).toBeInTheDocument();
    expect(screen.queryByText('显示调试信息')).not.toBeInTheDocument();
  });

  it('非精简模式:调试信息标签按开关渲染', () => {
    render(
      <AgentPreviewCard
        name="x"
        description=""
        examples={[]}
        enableSearch={false}
        enableFeedback={false}
        simpleMode={false}
        debugMode
        summary={null}
        onGotoPerm={vi.fn()}
      />,
    );
    expect(screen.getByText('显示调试信息')).toBeInTheDocument();
    expect(screen.getByText('输入联想：关')).toBeInTheDocument();
    expect(screen.queryByText('结果需用户确认')).not.toBeInTheDocument();
  });

  it('Ⓚ 摘要:全员公开 | 指定范围(n 管理员 · m 使用者);前往按钮回调切页签', async () => {
    const onGotoPerm = vi.fn();
    const user = userEvent.setup();
    render(
      <AgentPreviewCard
        name="x"
        description=""
        examples={[]}
        enableSearch
        enableFeedback
        simpleMode={false}
        debugMode
        summary={{ open: false, adminsCount: 2, viewersCount: 3 }}
        onGotoPerm={onGotoPerm}
      />,
    );
    expect(screen.getByText('指定范围(2 管理员 · 3 使用者)')).toBeInTheDocument();
    await user.click(screen.getByTestId('agent-perm-summary-goto'));
    expect(onGotoPerm).toHaveBeenCalledOnce();
    cleanup();
    render(
      <AgentPreviewCard
        name="x"
        description=""
        examples={[]}
        enableSearch
        enableFeedback
        simpleMode={false}
        debugMode
        summary={{ open: true, adminsCount: 0, viewersCount: 0 }}
        onGotoPerm={vi.fn()}
      />,
    );
    expect(screen.getByText('全员公开')).toBeInTheDocument();
  });
});
