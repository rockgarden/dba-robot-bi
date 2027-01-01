// 应用壳顶栏(切片 p5-2;功能对照表 #20;mockup Global Top Toolbar 锚点 223-283:
// sticky 52px=logo+主导航七项+主题切换+账户菜单)。平台层独占,样式 s2-shell-* 不入业务 feature。
// legacy 真源=Umi layout+AvatarDropdown.tsx(五项菜单,superAdmin 才有用户管理)。
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react';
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
              <svg viewBox="0 0 1351 1024" className="s2-shell-logo-svg" aria-hidden="true">
                <path d="M1062.126063 574.592788l-211.344474 446.40516 126.686602 3.002052 211.344474-447.00557-126.686602-2.401642zM777.531516 1020.397537l127.587218-268.68367-126.686603-2.401642-127.287012 268.08326 126.386397 3.002052z" />
                <path d="M1350.923483 162.411023c-7.50513-7.50513-180.123131-146.500147-280.391674-160.609792a190.930519 190.930519 0 0 0-90.061566 9.906773 210.143653 210.143653 0 0 0-110.47552 92.763412L688.070361 510.348871a32.722369 32.722369 0 0 1-24.016418 15.610672 347.937848 347.937848 0 1 0-214.946936 480.328349l-45.030783-188.829082a155.206098 155.206098 0 1 1 99.367927-150.102609l27.61888 300.205218a350.639695 350.639695 0 0 0 142.597479-172.01759L930.636177 279.491058a108.374084 108.374084 0 0 1 129.98886-43.529756c36.024626 12.608619 159.408971 78.353562 192.431545 64.844327C1327.507476 270.184697 1357.227792 169.916154 1350.923483 162.411023z" />
              </svg>
              <span className="s2-logo-wordmark">
                SuperSonic<sup className="s2-r-mark">R</sup>
              </span>
            </span>
            <span className="s2-shell-divider" aria-hidden="true" />
            <nav className="s2-shell-nav" aria-label={t('shell.nav.ariaLabel')}>
              {/* P5-3:system 项放开;非超管隐藏(legacy access=SYSTEM_ADMIN 菜单过滤语义) */}
              {SHELL_NAV_ITEMS.filter((item) => item.key !== 'system' || isSuperAdmin).map((item) => (
                <Fragment key={item.key}>
                  {item.key === 'database' && <span className="s2-shell-nav-sep" aria-hidden="true" />}
                  <NavLink
                    to={item.href}
                    className={`s2-shell-nav-item${activeKey === item.key ? ' s2-shell-nav-active' : ''}`}
                    data-testid={`shell-nav-${item.key}`}
                  >
                    {t(item.labelKey)}
                  </NavLink>
                </Fragment>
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
              {theme === 'ember' ? (
                <svg className="s2-shell-icon-flame" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2c1 3.5-1.5 5-3 6.5C7.6 9.9 6.5 11.4 6.5 13.5a5.5 5.5 0 0 0 11 0c0-1.8-.8-3.2-1.8-4.5-.4 1-1 1.7-2 2.2.3-2.9-.2-6.4-1.7-9.2z" />
                </svg>
              ) : theme === 'dark' ? (
                <svg className="s2-shell-icon-sun" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4.5" />
                  <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77" />
                </svg>
              ) : (
                <svg className="s2-shell-icon-moon" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M21.64 13.37A9.5 9.5 0 1 1 10.63 2.36a7.5 7.5 0 0 0 11.01 11.01z" />
                </svg>
              )}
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
                <svg className={`s2-shell-caret${menuOpen ? ' s2-shell-caret-open' : ''}`} width="11" height="11" viewBox="0 0 1024 1024" fill="currentColor" aria-hidden="true">
                  <path d="M840.4 300H183.6c-19.7 0-30.7 20.8-18.5 35l328.4 380.8c9.4 10.9 27.5 10.9 37 0L858.9 335c12.2-14.2 1.2-35-18.5-35z" />
                </svg>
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
                      <svg className="s2-shell-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="8" r="4" />
                        <path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
                      </svg>
                      <span>{t('shell.account.management')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="s2-shell-menu-item"
                    data-testid="shell-menu-myData"
                    onClick={() => openMenu('myData')}
                  >
                    <svg className="s2-shell-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <ellipse cx="12" cy="6" rx="8" ry="3" />
                      <path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
                    </svg>
                    <span>{t('shell.account.myData')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="s2-shell-menu-item"
                    data-testid="shell-menu-accessToken"
                    onClick={() => openMenu('accessToken')}
                  >
                    <svg className="s2-shell-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="15" cy="9" r="5" />
                      <path d="M11.5 12.5 4 20M7 17l2 2" />
                    </svg>
                    <span>{t('shell.account.tokens')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="s2-shell-menu-item"
                    data-testid="shell-menu-changePassword"
                    onClick={() => openMenu('changePassword')}
                  >
                    <svg className="s2-shell-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="4" y="11" width="16" height="10" rx="2" />
                      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                    </svg>
                    <span>{t('shell.account.changePassword')}</span>
                  </button>
                  <div className="s2-shell-menu-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="s2-shell-menu-item s2-shell-menu-danger"
                    data-testid="shell-menu-logout"
                    onClick={() => openMenu('logout')}
                  >
                    <svg className="s2-shell-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
                    </svg>
                    <span>{t('shell.account.logout')}</span>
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
          onConfigureAgent={(agentId) => navigate(`/agent/${agentId}`)}
        />
      </Suspense>
    </div>
  );
}
