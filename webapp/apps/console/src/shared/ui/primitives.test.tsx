import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Switch } from './switch';
import { Segmented } from './segmented';
import { PageHeader } from './page-header';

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
