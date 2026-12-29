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
            <nav className="s2-shell-nav" aria-label={t('shell.account.menu')}>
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
              {theme === 'dark' ? (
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
                      <svg className="s2-shell-menu-icon" viewBox="64 64 896 896" fill="currentColor" aria-hidden="true">
                        <path d="M858.5 763.6a374 374 0 00-80.6-119.5 375.63 375.63 0 00-119.5-80.6c-.4-.2-.8-.3-1.2-.5C719.5 518 760 444.7 760 362c0-137-111-248-248-248S264 225 264 362c0 82.7 40.5 156 102.8 201.1-.4.2-.8.3-1.2.5-44.8 18.9-85 46-119.5 80.6a375.63 375.63 0 00-80.6 119.5A371.7 371.7 0 00136 901.8a8 8 0 008 8.2h60c4.4 0 7.9-3.5 8-7.8 2-77.2 33-149.5 87.8-204.3 56.7-56.7 132-87.9 212.2-87.9s155.5 31.2 212.2 87.9C779 752.7 810 825 812 902.2c.1 4.4 3.6 7.8 8 7.8h60a8 8 0 008-8.2c-1-47.8-10.9-94.3-29.5-138.2zM512 534c-45.9 0-89.1-17.9-121.6-50.4S340 407.9 340 362c0-45.9 17.9-89.1 50.4-121.6S466.1 190 512 190s89.1 17.9 121.6 50.4S684 316.1 684 362c0 45.9-17.9 89.1-50.4 121.6S557.9 534 512 534z" />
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
                    <svg className="s2-shell-menu-icon" viewBox="64 64 896 896" fill="currentColor" aria-hidden="true">
                      <path d="M832 64H192c-17.7 0-32 14.3-32 32v832c0 17.7 14.3 32 32 32h640c17.7 0 32-14.3 32-32V96c0-17.7-14.3-32-32-32zm-600 72h560v208H232V136zm560 480H232V408h560v208zm0 272H232V680h560v208zM304 240a40 40 0 1080 0 40 40 0 10-80 0zm0 272a40 40 0 1080 0 40 40 0 10-80 0zm0 272a40 40 0 1080 0 40 40 0 10-80 0z" />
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
                    <svg className="s2-shell-menu-icon" viewBox="64 64 896 896" fill="currentColor" aria-hidden="true">
                      <path d="M608 112c-167.9 0-304 136.1-304 304 0 70.3 23.9 135 63.9 186.5l-41.1 41.1-62.3-62.3a8.15 8.15 0 00-11.4 0l-39.8 39.8a8.15 8.15 0 000 11.4l62.3 62.3-44.9 44.9-62.3-62.3a8.15 8.15 0 00-11.4 0l-39.8 39.8a8.15 8.15 0 000 11.4l62.3 62.3-65.3 65.3a8.03 8.03 0 000 11.3l42.3 42.3c3.1 3.1 8.2 3.1 11.3 0l253.6-253.6A304.06 304.06 0 00608 720c167.9 0 304-136.1 304-304S775.9 112 608 112zm161.2 465.2C726.2 620.3 668.9 644 608 644c-60.9 0-118.2-23.7-161.2-66.8-43.1-43-66.8-100.3-66.8-161.2 0-60.9 23.7-118.2 66.8-161.2 43-43.1 100.3-66.8 161.2-66.8 60.9 0 118.2 23.7 161.2 66.8 43.1 43 66.8 100.3 66.8 161.2 0 60.9-23.7 118.2-66.8 161.2z" />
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
                    <svg className="s2-shell-menu-icon" viewBox="64 64 896 896" fill="currentColor" aria-hidden="true">
                      <path d="M832 464H332V240c0-30.9 25.1-56 56-56h248c30.9 0 56 25.1 56 56v68c0 4.4 3.6 8 8 8h56c4.4 0 8-3.6 8-8v-68c0-70.7-57.3-128-128-128H388c-70.7 0-128 57.3-128 128v224h-68c-17.7 0-32 14.3-32 32v384c0 17.7 14.3 32 32 32h640c17.7 0 32-14.3 32-32V496c0-17.7-14.3-32-32-32zm-40 376H232V536h560v304zM484 701v53c0 4.4 3.6 8 8 8h40c4.4 0 8-3.6 8-8v-53a48.01 48.01 0 10-56 0z" />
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
                    <svg className="s2-shell-menu-icon" viewBox="64 64 896 896" fill="currentColor" aria-hidden="true">
                      <path d="M868 732h-70.3c-4.8 0-9.3 2.1-12.3 5.8-7 8.5-14.5 16.7-22.4 24.5a353.84 353.84 0 01-112.7 75.9A352.8 352.8 0 01512.4 866c-47.9 0-94.3-9.4-137.9-27.8a353.84 353.84 0 01-112.7-75.9 353.28 353.28 0 01-76-112.5C167.3 606.2 158 559.9 158 512s9.4-94.2 27.8-137.8c17.8-42.1 43.4-80 76-112.5s70.5-58.1 112.7-75.9c43.6-18.4 90-27.8 137.9-27.8 47.9 0 94.3 9.3 137.9 27.8 42.2 17.8 80.1 43.4 112.7 75.9 7.9 7.9 15.3 16.1 22.4 24.5 3 3.7 7.6 5.8 12.3 5.8H868c6.3 0 10.2-7 6.7-12.3C798 160.5 663.8 81.6 511.3 82 271.7 82.6 79.6 277.1 82 516.4 84.4 751.9 276.2 942 512.4 942c152.1 0 285.7-78.8 362.3-197.7 3.4-5.3-.4-12.3-6.7-12.3zm88.9-226.3L815 393.7c-5.3-4.2-13-.4-13 6.3v76H488c-4.4 0-8 3.6-8 8v56c0 4.4 3.6 8 8 8h314v76c0 6.7 7.8 10.5 13 6.3l141.9-112a8 8 0 000-12.6z" />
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
        />
      </Suspense>
    </div>
  );
}
