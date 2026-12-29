// 应用壳顶栏(切片 p5-2;功能对照表 #20;mockup Global Top Toolbar 锚点 223-283:
// sticky 52px=logo+主导航七项+主题切换+账户菜单)。平台层独占,样式 s2-shell-* 不入业务 feature。
// legacy 真源=Umi layout+AvatarDropdown.tsx(五项菜单,superAdmin 才有用户管理)。
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { getCurrentUser } from '../../shared/api/auth-api';
import { reportAction } from '../telemetry/telemetry';
import { clearAuthSession, getToken, redirectToLogin } from '../../app/auth';
import { registerMessages, t } from '../../shared/i18n';
import { zhCNShellAccount } from '../../shared/i18n/zh-CN-shell-account';
import { useTheme } from '../../app/theme';
import { AccessTokensModal } from './access-tokens-modal';
import { ChangePasswordModal } from './change-password-modal';
import { MyDataModal } from './my-data-modal';
import { UserManagementModal } from './user-management-modal';
import { SHELL_NAV_ITEMS, activeNavKey } from './shell-logic';

// P6-4：Copilot 悬浮球挂壳（legacy 全布局常驻语义；exports 子路径动态 import 独立懒块
// chat-copilot，内部 Chat 共享 chat-ui chunk——不进首屏 size 门禁）。
const Copilot = lazy(() => import('@supersonic/chat-ui/copilot'));

registerMessages(zhCNShellAccount);

type MenuKey = 'userManagement' | 'myData' | 'accessToken' | 'changePassword' | 'logout';

/** 壳布局:顶栏全局常驻,业务页经 Outlet 挂载;401/404 呈现页与根重定向由 router 配置。 */
export default function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeModal, setActiveModal] = useState<MenuKey | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // 会话用户(复用 agent 域缓存键;superAdmin=用户管理项显隐真源,legacy User.isSuperAdmin 序列化)
  const userQuery = useQuery({ queryKey: ['agent', 'currentUser'], queryFn: getCurrentUser });
  const user = userQuery.data;
  const isSuperAdmin = user?.superAdmin === true;
  const displayName = user?.name ?? '';
  const avatarChar = displayName ? displayName.slice(0, 1).toUpperCase() : t('shell.account.avatarFallback');

  // 账户菜单外点/Escape 关闭(mockup aria-haspopup menu 语义)
  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  // 路由变化收起菜单(导航后菜单残留是 legacy 无对应的新交互,保持顶栏克制)
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const openMenu = (key: MenuKey) => {
    setMenuOpen(false);
    reportAction('shell.menu.open', 'success');
    if (key === 'logout') {
      reportAction('shell.logout', 'success');
      clearAuthSession();
      queryClient.clear();
      redirectToLogin();
      return;
    }
    setActiveModal(key);
  };

  const activeKey = activeNavKey(location.pathname);

  return (
    <div className="s2-shell">
      <header className="s2-shell-bar">
        <div className="s2-shell-bar-inner">
          <div className="s2-shell-left">
            <span className="s2-shell-logo" title={t('shell.logo.title')}>
              <span className="s2-shell-logo-mark" aria-hidden="true">
                S
              </span>
              <span className="s2-logo-wordmark">
                SuperSonic<sup className="s2-r-mark">R</sup>
              </span>
            </span>
            <span className="s2-shell-divider" aria-hidden="true" />
            <nav className="s2-shell-nav" aria-label={t('shell.account.menu')}>
              {/* P5-3:system 项放开;非超管隐藏(legacy access=SYSTEM_ADMIN 菜单过滤语义) */}
              {SHELL_NAV_ITEMS.filter((item) => item.key !== 'system' || isSuperAdmin).map((item) => (
                <NavLink
                  key={item.key}
                  to={item.href}
                  className={`s2-shell-nav-item${activeKey === item.key ? ' s2-shell-nav-active' : ''}`}
                  data-testid={`shell-nav-${item.key}`}
                >
                  {t(item.labelKey)}
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="s2-shell-right">
            <button
              type="button"
              className="s2-shell-icon-btn"
              title={t('shell.theme.toggle')}
              aria-label={t('shell.theme.toggle')}
              data-testid="shell-theme-toggle"
              onClick={() => {
                toggleTheme();
                reportAction('shell.theme.toggle', 'success');
              }}
            >
              {theme === 'dark' ? '☀' : '☾'}
            </button>
            <div className="s2-shell-account" ref={menuRef}>
              <button
                type="button"
                className="s2-shell-account-trigger"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                title={t('shell.account.trigger')}
                data-testid="shell-account-trigger"
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                <span className="s2-shell-avatar" aria-hidden="true">
                  {avatarChar}
                </span>
                <span className="s2-shell-account-name">{displayName}</span>
                <span className={`s2-shell-caret${menuOpen ? ' s2-shell-caret-open' : ''}`} aria-hidden="true">
                  ▾
                </span>
              </button>
              {menuOpen && (
                <div className="s2-shell-menu" role="menu" aria-label={t('shell.account.menu')} data-testid="shell-account-menu">
                  {isSuperAdmin && (
                    <button
                      type="button"
                      role="menuitem"
                      className="s2-shell-menu-item"
                      data-testid="shell-menu-userManagement"
                      onClick={() => openMenu('userManagement')}
                    >
                      {t('shell.account.management')}
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="s2-shell-menu-item"
                    data-testid="shell-menu-myData"
                    onClick={() => openMenu('myData')}
                  >
                    {t('shell.account.myData')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="s2-shell-menu-item"
                    data-testid="shell-menu-accessToken"
                    onClick={() => openMenu('accessToken')}
                  >
                    {t('shell.account.tokens')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="s2-shell-menu-item"
                    data-testid="shell-menu-changePassword"
                    onClick={() => openMenu('changePassword')}
                  >
                    {t('shell.account.changePassword')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="s2-shell-menu-item s2-shell-menu-danger"
                    data-testid="shell-menu-logout"
                    onClick={() => openMenu('logout')}
                  >
                    {t('shell.account.logout')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <main className="s2-shell-body">
        <Outlet />
      </main>
      {activeModal === 'userManagement' && <UserManagementModal currentUser={user ?? null} onClose={() => setActiveModal(null)} />}
      {activeModal === 'myData' && <MyDataModal onClose={() => setActiveModal(null)} />}
      {activeModal === 'accessToken' && <AccessTokensModal onClose={() => setActiveModal(null)} />}
      {activeModal === 'changePassword' && <ChangePasswordModal onClose={() => setActiveModal(null)} />}
      <Suspense fallback={null}>
        <Copilot
          token={getToken() ?? ''}
          isDeveloper={Boolean(user?.superAdmin)}
          onOpenChatPage={(agentId) => navigate(agentId ? `/chat?agentId=${agentId}` : '/chat')}
        />
      </Suspense>
    </div>
  );
}
