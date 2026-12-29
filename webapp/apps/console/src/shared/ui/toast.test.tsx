import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useMessage } from './toast';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Trigger() {
  const message = useMessage();
  return (
    <div>
      <button type="button" onClick={() => message.success('保存成功')}>
        ok
      </button>
      <button type="button" onClick={() => message.error('保存失败')}>
        err
      </button>
    </div>
  );
}

describe('ToastProvider', () => {
  it('展示 success/error 提示并在超时后自动消失', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );

    act(() => {
      screen.getByRole('button', { name: 'ok' }).click();
      screen.getByRole('button', { name: 'err' }).click();
    });

    expect(screen.getByText('保存成功')).toBeInTheDocument();
    expect(screen.getByText('保存失败')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('保存失败');

    act(() => {
      vi.advanceTimersByTime(3100);
    });

    expect(screen.queryByText('保存成功')).not.toBeInTheDocument();
    expect(screen.queryByText('保存失败')).not.toBeInTheDocument();
  });
});
