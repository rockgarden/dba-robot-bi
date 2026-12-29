import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { theme as antdTheme, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';

export type ThemeName = 'light' | 'dark';

const THEME_STORAGE_KEY = 's2-console-theme';

interface ThemeContextValue {
  theme: ThemeName;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeName {
  // 与 index.html 内联脚本保持同一判定：仅依据持久化偏好，默认 light
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function applyTheme(theme: ThemeName): void {
  document.documentElement.dataset.theme = theme;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeName>(readInitialTheme);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeName = prev === 'light' ? 'dark' : 'light';
      applyTheme(next);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // 持久化失败不阻塞切换
      }
      return next;
    });
  }, []);

  const value = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme 必须在 ThemeProvider 内使用');
  }
  return ctx;
}

// AntD token 映射（对齐 docs/ui/supersonic_redesign_mockup.html light / dark 正式色板）
export function AntdConfigProvider({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: isDark ? '#2dd4bf' : '#0f766e',
          colorBgLayout: isDark ? '#151412' : '#f6f5f2',
          colorBgContainer: isDark ? '#1d1c1a' : '#ffffff',
          colorBorder: isDark ? '#33302c' : '#e6e4df',
          colorError: isDark ? '#f2666b' : '#e5484d',
          colorSuccess: isDark ? '#a3e635' : '#4d7c0f',
          colorWarning: isDark ? '#fbbf24' : '#b45309',
          borderRadius: 8,
        },
      }}
    >
      {children}
    </ConfigProvider>
  );
}
