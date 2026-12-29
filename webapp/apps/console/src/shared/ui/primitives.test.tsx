import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Switch } from './switch';
import { Segmented } from './segmented';
import { PageHeader } from './page-header';
import { FloatingSaveBar } from './floating-save-bar';
import { HelpPopover } from './help-popover';
import { TagInputBox } from './tag-input-box';

describe('shared UI primitives (VA-F02)', () => {
  it('Switch toggles checked state and respects disabled', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Switch checked={false} onChange={onChange} ariaLabel="开关" testId="sw-1" />,
    );
    const btn = screen.getByTestId('sw-1');
    expect(btn).toHaveAttribute('role', 'switch');
    expect(btn).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(btn);
    expect(onChange).toHaveBeenCalledWith(true);

    onChange.mockClear();
    rerender(
      <Switch checked={true} disabled onChange={onChange} ariaLabel="开关" testId="sw-1" />,
    );
    expect(btn).toHaveAttribute('aria-checked', 'true');
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Segmented renders options with counts and switches active state', () => {
    const onChange = vi.fn();
    render(
      <Segmented
        value="a"
        onChange={onChange}
        ariaLabel="视图"
        options={[
          { value: 'a', label: '列表', count: 3, testId: 'seg-a' },
          { value: 'b', label: '卡片', count: 5, testId: 'seg-b' },
        ]}
      />,
    );
    expect(screen.getByTestId('seg-a')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('seg-a')).toHaveTextContent('3');
    expect(screen.getByTestId('seg-b')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByTestId('seg-a'));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('seg-b'));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('PageHeader renders title, badge, subtitle, actions, and extra slot', () => {
    render(
      <PageHeader
        testId="ph-1"
        title="配置中心"
        badge={<span className="s2-badge-primary">共 4 项</span>}
        subtitle="副标题说明"
        actions={<button type="button">新建</button>}
      >
        <div>扩展筛选栏</div>
      </PageHeader>,
    );
    expect(screen.getByRole('heading', { name: '配置中心' })).toBeInTheDocument();
    expect(screen.getByText('共 4 项')).toBeInTheDocument();
    expect(screen.getByText('副标题说明')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建' })).toBeInTheDocument();
    expect(screen.getByText('扩展筛选栏')).toBeInTheDocument();
  });
});

describe('shared UI primitives (VA-F03)', () => {
  it('FloatingSaveBar hides when visible=false and renders actions when visible=true', () => {
    const onSave = vi.fn();
    const { rerender } = render(
      <FloatingSaveBar
        visible={false}
        testId="fsb-1"
        title="2 项未保存"
        summary="选项A、选项B"
        actions={<button type="button" onClick={onSave}>保存</button>}
      />,
    );
    expect(screen.queryByTestId('fsb-1')).toBeNull();

    rerender(
      <FloatingSaveBar
        visible={true}
        testId="fsb-1"
        title="2 项未保存"
        summary="选项A、选项B"
        actions={<button type="button" onClick={onSave}>保存</button>}
      />,
    );
    expect(screen.getByTestId('fsb-1')).toBeInTheDocument();
    expect(screen.getByText('选项A、选项B')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('HelpPopover opens on focus, stays pinned when clicked after hover, and closes on Escape', () => {
    render(<HelpPopover ariaLabel="说明" testId="hp-1" content="字段帮助说明内容" />);
    const trigger = screen.getByTestId('hp-1');
    expect(screen.queryByRole('tooltip')).toBeNull();

    // 悬停 + 聚焦后首次点击应钉住而非闪闭
    fireEvent.mouseEnter(trigger);
    fireEvent.focus(trigger);
    fireEvent.click(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent('字段帮助说明内容');

    // 移出鼠标后因已钉住仍可见
    fireEvent.mouseLeave(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent('字段帮助说明内容');

    // 再次点击或按 Escape 关闭
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('TagInputBox filters options, selects, removes via chip/Backspace, and respects disabled', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <TagInputBox
        values={['alice']}
        onChange={onChange}
        ariaLabel="成员"
        emptyText="无匹配候选"
        triggerTestId="tag-trigger"
        panelTestId="tag-panel"
        options={[
          { value: 'alice', label: 'Alice' },
          { value: 'bob', label: 'Bob' },
        ]}
      />,
    );

    const input = screen.getByLabelText('成员');
    fireEvent.focus(input);
    expect(screen.getByTestId('tag-panel')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.getByText('无匹配候选')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'bo' } });
    fireEvent.click(screen.getByRole('option', { name: 'Bob' }));
    expect(onChange).toHaveBeenCalledWith(['alice', 'bob']);

    onChange.mockClear();
    fireEvent.click(screen.getByRole('button', { name: '移除 Alice' }));
    expect(onChange).toHaveBeenCalledWith([]);

    onChange.mockClear();
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(onChange).toHaveBeenCalledWith([]);

    rerender(
      <TagInputBox
        values={['alice']}
        disabled
        onChange={onChange}
        ariaLabel="成员"
        options={[{ value: 'alice', label: 'Alice' }]}
      />,
    );
    expect(screen.queryByRole('button', { name: '移除 Alice' })).toBeNull();
  });
});
