import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ThemeProvider } from '../../app/theme';
import HomePage from './index';

describe('空壳首页', () => {
  it('渲染标题与已迁移路由清单', () => {
    render(
      <ThemeProvider>
        <HomePage />
      </ThemeProvider>,
    );
    expect(screen.getByRole('heading', { name: '新控制台（空壳）' })).toBeInTheDocument();
    expect(screen.getByText(/console-spike/)).toBeInTheDocument();
  });
});
