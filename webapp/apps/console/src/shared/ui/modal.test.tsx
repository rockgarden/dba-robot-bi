import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Modal } from './modal';

afterEach(cleanup);

describe('shared Modal', () => {
  it('按 Escape 关闭弹窗并在卸载后恢复原焦点', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const trigger = document.createElement('button');
    trigger.textContent = 'open';
    document.body.appendChild(trigger);
    trigger.focus();

    const { unmount } = render(
      <Modal open onClose={onClose} ariaLabel="测试弹窗" testId="test-modal">
        <button type="button">内部按钮</button>
      </Modal>,
    );

    expect(screen.getByTestId('test-modal')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '内部按钮' }));

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();

    unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('busy=true 时锁定 Escape 关闭', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal open busy onClose={onClose} ariaLabel="提交中弹窗">
        <button type="button">取消</button>
      </Modal>,
    );

    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('嵌套弹窗打开时仅栈顶弹窗响应 Escape', async () => {
    const user = userEvent.setup();
    const outerClose = vi.fn();
    const innerClose = vi.fn();
    render(
      <Modal open onClose={outerClose} ariaLabel="外层弹窗">
        <button type="button">外层按钮</button>
        <Modal open onClose={innerClose} ariaLabel="内层确认">
          <button type="button">内层按钮</button>
        </Modal>
      </Modal>,
    );

    await user.keyboard('{Escape}');
    expect(innerClose).toHaveBeenCalledOnce();
    expect(outerClose).not.toHaveBeenCalled();
  });
});
